//! Topology is rebuilt on changes only. The packed model is owned by the
//! graph leaf. Each frame uses one linear pass; no scanning other systems for
//! every node, no global registry of handles to clean up on reload.
use super::{
    bridge::floats,
    layout::{topology, Graph},
    motion::unit,
};
use std::f64::consts::{PI, TAU};

const PASS_BAND: f64 = 4.;
const GOLDEN: f64 = 137.5 * PI / 180.;
const VISUAL: f64 = 1.3;
const BOOST: f64 = 1.35;
const H: usize = 8; // nodes, systems, zones, outer radius, scale, clock, speed, intro
const Z: usize = 9; // index (-1 island), extent, distance/x, angle/y, omega/seed, vx, vy, x, y
const N: usize = 7; // zone, radius/ox, angle/oy, omega (-1 detached group, -2 isolated), x, y, size

// The topology pass owns undirected degree. Activity and zoom change more
// often, so the renderer can update radii without rebuilding any orbits.
fn star_base(unit: f64, links: usize, hub: bool) -> f64 {
    let w = (links as f64).ln_1p();
    let degree = w / (w + 2.);
    let factor = if hub { 1.48 + 1.64 * degree } else { 0.62 + 0.53 * degree };
    unit.clamp(7., 12.) * factor
}

#[no_mangle]
pub extern "C" fn star_radius(base: f64, records: f64, zoom: f64) -> f64 {
    let activity = records.max(0.).ln_1p();
    let z = zoom.clamp(0.01, 16.);
    let size = base * VISUAL * (1. + 0.38 * activity / (activity + 2.8));
    // The native hit disc and the star share the same bound, in CSS pixels.
    // Keep variation below the normal zoom floor. Otherwise a full-vault
    // view flattens every ordinary star to exactly the same radius.
    let low = 2.28 + 1.95 * size / (size + 13.);
    (size * z * 1.24).clamp(low, 48.) / z
}

#[no_mangle]
pub extern "C" fn eye_scale(zoom: f64) -> f64 {
    // Retain a discernible iris when fitting a large vault.
    let z = zoom.clamp(0.01, 8.);
    (2.72 * z).hypot(0.46).min(14.)
}

#[no_mangle]
pub extern "C" fn lens_width(width: f64, height: f64) -> f64 {
    (width * 1.55).min(height * 1.75).clamp(860., 2060.)
}

struct Hub {
    index: usize,
    degree: usize,
    weight: f64,
}
impl Hub {
    fn factor(&self) -> f64 {
        1.6 + 1.6 * self.weight
    }
    fn lap(&self) -> f64 {
        270. + 270. * self.weight
    }
}
fn hubs(g: &Graph) -> Vec<Hub> {
    let degree = |i: usize| g.edges[i].len();
    let mut linked: Vec<_> = (0..g.names.len()).filter(|&i| degree(i) > 0).collect();
    linked.sort_by(|&i, &j| {
        degree(j)
            .cmp(&degree(i))
            .then_with(|| g.names[i].cmp(g.names[j]))
    });
    if linked.is_empty() {
        return vec![];
    }
    let threshold = degree(linked[linked.len() / 2]) + degree(linked[(linked.len() - 1) / 2]);
    let n = linked
        .iter()
        .enumerate()
        .take(7)
        .take_while(|&(i, &j)| i < 3 || degree(j) >= threshold.max(3))
        .count();
    let (min, max) = (degree(linked[n - 1]), degree(linked[0]));
    linked
        .into_iter()
        .take(n)
        .map(|index| {
            let d = degree(index);
            let weight = if min == max {
                0.5
            } else {
                ((d - min) as f64 / (max - min) as f64).sqrt()
            };
            Hub {
                index,
                degree: d,
                weight,
            }
        })
        .collect()
}

#[no_mangle]
pub extern "C" fn galaxy_hubs(n: usize, m: usize) -> usize {
    topology(n, m, |g| {
        let picked = hubs(&g);
        floats(|v| {
            for (h, row) in picked.iter().zip(v.chunks_exact_mut(5)) {
                row.copy_from_slice(&[
                    h.index as f64,
                    h.degree as f64,
                    h.weight,
                    h.factor(),
                    h.lap(),
                ]);
            }
        });
        picked.len()
    })
}

/// Native worker coordinates and displacement state. Each renderer carries
/// its own rows, so reordering/closing a second graph cannot affect this one.
const ROW: usize = 19;
#[no_mangle]
pub extern "C" fn seed_positions(n: usize) {
    use super::bridge::{text, words};
    text(|t| {
        words(|ends| {
            floats(|v| {
                let mut first = 0;
                for (i, &last) in ends.iter().take(n).enumerate() {
                    let name = &t[first..last as usize];
                    v[2 * i] = seed(name, &[]);
                    v[2 * i + 1] = seed(name, &[58, 121]);
                    first = last as usize;
                }
            })
        })
    })
}
#[no_mangle]
pub extern "C" fn apply_nodes(
    n: usize,
    mode: u32,
    dt: f64,
    now: f64,
    zoom: f64,
    intro: f64,
    cx: f64,
    cy: f64,
    rx: f64,
    ry: f64,
) -> bool {
    let ease = 1. - (-dt / 160.).exp();
    let (sea_x, sea_y) = if mode == 0 {
        let a = now * 0.00095;
        (a.sin() * 0.36, (a * 0.85).cos() * 0.36)
    } else {
        (0., 0.)
    };
    let amp = 5.2
        / if zoom.is_finite() {
            zoom.clamp(0.35, 2.6)
        } else {
            1.
        };
    let mut moved = false;
    floats(|v| {
        for s in v[..n * ROW].chunks_exact_mut(ROW) {
            // last written x/y, drift, repulsion, orbital delta, seeds, damp,
            // drag recovery, native x/y, orbit target, interaction flags, fx/fy
            if s[16] < 0.0 {
                continue;
            }
            let pinned = s[16] == 1.;
            if pinned && mode == 0 {
                continue;
            }
            let (mut x, mut y) = (s[12], s[13]);
            if mode != 3 && x == s[0] && y == s[1] {
                x = x - s[2] - s[4] - s[6];
                y = y - s[3] - s[5] - s[7];
            }
            if pinned {
                s[2..8].fill(0.);
                if intro >= 0. {
                    s[11] = 0.;
                }
                if s[17].is_finite() {
                    x = s[17];
                }
                if s[18].is_finite() {
                    y = s[18];
                }
            } else if mode == 0 {
                let held = s[16] == 2.;
                s[10] += if held {
                    -s[10] * 0.28
                } else {
                    (1. - s[10]) * 0.07
                };
                if s[10] < 0.005 {
                    s[10] = 0.;
                }
                let (a, b) = (s[8], s[9]);
                let gain = amp * (0.78 + (a + b) % 1. * 0.4) * s[10];
                let dx =
                    ((now * (0.00082 + a * 0.00048) + a * PI * 2.).sin() * 0.78 + sea_x) * gain;
                let dy =
                    ((now * (0.00076 + b * 0.00046) + b * PI * 2.).cos() * 0.78 + sea_y) * gain;
                if (dx - s[2]).abs() > 0.001 || (dy - s[3]).abs() > 0.001 {
                    s[2] = dx;
                    s[3] = dy;
                    moved = true;
                }
            } else {
                if mode != 3 {
                    if intro >= 0. && s[14].is_finite() {
                        // Pin only the hovered node. On release recover from the
                        // last *drawn* point even if a worker sent new coordinates.
                        let hold = s[16] == 2. && intro >= 1.;
                        let remaining = 1. - s[11];
                        let b = if hold { 0. } else { (s[11] + dt / 900.).min(1.) };
                        s[11] = b;
                        let (mut ox, mut oy) = ((s[14] - x) * intro, (s[15] - y) * intro);
                        if b < 1. && s[0].is_finite() && s[1].is_finite() {
                            let k = if hold { 1. } else {
                                // Ratio of the remaining smoothstep weights,
                                // independent of the host renderer frame rate.
                                (1. - b).powi(2) * (1. + 2. * b)
                                    / (remaining * remaining * (3. - 2. * remaining))
                            };
                            ox += (s[0] - x - ox) * k;
                            oy += (s[1] - y - oy) * k;
                        }
                        s[6] = ox;
                        s[7] = oy;
                    } else {
                        s[6] = 0.;
                        s[7] = 0.;
                    }
                    if mode == 2 {
                        s[12] = x;
                        s[13] = y;
                        continue;
                    }
                }
                let (tx, ty) = if mode == 3 {
                    (s[14], s[15])
                } else {
                    crate::layout::repel(x + s[6] - cx, y + s[7] - cy, s[8], rx, ry)
                };
                let keep = 1. - intro.max(0.);
                let (tx, ty) = (tx * keep, ty * keep);
                let (ex, ey) = (tx - s[4], ty - s[5]);
                if ex.abs() < 0.05 && ey.abs() < 0.05 {
                    s[4] = tx;
                    s[5] = ty;
                } else {
                    s[4] += ex * ease;
                    s[5] += ey * ease;
                    moved = true;
                }
            }
            s[0] = x + s[2] + s[4] + s[6];
            s[1] = y + s[3] + s[5] + s[7];
        }
    });
    moved
}

fn seed(name: &[u16], suffix: &[u16]) -> f64 {
    let mut h = 2166136261_u32;
    for &u in name.iter().chain(suffix) {
        h = (h ^ u as u32).wrapping_mul(16777619);
    }
    h as f64 / u32::MAX as f64
}

// Adjacent note names have highly correlated FNV high bits. Mix once per
// topology build, then reuse the packed seed across frames and reordering.
fn comet_seed(s: f64) -> f64 {
    let mut h = (s * u32::MAX as f64).round() as u32;
    h = (h ^ (h >> 16)).wrapping_mul(0x7feb352d);
    h = (h ^ (h >> 15)).wrapping_mul(0x846ca68b);
    (h ^ (h >> 16)) as f64 / u32::MAX as f64
}

struct Groups {
    assigned: Vec<Vec<usize>>,
    other: Vec<Vec<usize>>,
}
fn group(g: &Graph, hubs: &[Hub]) -> Groups {
    let n = g.names.len();
    let mut assigned = vec![Vec::new(); hubs.len()];
    let mut owner = vec![usize::MAX; n];
    let mut frontier = Vec::new();
    for (rank, h) in hubs.iter().enumerate() {
        owner[h.index] = rank;
        frontier.push(h.index)
    }
    let mut load = [0_usize; 7];
    let mut candidates = vec![0_u8; n];
    let mut order = Vec::new();
    while !frontier.is_empty() {
        for &i in &frontier {
            for &j in &g.edges[i] {
                if owner[j] != usize::MAX {
                    continue;
                }
                if candidates[j] == 0 {
                    order.push(j)
                }
                candidates[j] |= 1 << owner[i];
            }
        }
        order.sort_by(|&i, &j| {
            candidates[i]
                .count_ones()
                .cmp(&candidates[j].count_ones())
                .then_with(|| g.names[i].cmp(g.names[j]))
        });
        for &j in &order {
            let rank = (0..hubs.len())
                .filter(|i| candidates[j] & (1 << i) != 0)
                .min_by_key(|&i| load[i])
                .unwrap();
            owner[j] = rank;
            load[rank] += 1;
        }
        // Membership ties are resolved before the next layer, then each
        // equal-distance layer is ordered by JS string comparison.
        order.sort_by(|&a, &b| g.names[a].cmp(g.names[b]));
        for &j in &order {
            assigned[owner[j]].push(j)
        }
        frontier.clear();
        std::mem::swap(&mut frontier, &mut order);
    }
    let mut other = Vec::new();
    for isolated in [true, false] {
        for i in 0..n {
            if owner[i] != usize::MAX || g.edges[i].is_empty() != isolated {
                continue;
            }
            owner[i] = 0;
            let mut ids = vec![i];
            let mut at = 0;
            while at < ids.len() {
                for &j in &g.edges[ids[at]] {
                    if owner[j] == usize::MAX {
                        ids.push(j);
                        owner[j] = 0
                    }
                }
                at += 1;
            }
            other.push(ids);
        }
    }
    Groups { assigned, other }
}

// The degree-ranked systems have distinct, stable viewing planes, even
// when all folders contain exactly the same number of notes.
const PLANES: [(f64, f64); 7] = [
    (1., 0.), (0.53, 0.57), (0.82, -0.80), (0.70, 1.15),
    (0.59, -0.29), (0.90, 0.32), (0.76, -1.05),
];

fn rings(i: usize, h: &Hub, members: &[usize], scale: f64, pts: &mut [f64]) -> f64 {
    let total = members.len();
    let hub = scale * h.factor() * BOOST;
    if total == 0 {
        return hub + 4.;
    }
    let planet = scale * 1.42;
    let plane = PLANES[i % PLANES.len()].0;
    // A tilted disc must leave clearance on its projected minor axis,
    // including when two adjacent arms line up in the same direction.
    let pitch_scale = plane.powf(if plane < 0.7 { -0.80 } else { -0.50 });
    let step = (2. * planet + 6.).max(scale * 6.35) * pitch_scale;
    let r0 = (hub + planet + scale * 4.65) * pitch_scale;
    let omega = TAU / (60. - 9. * h.weight);
    let phase = i as f64 * GOLDEN;
    // Wind real notes into arms. The innermost ellipse sweeps faster, with
    // enough room to pass even at periapsis. Outer rows share a pattern
    // speed, preserving the silhouette during long sessions. Very large
    // groups add a free outer disc instead of compressing the same arms.
    let open = i % 3 == 2 && (6..28).contains(&total);
    if total >= 28 || open {
        let arms = if open { if total < 15 { 2 } else { 3 } }
            else { ((total as f64).sqrt().round() as usize).clamp(6, 9) };
        let rows = total.div_ceil(arms).min(11);
        let core = (hub + planet + scale * 3.65) * pitch_scale;
        let first = core + step * if open { 0.80 } else { 0.58 };
        let pitch = step * if open { 0.49 } else { 0.325 };
        let edge = first + (rows - 2) as f64 * pitch;
        let twist = if i % 2 == 0 { 1. } else { -1. };
        let rate = omega * (core / (core + (edge - core) * 0.7)).powf(1.5);
        let mut offset = 0;
        for row in 0..rows {
            let r = if row == 0 { core } else { first + (row - 1) as f64 * pitch };
            let bend = twist * (r / core).ln() * [1.33, 0.92, 1.78][i % 3];
            let count = (total - offset).min(arms);
            for j in 0..count {
                let at = members[offset] * N;
                let slot = j * arms / count;
                let angle = phase + TAU * slot as f64 / arms as f64 + bend;
                pts[at..at + 4].copy_from_slice(&[
                    i as f64, r, angle, if row == 0 { omega } else { rate },
                ]);
                offset += 1;
            }
        }
        let mut outer = edge;
        while offset < total {
            outer += step;
            let count = (total - offset).min((TAU * outer / step) as usize);
            for j in 0..count {
                let at = members[offset] * N;
                pts[at..at + 4].copy_from_slice(&[
                    i as f64, outer, phase + TAU * j as f64 / count as f64,
                    omega * (core / outer).powf(1.5),
                ]);
                offset += 1;
            }
        }
        return outer + planet + 4.;
    }
    let mut radii = Vec::new();
    if i % 3 == 1 && (6..=12).contains(&total) {
        radii.extend([r0, r0 + step]);
    } else if total <= 12 {
        radii.push(r0.max(total as f64 * step / TAU));
    } else {
        let mut cap = 0;
        while cap < total {
            let r = r0 + radii.len() as f64 * step;
            cap += ((TAU * r / step) as usize).max(1);
            radii.push(r);
        }
    }
    let sum: f64 = radii.iter().sum();
    let mut counts: Vec<_> = radii
        .iter()
        .map(|r| (total as f64 * r / if sum == 0. { 1. } else { sum }) as usize)
        .collect();
    let left = total - counts.iter().sum::<usize>();
    let k = counts.len();
    for j in 0..left {
        counts[k - 1 - j % k] += 1;
    }
    let mut index = 0;
    let mut outer = hub;
    for (ring, (r, count)) in radii.into_iter().zip(counts).enumerate() {
        for j in 0..count {
            let at = members[index] * N;
            index += 1;
            outer = r + planet;
            pts[at..at + 4].copy_from_slice(&[
                i as f64,
                r,
                phase + j as f64 / count as f64 * TAU + ring as f64 * 0.7,
                // Kepler's third law with a small non-zero core radius.
                omega * (r0 / r).powf(1.5),
            ]);
        }
    }
    outer + 4.
}

#[no_mangle]
pub extern "C" fn galaxy_build(n: usize, m: usize, clearance: f64) -> usize {
    topology(n, m, |g| {
        floats(|v| {
            let picked = hubs(&g);
            let Groups { assigned, other } = group(&g, &picked);
            let sizes = v[..n].to_vec();
            let mut ordinary: Vec<_> = (0..n)
                .filter(|&i| picked.iter().all(|h| h.index != i))
                .map(|i| sizes[i])
                .collect();
            let mid = ordinary.len() / 2;
            let d = if ordinary.is_empty() {
                10.
            } else {
                *ordinary.select_nth_unstable_by(mid, f64::total_cmp).1
            };
            let d = if d.is_finite() && d > 0. { d } else { 10. };
            let scale = d * VISUAL;
            let bodies = picked.len() + other.len();
            let len = H + bodies * Z + n * N;
            v[..len].fill(0.);
            let (header, rest) = v[..len].split_at_mut(H);
            let (zones, pts) = rest.split_at_mut(bodies * Z);
            for zone in zones.chunks_exact_mut(Z) {
                zone[7..9].fill(f64::NAN);
            }
            for (id, row) in pts.chunks_exact_mut(N).enumerate() {
                row[4..6].fill(f64::NAN);
                row[6] = star_base(d, g.edges[id].len(), false);
            }
            let reach = clearance;
            let mut outer = reach;
            for (i, h) in picked.iter().enumerate() {
                let extent = rings(i, h, &assigned[i], scale, pts);
                let p = h.index * N;
                pts[p] = i as f64;
                pts[p + 6] = star_base(d, h.degree, true);
                let mut orbit = reach + extent + d * 2.;
                let at = i * Z;
                if i > 0 {
                    orbit = orbit.max(zones[at - Z + 2] + 0.25 * (zones[at - Z + 1] + extent))
                }
                zones[at..at + 5].copy_from_slice(&[
                    h.index as f64,
                    extent,
                    orbit,
                    i as f64 * GOLDEN,
                    TAU / h.lap(),
                ]);
                outer = outer.max(orbit + extent);
            }
            let inner = reach + scale * 8.6;
            // Reserve area proportional to the population, not the number
            // of hubs. A vault of detached notes still needs room to move.
            let population = other.iter().map(Vec::len).sum::<usize>();
            let span = (scale * 8.)
                .max(outer - inner - scale * 8.)
                .max(scale * 2.08 * (population as f64).sqrt());
            for (i, group) in other.iter().enumerate() {
                let id = g.names[group[0]];
                let s = seed(id, &[]);
                let angle = i as f64 * GOLDEN + s * 0.8;
                let r = inner + span * seed(id, &[58, 114]);
                let zone = i + picked.len();
                let mut ext = 0_f64;
                for (j, &idx) in group.iter().enumerate() {
                    // Two linked notes in a detached group need the same
                    // room for their coloured status rings as two satellites.
                    let dist = scale * 6.35 * (j as f64).sqrt();
                    let a = j as f64 * 2.4 + s * 6.;
                    ext = ext.max(dist);
                    pts[idx * N..idx * N + 4].copy_from_slice(&[
                        zone as f64,
                        a.cos() * dist,
                        a.sin() * dist,
                        if g.edges[idx].is_empty() { -2. } else { -1. },
                    ]);
                }
                outer = outer.max(r + ext + scale * 8.);
                zones[zone * Z..zone * Z + 5].copy_from_slice(&[
                    -1.,
                    ext + scale * 1.3,
                    angle.cos() * r,
                    angle.sin() * r,
                    if group.len() == 1 { comet_seed(s) } else { s },
                ]);
            }
            let edge = if bodies == 0 {
                0.
            } else {
                outer * 1.08 + scale / 1.3 * 4.
            };
            header.copy_from_slice(&[
                n as f64,
                picked.len() as f64,
                bodies as f64,
                edge,
                scale,
                0.,
                1.,
                0.,
            ]);
            len
        })
    })
}

// Host colour groups always win. Only neutral, unassigned native nodes
// receive a system accent, and only in the plugin canvas.
#[no_mangle]
pub extern "C" fn galaxy_accent(rgb: u32, rank: usize, dark: bool) -> u32 {
    let (r, g, b) = ((rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255);
    let above = r.max(g).max(b);
    if above - r.min(g).min(b) > (above * 3 / 8).max(15) {
        return 0;
    }
    // The host maps these stable slots to its own theme at paint time.
    rank.min(7) as u32 + 1 + if dark { 8 } else { 0 }
}

fn keep(p: &mut [f64; 2], min: f64) {
    let d = p[0].hypot(p[1]);
    if d < min && d != 0. {
        p[0] *= min / d;
        p[1] *= min / d;
    }
}

// The orbit centre is the focus, not the geometric centre. All members in
// a system share one apsidal axis; unlike random eccentricities this keeps
// adjacent ellipses nested. One Newton correction suffices for e <= 0.085.
fn kepler(radius: f64, mean: f64, e: f64) -> (f64, f64) {
    let (s, c) = mean.sin_cos();
    let (v, u) = (mean + e * s / (1. - e * c)).sin_cos();
    let a = radius / (1. + e);
    (a * (u - e), a * v * (1. - e * e).sqrt())
}

// Independent cruise velocities, never a prescribed position on a path.
// Only singletons take these courses. Linked groups retain their common drift.
fn flyby(z: &mut [f64], systems: &[f64], scale: f64, gap: f64, core: f64, edge: f64, t: f64, dt: f64) {
    let fresh = !z[7].is_finite();
    if fresh {
        z[7] = z[2];
        z[8] = z[3];
    } else if dt <= 0. { return; }
    let radius = z[7].hypot(z[8]).max(scale);
    let (rx, ry) = (z[7] / radius, z[8] / radius);
    let inertia = (z[1] / (scale * 1.3)).sqrt();
    let (drift, cruise) = if z[1] == scale * 1.3 {
        let bits = (z[4] * u32::MAX as f64).round() as u32;
        let sense = if bits >> 31 == 0 { 1. } else { -1. };
        let pace = scale * (1.6 + 1.6 * bits.rotate_left(22) as f64 / u32::MAX as f64);
        let phase = TAU * ((bits >> 10) & 1023) as f64 / 1024.;
        let rate = 0.16 + 0.16 * ((bits >> 20) & 2047) as f64 / 2047.;
        // Change pitch slowly in simulation time, steering before the rims
        // rather than reflecting velocity or sharing one circular current.
        let mut pitch = 0.83 * (phase + rate * t).sin();
        pitch += (0.62 - pitch) * unit(1. - (radius - core - z[1] - 4. * scale) / (7. * scale));
        pitch -= (0.62 + pitch) * unit(1. - (edge - radius - z[1] - 3. * scale) / (7. * scale));
        (pace * pitch, pace * sense * (1. - pitch * pitch).sqrt())
    } else {
        (0., (1.55 + z[4]) * scale / inertia)
    };
    if fresh {
        z[5] = rx * drift - ry * cruise;
        z[6] = ry * drift + rx * cruise;
        return;
    }
    let (vx, vy) = (z[5], z[6]);
    let outward = vx * rx + vy * ry;
    let forward = vy * rx - vx * ry;
    let boundary = (radius + z[1] + 3. * scale - edge).max(0.);
    let radial = -cruise * cruise / radius + 0.43 * (drift - outward) - 0.82 * boundary;
    let tangent = 0.59 * (cruise - forward);
    let (mut ax, mut ay) = (rx * radial - ry * tangent, ry * radial + rx * tangent);
    for hub in systems.chunks_exact(Z) {
        let (dx, dy) = (z[7] - hub[7], z[8] - hub[8]);
        let d = dx.hypot(dy).max(0.001);
        let (ux, uy) = (dx / d, dy / d);
        let rim = hub[1] + z[1] + gap;
        let surface = ((d - rim) / scale).max(0.);
        let k = unit(1. - surface / 8.);
        let skim = k * k * (3. - 2. * k);
        // Area sets relative mass; softening caps acceleration near a hub.
        let pull = scale * 1.35 * hub[1].powi(2) / (d * d + 0.17 * rim * rim);
        let normal = -pull * (1. - skim) + scale * 2.4 * skim;
        // Avoid a deadlock where a hub and the central exclusion zone
        // converge. Pick the tangent leading away from the core, then
        // conserve the incoming side of the pass until the encounter ends.
        let side = if radius < core + z[1] + 9. * scale {
            ux * ry - uy * rx
        } else {
            ux * (vy - hub[6]) - uy * (vx - hub[5])
        };
        let sense = if side >= 0. { 1. } else { -1. };
        let lift = scale * 4.8 * skim * sense / inertia;
        ax += ux * normal - uy * lift;
        ay += uy * normal + ux * lift;
    }
    z[5] = vx + ax * dt;
    z[6] = vy + ay * dt;
    let k = (6.5 * scale / z[5].hypot(z[6]).max(scale)).min(1.);
    z[5] *= k;
    z[6] *= k;
    z[7] += z[5] * dt;
    z[8] += z[6] * dt;
}

// Seven doubles per visible comet, held by its graph leaf. The near and far
// parts follow the same *drawn world motion* at different time scales. A pan,
// a zoom, or the hidden orbit continuing under a hovered note cannot draw a
// streak across the screen. All output coordinates are relative to the head.
#[no_mangle]
pub extern "C" fn galaxy_wake(
    now: f64, x: f64, y: f64, vx: f64, vy: f64, scale: f64,
    radius: f64, resting: bool, phase: f64,
) -> bool {
    floats(|v| {
        let dt = now - v[0];
        if v[0] == 0. || !(0.0..=250.).contains(&dt) {
            // A new appearance has no screen history. Bootstrap from the
            // flight model, never from a stale position or drag displacement.
            let k = if resting { 0. } else { 1. / scale };
            v[3..7].copy_from_slice(&[vx * k, vy * k, vx * k, vy * k]);
        } else if dt > 0. {
            let k = if resting { 0. } else { 1000. / (dt * scale) };
            let (dx, dy) = ((x - v[1]) * k, (y - v[2]) * k);
            let limit = 6.5 / dx.hypot(dy).max(6.5);
            for (i, tau) in [(3, 115.), (5, 480.)] {
                let blend = 1. - (-dt / tau).exp();
                v[i] += (dx * limit - v[i]) * blend;
                v[i + 1] += (dy * limit - v[i + 1]) * blend;
            }
        }
        v[..3].copy_from_slice(&[now, x, y]);
        let speed = v[3].hypot(v[4]);
        if !speed.is_finite() || speed < 0.045 { return false; }
        let (ux, uy) = (-v[3] / speed, -v[4] / speed);
        let turn = ((uy * v[5] - ux * v[6]) / v[5].hypot(v[6]).max(0.2)).clamp(-1., 1.);
        let strength = speed / (speed + 1.5);
        let length = (radius * 4.5 + 9.).clamp(13., 48.) * (1.7 * strength).min(1.28);
        let bend = length * turn * 0.68;
        let width = (radius * 0.44).clamp(1.05, 4.2);
        let (ax, ay) = (radius * ux, radius * uy);
        let (bx, by) = (ax + ux * length * 0.5, ay + uy * length * 0.5);
        let (cx, cy) = (ax + ux * length - uy * bend, ay + uy * length + ux * bend);
        v[7..16].copy_from_slice(&[
            unit(speed / 1.25) * (0.52 + 0.48 * strength),
            ax, ay, bx, by, cx, cy, -uy * width, ux * width,
        ]);
        // Two grains drift along the same curved path and fade near the tip.
        for (i, side) in [(16, 1.), (19, -1.)] {
            let t = (phase + if side < 0. { 0.5 } else { 0. }).fract();
            let u = 0.18 + 0.78 * t;
            let offset = bend * u * u + side * width * (0.45 + t);
            v[i] = ax + ux * length * u - uy * offset;
            v[i + 1] = ay + uy * length * u + ux * offset;
            v[i + 2] = (width * 0.42).clamp(0.53, 1.14) * 4. * t * (1. - t);
        }
        true
    })
}

// Accept only a measured native drag. Velocity is in world units/second;
// cap the impulse before integration, without relocating a graph node.
// Applied after the solver. Satellite drags only pin the selected note.
// A grabbed sun transports its own system in one translation, preserving
// relative phase. Commit its new orbital elements for a continuous release.
#[no_mangle]
pub extern "C" fn galaxy_drag(offset: usize, x: f64, y: f64, clearance: f64) {
    if !x.is_finite() || !y.is_finite() { return; }
    floats(|v| {
        let nz = v[2] as usize;
        let start = H + Z * nz;
        let end = start + N * v[0] as usize;
        if !(start..end).contains(&offset) || (offset - start) % N != 0 { return; }
        let zone = v[offset] as usize;
        let hub = zone < v[1] as usize && v[offset + 1] == 0.;
        if !hub && v[offset + 3] != -2. { return; }
        let (dx, dy) = (x - v[offset + 4], y - v[offset + 5]);
        if !dx.is_finite() || !dy.is_finite() { return; }
        let (t, scale) = (v[5], v[4]);
        let z = &mut v[H + zone * Z..][..Z];
        z[7] += dx;
        z[8] += dy;
        if hub {
            let e = if z[4] == 0. { 0. } else { 0.033 };
            let b = 1. - e * e;
            let a = (x.hypot(y) + e * x) / b;
            let angle = (y / b.sqrt()).atan2(x + a * e);
            z[2] = a.max((clearance + z[1] + scale * 4.) / (1. - e));
            z[3] = angle - e * angle.sin() - z[4] * t;
            z[5..7].fill(0.);
        }
        for p in v[start..end].chunks_exact_mut(N) {
            if p[0] as usize == zone { p[4] += dx; p[5] += dy; }
        }
    });
}

#[no_mangle]
pub extern "C" fn galaxy_nudge(zone: usize, vx: f64, vy: f64) {
    floats(|v| {
        if zone >= v[2] as usize || !vx.is_finite() || !vy.is_finite() { return; }
        let scale = v[4];
        let z = &mut v[H + zone * Z..][..Z];
        let mass = (z[1] / (12. * scale)).max(1.);
        let gain = (7. * scale / vx.hypot(vy).max(scale)).min(0.44) / mass.sqrt();
        z[5] += gain * vx;
        z[6] += gain * vy;
    });
}

// Restore toward a moving orbit with critical damping. Contacts constrain the
// predicted position, so two passing systems slide along each other instead
// of choosing opposite sides from their unconstrained targets every frame.
fn approach(z: &mut [f64], goal: [f64; 2], dt: f64, decay: f64) {
    for axis in 0..2 {
        let x = z[7 + axis];
        if !x.is_finite() {
            z[7 + axis] = goal[axis];
            continue;
        }
        let d = goal[axis] - x;
        let v = z[5 + axis];
        z[7 + axis] = goal[axis] + ((v - 3. * d) * dt - d) * decay;
        z[5 + axis] = (v + (3. * d - v) * 3. * dt) * decay;
    }
}

// Give the smaller group a tangential lead before the envelopes touch.
// Advance its own orbit phase as well as the predicted centre. Otherwise
// the return spring pins the small group to the flank of a passing hub.
fn slingshot(a: &mut [f64], b: &mut [f64], gap: f64, scale: f64, step: f64) {
    let (heavy, light) = if a[1] >= b[1] { (a, b) } else { (b, a) };
    let (x, y) = (light[7] - heavy[7], light[8] - heavy[8]);
    let contact = heavy[1] + light[1] + gap;
    let band = (heavy[1] * 0.42).clamp(3. * scale, 9. * scale);
    if x.abs() >= contact + band || y.abs() >= contact + band {
        return;
    }
    let distance = x.hypot(y);
    if distance >= contact + band || distance < 1e-8 {
        return;
    }
    let k = unit((contact + band - distance) / band);
    let strength = k * k * (3. - 2. * k);
    let travel = step * scale * strength;
    let rim = light[7].hypot(light[8]).max(scale);
    // When a satellite is on the inside of a conjunction, further radial
    // acceleration can trap it against the core. Prefer an outward pass.
    let advance = 3.6 * travel;
    light[3] = (light[3] + advance / rim).rem_euclid(TAU);
    let (ux, uy) = (x / distance, y / distance);
    let (rx, ry) = (light[7] / rim, light[8] / rim);
    let sign = ((ux * rx + uy * ry) * 4.).clamp(-1., 1.);
    let (tx, ty) = (-uy * sign, ux * sign);
    let delta = 1.8 * travel;
    light[7] += delta * (ux + tx);
    light[8] += delta * (uy + ty);
}

fn separate(a: &mut [f64], b: &mut [f64], gap: f64, fixed: bool) {
    let min = a[1] + b[1] + gap;
    let (dx, dy) = (b[7] - a[7], b[8] - a[8]);
    if dx.abs() >= min || dy.abs() >= min {
        return;
    }
    let square = dx * dx + dy * dy;
    if square >= min * min {
        return;
    }
    let (x, y) = if square < 1e-10 {
        let angle = (a[4] + b[4]) * TAU;
        (min * angle.cos(), min * angle.sin())
    } else {
        let k = min / square.sqrt() - 1.;
        (dx * k, dy * k)
    };
    let share = if fixed { 0. } else {
        // Equal density: mass is proportional to projected area.
        b[1] * b[1] / (a[1] * a[1] + b[1] * b[1])
    };
    a[7] -= x * share;
    a[8] -= y * share;
    b[7] += x * (1. - share);
    b[8] += y * (1. - share);
}

// Opposing comets can pin each other for several seconds if we only
// project overlaps. Steer along their incoming pass before contact. Apply
// equal and opposite impulses once per step using the existing local grid.
fn pass_comet(a: &mut [f64], b: &mut [f64], gap: f64, scale: f64, dt: f64) {
    if a[1] != 1.3 * scale || b[1] != a[1] { return; }
    let (dx, dy) = (b[7] - a[7], b[8] - a[8]);
    let (vx, vy) = (b[5] - a[5], b[6] - a[6]);
    let closing = -(dx * vx + dy * vy);
    let contact = a[1] + b[1] + gap;
    let band = PASS_BAND * scale;
    let r2 = dx * dx + dy * dy;
    if closing <= 0. || r2 < 1e-8 || r2 >= (contact + band).powi(2) { return; }
    let d = r2.sqrt();
    let side = if dx * vy - dy * vx >= 0. { 1. } else { -1. };
    let k = unit((contact + band - d) / band);
    // Steer perpendicular to relative velocity. A purely tangential kick
    // would keep injecting speed in crowded regions.
    let kick = (1.6 * closing / d).min(scale * 5.) * k * side * dt / vx.hypot(vy).max(scale);
    for (axis, impulse) in [vy * kick, -vx * kick].into_iter().enumerate() {
        a[5 + axis] -= impulse;
        b[5 + axis] += impulse;
        a[7 + axis] -= impulse * dt;
        b[7 + axis] += impulse * dt;
    }
}

// Reuse the kernel's scratch buffer, one linked list per spatial bucket.
// Islands interact locally. Only the <=7 massive hubs are inspected globally.
fn spread(islands: &mut [f64], gap: f64, cell: f64, scale: f64, dt: f64) {
    let cell = if dt > 0. { cell.max((2.6 + PASS_BAND) * scale + gap) } else { cell };
    let n = islands.len() / Z;
    if n < 2 {
        return;
    }
    crate::bridge::words(|scratch| {
        let (next, bins) = scratch[..n * 5].split_at_mut(n);
        bins.fill(0);
        let bucket = |x: i32, y: i32| {
            ((x as usize).wrapping_mul(73856093) ^ (y as usize).wrapping_mul(19349663)) % (4 * n)
        };
        for i in 0..n {
            let (prev, rest) = islands.split_at_mut(i * Z);
            let b = &mut rest[..Z];
            let x = (b[7] / cell).floor() as i32;
            let y = (b[8] / cell).floor() as i32;
            for ix in x - 1..=x + 1 {
                for iy in y - 1..=y + 1 {
                    let mut j = bins[bucket(ix, iy)];
                    while j > 0 {
                        let k = j as usize - 1;
                        let a = &mut prev[k * Z..][..Z];
                        // Different cells may hash to the same bucket.
                        if dt > 0. && (a[7] / cell).floor() as i32 == ix && (a[8] / cell).floor() as i32 == iy {
                            pass_comet(a, b, gap, scale, dt);
                        }
                        separate(a, b, gap, false);
                        j = next[k];
                    }
                }
            }
            let slot = bucket(x, y);
            next[i] = bins[slot];
            bins[slot] = i as u32 + 1;
        }
    });
}

#[no_mangle]
pub extern "C" fn galaxy_step(dt: f64, age: f64, held: bool, clearance: f64, frozen: bool, zoom: f64) {
    floats(|v| {
        let (head, rows) = v.split_at_mut(H);
        let (count, ns, nz) = (head[0] as usize, head[1] as usize, head[2] as usize);
        let (zones, rest) = rows.split_at_mut(nz * Z);
        let (pts, prev) = rest.split_at_mut(count * N);
        if !frozen {
            head[6] = if held {
                (head[6] - dt / 150.).max(0.)
            } else {
                (head[6] + dt / 600.).min(1.)
            };
            head[5] += dt / 1000. * head[6];
            head[7] = unit(age / 1200.);
        }
        let t = head[5];
        let step = if frozen { 0. } else { dt * head[6] / 1000. };
        let decay = (-3. * step).exp();
        let scale = head[4];
        let reach = clearance;
        // Reserve room for both health rings in screen pixels. Bound the
        // world-space correction so a long zoom-out never explodes the graph.
        let pixels = if zoom > 0. { 1. / zoom } else { 1. };
        let gap = (13.5 * pixels).clamp(scale * 3.2, scale * 6.3);
        let island_gap = (9.2 * pixels).clamp(scale * 1.3, scale * 4.8);
        let mut cell = scale;
        let mut fresh = false;
        let (systems, islands) = zones.split_at_mut(ns * Z);
        for (i, z) in systems.chunks_exact_mut(Z).enumerate() {
            prev[2 * i] = z[7];
            prev[2 * i + 1] = z[8];
            fresh |= !z[7].is_finite();
            let a = z[3] + z[4] * t;
            let e = if z[4] == 0. { 0. } else { 0.033 };
            let (x, y) = kepler(z[2] * (1. + e), a, e);
            approach(z, [x, y], step, decay);
        }
        for (i, z) in islands.chunks_exact_mut(Z).enumerate() {
            prev[2 * (i + ns)] = z[7];
            prev[2 * (i + ns) + 1] = z[8];
            fresh |= !z[7].is_finite();
            cell = cell.max(2. * z[1] + island_gap);
            flyby(z, systems, scale, gap, reach, head[3], t, step);
        }
        if step > 0. && !fresh {
            for i in 0..ns {
                let (earlier, rest) = systems.split_at_mut(i * Z);
                for a in earlier.chunks_exact_mut(Z) {
                    slingshot(a, &mut rest[..Z], gap, scale, step);
                }
            }
        }
        for pass in 0..if fresh { 9 } else if step > 0. { 3 } else { 0 } {
            for i in 0..ns {
                let (earlier, rest) = systems.split_at_mut(i * Z);
                for a in earlier.chunks_exact_mut(Z) {
                    separate(a, &mut rest[..Z], gap, false);
                }
            }
            for b in islands.chunks_exact_mut(Z) {
                for a in systems.chunks_exact_mut(Z) {
                    separate(a, b, gap, true);
                }
            }
            spread(islands, island_gap, cell, scale, if pass == 0 && !fresh { step } else { 0. });
            for z in systems.chunks_exact_mut(Z).chain(islands.chunks_exact_mut(Z)) {
                let mut p = [z[7], z[8]];
                keep(&mut p, reach + z[1] + if z[0] < 0. { island_gap } else { gap * 0.7 });
                z[7..9].copy_from_slice(&p);
            }
        }
        // A topology change can add a very large neighbour. Never let a
        // constraint projection teleport an already visible body.
        let cap = scale * 8. * step;
        for (i, z) in zones.chunks_exact_mut(Z).enumerate() {
            let old = &prev[2 * i..][..2];
            if !old[0].is_finite() {
                continue;
            }
            let (dx, dy) = (z[7] - old[0], z[8] - old[1]);
            let d2 = dx * dx + dy * dy;
            let k = if d2 > cap * cap { cap / d2.sqrt() } else { 1. };
            for axis in 0..2 {
                let delta = (z[7 + axis] - old[axis]) * k;
                z[7 + axis] = old[axis] + delta;
                if step > 0. {
                    z[5 + axis] += (delta / step - z[5 + axis]) * 0.5;
                }
            }
        }
        let planes = PLANES.map(|(ratio, angle)| (ratio, angle.sin_cos()));
        for p in pts.chunks_exact_mut(N) {
            let z = p[0] as usize * Z;
            let (dx, dy) = if p[3] < 0. {
                (p[1], p[2])
            } else if p[1] == 0. {
                (0., 0.)
            } else {
                let (u, v) = kepler(p[1], p[2] + p[3] * t, 0.085);
                let (ratio, (s, c)) = planes[p[0] as usize % planes.len()];
                (c * u - s * ratio * v, s * u + c * ratio * v)
            };
            let (x, y) = (zones[z + 7] + dx, zones[z + 8] + dy);
            let (ex, ey) = (x - p[4], y - p[5]);
            let limit = cap * 3.;
            let d2 = ex * ex + ey * ey;
            if d2 > limit * limit {
                let k = limit / d2.sqrt();
                p[4] += ex * k;
                p[5] += ey * k;
            } else {
                p[4] = x;
                p[5] = y;
            }
        }
    })
}

// Use the same packed model as the orbit solver. A local spatial hash
// shares the available diameter proportionally between close neighbours.
// The returned world radii are used by the native hit target as well.
#[no_mangle]
pub extern "C" fn galaxy_sizes(zoom: f64) {
    floats(|data| {
        let n = data[0] as usize;
        if n == 0 { return; }
        let start = H + Z * data[2] as usize;
        let (model, result) = data.split_at_mut(start + N * n);
        let pos = &model[start..];
        let (raw, sizes) = result.split_at_mut(n);
        let mut largest = 0_f64;
        for (i, row) in pos.chunks_exact(N).enumerate() {
            raw[i] = star_radius(row[6], raw[i], zoom);
            sizes[i] = raw[i];
            largest = largest.max(raw[i]);
        }
        let gutter = 0.9 / zoom.max(0.01);
        let pitch = 2. * largest + gutter;
        crate::bridge::words(|scratch| {
            let (next, bins) = scratch[..n * 5].split_at_mut(n);
            bins.fill(0);
            let bin = |x: i32, y: i32| {
                ((x as usize).wrapping_mul(73856093) ^ (y as usize).wrapping_mul(19349663)) % (4 * n)
            };
            for (i, p) in pos.chunks_exact(N).enumerate() {
                let (x,y) = ((p[4] / pitch).floor() as i32, (p[5] / pitch).floor() as i32);
                for ix in x - 1..=x + 1 {
                    for iy in y - 1..=y + 1 {
                        let mut cursor = bins[bin(ix,iy)];
                        while cursor != 0 {
                            let j = cursor as usize - 1;
                            cursor = next[j];
                            let dx = p[4]-pos[j*N+4];
                            let dy = p[5]-pos[j*N+5];
                            let total = raw[i]+raw[j];
                            let sq = dx*dx+dy*dy;
                            if sq < (total+gutter).powi(2) && sq > 0. {
                                let d = sq.sqrt();
                                let f = (d - gutter.min(d * 0.12)) / total;
                                sizes[i] = sizes[i].min(f * raw[i]);
                                sizes[j] = sizes[j].min(f * raw[j]);
                            }
                        }
                    }
                }
                let k=bin(x,y);
                next[i]=bins[k];
                bins[k]=i as u32+1;
            }
        });
    });
}

/// Match the black core to 40 CSS pixels at fit. Preserve world-relative
/// zoom and leave the orbital clearance independent of sprite dimensions.
#[no_mangle]
pub extern "C" fn core_diameter(scale:f64, fit:f64)->f64 {
    40.0*scale.max(0.001)/fit.max(0.001)
}

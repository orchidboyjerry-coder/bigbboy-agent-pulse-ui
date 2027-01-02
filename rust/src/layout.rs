//! Graph topology and viewport geometry. Names are a transient table of
//! original UTF-16 units: ordering must match JS even for supplementary text.
use crate::{
    bridge::{bytes_mut, floats, text, words},
    motion::{out, range, unit},
};
use std::{
    collections::{HashMap, HashSet},
    f64::consts::{PI, TAU},
};

#[no_mangle]
pub extern "C" fn physics(count: f64, compact: bool) {
    out(&if compact {
        [
            0.4,
            0.96,
            68.,
            9.,
            if count < 50. {
                1.38
            } else if count > 250. {
                1.12
            } else {
                1.24
            },
            0.44,
        ]
    } else if count > 0. && count < 50. {
        [0.24, 0.95, 86., 12.2, 1.46, 0.44]
    } else if count > 250. {
        [0.26, 0.94, 76., 10.2, 1.18, 0.42]
    } else {
        [0.25, 0.95, 82., 11.2, 1.32, 0.44]
    })
}

pub(crate) struct Graph<'a> {
    pub names: Vec<&'a [u16]>,
    pub edges: Vec<Vec<usize>>,
}
pub(crate) fn topology<R>(n: usize, m: usize, visit: impl FnOnce(Graph) -> R) -> R {
    text(|t| {
        words(|w| {
            let mut names = Vec::with_capacity(n);
            let mut start = 0;
            for &end in &w[..n] {
                names.push(&t[start..end as usize]);
                start = end as usize;
            }
            let mut edges = vec![Vec::new(); n];
            let mut seen = HashSet::with_capacity(m);
            for e in w[n..n + 2 * m].chunks_exact(2) {
                let (a, b) = (e[0] as usize, e[1] as usize);
                if a < n && b < n && a != b && seen.insert((a.min(b), a.max(b))) {
                    edges[a].push(b);
                    edges[b].push(a);
                }
            }
            visit(Graph { names, edges })
        })
    })
}

impl Graph<'_> {
    fn tribes(&self) -> Vec<Vec<usize>> {
        let mut visited = vec![false; self.names.len()];
        let mut result = Vec::new();
        let mut folders: HashMap<Option<&[u16]>, usize> = HashMap::new();
        let mut groups = Vec::new();
        for (i, name) in self.names.iter().enumerate() {
            if visited[i] {
                continue;
            }
            visited[i] = true;
            if self.edges[i].is_empty() {
                let folder = name
                    .iter()
                    .position(|&u| u == 47 || u == 92)
                    .map(|j| &name[..j])
                    .filter(|s| !s.iter().copied().eq("__orphans__".encode_utf16()));
                let group = *folders.entry(folder).or_insert_with(|| {
                    groups.push((folder.is_some(), Vec::new()));
                    groups.len() - 1
                });
                groups[group].1.push(i);
                continue;
            }
            let mut ids = vec![i];
            let mut at = 0;
            while at < ids.len() {
                for &j in &self.edges[ids[at]] {
                    if !visited[j] {
                        visited[j] = true;
                        ids.push(j)
                    }
                }
                at += 1;
            }
            result.push(ids);
        }
        let mut rest = Vec::new();
        for (folder, mut ids) in groups {
            if folder && ids.len() > 1 {
                result.push(ids)
            } else {
                rest.append(&mut ids)
            }
        }
        if !rest.is_empty() {
            result.push(rest)
        }
        result.sort_by_key(|a| std::cmp::Reverse(a.len()));
        result
    }

    fn pack(&self, pts: &mut [f64], aspect: f64) {
        let groups = self.tribes();
        let count = groups.len();
        if count == 0 {
            return;
        }
        let mut sum = 0.;
        let mut ds = Vec::new();
        for g in &groups {
            let (mut x, mut y) = (0., 0.);
            for &i in g {
                x += pts[2 * i];
                y += pts[2 * i + 1];
            }
            x /= g.len() as f64;
            y /= g.len() as f64;
            ds.clear();
            for &i in g {
                pts[2 * i] -= x;
                pts[2 * i + 1] -= y;
                ds.push(pts[2 * i].hypot(pts[2 * i + 1]));
            }
            let k = (g.len() as f64 * 0.8) as usize;
            let cap = (ds.select_nth_unstable_by(k, f64::total_cmp).1.max(38.0) * 1.45).max(68.0);
            let mut radius = 40_f64;
            for &i in g {
                let d = pts[2 * i].hypot(pts[2 * i + 1]);
                if d > cap {
                    let s = (cap + (d - cap) * 0.25) / d;
                    pts[2 * i] *= s;
                    pts[2 * i + 1] *= s;
                }
                radius = radius.max(pts[2 * i].hypot(pts[2 * i + 1]));
            }
            sum += (radius + 28.0) * 2.0;
        }
        let root = (count as f64 * aspect).sqrt();
        let cols = ((if aspect >= 1.0 {
            root.ceil()
        } else {
            root.floor()
        }) as usize)
            .clamp(1, count);
        let rows = count.div_ceil(cols);
        let avg = sum / count as f64 * 1.12;
        let (sx, sy) = (avg.max(135.), (avg * 0.92).max(125.));
        for (i, g) in groups.iter().enumerate() {
            let (row, col) = (i / cols, i % cols);
            let x = col as f64 * sx - (cols - 1) as f64 * sx * 0.5
                + if row % 2 == 1 { sx * 0.26 } else { 0. };
            let y = row as f64 * sy - (rows - 1) as f64 * sy * 0.5;
            for &j in g {
                pts[2 * j] += x;
                pts[2 * j + 1] += y;
            }
        }
    }
}

#[no_mangle]
pub extern "C" fn fit(
    n: usize,
    edges: usize,
    total: usize,
    pack: bool,
    w: f64,
    h: f64,
    left: bool,
    reserve: f64,
    ratio: f64,
    r: f64,
) {
    let l = if left { reserve } else { 20.0 };
    let right = (w.max(300.0) - if left { 20.0 } else { reserve }).max(l + 180.0);
    let bottom = (h.max(240.0) - 52.0).max(184.);
    let (width, height) = (right - l, bottom - 24.0);
    floats(|v| {
        if pack {
            topology(n, edges, |graph| graph.pack(v, width / height));
        }
        let (dw, dh, cx, cy, min) = if r > 0.0 {
            (r * 2., r * 2., 0., 0., 0.012 * ratio)
        } else {
            let trim = if total >= 20 {
                (total as f64 * 0.07) as usize
            } else {
                0
            };
            let mut axis = Vec::with_capacity(total);
            let mut bounds = |offset: usize| {
                axis.clear();
                axis.extend((0..total).map(|i| v[2 * i + offset]));
                let lo = *axis.select_nth_unstable_by(trim, f64::total_cmp).1;
                let hi = *axis
                    .select_nth_unstable_by(total - 1 - trim, f64::total_cmp)
                    .1;
                ((hi - lo).max(80.), (hi + lo) * 0.5)
            };
            let (dw, cx) = bounds(0);
            let (dh, cy) = bounds(1);
            (dw, dh, cx, cy, 0.35)
        };
        let zoom = range(
            (width * ratio * 0.92 / dw).min(height * ratio * 0.92 / dh),
            min,
            3.2,
        );
        v[2 * total..2 * total + 3].copy_from_slice(&[
            zoom,
            (l + right) * 0.5 * ratio - cx * zoom,
            (24. + bottom) * 0.5 * ratio - cy * zoom,
        ]);
    })
}

#[no_mangle]
pub extern "C" fn nearest(n: usize, x: f64, y: f64, r: f64) -> i32 {
    floats(|v| {
        let mut pick = -1;
        let mut best = r;
        for (i, p) in v[..2 * n].chunks_exact(2).enumerate() {
            let dx = p[0] - x;
            let dy = p[1] - y;
            if dx.abs() >= best || dy.abs() >= best {
                continue;
            }
            let d = dx.hypot(dy);
            if d < best {
                pick = i as i32;
                best = d;
            }
        }
        pick
    })
}
#[no_mangle]
pub extern "C" fn avoid_labels(n: usize, x: f64, y: f64, w: f64, h: f64, height: f64) -> f64 {
    floats(|v| {
        let hits = |y: f64| {
            v[..n * 4].chunks_exact(4).any(|b| {
                !(x + w / 2. < b[0] - 4.
                    || x - w / 2. > b[2] + 4.
                    || y + h / 2. < b[1] - 3.
                    || y - h / 2. > b[3] + 3.)
            })
        };
        if hits(y) {
            for k in 1..=6 {
                for sign in [-1., 1.] {
                    let cy = y + sign * k as f64 * (h + 6.);
                    if cy - h / 2. >= 6. && cy + h / 2. <= height - 6. && !hits(cy) {
                        return cy;
                    }
                }
            }
        }
        y
    })
}
#[no_mangle]
pub extern "C" fn birth_frame(
    now: f64,
    start: f64,
    expires: f64,
    visible: bool,
    present: bool,
) -> i32 {
    if start == 0. {
        if now > expires {
            return -2;
        }
        if !visible {
            return 0;
        }
    }
    let age = if start == 0. { 0. } else { now - start };
    if age >= 3600. {
        return -1;
    }
    if !present {
        return 0;
    }
    let k = (age / 260.).min(1.).min((3600. - age) / 1000.);
    let bloom = 1. - (1. - (age / 900.).min(1.)).powi(3);
    let flow = (age - 280.).max(0.) % 1350. / 1350.;
    out(&[
        k,
        24. + 34. * bloom,
        6. + (age / 210.).sin() * 2.,
        k * (1. - (age / 2350.).min(1.)),
        4. + age / 38.,
        flow,
        k * flow.powi(2),
    ]);
    1
}

#[no_mangle]
pub extern "C" fn focus_frame(now: f64, until: f64) {
    out(&[
        ((until - now) / 620.).min(1.),
        2. + (now / 250.).sin(),
        now % 1600. / 1600.,
    ]);
}
#[no_mangle]
pub extern "C" fn path_light(x: f64, y: f64, bx: f64, by: f64, t: f64) -> bool {
    let (dx, dy) = (bx - x, by - y);
    if dx.hypot(dy) < 1. {
        return false;
    }
    out(&[x + dx * t, y + dy * t]);
    true
}

#[no_mangle]
pub extern "C" fn station(
    n: usize,
    index: usize,
    x: f64,
    y: f64,
    k: f64,
    prev: f64,
    left: f64,
    top: f64,
    right: f64,
    bottom: f64,
) {
    floats(|v| {
        let zones = &v[..3 * n];
        let z = &zones[index * 3..];
        let (dx, dy) = (x - z[0], y - z[1]);
        let r = z[2] + k;
        let face = if dx.hypot(dy) > z[2] * 0.12 {
            dy.atan2(dx)
        } else if prev.is_finite() {
            prev
        } else {
            (-z[1]).atan2(-z[0])
        };
        let cost = |a: f64| {
            let (x, y) = (z[0] + a.cos() * r, z[1] + a.sin() * r);
            let drift = (a - face).sin().atan2((a - face).cos()).abs();
            let mut penalty = drift * 20.;
            for (i, p) in zones.chunks_exact(3).enumerate() {
                if i == index {
                    continue;
                }
                let over = p[2] + k - (x - p[0]).hypot(y - p[1]);
                if over > 0. {
                    penalty += 1000. + over * 10.;
                }
            }
            let outside = (left - x).max(x - right).max(0.) + (top - y).max(y - bottom).max(0.);
            if outside > 0. {
                penalty += 500. + outside * 5.;
            }
            (penalty, drift, [x, y, a])
        };
        if prev.is_finite() {
            let (penalty, drift, pt) = cost(prev);
            if penalty < 500. && drift < 1.2 {
                v[..3].copy_from_slice(&pt);
                return;
            }
        }
        let mut best = cost(face);
        for i in 1..24 {
            if best.0 < 500. {
                break;
            }
            let shift = if i % 2 == 1 { (i + 1) / 2 } else { -i / 2 };
            let cand = cost(face + shift as f64 * (PI / 12.));
            if cand.0 < best.0 {
                best = cand
            }
        }
        v[..3].copy_from_slice(&best.2);
    })
}

#[no_mangle]
pub extern "C" fn escape_zones(n: usize, x: f64, y: f64, k: f64) {
    floats(|v| {
        let zones = &v[..3 * n];
        let free = |x: f64, y: f64| {
            zones.chunks_exact(3).all(|z| {
                let limit = z[2] + k - 0.01;
                (x - z[0]).abs() >= limit
                    || (y - z[1]).abs() >= limit
                    || (x - z[0]).hypot(y - z[1]) >= limit
            })
        };
        let mut best = (x, y, f64::INFINITY);
        if !free(x, y) {
            let consider = |best: &mut (f64, f64, f64), px: f64, py: f64| {
                let d = (px - x).hypot(py - y);
                if d < best.2 && free(px, py) {
                    *best = (px, py, d);
                }
            };
            for z in zones.chunks_exact(3) {
                let r = z[2] + k + 0.05;
                if (z[0] - x).hypot(z[1] - y) > r + best.2 {
                    continue;
                }
                let a = (y - z[1]).atan2(x - z[0]);
                for i in 0..=24 {
                    let da = i as f64 * (PI / 24.);
                    consider(
                        &mut best,
                        z[0] + (a + da).cos() * r,
                        z[1] + (a + da).sin() * r,
                    );
                    if i > 0 {
                        consider(
                            &mut best,
                            z[0] + (a - da).cos() * r,
                            z[1] + (a - da).sin() * r,
                        )
                    }
                    if 2. * r * (da / 2.).sin() > best.2 + r {
                        break;
                    }
                }
            }
            // Only circles that can improve the current nearest point need
            // to be paired. Keep original order for equidistant solutions.
            let possible: Vec<_> = zones
                .chunks_exact(3)
                .filter(|z| (z[0] - x).hypot(z[1] - y) <= best.2 + z[2] + k + 0.1)
                .collect();
            for (i, a) in possible.iter().enumerate() {
                let ra = a[2] + k + 0.1;
                for b in &possible[i + 1..] {
                    let rb = b[2] + k + 0.1;
                    let d = (b[0] - a[0]).hypot(b[1] - a[1]);
                    if d >= ra + rb || d <= (ra - rb).abs() || d < 1e-6 {
                        continue;
                    }
                    let l = (ra * ra - rb * rb + d * d) / (2. * d);
                    let h = (ra * ra - l * l).max(0.).sqrt();
                    let (ux, uy) = ((b[0] - a[0]) / d, (b[1] - a[1]) / d);
                    let (mx, my) = (a[0] + ux * l, a[1] + uy * l);
                    consider(&mut best, mx - uy * h, my + ux * h);
                    consider(&mut best, mx + uy * h, my - ux * h);
                }
            }
        }
        v[0] = best.0;
        v[1] = best.1;
    })
}

#[no_mangle]
pub extern "C" fn pan(x: f64, y: f64, zoom: f64, w: f64, h: f64, reserve: f64, ratio: f64) {
    out(&[
        (w + reserve) * 0.5 * ratio - x * zoom,
        h * 0.48 * ratio - y * zoom,
    ]);
}

/// The renderer supplies the current PIXI world transform. The last column
/// chooses between matrix, already projected, and manual fallback coordinates.
#[no_mangle]
pub extern "C" fn project(
    n: usize,
    ox: f64,
    oy: f64,
    k: f64,
    inv: f64,
    zoom: f64,
    px: f64,
    py: f64,
    a: f64,
    b: f64,
    c: f64,
    d: f64,
    tx: f64,
    ty: f64,
) {
    floats(|v| {
        for p in v[..3 * n].chunks_exact_mut(3) {
            let (x, y) = (p[0], p[1]);
            let (u, w) = if p[2] == 0.0 {
                ((a * x + c * y + tx) * k, (b * x + d * y + ty) * k)
            } else if p[2] == 1.0 {
                (x * k, y * k)
            } else {
                ((x * zoom + px) * inv, (y * zoom + py) * inv)
            };
            p[0] = ox + u;
            p[1] = oy + w;
        }
    })
}

pub(crate) fn repel(x: f64, y: f64, seed: f64, rx: f64, ry: f64) -> (f64, f64) {
    if !(rx > 0. && ry > 0. && x.is_finite() && y.is_finite()) {
        return (0., 0.);
    }
    let (u, v) = (x / rx, y / ry);
    let d = u.hypot(v);
    if d >= 2.4 {
        return (0., 0.);
    }
    let (u, v, d) = if d < 1e-6 {
        let a = seed * TAU;
        (a.cos(), a.sin(), 1e-6)
    } else {
        (u / d, v / d, d)
    };
    let t = 1. - d / 2.4;
    (u * (d + t * t) * rx - x, v * (d + t * t) * ry - y)
}
#[no_mangle]
pub extern "C" fn field(x: f64, y: f64, seed: f64, rx: f64, ry: f64) {
    let (dx, dy) = repel(x, y, seed, rx, ry);
    out(&[dx, dy]);
}
#[no_mangle]
pub extern "C" fn hit(x: f64, y: f64, r: f64) -> bool {
    r > 0. && r.is_finite() && x.hypot(y) <= r
}

#[no_mangle]
pub extern "C" fn halo(size: usize, r: f64, red: f64, green: f64, blue: f64) {
    let radius = size as f64 * r;
    let (low, hi) = (radius * 1.2, radius * 1.7);
    let c = size as f64 / 2.;
    bytes_mut(|v| {
        for (i, p) in v[..size * size * 4].chunks_exact_mut(4).enumerate() {
            if p[3] == 0 {
                continue;
            }
            let d = ((i % size) as f64 + 0.5 - c).hypot((i / size) as f64 + 0.5 - c);
            if d <= low {
                continue;
            }
            let k = unit((d - low) / (hi - low));
            let lum = (p[0] as f64 * 0.3 + p[1] as f64 * 0.59 + p[2] as f64 * 0.11) / 255.;
            let gain = 0.75 + lum * 0.6;
            for (channel, to) in p.iter_mut().zip([red, green, blue]) {
                let from = *channel as f64;
                *channel = (from + ((to * gain).min(255.) - from) * k).round_ties_even() as u8;
            }
        }
    })
}

/// One 760 ms event. Keep the same thin path for both exposures, with
/// an actual dip in between. Reduced motion has no second peak.
#[no_mangle]
pub extern "C" fn constellation_flash(ms: f64, reduced: bool) -> bool {
    if !(0.0..760.0).contains(&ms) { return false; }
    let smooth = |x: f64| { let u = unit(x); u*u*(3. - 2.*u) };
    if reduced {
        out(&[0.16 * (1. - smooth((ms - 390.) / 370.)), 0.]);
    } else {
        let white = 1. - 0.28 * smooth(ms / 105.);
        let main = white * (1. - smooth((ms - 212.) / 115.));
        let echo = 0.60 * smooth((ms - 351.) / 52.) * (1. - smooth((ms - 453.) / 307.));
        let light = main + echo;
        out(&[light, 0.09 * light]);
    }
    true
}

/// Screen-space streamlets approaching the event horizon. Fixed small
/// batch, independent of note count. No particles or per-frame history.
#[no_mangle]
pub extern "C" fn horizon_light(t: f64, radius: f64) -> usize {
    if !t.is_finite() || !radius.is_finite() || radius < 5. { return 0; }
    let count = if radius < 20. { 8 } else { 14 };
    floats(|buf| {
        for (i, row) in buf[..count*7].chunks_exact_mut(7).enumerate() {
            let seed = i as f64;
            let lap = 6.5 + (seed * 0.754_877_666).fract() * 4.2;
            let u = (t / lap + 0.618_033_989 * seed).rem_euclid(1.);
            let phase = 2.399_963_23 * seed + 0.052 * t;
            let intensity = (PI * u).sin();
            row[6] = intensity * (0.12 + 0.10 * u);
            // A quadratic follows the local tangent. Its leading point
            // accelerates toward the rim and fades before crossing it.
            for k in 0..3 {
                let f = (u - (2-k) as f64 * (0.008 + u * 0.010)).max(0.);
                let r = radius * (1.028 + (1. - f).powf(1.35) * (1.45 + (seed * 0.37).fract()));
                let (s, c) = (phase + 2.95*f + 2.15*f*f).sin_cos();
                row[k*2] = r*c;
                row[k*2+1] = r*s;
            }
        }
    });
    count
}

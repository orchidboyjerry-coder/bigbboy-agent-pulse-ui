//! Cubic routing and travelling light. Each row carries one whole beam,
//! including all 33 path points and three beads with three tail samples each.
use crate::{
    bridge::floats,
    motion::{out, range, unit},
};
// 104..106 hold the signed bend and the time since this beam's last frame.
const ROW: usize = 106;

#[no_mangle]
pub extern "C" fn ease_out(raw: f64) -> f64 {
    1. - (1. - unit(raw)).powi(3)
}

// Missing paths are not new reads/writes. An explicit empty target list,
// unrecognised event, new task or expired session breaks continuity.
#[no_mangle]
pub extern "C" fn beam_keep_context(
    same_task: bool,
    remaining: f64,
    progress: bool,
    targeted: bool,
    unknown_action: bool,
) -> bool {
    same_task && remaining > 0. && progress && !targeted && !unknown_action
}

// Resolve each endpoint separately. An input is still read when a different
// output is written. Role 2 keeps task context visible without traffic.
#[no_mangle]
pub extern "C" fn beam_role(
    write: bool,
    read: bool,
    context: bool,
    default_write: bool,
) -> u32 {
    if write {
        1
    } else if read {
        0
    } else if context {
        2
    } else {
        default_write as u32
    }
}

#[no_mangle]
pub extern "C" fn anchor(ax: f64, ay: f64, x: f64, y: f64, previous: bool, now: f64, dt: f64) {
    let ease = if previous && (0.0..200.0).contains(&dt) {
        1. - (-dt / 46.).exp()
    } else {
        1.
    };
    let sx = ax + (x - ax) * ease;
    let sy = ay + (y - ay) * ease;
    out(&[
        sx,
        sy,
        0.58 + 0.42 * (now * 0.0055).sin(),
        0.86 + 0.14 * (now * 0.0038).sin(),
    ]);
}

#[no_mangle]
pub extern "C" fn offscreen(w: f64, h: f64, x: f64, y: f64) {
    let (cx, cy) = (w * 0.5, h * 0.5);
    let a = (y - cy).atan2(x - cx);
    out(&[
        a,
        range(cx + a.cos() * (w * 0.44), 24., w - 24.),
        range(cy + a.sin() * (h * 0.44), 24., h - 24.),
    ]);
}

#[inline]
fn point(p: &[f64], t: f64) -> [f64; 2] {
    let u = 1. - t;
    let t2 = t * t;
    let u2 = u * u;
    let at = |i: usize| {
        u2 * u * p[i] + 3. * u2 * t * p[i + 2] + 3. * u * t2 * p[i + 4] + t2 * t * p[i + 6]
    };
    [at(0), at(1)]
}

fn lanes(rows: &mut [f64], n: usize) {
    for (i, b) in rows.chunks_exact_mut(ROW).enumerate() {
        let (dx, dy) = (b[6] - b[0], b[7] - b[1]);
        let len = dx.hypot(dy).max(1.);
        // A nearly vertical chord can change dx sign every frame. Ease
        // through zero instead of reversing the entire fan at that point.
        let sign = -dx / dx.abs().max(0.14 * len);
        let (nx, ny) = (-dy / len * sign, dx / len * sign);
        let max = (len * 0.24).min(96.);
        let offset = ((i as f64 - (n - 1) as f64 * 0.5) * 24.).clamp(-max, max);
        b[2] = b[0] + dx * 0.34 + nx * offset * 0.85;
        b[3] = b[1] + dy * 0.14 + ny * offset * 0.85;
        b[4] = b[0] + dx * 0.68 + nx * offset * 0.55;
        b[5] = b[1] + dy * 0.84 + ny * offset * 0.55;
    }
    for _ in 0..2 {
        for i in 0..n {
            let (front, rest) = rows.split_at_mut((i + 1) * ROW);
            let a = &mut front[i * ROW..];
            for b in rest.chunks_exact_mut(ROW) {
                for t in [0.35, 0.5, 0.65] {
                    let p = point(a, t);
                    let q = point(b, t);
                    let (dx, dy) = (q[0] - p[0], q[1] - p[1]);
                    if dx.abs() >= 20. || dy.abs() >= 20. {
                        continue;
                    }
                    let d = dx.hypot(dy);
                    if d >= 20. {
                        continue;
                    }
                    let dir = if d < 0.5 { [0., 1.] } else { [dx / d, dy / d] };
                    for (j, axis) in dir.into_iter().enumerate() {
                        let push = axis * ((20. - d) * 0.42);
                        a[2 + j] -= push * (1. - t);
                        b[2 + j] += push * (1. - t);
                        a[4 + j] -= push * t;
                        b[4 + j] += push * t;
                    }
                }
            }
        }
    }
}

#[inline]
fn segment_dist2(p: [f64; 2], a: [f64; 2], b: [f64; 2]) -> f64 {
    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
    let t = unit(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy).max(0.001));
    (a[0] + dx * t - p[0]).powi(2) + (a[1] + dy * t - p[1]).powi(2)
}

// Eye and its vessels own the foreground. Prefer a short arc, then a
// transverse crossing over following a vessel for its whole length. Shared
// node endpoints are fixed: only the two inner control points may move.
fn give_way(b: &mut [f64], now: f64, eye: [f64; 2], radius: f64, spokes: &[f64]) {
    let (dx, dy) = (b[6] - b[0], b[7] - b[1]);
    let length = dx.hypot(dy).max(1.);
    let (nx, ny) = (-dy / length, dx / length);
    let max = (length * 0.30).min(150.);
    let prev = b[104];
    let ripple = (now * 0.0013 + b[10] * 1.9 + b[0] * 0.012).sin() * max.min(8.);
    let bend = |curve: &mut [f64], offset: f64, ripple: f64| {
        curve[2] += nx * (offset + ripple);
        curve[3] += ny * (offset + ripple);
        curve[4] += nx * (offset - ripple * 0.7);
        curve[5] += ny * (offset - ripple * 0.7);
    };
    let mut best = 0.;
    if radius > 0. {
        let clear2 = (radius * 1.18 + 11.).powi(2);
        let mut score = f64::INFINITY;
        let span = (radius * 2.2 + 14.).min(max);
        for offset in [0., span * 0.5, -span * 0.5, span, -span, max, -max] {
            let mut q = [0.; 8];
            q.copy_from_slice(&b[..8]);
            // Never let the decorative ripple pick a new side of the eye.
            bend(&mut q, offset, 0.);
            let mut cost = offset.abs() * 0.011;
            if prev.is_finite() {
                cost += (offset - prev).abs() * 0.009;
                if prev.abs() > 4. && offset * prev < 0. {
                    cost += 2.5;
                }
            }
            let mut last = [b[0], b[1]];
            for i in 1..=16 {
                let p = point(&q, i as f64 / 16.);
                cost += (1. - segment_dist2(eye, last, p) / clear2).max(0.) * 80.;
                if i != 16 {
                    for tip in spokes.chunks_exact(2) {
                        let d2 = segment_dist2(p, eye, [tip[0], tip[1]]);
                        cost += (1. - d2 / 225.).max(0.) * 1.8;
                    }
                }
                if cost >= score {
                    break;
                }
                last = p;
            }
            if cost < score {
                score = cost;
                best = offset;
            }
            if score == 0. {
                break;
            }
        }
    }
    // Dead reckoning across graph zoom/pan: never flip sides in one frame.
    if prev.is_finite() {
        let dt = b[105].clamp(0., 64.);
        best = prev + (best - prev) * (1. - (-dt / 94.).exp());
    }
    b[104] = best;
    bend(b, best, ripple);
}

// Input slots 14..22 temporarily contain the previous cubic when slot 12
// is set. Ease only the residual curvature, never the moving endpoints.
// This also absorbs global lane changes when another Bot enters or leaves.
fn settle_curve(b: &mut [f64]) {
    let dt = b[105];
    if b[12] != 1. || !(0.0..200.0).contains(&dt) {
        return;
    }
    let ease = 1. - (-dt / 42.).exp();
    for (i, weight) in [0.34, 0.14, 0.68, 0.84].into_iter().enumerate() {
        let axis = i % 2;
        let da = b[axis] - b[14 + axis];
        let db = b[6 + axis] - b[20 + axis];
        let predicted = b[16 + i] + da * (1. - weight) + db * weight;
        let correction = ((b[2 + i] - predicted) * ease).clamp(-dt * 0.34, dt * 0.34);
        b[2 + i] = predicted + correction;
    }
}

// Radius is supplied in the output-only bead-count slot before sampling.
// Keep the original controls for smoothing. Trim the curve and all its
// photons at the same boundary, even in reverse (read) mode.
fn contact_parameter(b: &[f64], radius: f64) -> f64 {
    if radius <= 0. { return 1.; }
    let outside = |p: [f64; 2]| (p[0] - b[6]).powi(2) + (p[1] - b[7]).powi(2) >= radius * radius;
    if !outside([b[0], b[1]]) { return 0.; }
    let (mut lo, mut hi) = (0., 1.);
    for _ in 0..13 {
        let mid = (lo + hi) * 0.5;
        if outside(point(b, mid)) { lo = mid; } else { hi = mid; }
    }
    lo
}

#[no_mangle]
pub extern "C" fn beam_paths(n: usize, now: f64, x: f64, y: f64, radius: f64, links: usize) {
    floats(|v| {
        let (rows, tail) = v.split_at_mut(n * ROW);
        let spokes = &tail[..links * 2];
        lanes(rows, n);
        for b in rows.chunks_exact_mut(ROW) {
            give_way(b, now, [x, y], radius, spokes);
            settle_curve(b);
            let end = contact_parameter(b, -b[13]);
            let progress = unit(b[8]);
            let reverse = b[9] != 0.;
            let steps = ((32. * progress).round() as usize).max(16);
            b[12] = steps as f64;
            let travel = |t: f64| {
                if reverse {
                    end * (1. - t * progress)
                } else {
                    end * t * progress
                }
            };
            for i in 0..=steps {
                let p = point(b, travel(i as f64 / steps as f64));
                b[14 + 2 * i..16 + 2 * i].copy_from_slice(&p);
            }
            let (speed, offsets): (f64, &[f64]) = match b[11] as usize {
                1 => (0.0011, &[0., -0.28, -0.56]),
                2 => (0.0009, &[0., -0.45]),
                3 => (0.0022, &[0., -0.33, -0.66]),
                _ => (0.0019, &[0., -0.5]),
            };
            b[13] = offsets.len() as f64;
            for (i, &off) in offsets.iter().enumerate() {
                let u = (now * speed + b[10] * 0.31 + off) % 1.;
                let head = travel(if u < 0. { u + 1. } else { u });
                for j in 0..4 {
                    let t = (head + if reverse { 0.016 } else { -0.016 } * j as f64).clamp(0., end);
                    let p = point(b, t);
                    let k = 80 + i * 8 + j * 2;
                    b[k..k + 2].copy_from_slice(&p);
                }
            }
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn retains_only_unambiguous_context_and_never_infers_writes_from_it() {
        assert!(beam_keep_context(true, 5., true, false, false));
        assert!(!beam_keep_context(false, 5., true, false, false));
        assert!(!beam_keep_context(true, 0., true, false, false));
        assert!(!beam_keep_context(true, 5., true, true, false));
        assert!(!beam_keep_context(true, 5., true, false, true));
        assert_eq!(beam_role(false, false, true, true), 2);
        assert_eq!(beam_role(false, true, true, true), 0);
        assert_eq!(beam_role(true, true, false, false), 1);
    }

    #[test]
    fn smoothing_rejects_lane_jumps_but_not_camera_translation() {
        let mut b = [0.; ROW];
        b[12] = 1.;
        b[105] = 16.;
        b[14..22].copy_from_slice(&[10., 20., 43., 32., 78., 99., 110., 120.]);
        b[..8].copy_from_slice(&[510., 120., 543., 212., 578., 119., 610., 220.]);
        settle_curve(&mut b);
        assert_eq!(b[2], 543.);
        assert_eq!(b[4], 578.);
        assert!((132. ..138.).contains(&b[3]));
        assert!((193. ..199.).contains(&b[5]));
    }

    #[test]
    fn orbit_contacts_stop_at_the_limb_in_both_directions() {
        crate::bridge::numbers(2 * ROW);
        floats(|v| {
            for (i,b) in v.chunks_exact_mut(ROW).take(2).enumerate() {
                b.fill(0.);
                b[6..10].copy_from_slice(&[460., 172., 1., i as f64]);
                b[13] = -52.;
            }
        });
        beam_paths(2, 0., 0., 0., 0., 0);
        floats(|v| {
            for (i,b) in v.chunks_exact(ROW).take(2).enumerate() {
                let distance = |p: &[f64]| (p[0] - 460.).hypot(p[1] - 172.);
                assert!((52. ..52.12).contains(&distance(&b[if i == 0 { 78 } else { 14 }..])));
                assert!(b[14..96].chunks_exact(2).all(|p| distance(p) >= 52.));
            }
        });
    }

    #[test]
    fn preserves_endpoints_and_beads() {
        crate::bridge::numbers(2 * ROW);
        floats(|v| {
            for (i, b) in v.chunks_exact_mut(ROW).take(2).enumerate() {
                b[0] = 10.;
                b[1] = 20.;
                b[6] = 101.;
                b[7] = 202.;
                b[8] = 1.;
                b[9] = i as f64;
                b[11] = 3.;
            }
        });
        beam_paths(2, 100., 0., 0., 0., 0);
        floats(|v| {
            let (a, b) = v.split_at(ROW);
            assert_eq!(&a[14..16], &b[78..80]);
            assert_eq!(&a[78..80], &b[14..16]);
            assert_eq!(a[13], 3.);
        })
    }
}

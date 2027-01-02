//! Closed-form dynamics used by the graph and by both rendering themes.
use crate::bridge::floats;
use std::f64::consts::{PI, TAU};
pub(crate) const EYE: f64 = 25.0 * 1.35;

#[inline]
pub(crate) fn unit(n: f64) -> f64 {
    n.clamp(0.0, 1.0)
}
#[inline]
pub(crate) fn range(n: f64, lo: f64, hi: f64) -> f64 {
    n.min(hi).max(lo)
}
#[inline]
pub(crate) fn out(row: &[f64]) {
    floats(|v| v[..row.len()].copy_from_slice(row));
}

#[no_mangle]
pub extern "C" fn frame_dt(dt: f64) -> f64 {
    if dt.is_finite() && dt > 0.0 {
        dt.clamp(0.001, 0.05)
    } else {
        0.016
    }
}
#[no_mangle]
pub extern "C" fn pull(x: f64) -> f64 {
    const T: f64 = 0.42;
    const RATIO: f64 = 3.2 * T / (1.85 * (1.0 - T));
    const A: f64 = RATIO / (1.0 + RATIO);
    let t = unit(x);
    if t < T {
        A * (t / T).powf(1.85)
    } else {
        A + (1.0 - A) * (1.0 - (1.0 - (t - T) / (1.0 - T)).powf(3.2))
    }
}
#[no_mangle]
pub extern "C" fn ease(t: f64) -> f64 {
    let t = unit(t);
    if t < 0.5 {
        4.0 * t * t * t
    } else {
        1.0 - (-2.0 * t + 2.0).powi(3) / 2.0
    }
}

#[no_mangle]
pub extern "C" fn centroid(count: usize, total: usize, scale: f64, w: f64, h: f64) {
    let s = if scale == 0.0 || scale.is_nan() {
        1.0
    } else {
        scale.clamp(0.08, 8.0)
    };
    let radius = EYE * (2.15 * s).clamp(0.18, 14.0);
    let pad_top = (h * 0.25).min(radius + 14.0).max(48.0);
    let pad_left = (w * 0.25).min(radius + 14.0).max(48.0);
    let pad_right = (w * 0.25).min(radius + 24.0).max(64.0);
    let clamp_x = |x: f64| range(x, pad_left, w - pad_right);
    let clamp_y = |y: f64| range(y, pad_top, h - pad_top);
    let clearance = radius + if count == 1 { 46.0 * s } else { 36.0 * s };
    floats(|v| {
        let (targets, other) = v[..total * 2].split_at(count * 2);
        let mut x = 0.0;
        let mut y = 0.0;
        for p in targets.chunks_exact(2) {
            x += p[0];
            y += p[1]
        }
        if count == 0 {
            x = w * 0.5;
            y = h * 0.5
        } else {
            x /= count as f64;
            y /= count as f64
        }
        let avg_y = y;
        if count == 1 {
            y += if y - clearance >= pad_top {
                -clearance
            } else {
                clearance
            }
        }
        let avoid = radius + 24.0 * s;
        let (mut rx, mut ry) = (0_f64, 0_f64);
        for p in other.chunks_exact(2) {
            let (dx, dy) = (x - p[0], y - p[1]);
            if dx.abs() >= avoid || dy.abs() >= avoid {
                continue;
            }
            let dist = dx.hypot(dy);
            if dist > 0.5 && dist < avoid {
                let push = (avoid - dist) / avoid * (24.0 * s);
                rx += dx / dist * push;
                ry += dy / dist * push;
            }
        }
        let max = if count >= 2 { 6.0 * s } else { 36.0 * s };
        let d = rx.hypot(ry);
        if d > max {
            rx = rx / d * max;
            ry = ry / d * max
        }
        let mut cx = clamp_x(x + rx);
        let mut cy = clamp_y(y + ry);
        for _ in 0..6 {
            let mut overlap = false;
            let (mut px, mut py) = (0.0, 0.0);
            for p in targets.chunks_exact(2) {
                let (dx, dy) = (cx - p[0], cy - p[1]);
                let d = dx.hypot(dy);
                if d >= clearance - 0.5 {
                    continue;
                }
                overlap = true;
                let need = clearance - d;
                if d > 0.5 {
                    px += dx / d * need;
                    py += dy / d * need
                } else {
                    py += if cy > h * 0.45 { -need } else { need }
                }
            }
            if !overlap {
                break;
            }
            if px.hypot(py) < 0.1 {
                let dir = if avg_y - clearance >= pad_top {
                    -1.0
                } else {
                    1.0
                };
                cx = clamp_x(x);
                cy = clamp_y(avg_y + dir * (clearance + 16.0 * s));
            } else {
                cx = clamp_x(cx + px);
                cy = clamp_y(cy + py)
            }
        }
        v[..5].copy_from_slice(&[cx, cy, x, y, rx.hypot(ry)]);
    });
}
#[no_mangle]
pub extern "C" fn gaze(x: f64, y: f64, r: f64, max: f64, full: f64) {
    let d = x.hypot(y);
    if d < 1e-6 || r <= 0.0 {
        out(&[0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0]);
        return;
    }
    let n = unit(d / full.max(1e-6));
    let a = y.atan2(x);
    let m = n * (r * max).max(0.0);
    let (dx, dy) = (a.cos() * m, a.sin() * m);
    out(&[dx, dy, a, n, 1.0 - (1.0 - 0.64) * n, dx * 0.55, dy * 0.55])
}

#[no_mangle]
pub extern "C" fn idle_gaze(
    x: f64,
    y: f64,
    to_x: f64,
    to_y: f64,
    elapsed: f64,
    length: f64,
) -> bool {
    let t = unit(elapsed / length.max(0.05));
    let u = ease(t);
    let mut a = x + (to_x - x) * u;
    let mut b = y + (to_y - y) * u;
    let m = a.hypot(b);
    if m > 1.0 {
        a /= m;
        b /= m
    }
    out(&[a, b, u]);
    t >= 1.0
}

/// Follow the body in graph space. Compensate its real movement, then ease
/// away the initial framing error. Do not chase the pupil or integrate pan
/// velocity across target switches. Mutable positions are all in CSS pixels.
fn lock_delta(ex: f64, ey: f64, travel_x: f64, travel_y: f64, delta: f64) -> [f64; 2] {
    if ![ex, ey, travel_x, travel_y, delta].iter().all(|v| v.is_finite()) || delta <= 0. {
        return [0., 0.];
    }
    let dt = delta.min(0.05);
    let motion = (300. * dt / travel_x.hypot(travel_y).max(0.001)).min(1.);
    let decay = (-12. * dt).exp();
    let x = ex - (ex + travel_x * motion) * decay;
    let y = ey - (ey + travel_y * motion) * decay;
    let cap = (660. * dt / x.hypot(y).max(0.001)).min(1.);
    [x * cap, y * cap]
}

#[no_mangle]
pub extern "C" fn eye_lock(ex: f64, ey: f64, tx: f64, ty: f64, dt: f64) {
    out(&lock_delta(ex, ey, tx, ty, dt));
}

#[test]
fn locked_camera_centres_without_slipping_or_rebounding() {
    for dt in [1. / 30., 1. / 60., 1. / 144.] {
        let (mut x, mut y) = (518., -214.);
        for i in 0..(3. / dt) as usize {
            let vx = if i % 19 < 10 { 205. } else { -205. };
            x -= vx * dt;
            y += 43. * dt;
            let [dx,dy] = lock_delta(x,y,vx * dt, -43. * dt, dt);
            assert!(dx.hypot(dy) <= 660. * dt + 1e-6);
            x -= dx;
            y -= dy;
            if i as f64 * dt > 2. { assert!(x.hypot(y) < 0.01); }
        }
    }
    assert_eq!(lock_delta(999., 999., 0., 0., 0.), [0.,0.]);
    assert_eq!(lock_delta(f64::NAN, 999., 0., 0., 0.016), [0.,0.]);
}

#[no_mangle]
pub extern "C" fn camera(
    ex: f64,
    ey: f64,
    vx: f64,
    vy: f64,
    delta: f64,
    dead: f64,
    k: f64,
    damp: f64,
    max: f64,
) -> bool {
    let dt = if delta.is_finite() {
        delta.clamp(0.001, 0.05)
    } else {
        0.016
    };
    let d = ex.hypot(ey);
    let (px, py) = if d > dead {
        let r = d - dead;
        let soft = if r < 28.0 { r * r / 28.0 } else { r };
        (ex / d * soft, ey / d * soft)
    } else {
        (0.0, 0.0)
    };
    let mut vx = vx + (px * k - vx * damp) * dt;
    let mut vy = vy + (py * k - vy * damp) * dt;
    let speed = vx.hypot(vy);
    if speed > max {
        vx *= max / speed;
        vy *= max / speed
    }
    let mut x = vx * dt;
    let mut y = vy * dt;
    let step = x.hypot(y);
    if d > 0.001 && step > d {
        x *= d / step;
        y *= d / step
    }
    let moving = x.hypot(y) > 0.08 || vx.hypot(vy) > 0.6 || d > dead + 1.0;
    if moving {
        out(&[x, y, vx, vy])
    } else {
        out(&[0.0; 4])
    }
    moving
}

#[no_mangle]
pub extern "C" fn body(
    x: f64,
    y: f64,
    vx: f64,
    vy: f64,
    wait: f64,
    arc: f64,
    ox: f64,
    oy: f64,
    tx: f64,
    ty: f64,
    delta: f64,
    scale: f64,
    thrust: f64,
    omega: f64,
    zeta: f64,
    limit: f64,
    gain: f64,
) {
    let dt = frame_dt(delta);
    let s = if scale == 0.0 || scale.is_nan() {
        1.0
    } else {
        scale.max(0.05)
    };
    let (ex, ey) = (tx - x, ty - y);
    let d = ex.hypot(ey);
    let trip = (tx - ox).hypot(ty - oy);
    let mut ax = omega * omega * ex * thrust - 2.0 * zeta * omega * vx;
    let mut ay = omega * omega * ey * thrust - 2.0 * zeta * omega * vy;
    if trip > 24.0 * s && d > 0.001 {
        let envelope = (unit(1.0 - d / trip) * PI).sin();
        let lateral = arc * gain * envelope * (vx.hypot(vy) * 2.2 + omega * omega * trip * 0.035);
        ax += -(ty - oy) / trip * lateral;
        ay += (tx - ox) / trip * lateral;
    }
    // Smooth the initial impulse and hard changes of bearing, without
    // damping the established orbit or the subpixel drift at rest.
    let accel_limit = limit * s * 5.2;
    let accel = ax.hypot(ay);
    if accel > accel_limit && accel > 0. {
        ax *= accel_limit / accel;
        ay *= accel_limit / accel;
    }
    let mut a = vx + ax * dt;
    let mut b = vy + ay * dt;
    let speed = a.hypot(b);
    if speed > limit * s {
        a *= limit * s / speed;
        b *= limit * s / speed
    }
    out(&[
        x + a * dt,
        y + b * dt,
        a,
        b,
        if wait > 0.0 {
            (wait - dt).max(0.0)
        } else {
            wait
        },
    ]);
}

#[no_mangle]
pub extern "C" fn drift(seconds: f64, seed: f64) {
    let t = if seconds.is_finite() { seconds } else { 0.0 };
    out(&[
        (t * 0.73 + seed).sin()
            + 0.5 * (t * 1.31 + seed * 1.7).sin()
            + 0.25 * (t * 0.41 + seed * 0.3).cos(),
        (t * 0.67 + 1.3 + seed * 0.8).sin()
            + 0.5 * (t * 1.19 + 0.4 + seed).sin()
            + 0.25 * (t * 0.43 + 2.1 + seed * 0.5).cos(),
    ]);
}

#[no_mangle]
pub extern "C" fn fixation(t: f64, seed: f64) {
    out(&[
        0.010 * (t * 2.3 + seed).sin()
            + 0.005 * (t * 11.7 + seed * 2.1).sin()
            + 0.003 * (t * 37.1).sin(),
        0.010 * (t * 1.9 + seed * 1.3).cos()
            + 0.005 * (t * 13.1 + seed).sin()
            + 0.003 * (t * 41.3).cos(),
    ]);
}

#[no_mangle]
pub extern "C" fn saccade(raw: f64) -> f64 {
    // Minimum-jerk rotation: arrive with both velocity and acceleration at rest.
    let t = unit(raw);
    t * t * t * (10. + t * (6. * t - 15.))
}

/// A single acquisition pass and a short fixation, independent of the task
/// timeline. Progress and output coordinates are normalized, in CSS axes.
#[no_mangle]
pub extern "C" fn host_gaze(
    sweep: bool,
    progress: f64,
    x: f64,
    y: f64,
    dx: f64,
    dy: f64,
    reduced: bool,
) {
    let t = unit(progress);
    let (gx, gy, pupil) = if sweep {
        let angle = y.atan2(x) + if reduced { 0. } else { TAU * saccade(t) };
        let radius = x.hypot(y).clamp(0.55, 0.78);
        (angle.cos() * radius, angle.sin() * radius, 1.)
    } else {
        let k = saccade(t / 0.30);
        let length = dx.hypot(dy).max(1.);
        let radius = if reduced { 0.5 } else { 0.81 };
        let close = saccade((t - 0.14) / 0.24);
        let open = saccade((t - 0.50) / 0.47);
        (
            x + (radius * dx / length - x) * k,
            y + (radius * dy / length - y) * k,
            1. - 0.50 * close * (1. - open),
        )
    };
    out(&[gx, gy, pupil, saccade(t / 0.12) * saccade((1. - t) / 0.20)]);
}

/// A brief, asymmetric reflex. The caller schedules each next blink on
/// simulated time, so resuming a background view cannot replay missed blinks.
#[no_mangle]
pub extern "C" fn eye_lid(age: f64) -> f64 {
    if !(0.0..0.238).contains(&age) {
        return 0.;
    }
    if age < 0.086 {
        saccade(age / 0.086)
    } else {
        1. - saccade((age - 0.086) / 0.152)
    }
}

#[no_mangle]
pub extern "C" fn anticipation(trip: f64, scale: f64) -> f64 {
    0.09 + 0.06 * unit(trip / (420.0 * scale.max(0.05)))
}
/// Visible endpoints have wall-time deadlines. Account for 8–20 Hz
/// rendering without relaxing the physics clamp or replaying a hidden tab.
#[no_mangle]
pub extern "C" fn glance_dt(elapsed: f64) -> f64 {
    if (0.0..=0.125).contains(&elapsed) {
        elapsed
    } else {
        frame_dt(elapsed)
    }
}

#[no_mangle]
pub extern "C" fn saccade_time(amplitude: f64) -> f64 {
    // A short glance takes less time than crossing the entire visual field.
    0.265 + 0.18 * unit(amplitude / 1.8)
}

/// Anticipation, a primary shift, then a smaller landing correction. The
/// direction of the shallow bend is stable throughout this particular glance.
#[no_mangle]
pub extern "C" fn eye_glance(t: f64, onset: f64, x: f64, y: f64, tx: f64, ty: f64) {
    let k = 0.92 * saccade((t - 0.1) / 0.69) + 0.08 * saccade((t - 0.64) / 0.36);
    let bend = 0.19 * k * (1. - k) * (onset * 2.33 + 0.8).sin();
    let (dx, dy) = (tx - x, ty - y);
    let (a, b) = (x + dx * k - dy * bend, y + dy * k + dx * bend);
    let m = a.hypot(b).max(1.);
    out(&[a / m, b / m]);
}

#[inline]
pub(crate) fn peak(d: f64, sigma: f64) -> f64 {
    (-(d * d) / (2.0 * sigma * sigma)).exp()
}

#[no_mangle]
pub extern "C" fn heartbeat(phase: f64) -> f64 {
    let c = (phase % TAU + TAU) % TAU / TAU;
    unit(peak(c - 0.16, 0.07) + 0.42 * peak(c - 0.40, 0.09))
}

#[no_mangle]
pub extern "C" fn workload(n: i32, load: f64, drop: bool, working: bool) -> f64 {
    if !working && n <= 0 && !drop {
        return 0.0;
    }
    let k = match n {
        ..=0 => 0.08,
        1 => 0.24,
        2 => 0.48,
        3 => 0.68,
        _ => 0.82,
    };
    (k * 0.68 + unit(load) * 0.32 + if drop { 0.12 } else { 0.0 }).clamp(0.06, 1.)
}
#[no_mangle]
pub extern "C" fn pupil(load: f64) -> f64 {
    let w = if load.is_finite() { unit(load) } else { 0.0 } * 3.0;
    let stops = [0.17, 0.30, 0.54, 0.80];
    let i = (w as usize).min(2);
    stops[i] + (stops[i + 1] - stops[i]) * (w - i as f64)
}
#[no_mangle]
pub extern "C" fn pupil_step(current: f64, target: f64, dt: f64) -> f64 {
    let tau = if target > current { 0.28 } else { 0.65 };
    current + (target - current) * (1.0 - (-dt.max(0.0) / tau).exp())
}
#[no_mangle]
pub extern "C" fn retract(reach: f64, speed: f64, dt: f64) {
    let t = frame_dt(dt);
    let v = speed + (-7.5 * 7.5 * reach - 2.0 * 0.62 * 7.5 * speed) * t;
    let r = reach + v * t;
    if r < 0.0 {
        out(&[0.0, 0.0])
    } else {
        out(&[r, v])
    }
}

#[no_mangle]
pub extern "C" fn shift(n: usize, k: f64) -> usize {
    floats(|v| {
        let (src, dest) = v.split_at_mut(n * 4);
        let (x, y) = dest.split_at_mut(n);
        for i in 0..n {
            x[i] = src[4 * i + 2] - k * src[4 * i];
            y[i] = src[4 * i + 3] - k * src[4 * i + 1]
        }
        fn median(line: &mut [f64]) -> f64 {
            line.sort_unstable_by(f64::total_cmp);
            let i = line.len() / 2;
            if line.len() % 2 == 0 {
                (line[i - 1] + line[i]) * 0.5
            } else {
                line[i]
            }
        }
        let tx = median(x);
        let ty = median(&mut y[..n]);
        let matched = src
            .chunks_exact(4)
            .filter(|s| (s[2] - k * s[0] - tx).hypot(s[3] - k * s[1] - ty) < 1.5)
            .count();
        v[0] = tx;
        v[1] = ty;
        matched
    })
}

// Work is done only on phase boundaries. Node ids and the random sequence
// stay with the renderer so the same scene keeps the same saccades.
#[no_mangle]
pub extern "C" fn seek(n: usize, start: f64, x: f64, y: f64, scale: f64) -> i32 {
    floats(|v| {
        let mut best = -1;
        let mut dist = 380.0 * scale;
        for i in 0..n {
            let j = (i + (start * n as f64) as usize) % n;
            let d = (v[2 * j] - x).hypot(v[2 * j + 1] - y);
            if d > 50.0 * scale && d < dist {
                dist = d;
                best = j as i32;
            }
        }
        best
    })
}
#[no_mangle]
pub extern "C" fn curiosity(
    phase: i32,
    spot: bool,
    x: f64,
    y: f64,
    tx: f64,
    ty: f64,
    s: f64,
    min_x: f64,
    min_y: f64,
    max_x: f64,
    max_y: f64,
    a: f64,
    b: f64,
    c: f64,
) {
    let (next, dur) = match phase {
        0 if spot => (1, 0.25),
        0 => (0, 2.2 + c * 2.0),
        1 => (2, 0.7 + a * 0.5),
        2 => (3, 1.6 + a * 0.8),
        3 => (4, 1.2 + a),
        4 => (5, 1.8 + a),
        5 => (0, 2.0 + a * 2.0),
        _ => (0, 0.0),
    };
    let (nx, ny) = if next == 0 || next == 5 {
        let (ang, r) = if next == 5 {
            (
                (y - ty).atan2(x - tx) + (b - 0.5) * 1.2,
                (90.0 + c * 90.0) * s,
            )
        } else if phase == 5 {
            (b * PI * 2.0, (60.0 + c * 120.0) * s)
        } else {
            (a * PI * 2.0, (60.0 + b * 120.0) * s)
        };
        (
            range(x + ang.cos() * r, min_x, max_x),
            range(y + ang.sin() * r, min_y, max_y),
        )
    } else {
        (tx, ty)
    };
    out(&[next as f64, dur, nx, ny]);
}

/// Constrain the moving body and its hit point together. The camera remains free.
#[no_mangle]
pub extern "C" fn eye_axis(pos: f64, radius: f64, extent: f64) -> f64 {
    let inset = (radius + 10.).min(extent.max(0.) / 2.);
    pos.clamp(inset, (extent - inset).max(inset))
}

#[cfg(test)]
mod viewport_tests {
    #[test]
    fn visible_target_can_keep_the_original_eye_size() {
        use super::eye_axis;
        assert_eq!(eye_axis(-185., 34., 696.), 44.);
        assert_eq!(eye_axis(1007., 34., 1024.), 980.);
        assert_eq!(eye_axis(287., 34., 1024.), 287.);
        assert_eq!(eye_axis(190., 34., 62.), 31.);
    }
}

// An identity is remembered by the renderer even if the order of the
// connections changes. Anchor dwell to the start of a fixation, so panning,
// sorting, and frame rate cannot speed up the current inspection.
fn next_fixation(seen: &[f64], current: i32, elapsed: f64, tick: f64, now: f64) -> (usize, f64) {
    let mut carry = 0.;
    if current >= 0 && (current as usize) < seen.len() {
        let clock = elapsed + tick;
        let dwell = 1.03 + 0.16 * ((now - clock) * 2.57 + 0.42).sin();
        if clock < dwell {
            return (current as usize, clock);
        }
        carry = clock - dwell;
    }
    match seen.iter().position(|&flag| flag == 0.) {
        Some(i) => (i, carry),
        None => (seen.len(), 0.),
    }
}

#[cfg(test)]
#[test]
fn gaze_finishes_without_wrapping() {
    assert_eq!(next_fixation(&[0., 0.], -1, 0., 0.016, 0.), (0, 0.));
    assert_eq!(next_fixation(&[1., 1.], 0, 0.12, 0.03, 1.), (0, 0.15));
    assert_eq!(next_fixation(&[1., 1.], 0, 0.66, 0.04, 2.).0, 0);
    // A reordered connection must still finish its fixation and then rest.
    assert_eq!(next_fixation(&[0., 1.], 1, 1.18, 0.02, 4.).0, 0);
    assert_eq!(next_fixation(&[1., 1.], 0, 1.18, 0.02, 4.), (2, 0.));
    assert_eq!(next_fixation(&[1., 1.], -1, 0., 0.03, 5.), (2, 0.));
    assert_eq!(next_fixation(&[1., 1., 0.], -1, 0., 0.03, 6.), (2, 0.));
}

/// A short reversible arc about the approach bearing. Ease at the ends,
/// letting the body coast and pause before turning back. Distant endpoints
/// still follow the same moving centroid, with smaller angular excursions.
fn hover_arc(age: f64, radius: f64) -> f64 {
    let drift = 0.74 * (age * 0.63).sin() + 0.26 * (age * 0.37).sin();
    let sway = 2. * saccade(0.5 + 0.56 * drift) - 1.;
    sway * (72. / radius).min(0.49)
}

/// The bezel and the work indicators each sweep a short sector. A long
/// tool invocation or a hold must not make the eye look like a spinner.
#[no_mangle]
pub extern "C" fn eye_radar(now: f64, command: bool, thinking: bool) {
    let ring = 0.57 * hover_arc(now * 0.81, 120.);
    let indicator = if command {
        0.96 * (now * 1.74).sin()
    } else if thinking {
        -PI / 2. - 0.45 + 1.86 * hover_arc(now * 1.45, 120.)
    } else {
        0.
    };
    out(&[ring, indicator - ring]);
}

/// The first n pairs are visible endpoints. Retain the approach bearing, not
/// the previous frame's animated offset, so there is no accumulated rotation.
#[no_mangle]
pub extern "C" fn eye_harvest(
    n: usize,
    radius: f64,
    angle: f64,
    x: f64,
    y: f64,
    tick: f64,
    current: i32,
    elapsed: f64,
    width: f64,
    height: f64,
    patrol: bool,
    age: f64,
    now: f64,
) {
    if n == 0 {
        return;
    }
    floats(|buf| {
        let points = &buf[..2 * n];
        let (mut cx, mut cy) = (0., 0.);
        for pt in points.chunks_exact(2) {
            cx += pt[0];
            cy += pt[1];
        }
        cx /= n as f64;
        cy /= n as f64;
        let spread = points
            .chunks_exact(2)
            .map(|pt| (pt[0] - cx).hypot(pt[1] - cy))
            .fold(0., f64::max);
        let start = if angle.is_finite() {
            angle
        } else if x.is_finite() && y.is_finite() && (x - cx).hypot(y - cy) > 1. {
            let bearing = (y - cy).atan2(x - cx);
            // On a long transfer approach the flank of the new group. A
            // near-side goal can land inside the system we are leaving.
            // Measure from the near rim. Enlarging the iris must not turn
            // a cross-field transfer into a short local hover.
            if (x - cx).hypot(y - cy) - radius > 1.75 * (spread + 42.) {
                bearing + 1.28
            } else {
                bearing
            }
        } else {
            -PI * 0.62
        };
        let eccentricity = 0.09;
        let p = (spread + 1.28 * radius + 42.) * (1. + eccentricity);
        let phase = start + hover_arc(age, p);
        let distance = p / (1. + eccentricity * phase.cos());
        let (mut index, mut clock) = next_fixation(&buf[2 * n..3 * n], current, elapsed, tick, now);
        // Only ambient patrol may revisit an unchanged cluster. Finish one
        // scan, let the eye relax briefly, then start a fresh inspection.
        let resting = patrol && current < 0 && index == n;
        let restart = resting && elapsed + tick >= 1.04 + 0.16 * ((now - elapsed - tick) * 1.32).cos();
        if restart {
            index = 0;
        } else if resting {
            clock = elapsed + tick;
        }
        // A scattered demo can span the whole viewport. Fit an ellipse
        // before integrating instead of clipping its orbit into four corners.
        let axis = |centre: f64, size: f64, bearing: f64| {
            if width <= 0. {
                // Follow mode is translation invariant. A very dispersed
                // group must not send the camera past all of its own tips.
                let limit = if width < 0. { ((-width).min(height) * 0.23).max(radius + 28.) }
                    else { distance };
                return centre + bearing * distance.min(limit);
            }
            let pad = (radius + 26.).min(size * 0.48);
            let extent = ((centre.min(size - centre) - pad).max(size * 0.19))
                .min(size * 0.5 - pad);
            let focus = centre.clamp(pad + extent, (size - pad - extent).max(pad + extent));
            focus + bearing * distance * (extent * (1. - eccentricity) / p).min(1.)
        };
        buf[..6].copy_from_slice(&[
            axis(cx, width, phase.cos()),
            axis(cy, height, phase.sin()),
            start,
            index as f64,
            clock,
            restart as u8 as f64,
        ]);
    });
}

/// Classify the visible discs, never the entire radius of a stellar orbit.
/// Small bodies bend the course laterally but cannot cancel forward thrust.
/// Compact the indices in place while reading [x, y, radius, is_hub] tuples.
#[no_mangle]
pub extern "C" fn eye_field(n: usize, x: f64, y: f64, tx: f64, ty: f64, radius: f64) {
    floats(|buf| {
        let distance = (tx - x).hypot(ty - y);
        let (dx, dy) = ((tx - x) / distance.max(1.), (ty - y) / distance.max(1.));
        let ahead = (radius * 2.8 + 44.).min(distance);
        let (mut offset, mut weight, mut count) = (0., 0., 0);
        for i in 0..n {
            let p = i * 4;
            let (u, v, r) = (buf[p] - x, buf[p + 1] - y, buf[p + 2]);
            let threshold = if buf[p + 3] > 0. { (radius * 0.28).max(5.) }
                else { (radius * 0.5).max(8.) };
            if r >= threshold {
                buf[3 + count] = i as f64;
                count += 1;
                continue;
            }
            let along = u * dx + v * dy;
            let cross = u * dy - v * dx;
            let width = radius + r + 6.;
            if along <= 0. || along >= ahead || cross.abs() >= width {
                continue;
            }
            let w = (1. - cross.abs() / width) * (std::f64::consts::PI * along / ahead).sin();
            offset += w * if cross < 0. { -1. } else { 1. };
            weight += w;
        }
        let amplitude = ((distance - radius).max(0.) * 0.44).min(radius * 1.8 + 18.);
        let drift = amplitude * offset / weight.max(1.);
        buf[..3].copy_from_slice(&[count as f64, -dy * drift, dx * drift]);
    });
}

/// Replace the spring goal with a forward tangent when the straight approach
/// is obstructed. Each graph view owns its previous turn direction.
#[no_mangle]
pub extern "C" fn eye_route(
    n: usize, x: f64, y: f64, tx: f64, ty: f64, vx: f64, vy: f64, radius: f64,
    previous: i32, side: f64, width: f64, height: f64,
) {
    floats(|buf| {
        let zones = &buf[..3 * n];
        let length = (tx - x).hypot(ty - y).max(0.01);
        let (dx,dy) = ((tx - x) / length, (ty - y) / length);
        let mut near = length;
        let mut obstacle = None;
        let pad = radius + 14.;
        for (i,z) in zones.chunks_exact(3).enumerate() {
            let (u,v) = (z[0]-x, z[1]-y);
            let r = z[2]+pad;
            let along = u*dx + v*dy;
            if along <= 0. || along >= near + r {continue;}
            let perp = u*dy - v*dx;
            if perp.abs() >= r {continue;}
            let hit = along - (r*r-perp*perp).sqrt();
            if hit < near {
                near = hit;
                obstacle = Some((i,u,v,r,perp));
            }
        }
        let Some((idx,u,v,r,perp)) = obstacle else {
            buf[..4].copy_from_slice(&[tx,ty,-1.,0.]);
            return;
        };
        let d = u.hypot(v).max(0.01);
        let (nx,ny) = (u/d, v/d);
        // A viewport clamp or a moving star can swallow the steering goal.
        // No tangent can reach it. Stop on the near rim instead of chasing
        // a new tangent every frame, especially while follow mode is active.
        if (tx - x - u).hypot(ty - y - v) < r {
            let reach = d - r - 4.;
            buf[..4].copy_from_slice(&[x + nx * reach, y + ny * reach, -1., 0.]);
            return;
        }
        // Give the inertial body space to turn. Use the same side until
        // its path is clear, except if the camera edge closes that route.
        let arc = (r + (r*0.20).clamp(7.,28.)) / d;
        let bend = arc.min(1.);
        let radial = (1. - bend*bend).sqrt() - (arc-1.).clamp(0.,0.9);
        let lead = length.clamp(36., (r*0.8+45.).min(138.));
        let turn = |dir: f64| {
            let mut a = nx*radial - dir*ny*bend;
            let mut b = ny*radial + dir*nx*bend;
            // If neighbouring discs leave less than a body width, choosing
            // between their two *inner* tangents can pin the eye forever.
            // Compare the outer silhouettes on this side, retaining the
            // turn direction across a change of nearest obstacle.
            let mut same_turn = previous == idx as i32;
            let border_gap = |cx: f64, cy: f64| {
                if width <= 0. { return 0.; }
                (pad - cx.min(width-cx).min(cy).min(height-cy)).max(0.)
            };
            // Check that the farthest part of the proposed arc also fits:
            // a tangent can look clear but dead-end against the viewport.
            let rim = |cx: f64, cy: f64, cr: f64|
                border_gap(cx - dir*dy*(cr+12.), cy + dir*dx*(cr+12.));
            let mut edge = rim(x+u, y+v, r);
            let (fx, fy) = (x + u - dir*ny*(r+12.), y + v + dir*nx*(r+12.));
            let (mut blocked, mut pinched): (f64, f64) = (0., 0.);
            for (j, other) in zones.chunks_exact(3).enumerate() {
                if j == idx { continue; }
                let (qx, qy) = (other[0] - x, other[1] - y);
                let qr = other[2] + pad;
                if previous != idx as i32 {
                    let (ex, ey) = (other[0]-fx, other[1]-fy);
                    let t = (ex*nx+ey*ny).clamp(-r*0.4, r*0.7);
                    let gap = (ex-nx*t).hypot(ey-ny*t);
                    pinched = pinched.max(1.-gap/(qr+14.));
                }
                if (qx-u).hypot(qy-v) > r + qr || qx*dx + qy*dy <= 0. { continue; }
                same_turn |= previous == j as i32;
                if dir * (nx*qy-ny*qx) <= 0. { continue; }
                let dist = qx.hypot(qy).max(0.01);
                let sin = ((qr + (qr*0.20).clamp(7.,28.))/dist).min(1.);
                let cos = (1.-sin*sin).sqrt();
                let ax = (qx*cos - dir*qy*sin)/dist;
                let ay = (qy*cos + dir*qx*sin)/dist;
                if dir * (a*ay - b*ax) > 0. {
                    edge = edge.max(rim(other[0], other[1], qr));
                    blocked = blocked.max(1. - a*ax - b*ay);
                    (a, b) = (ax, ay);
                }
            }
            let (px,py) = (x+a*lead,y+b*lead);
            let border = border_gap(px, py).max(if same_turn { 0. } else { edge });
            let prefer = if same_turn { 1.6 * dir * side } else { 0. };
            let score = prefer - blocked - 2.6*pinched + dir * ((perp/r) + (nx*vy-ny*vx).clamp(-180.,180.)/390.)
                - 8. * border / lead;
            (score,px,py,dir)
        };
        let (left,right) = (turn(1.),turn(-1.));
        let (_,px,py,dir) = if left.0 >= right.0 { left } else { right };
        buf[..4].copy_from_slice(&[px,py,idx as f64,dir]);
    });
}

#[cfg(test)]
#[test]
fn eye_reflex_smooths_gaze_and_opens_slower_than_it_closes() {
    assert_eq!(saccade(-0.2), 0.);
    assert_eq!(saccade(1.2), 1.);
    assert_eq!(saccade(0.5), 0.5);
    assert!(saccade(0.1) < 0.01);
    for i in 1..=100 {
        assert!(saccade((i - 1) as f64 / 100.) < saccade(i as f64 / 100.));
    }
    assert_eq!(eye_lid(-1.), 0.);
    assert_eq!(eye_lid(0.086), 1.);
    assert!(eye_lid(0.172) > 0.3);
    assert_eq!(eye_lid(0.24), 0.);
}

// Gesture velocity is always measured in CSS pixels. A paused release, a
// resize or a new pointer must never pick up another gesture's momentum.
#[no_mangle]
pub extern "C" fn drag_sample(vx: f64, vy: f64, dx: f64, dy: f64, ms: f64) {
    let dt = ms.clamp(4., 100.);
    let gain = if ms > 95. || vx.hypot(vy) < 1. { 1. } else { 1. - (-dt / 26.).exp() };
    let limit = (1.55 * dt / dx.hypot(dy).max(0.01)).min(1.);
    let mix = |v: f64, d: f64| v + (d * limit * 1000. / dt - v) * gain;
    floats(|out| {
        out[0] = mix(vx, dx);
        out[1] = mix(vy, dy);
    });
}

// Exact integral of exponential friction. Never catch up after a suspended frame.
#[no_mangle]
pub extern "C" fn drag_coast(vx: f64, vy: f64, elapsed: f64, release_gap: f64) -> bool {
    let speed = vx.hypot(vy);
    if !speed.is_finite() || speed < 5. || elapsed > 160. || release_gap >= 100. {
        return false;
    }
    let retained = (1. - (release_gap / 100.).powi(2)).clamp(0., 1.);
    let decay = (-elapsed.clamp(0., 42.) / 156.).exp();
    let distance = 0.156 * (1. - decay) * retained;
    floats(|out| {
        out[..4].copy_from_slice(&[vx * distance, vy * distance, vx * decay * retained, vy * decay * retained]);
    });
    true
}

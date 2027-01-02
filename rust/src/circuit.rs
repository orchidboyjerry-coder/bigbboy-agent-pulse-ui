//! Fixed lane allocation and per-frame PCB routing. No allocation on the
//! render path: the host passes held segments only when a new trace starts.
use crate::{
    bridge::floats,
    motion::{out, range, unit},
};

#[no_mangle]
pub extern "C" fn port(n: usize, step: f64) -> f64 {
    floats(|v| {
        for i in 0..16 {
            let slot = if i % 2 == 0 { -(i / 2) } else { (i + 1) / 2 };
            let dy = slot as f64 * step;
            if !v[..n].contains(&dy) {
                return dy;
            }
        }
        0.0
    })
}

#[no_mangle]
pub extern "C" fn inner_lane(n: usize, a: f64, b: f64, pad: f64, max: i32) -> i32 {
    floats(|v| {
        let (lo, hi) = (a.min(b) - pad, a.max(b) + pad);
        for lane in 0..max {
            if !v[..3 * n].chunks_exact(3).any(|p| {
                p[0] == lane as f64 && !(hi < p[1].min(p[2]) - pad || lo > p[1].max(p[2]) + pad)
            }) {
                return lane;
            }
        }
        max - 1
    })
}

#[no_mangle]
pub extern "C" fn bus(port: f64, lane: f64, lanes: f64, left: bool, w: f64, fixed: bool) -> f64 {
    let n = lanes.max(1.0);
    let l = range(lane, 0.0, n - 1.0);
    let dir = if left { -1.0 } else { 1.0 };
    let avail = (((if left { 4.0 } else { w - 4.0 }) - port) * dir).max(0.0);
    let dist = if fixed {
        let first = (0.3 * avail).min(9.0);
        first + ((avail - first) / (n - 1.0).max(1.0)).clamp(0.0, 7.0) * l
    } else {
        avail / (n + 1.0) * (l + 1.0)
    };
    range(port + dir * dist, 4.0, w - 4.0)
}

pub(crate) fn elbow(
    [ax, ay]: [f64; 2],
    [bx, by]: [f64; 2],
    input: f64,
    left: bool,
    w: f64,
    custom: f64,
) -> [f64; 12] {
    let lane = input.max(0.0);
    let dir = if left { -1.0 } else { 1.0 };
    let x = if custom.is_nan() {
        let edge = if left { ax.min(bx) } else { ax.max(bx) };
        range(edge + dir * (12.0 + lane * 5.0), 5.0, w - 5.0)
    } else {
        range(custom, 4.0, w - 4.0)
    };
    let chamfer = ((by - ay).abs() * 0.28)
        .min((x - ax) * dir)
        .min((x - bx) * dir)
        .clamp(0.0, 8.0);
    let stub = x - dir * chamfer;
    let h = if by >= ay { chamfer } else { -chamfer };
    [ax, ay, stub, ay, x, ay + h, x, by - h, stub, by, bx, by]
}

#[no_mangle]
pub extern "C" fn trace(
    ax: f64,
    ay: f64,
    bx: f64,
    by: f64,
    input: f64,
    left: bool,
    w: f64,
    custom: f64,
) {
    let points = elbow([ax, ay], [bx, by], input, left, w, custom);
    floats(|v| {
        v[..12].copy_from_slice(&points);
        let mut total = 0.0;
        for i in 0..5 {
            let j = i * 2;
            v[i + 12] = (v[j + 2] - v[j]).hypot(v[j + 3] - v[j + 1]);
            total += v[i + 12];
        }
        v[17..20].copy_from_slice(&[total, (points[5] - ay).abs(), input.max(0.0)]);
    })
}

#[no_mangle]
pub extern "C" fn lift(r: f64, g: f64, b: f64) -> u32 {
    let (r, g, b) = (r / 255.0, g / 255.0, b / 255.0);
    let (hi, lo) = (r.max(g).max(b), r.min(g).min(b));
    let d = hi - lo;
    let l = (hi + lo) * 0.5;
    let s = if d == 0.0 {
        0.0
    } else {
        d / (1.0 - (2.0 * l - 1.0).abs())
    };
    let h = if d == 0.0 {
        0.0
    } else if hi == r {
        ((g - b) / d + 6.0) % 6.0
    } else if hi == g {
        (b - r) / d + 2.0
    } else {
        (r - g) / d + 4.0
    };
    let l = l.max(0.64);
    let c = (1.0 - (2.0 * l - 1.0).abs()) * if s >= 0.3 { s.max(0.85) } else { s };
    let x = c * (1.0 - (h % 2.0 - 1.0).abs());
    let m = l - c / 2.0;
    let parts = [
        [c, x, 0.0],
        [x, c, 0.0],
        [0.0, c, x],
        [0.0, x, c],
        [x, 0.0, c],
        [c, 0.0, x],
    ][h as usize % 6];
    parts
        .into_iter()
        .fold(0, |rgb, p| rgb << 8 | ((p + m) * 255.0).round() as u32)
}

#[no_mangle]
pub extern "C" fn transfer(ms: f64, duration: f64, travel: f64, renewed: bool) {
    let alpha = if renewed { 1.0 } else { (ms / 90.0).min(1.0) };
    let t = unit((ms - 60.0) / travel);
    let arrival = ms - 60.0 - travel;
    out(&[
        alpha.min(unit((duration - ms) / 420.0)),
        if t >= 1.0 { 1.0 } else { t * (1.35 - 0.35 * t) },
        if arrival < 0.0 {
            -1.0
        } else {
            unit(arrival / 450.0)
        },
    ]);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn edge_does_not_reverse() {
        crate::bridge::numbers(20);
        trace(992., 100., 992., 220., 2., false, 1000., f64::NAN);
        floats(|v| {
            assert_eq!(v[2], 992.);
            assert_eq!(v[4], 995.);
            assert_eq!(v[18], 3.);
            assert!(v[17] >= 120.);
        })
    }
}

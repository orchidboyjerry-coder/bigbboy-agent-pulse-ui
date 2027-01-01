//! Motion clock and drawing plans for actual endpoints. One row per file,
//! independent of the number of concurrent owners. No persistent global clock.
use crate::bridge::floats;
use std::f64::consts::PI;

/// No periodic strobe. The clock is advanced only by visible graph frames.
#[no_mangle]
pub extern "C" fn sky_interval(first: bool, random: f64) -> f64 {
    let u = random.clamp(0., 1.);
    if first {
        12500. + 8500. * u
    } else {
        26000. + 22000. * u
    }
}

/// Guard the duration of a gaze batch, including the settle between sweeps.
#[no_mangle]
pub extern "C" fn focus_window(nodes: usize, demo: bool, random: f64) -> f64 {
    let settle = if demo { 1100. } else { 400. };
    let dwell = nodes.min(5) as f64 * 1200.;
    dwell.max(1450.) + settle + 680. * random.clamp(0., 1.)
}

#[no_mangle]
pub extern "C" fn demo_ring_phase(ms: f64) -> f64 {
    (ms % 24_000.) * (2. * PI / 24_000.)
}

/// A task can be writing its output while reading a different file.
/// Apply safety and uncertainty before interpreting the endpoint's action.
#[no_mangle]
pub extern "C" fn beam_signal(
    alert: bool,
    waiting: bool,
    context: bool,
    write: bool,
    verify: bool,
    thinking: bool,
) -> u32 {
    if alert {
        256
    } else if waiting {
        128
    } else if context {
        1
    } else if write {
        32
    } else if verify {
        16
    } else if thinking {
        8
    } else {
        4
    }
}

// Channel order (low to high priority): context, inspection, read, plan,
// verify, write, heal, hold, alert. Distinct motion as well as colour.
fn endpoint(mask: u32, body: f64, ms: f64, reduced: bool, dst: &mut [f64]) {
    let mask = mask & 511;
    if mask == 0 || !body.is_finite() || !ms.is_finite() {
        dst.fill(0.);
        return;
    }
    let kind = 31 - mask.leading_zeros();
    let others = mask & !(1 << kind);
    let second = if others == 0 {
        0
    } else {
        32 - others.leading_zeros()
    };
    let t = if reduced {
        0.39
    } else {
        ms.rem_euclid(180000.) * 0.001
    };
    let breathe = 0.5 - 0.5 * (t * 3.4).cos();
    let phase = (t * 0.74).fract();
    let pulse = (phase * PI).sin().powi(2);
    // Radial displacement, angular offset, sectors, occupied fraction, strength.
    let (dr, angle, arcs, fill, glow) = match kind {
        1 => (0.45 * breathe, -1.5 * t, 1., 0.32, 0.56),
        2 => (3.4 * (1. - phase), 1.23 * t, 2., 0.66, 0.52 + 0.42 * pulse),
        3 => (1.1 * breathe, -0.76 * t, 3., 0.53, 0.53 + 0.29 * breathe),
        4 => (0.35, 2.8 * t, 1., 0.74, 0.85),
        5 => (4.1 * phase, -1.03 * t, 2., 0.88, 0.63 + 0.35 * pulse),
        6 => (1.4 * breathe, 0.72 * t, 4., 0.79, 0.88),
        7 => (0., -PI * 0.32, 2., 0.64, 0.67 + 0.25 * breathe),
        8 => (0.6 * breathe, -PI * 0.1, 6., 0.68, 0.77 + 0.22 * breathe),
        _ => (0., 0., 8., 0.37, 0.52),
    };
    let scale = (body / 8.).clamp(0.64, 1.42);
    let radius = body.max(1.) + 1.95 * scale;
    let fade = if !reduced && matches!(kind, 2 | 5) {
        pulse
    } else {
        1.
    };
    dst.copy_from_slice(&[
        kind as f64 + 1.,
        second as f64,
        radius,
        radius + (dr + 1.6) * scale,
        angle,
        arcs,
        fill,
        glow,
        fade,
        scale,
    ]);
}

#[no_mangle]
pub extern "C" fn node_signals(count: usize, ms: f64, reduced: bool) {
    floats(|buf| {
        for row in buf.chunks_exact_mut(10).take(count) {
            endpoint(row[0] as u32, row[1], ms, reduced, row);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_pending_or_blocked_command_does_not_claim_a_write() {
        assert_eq!(beam_signal(true, true, false, true, false, false), 256);
        assert_eq!(beam_signal(false, true, false, true, false, false), 128);
        assert_eq!(beam_signal(false, false, true, true, false, false), 1);
        assert_eq!(beam_signal(false, false, false, false, true, false), 16);
    }
    #[test]
    fn safety_and_direction_survive_concurrent_use() {
        let mut d = [0.; 10];
        endpoint(4 | 32, 6., 800., false, &mut d);
        assert_eq!(&d[..2], &[6., 3.]);
        endpoint(4 | 32 | 256, 6., 800., false, &mut d);
        assert_eq!(&d[..2], &[9., 6.]);
        endpoint(0, 6., 800., false, &mut d);
        assert_eq!(d, [0.; 10]);
    }
    #[test]
    fn signals_clear_the_body_and_can_be_still() {
        for k in 0..9 {
            let mut a = [0.; 10];
            let mut b = a;
            for r in [0.1, 3., 45., 110.] {
                endpoint(1 << k, r, 1400., true, &mut a);
                endpoint(1 << k, r, 4567., true, &mut b);
                assert_eq!(a, b);
                assert!(a[2] > r && a[3] > a[2] && a[7] <= 1.);
            }
        }
    }
    #[test]
    fn clock_bounds_cover_all_five_targets() {
        assert!(focus_window(5, true, 0.) > 5. * 1190. + 900.);
        assert!(focus_window(5, true, 1.) < 8000.);
        assert!(sky_interval(false, 0.) > sky_interval(true, 1.));
    }
}

// Ephemeral perimeter, in screen space. Six floats per point, initially
// x/y/radius, replaced with two indices and the clipped straight endpoints.
// The real eye uses up to five tips. Sort this tiny set without heap traffic.
#[derive(Default, Clone, Copy)]
struct Tip {
    id: usize,
    x: f64,
    y: f64,
    radius: f64,
    angle: f64,
    distance: f64,
}

fn ring(rows: &mut [f64], n: usize) -> usize {
    if n < 2 || n > rows.len() / 6 {
        return 0;
    }
    let mut stack = [Tip::default(); 5];
    let mut extra;
    let tips = if n <= stack.len() {
        &mut stack[..n]
    } else {
        extra = vec![Tip::default(); n];
        &mut extra[..]
    };
    let (mut cx, mut cy) = (0., 0.);
    for (id, (t, row)) in tips.iter_mut().zip(rows.chunks_exact(6)).enumerate() {
        if !row[0].is_finite() || !row[1].is_finite() {
            return 0;
        }
        t.id = id;
        t.x = row[0];
        t.y = row[1];
        t.radius = row[2].max(0.) + 1.7;
        cx += t.x;
        cy += t.y;
    }
    cx /= n as f64;
    cy /= n as f64;
    for t in tips.iter_mut() {
        let (x, y) = (t.x - cx, t.y - cy);
        t.angle = y.atan2(x);
        t.distance = x * x + y * y;
    }
    tips.sort_unstable_by(|a, b| {
        a.angle
            .total_cmp(&b.angle)
            .then_with(|| a.distance.total_cmp(&b.distance))
            .then_with(|| a.id.cmp(&b.id))
    });
    let count = if n == 2 { 1 } else { n };
    for (i, row) in rows.chunks_exact_mut(6).take(count).enumerate() {
        let (a, b) = (tips[i], tips[(i + 1) % n]);
        let (dx, dy) = (b.x - a.x, b.y - a.y);
        let len = dx.hypot(dy).max(1e-6);
        let start = (a.radius / len).min(0.29);
        let end = (b.radius / len).min(0.29);
        row.copy_from_slice(&[
            a.id as f64,
            b.id as f64,
            a.x + start * dx,
            a.y + start * dy,
            b.x - end * dx,
            b.y - end * dy,
        ]);
    }
    count
}
#[no_mangle]
pub extern "C" fn harvest_ring(n: usize) -> usize {
    floats(|rows| ring(rows, n))
}

#[test]
fn closed_perimeter_is_permutation_safe_and_handles_small_groups() {
    for n in 0..=12 {
        let mut data = vec![0.; 6 * n];
        for i in 0..n {
            let angle = i as f64 * 2.4;
            data[6 * i] = angle.cos() * 130.;
            data[6 * i + 1] = angle.sin() * 90.;
            data[6 * i + 2] = 4.;
        }
        let count = ring(&mut data, n);
        assert_eq!(
            count,
            if n < 2 {
                0
            } else if n == 2 {
                1
            } else {
                n
            }
        );
        if n < 3 {
            continue;
        }
        let mut seen = vec![false; n];
        for i in 0..n {
            let a = data[i * 6] as usize;
            assert!(!seen[a]);
            seen[a] = true;
            assert_eq!(data[i * 6 + 1], data[((i + 1) % n) * 6]);
        }
        assert!(data.iter().all(|x| x.is_finite()));
    }
}

#[test]
fn collection_edges_stay_on_the_chord_and_outside_normal_discs() {
    let mut vertices = [0., 0., 4., 0., 0., 0., 60., 80., 5., 0., 0., 0.];
    assert_eq!(ring(&mut vertices, 2), 1);
    for point in vertices[2..6].chunks_exact(2) {
        assert!((point[0] * 4. - point[1] * 3.).abs() < 1e-8);
        assert!(point[0].hypot(point[1]) > 4.);
        assert!((60. - point[0]).hypot(80. - point[1]) > 5.);
    }
    assert_eq!(ring(&mut [0.; 12], 2), 1);
    assert_eq!(ring(&mut [f64::NAN; 12], 2), 0);
}

//! Viewport and exclusion rectangle are in CSS pixels. Keep an edge and
//! a fraction of its usable span so the same placement survives a resize.
use crate::bridge::floats;

#[no_mangle]
pub extern "C" fn toolbar_drag(dx: f64, dy: f64) -> bool {
    dx * dx + dy * dy >= 16.0
}

// Corners always belong to a vertical edge, independent of the drag direction.
fn canonical(edge: usize, offset: f64) -> (usize, f64) {
    match (edge, offset) {
        (0 | 2, 0.0) => (3, (edge / 2) as f64),
        (0 | 2, 1.0) => (1, (edge / 2) as f64),
        _ => (edge, offset),
    }
}

pub(crate) fn saved_position(name: &str, offset: f64) -> Option<(&'static str, f64)> {
    let edges = ["top", "right", "bottom", "left"];
    let side = edges.iter().position(|&e| e == name)?;
    if !(0.0..=1.0).contains(&offset) {
        return None;
    }
    let (edge, offset) = canonical(side, offset);
    Some((edges[edge], offset))
}

fn place(input: &[f64], edge: usize) -> (usize, [f64; 3]) {
    let [w, h, bw, bh, x, y, left, top, right, bottom] =
        <[f64; 10]>::try_from(&input[..10]).unwrap();
    let span = |total: f64| {
        let room = total.max(0.);
        let pad = 8_f64.min(room * 0.5);
        (pad, room - pad)
    };
    let (x0, x1) = span(w - bw);
    let (y0, y1) = span(h - bh);
    let (u, v) = match edge {
        0 => (x0 + (x1 - x0) * x, y0),
        1 => (x1, y0 + (y1 - y0) * x),
        2 => (x0 + (x1 - x0) * x, y1),
        3 => (x0, y0 + (y1 - y0) * x),
        _ => (x, y),
    };
    let mut best = (f64::INFINITY, f64::INFINITY, true);
    let mut chosen = (1, [x1, y0, 0.]);
    // The closest legal point on an edge is the projection of the drop,
    // or one of the two ends of the interval occupied by the team list.
    for side in 0..4 {
        let horizontal = side == 0 || side == 2;
        let (lo, hi, choices) = if horizontal {
            (x0, x1, [u, left - bw, right])
        } else {
            (y0, y1, [v, top - bh, bottom])
        };
        for value in choices {
            let along = value.clamp(lo, hi);
            let (px, py) = match side {
                0 => (along, y0),
                1 => (x1, along),
                2 => (along, y1),
                _ => (x0, along),
            };
            let overlap = ((px + bw).min(right) - px.max(left)).max(0.)
                * ((py + bh).min(bottom) - py.max(top)).max(0.);
            let score = (overlap, (px - u).powi(2) + (py - v).powi(2), side != edge);
            if score < best {
                best = score;
                let offset = if hi > lo { (along - lo) / (hi - lo) } else { 0. };
                let (side, offset) = canonical(side, offset);
                chosen = (side, [px, py, offset]);
            }
        }
    }
    chosen
}

#[test]
fn native_rail_gesture_and_restore() {
    assert!(!toolbar_drag(0., 0.));
    assert!(!toolbar_drag(3., 2.));
    assert!(toolbar_drag(0., 4.));
    assert!(toolbar_drag(-3., 3.));
    let mut input = [1200., 800., 42., 110., 20., 345., 900., 140., 1164., 780.];
    assert_eq!(place(&input, 4), (3, [8., 345., 0.5]));
    input[1] = 900.;
    input[4] = 0.5;
    assert_eq!(place(&input, 3), (3, [8., 395., 0.5]));
    let (side, [x, y, _]) = place(&input, 1);
    assert!(x + 42. <= input[6] || y + 110. <= input[7] || y >= input[9]);
    assert!(side < 4);
}

#[no_mangle]
pub extern "C" fn toolbar_position(edge: usize) -> usize {
    let mut chosen = 1;
    floats(|data| {
        if data.len() >= 10 {
            let (side, values) = place(data, edge);
            chosen = side;
            data[..3].copy_from_slice(&values);
        }
    });
    chosen
}

// Measure from the graph, not the application window. Keep a right rail
// below the native controls. If a tall panel fills that edge, use the free
// side temporarily without changing the user's saved preference.
#[no_mangle]
pub extern "C" fn host_rail(right: bool) -> u32 {
    floats(|v| {
        if v.len() < 7 {
            return 0;
        }
        let [width, height, left, top, end, bottom, rail] = [v[0],v[1],v[2],v[3],v[4],v[5],v[6]];
        let panel = end > left && bottom > top;
        let clear_left = !panel || left >= 56. || end <= 12. || bottom <= 76. || top >= 84. + rail;
        let below = if panel { bottom + 12. } else { 80. };
        let fits = |y: f64| width >= 56. && y + rail + 8. <= height;
        if right && fits(below) {
            v[0] = below;
            2
        } else if clear_left && fits(80.) {
            v[0] = 80.;
            1
        } else if fits(below) {
            v[0] = below;
            2
        } else if width>=56. && height>=52. && (!panel||left>=56.||end<=12.) {
            // A short split is still a usable graph. Scroll the avatar column
            // rather than discarding every host when the last icon would clip.
            v[0]=(height-rail-16.).clamp(8.,80.);
            1
        } else if width>=56. && below+44.<=height {
            v[0]=below;
            2
        } else {
            // No room on either side. Do not cover native input controls.
            v[0] = below;
            0
        }
    })
}

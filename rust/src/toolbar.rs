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
                let offset = if hi > lo {
                    (along - lo) / (hi - lo)
                } else {
                    0.
                };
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

    // Vary the visible height independently of the leaf height. Every
    // visible row includes More and stays within the owner viewport.
    for w in [130_f64, 200., 270., 1147.] {
        for h in [40_f64, 72., 109., 110., 144., 300., 953.] {
            for offset in [0., 0.5, 1.] {
                let host = json!({"left":56.,"top":78.,"right":56.+w,"bottom":1200.});
                let viewport = json!({"left":0.,"top":0.,"right":56.+w,"bottom":78.+h});
                let b = visible_frame(&json!({"host":host,"viewport":viewport}));
                let horizontal = b["horizontal"] == true;
                let bw = if horizontal { 110. } else { 42. };
                let bh = if horizontal { 42. } else { 110. };
                let (_, [x, y, _]) = place(&[w, h, bw, bh, offset, 0., 0., 0., 0., 0.], 1);
                let frame = json!({"left":56.+x,"top":78.+y,"right":56.+x+bw,"bottom":78.+y+bh});
                let eye = json!({"left":61.+x,"top":83.+y,"right":93.+x,"bottom":115.+y});
                let layout = shortcuts(
                    &json!({"viewport":viewport,"host":host,"bar":frame,"eye":eye,"count":5}),
                );
                let v = |k: &str| layout[k].as_f64().unwrap();
                let buttons = v("visible") + 1.;
                let extent = 2.
                    + v("padX") * 2.
                    + v("size") * buttons
                    + 3. * (buttons - 1.)
                    + if buttons > 1. { 8. } else { 0. };
                let high = 2. + v("padY") * 2. + v("size");
                let left = v("x") - if layout["left"] == true { 0. } else { extent };
                let top = v("y") - if layout["up"] == true { high } else { 0. };
                assert!(
                    left >= 0. && left + extent <= w && top >= 0. && top + high <= h,
                    "{w}x{h} {layout}"
                );
                if w == 1147. && h == 953. {
                    assert_eq!(buttons, 6.)
                }
                if h < 110. {
                    assert_eq!(buttons, 1.)
                }
            }
        }
    }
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
        let [width, height, left, top, end, bottom, rail] =
            [v[0], v[1], v[2], v[3], v[4], v[5], v[6]];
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
        } else if width >= 56. && height >= 52. && (!panel || left >= 56. || end <= 12.) {
            // A short split is still a usable graph. Scroll the avatar column
            // rather than discarding every host when the last icon would clip.
            v[0] = (height - rail - 16.).clamp(8., 80.);
            1
        } else if width >= 56. && below + 44. <= height {
            v[0] = below;
            2
        } else {
            // No room on either side. Do not cover native input controls.
            v[0] = below;
            0
        }
    })
}

// Graph-relative geometry in CSS pixels. The graph can be a split or a
// separate Obsidian window. Never lay out against the whole desktop.
use serde_json::{json, Value};

#[derive(Clone, Copy)]
struct Bounds {
    l: f64,
    t: f64,
    r: f64,
    b: f64,
}
impl Bounds {
    fn rect(v: &Value) -> Self {
        let n = |k: &str| v[k].as_f64().unwrap_or_default();
        Self {
            l: n("left"),
            t: n("top"),
            r: n("right"),
            b: n("bottom"),
        }
    }
    fn width(self) -> f64 {
        (self.r - self.l).max(0.)
    }
    fn height(self) -> f64 {
        (self.b - self.t).max(0.)
    }
    fn intersect(self, other: Self) -> Self {
        Self {
            l: self.l.max(other.l),
            r: self.r.min(other.r),
            t: self.t.max(other.t),
            b: self.b.min(other.b),
        }
    }
}
fn clamp(value: f64, low: f64, high: f64) -> f64 {
    value.clamp(low, high.max(low))
}

pub(crate) fn visible_frame(a: &Value) -> Value {
    let host = Bounds::rect(&a["host"]);
    let view = host.intersect(Bounds::rect(&a["viewport"]));
    let horizontal = view.height() < 110. && view.width() >= view.height();
    let span = if horizontal {
        view.width()
    } else {
        view.height()
    };
    let cross = if horizontal {
        view.height()
    } else {
        view.width()
    };
    let button = ((span - 14.) / 3.).min(cross - 10.).floor().clamp(1., 32.);
    json!({"x":view.l-host.l,"y":view.t-host.t,"width":view.width(),"height":view.height(),
        "horizontal":horizontal,"button":button})
}

pub(crate) fn shortcuts(a: &Value) -> Value {
    let host = Bounds::rect(&a["host"]);
    let view = host.intersect(Bounds::rect(&a["viewport"]));
    let eye = Bounds::rect(&a["eye"]);
    let bar = Bounds::rect(&a["bar"]);
    let cards = Bounds::rect(&a["cards"]);
    let left = bar.l - view.l < view.r - bar.r;
    let pad_x = 8_f64.min(((view.width() - 46.) / 2.).max(0.));
    let pad_y = 8_f64.min(((view.height() - 40.) / 2.).max(0.));
    let (l, r) = (view.l + pad_x, view.r - pad_x);
    let (t, b) = (view.t + pad_y, view.b - pad_y);
    let height = (b - t).clamp(0., 40.);
    let mut y = clamp(eye.t, t, b - height);
    let mut edge = if left { bar.r + 6. } else { bar.l - 6. };
    // Align alongside the eye, avoiding the active avatar rail where possible.
    let center = (view.l + view.r) * 0.5;
    if cards.height() > 0. && cards.width() > 0. && cards.t < y + height + 6. && cards.b > y - 6. {
        if left && cards.r < center {
            edge = edge.max(cards.r + 6.)
        }
        if !left && cards.l > center {
            edge = edge.min(cards.l - 6.)
        }
    }
    let mut room = if left { r - edge } else { edge - l };
    if room < 46. {
        // With no room beside the rail, use a free row above or below it.
        if bar.b + 6. + height <= b || bar.t - 6. - height >= t {
            y = if bar.b + 6. + height <= b {
                bar.b + 6.
            } else {
                bar.t - 6. - height
            };
            edge = if left { l } else { r };
            room = r - l;
        } else {
            // Very small panes still expose More at the eye. Opening the
            // drawer is temporary and must not change the saved toolbar edge.
            edge = if left {
                r.min((bar.r + 6.).max(l))
            } else {
                l.max((bar.l - 6.).min(r))
            };
            room = if left { r - edge } else { edge - l };
            if room < 46. {
                edge = if left { l } else { r };
                room = r - l;
            }
        }
    }
    let up = y - t > b - y - height;
    let anchor = if up { y + height } else { y };
    let available = if up { anchor - t } else { b - anchor };
    // One fixed row. Reserve More first, including its separator and gaps.
    let count = a["count"].as_u64().unwrap_or_default() as usize;
    let horizontal_padding = 8_f64.min(((room - 30.) / 2.).max(0.)).floor();
    let vertical_padding = 5_f64.min(((height - 30.) / 2.).max(0.)).floor();
    let inside = room - 2. - 2. * horizontal_padding;
    let size = 28_f64
        .min(inside)
        .min(height - 2. - 2. * vertical_padding)
        .floor()
        .max(1.);
    let slots = if view.height() < 110. {
        0
    } else {
        ((inside - size - 8.) / (size + 3.)).floor().max(0.) as usize
    };
    let visible = slots.min(count);
    json!({"x":edge-host.l,"y":anchor-host.t,"left":left,"up":up,"room":room.max(0.).floor(),
        "height":available.max(0.).floor(),"visible":visible,"size":size,"padX":horizontal_padding,
        "padY":vertical_padding})
}

pub(crate) fn popover(a: &Value) -> Value {
    let view = Bounds::rect(&a["viewport"]);
    let anchor = Bounds::rect(&a["anchor"]);
    let width = a["width"].as_f64().unwrap_or(0.);
    let height = a["height"].as_f64().unwrap_or(0.);
    let gap = 8.;
    let top = view.t + gap;
    let end = view.b - gap - height;
    let mut y = anchor.b + gap;
    if y > end && anchor.t - gap - height >= top {
        y = anchor.t - gap - height
    }
    let mut x = (anchor.l + anchor.r - width) / 2.;
    if y > end {
        if anchor.l - gap - width >= view.l + gap {
            x = anchor.l - gap - width
        } else if anchor.r + gap + width <= view.r - gap {
            x = anchor.r + gap
        }
    }
    json!({"x":clamp(x,view.l+gap,view.r-gap-width).round(),"y":clamp(y,top,end).round()})
}

//! Numerical health model and overlay geometry. Keys are ordered by
//! HEALTH_CHECK_IDS then writeConflict and other.
use crate::{
    bridge::{floats, text, words},
    motion::{out, range, unit},
};
use std::f64::consts::{PI, TAU};

const WEIGHTS: [f64; 12] = [14., 12., 10., 12., 12., 12., 10., 40., 40., 22., 30., 8.];
const DIM: [usize; 12] = [0, 0, 2, 1, 1, 4, 3, 5, 5, 4, 4, 6];

#[no_mangle]
pub extern "C" fn issue_code(n: usize) -> usize {
    text(|v| {
        let t = &v[..n];
        let prefix = |p: &[u8]| n >= p.len() && t.iter().zip(p).all(|(&u, &b)| u == b as u16);
        let eq = |p: &[u8]| n == p.len() && prefix(p);
        if prefix(b"broken-link") {
            0
        } else if eq(b"missing-attachment") {
            1
        } else if eq(b"orphan-node") {
            2
        } else if eq(b"empty-note") {
            3
        } else if prefix(b"yaml") || eq(b"control-chars") {
            4
        } else if prefix(b"duplicate") {
            5
        } else if eq(b"secret-risk") {
            7
        } else {
            11
        }
    })
}

#[no_mangle]
pub extern "C" fn statuses(n: usize) {
    floats(|v| {
        for row in v[..n * 26].chunks_exact_mut(26) {
            let mut loss = 0.;
            let mut radar = [0_f64; 7];
            for i in 0..12 {
                let k = row[i].max(row[i + 12]);
                row[i] = k;
                if k > 0. {
                    loss += WEIGHTS[i] + (k - 1.).min(3.) * 4.;
                    radar[DIM[i]] += (WEIGHTS[i] / 40. + (k - 1.) * 0.1).min(1.);
                }
            }
            row[12] = (100.5 - loss).floor().max(5.);
            for j in 0..6 {
                row[13 + j] = (1. - radar[j]).max(0.12);
            }
            row[19] = if row[25] != 0. {
                3.
            } else if row[24] != 0. || row[10] != 0. {
                2.
            } else {
                1.
            };
        }
    })
}

#[no_mangle]
pub extern "C" fn finding_tier(protected: bool, mask: u32) -> u32 {
    if protected {
        3
    } else if mask & (1 | 2 | 16 | 32 | 128 | 256 | 512) != 0 {
        2
    } else {
        1
    }
}
#[no_mangle]
pub extern "C" fn health_score(pending: f64, total: f64) -> f64 {
    if total > 0. {
        (100. - pending / total * 100.).round().max(0.)
    } else {
        100.
    }
}
#[no_mangle]
pub extern "C" fn amber(score: f64) -> f64 {
    if score.is_finite() {
        unit((80. - score) / 40.)
    } else {
        0.
    }
}
#[no_mangle]
pub extern "C" fn interpolate(a: f64, b: f64, t: f64, duration: f64) -> f64 {
    a + (b - a) * unit(t / duration)
}

#[no_mangle]
pub extern "C" fn heat(n: usize, bots: usize, now: f64, range: f64) {
    floats(|v| {
        let max = v[n..n + bots].iter().fold(2_f64, |a, &b| a.max(b));
        for p in &mut v[..n] {
            let age = now - *p;
            *p = if age < 0. || age > range {
                0.
            } else {
                ((1. - age / range) * max).max(0.5)
            };
        }
    })
}

#[no_mangle]
pub extern "C" fn calendar(count: usize) {
    floats(|v| {
        let mut counts = [0_f64; 35];
        let mut latest = [-1_f64; 35];
        let mut which = [-1_f64; 35];
        let mut max = 1_f64;
        for i in 0..count {
            let time = v[36 + i];
            if !time.is_finite() || time < v[0] || time >= v[35] {
                continue;
            }
            let k = v[..36].partition_point(|&x| x <= time) - 1;
            counts[k] += 1.;
            max = max.max(counts[k]);
            if time >= latest[k] {
                latest[k] = time;
                which[k] = i as f64;
            }
        }
        for k in 0..35 {
            let r = counts[k] / max;
            v[k * 3] = counts[k];
            v[k * 3 + 1] = which[k];
            v[k * 3 + 2] = if r > 0.72 {
                4.
            } else if r > 0.42 {
                3.
            } else if r > 0.18 {
                2.
            } else if r > 0. {
                1.
            } else {
                0.
            };
        }
    })
}

#[no_mangle]
pub extern "C" fn verified(total: usize, before: usize, after: usize) -> usize {
    words(|v| {
        let mut delta = vec![0_i32; total];
        for (i, &idx) in v[..before + after].iter().enumerate() {
            if let Some(count) = delta.get_mut(idx as usize) {
                *count += if i < before { 1 } else { -1 }
            }
        }
        let mut n = 0;
        for (i, &d) in delta.iter().enumerate() {
            if d > 0 {
                v[n] = i as u32;
                n += 1
            }
        }
        n
    })
}

#[no_mangle]
pub extern "C" fn activity(n: usize, now: f64, window: f64) {
    floats(|v| {
        let mut bars = [0_f64; 8];
        let mut peak = 1_f64;
        for &time in &v[..n] {
            let age = now - time;
            if age >= 0. && age < window {
                let k = 7 - ((age / window * 8.) as usize).min(7);
                bars[k] += 1.;
                peak = peak.max(bars[k]);
            }
        }
        for i in 0..8 {
            v[i] = bars[i] / peak;
        }
    })
}

#[no_mangle]
pub extern "C" fn card(
    ax: f64,
    ay: f64,
    w: f64,
    h: f64,
    vw: f64,
    vh: f64,
    cx: f64,
    cy: f64,
    r: f64,
    n: usize,
) {
    floats(|v| {
        let mut best = (f64::INFINITY, 12., 12.);
        for i in 0..4 {
            let x = if i % 2 == 0 { ax + 18. } else { ax - w - 18. };
            let y = if i < 2 { ay + 12. } else { ay - h - 12. };
            let left = range(x, 12., vw - w - 12.);
            let top = range(y, 12., vh - h - 12.);
            let mut cost = i as f64 * 0.5 + ((left - x).abs() + (top - y).abs()) * 0.05;
            let inside = |x: f64, y: f64, r: f64| {
                x + r > left && x - r < left + w && y + r > top && y - r < top + h
            };
            if inside(ax, ay, 8.) {
                cost += 1000.;
            }
            if r >= 0. && inside(cx, cy, r) {
                cost += 500.;
            }
            for p in v[..n * 2].chunks_exact(2) {
                if inside(p[0], p[1], 0.) {
                    cost += 1.;
                }
            }
            if cost < best.0 {
                best = (cost, left, top);
            }
        }
        v[0] = best.1;
        v[1] = best.2;
    })
}

#[no_mangle]
pub extern "C" fn ripple(ms: f64, r: f64, duration: f64) -> bool {
    if ms < 0. || ms >= duration {
        return false;
    }
    let u = ms / duration;
    out(&[r * (1. + 3. * u), 0.8 * (1. - u)]);
    true
}
#[no_mangle]
pub extern "C" fn spiral(x: f64, y: f64, r: f64) {
    floats(|v| {
        for i in 0..=24 {
            let u = i as f64 / 24.;
            let angle = u * TAU * 1.15;
            let radius = r + u * 3.;
            v[2 * i] = x + angle.cos() * radius;
            v[2 * i + 1] = y + angle.sin() * radius;
        }
    })
}

#[no_mangle]
pub extern "C" fn rings(a: f64, b: f64, c: f64) {
    let sum = a + b + c;
    let mut angle = -PI / 2.;
    floats(|v| {
        for (i, n) in [a, b, c].into_iter().enumerate() {
            let span = n / sum * TAU;
            let gap = (span / 4.).min(0.08);
            v[2 * i] = angle + gap;
            v[2 * i + 1] = angle + span - gap;
            angle += span;
        }
    })
}

#[no_mangle]
pub extern "C" fn particle(x: f64, y: f64, bx: f64, by: f64, u: f64) {
    let e = u * u;
    let (dx, dy) = (bx - x, by - y);
    let swirl = (u * PI).sin() * 0.12;
    out(&[
        x + dx * e - dy * swirl,
        y + dy * e + dx * swirl,
        if u > 0.85 { (1. - u) / 0.15 } else { 0.95 },
    ]);
}

/// Key ranks are the host's UTF-16 order. A stable permutation preserves
/// Obsidian object identities and first occurrence on equal keys.
#[no_mangle]
pub extern "C" fn ranked(n: usize, dedupe: bool, limit: usize) -> usize {
    use std::collections::HashSet;
    floats(|v| {
        let mut seen = HashSet::new();
        let mut ids: Vec<_> = (0..n)
            .filter(|&i| !dedupe || seen.insert(v[3 * i + 2] as u32))
            .collect();
        ids.sort_by(|&a, &b| {
            v[3 * a]
                .total_cmp(&v[3 * b])
                .then_with(|| v[3 * b + 1].total_cmp(&v[3 * a + 1]))
                .then_with(|| v[3 * a + 2].total_cmp(&v[3 * b + 2]))
        });
        ids.truncate(limit);
        for (i, &index) in ids.iter().enumerate() {
            v[i] = index as f64;
        }
        ids.len()
    })
}

#[no_mangle]
pub extern "C" fn touch_window(n: usize, ts: f64, requested: f64) -> usize {
    let window = if requested == 0. || requested.is_nan() {
        15000.
    } else {
        requested.max(1000.)
    };
    floats(|v| {
        let (mut low, mut high, mut count) = (ts, ts, 0);
        for i in 0..n {
            let t = v[3 + i * 2];
            if (ts - t).abs() <= window && v[4 + i * 2] == 0. {
                low = low.min(t);
                high = high.max(t);
                v[3 + count] = i as f64;
                count += 1;
            }
        }
        v[..3].copy_from_slice(&[low, high, window]);
        count
    })
}

#[no_mangle]
pub extern "C" fn admitted(n: usize, now: f64, hold: f64, ignore_older: bool) -> usize {
    floats(|v| {
        let mut count = 0;
        for i in 0..n {
            let live = if ignore_older {
                now - v[i] <= hold
            } else {
                v[i] <= now
            };
            if live {
                v[count] = i as f64;
                count += 1
            }
        }
        count
    })
}

#[no_mangle]
pub extern "C" fn recurrence(paths: usize, fixes: usize, issues: usize) -> usize {
    use std::collections::HashSet;
    words(|v| {
        let codes: HashSet<_> = v[paths..paths + 2 * fixes]
            .chunks_exact(2)
            .map(|p| (p[0], p[1]))
            .collect();
        let mut matched = vec![false; paths];
        let mut order = Vec::new();
        for p in v[paths + 2 * fixes..paths + 2 * fixes + 2 * issues].chunks_exact(2) {
            let i = p[0] as usize;
            if i < paths && !matched[i] && codes.contains(&(p[0], p[1])) {
                matched[i] = true;
                order.push(i);
            }
        }
        // 0 cleared, 1 stays active, 2 newly recurring.
        for (i, &seen) in matched.iter().enumerate() {
            v[i] = if !seen {
                0
            } else if v[i] == 0 {
                2
            } else {
                1
            };
        }
        for (j, &i) in order.iter().enumerate() {
            v[paths + j] = i as u32;
        }
        order.len()
    })
}
#[no_mangle]
pub extern "C" fn repair_batch(n: usize, limit: f64) -> usize {
    use std::collections::HashSet;
    words(|v| {
        let mut seen = HashSet::new();
        let mut count = 0;
        for i in 0..n {
            let id = v[i];
            if id == u32::MAX || (!seen.contains(&id) && seen.len() as f64 >= limit) {
                continue;
            }
            seen.insert(id);
            v[count] = i as u32;
            count += 1;
        }
        count
    })
}

#[no_mangle]
pub extern "C" fn incoming(n: usize, edges: usize, allow_self: bool) {
    words(|v| {
        let (counts, pairs) = v.split_at_mut(n);
        counts.fill(0);
        for p in pairs[..2 * edges].chunks_exact(2) {
            if allow_self || p[0] != p[1] {
                counts[p[1] as usize] += 1;
            }
        }
    })
}

pub(crate) fn hint(path: &str, items: &[serde_json::Value]) -> String {
    let base = path
        .get(path.len().saturating_sub(3)..)
        .filter(|s| s.eq_ignore_ascii_case(".md"))
        .map(|_| &path[..path.len() - 3])
        .unwrap_or(path);
    let detail = items
        .iter()
        .filter_map(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .take(8)
        .collect::<Vec<_>>()
        .join("; ");
    format!("[[{base}]] — {detail}")
}

/// Keep a single priority decision. The index selects the corresponding
/// host labels; no private note or alert body is needed for this pass.
pub(crate) fn alerts(input: &serde_json::Value) -> Option<serde_json::Value> {
    use serde_json::{json, Value};
    let mut chosen = Vec::new();
    for (i, row) in input.as_array()?.iter().enumerate() {
        let state = row[1].as_str().unwrap_or_default();
        let (severity, code) = match row[0].as_str()? {
            "health" => (state, ""),
            "conflict" => ("alert", ""),
            "session" if row[2] == true => ("alert", "error"),
            "session" if state == "waiting" || row[3] == true || row[4] == true => {
                ("warn", "blocked")
            }
            "port" if row[1] == false => ("warn", ""),
            "tests" if row[1] == false => ("alert", "buildFailed"),
            "tests" if row[2].as_f64().unwrap_or_default() > 0. => ("alert", "testsFailed"),
            "disk" if state == "alert" => ("alert", ""),
            "disk" | "resource" if state == "warn" => ("warn", ""),
            "platform" if state == "alert" => {
                (if row[2] == "process" { "warn" } else { "alert" }, "")
            }
            "gotcha" => (
                if row[1].as_u64()? >= 3 {
                    "warn"
                } else {
                    "info"
                },
                "",
            ),
            "similar" if row[1].as_f64().unwrap_or_default() >= 0.85 => ("info", ""),
            _ => continue,
        };
        chosen.push(json!([i, severity, code]));
    }
    Some(Value::Array(chosen))
}

#[cfg(test)]
mod alert_tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn flags_and_cutoffs() {
        let v = alerts(&json!([
            ["session", "waiting", true, true, true],
            ["tests", false, 7],
            ["process", "warn"],
            ["platform", "alert", "process"],
            ["gotcha", 2],
            ["gotcha", 3],
            ["similar", 0.849],
            ["similar", 0.85]
        ]))
        .unwrap();
        assert_eq!(
            v,
            json!([
                [0, "alert", "error"],
                [1, "alert", "buildFailed"],
                [3, "warn", ""],
                [4, "info", ""],
                [5, "warn", ""],
                [7, "info", ""]
            ])
        );
    }
}

/// Directed degree for the host's resolved graph. Attachments can be an
/// endpoint without being a report row. A self reference is not a neighbour.
#[no_mangle]
pub extern "C" fn note_degrees(n: usize, edges: usize) {
    words(|v| {
        if n > v.len()/2 || edges > (v.len()/2 - n) { return; }
        let (counts, pairs) = v.split_at_mut(2*n);
        counts.fill(0);
        for pair in pairs[..2*edges].chunks_exact(2) {
            let (a,b) = (pair[0] as usize, pair[1] as usize);
            if a == b { continue; }
            if a < n { counts[2*a+1] += 1; }
            if b < n { counts[2*b] += 1; }
        }
    })
}

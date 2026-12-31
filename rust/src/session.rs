//! Stateless operations over bounded live, synthetic and playback snapshots.
//! Native timers and UI cancellation are always owned by the embedding leaf.
use crate::bridge::{floats, text, words};
use serde_json::{json, Value};

#[no_mangle]
pub extern "C" fn timeline(n: usize, duration: f64) {
    if n == 0 {
        return;
    }
    floats(|v| {
        let first = v[0];
        let span = v[n - 1] - first;
        for (i, t) in v[..n].iter_mut().enumerate() {
            *t = if n == 1 {
                0.
            } else {
                let fraction = if span > 500. {
                    (*t - first) / span
                } else {
                    i as f64 / (n - 1) as f64
                };
                (duration * fraction + 0.5).floor()
            };
        }
    })
}
#[no_mangle]
pub extern "C" fn due(n: usize, mut cursor: usize, elapsed: f64) -> usize {
    floats(|v| {
        while cursor < n && v[cursor] <= elapsed {
            cursor += 1
        }
        cursor
    })
}

#[no_mangle]
pub extern "C" fn replay_order(n: usize, limit: usize) -> usize {
    floats(|v| {
        let mut order: Vec<usize> = (0..n).collect();
        order.sort_by(|&a, &b| v[a].total_cmp(&v[b]));
        let start = n.saturating_sub(limit);
        for (i, &j) in order[start..].iter().enumerate() {
            v[i] = j as f64
        }
        n - start
    })
}

#[no_mangle]
pub extern "C" fn heat_scores(n: usize, now: f64, window: f64) {
    floats(|v| {
        for i in 0..n {
            v[i] = if now - v[3 * i] <= window {
                v[3 * i + 1] + v[3 * i + 2] * 1.6
            } else {
                0.
            };
        }
    })
}

#[no_mangle]
pub extern "C" fn stale_sessions(n: usize, now: f64, seconds: f64) {
    let ms = seconds.max(15.) * 1000.;
    floats(|v| {
        for i in 0..n {
            let j = 3 * i;
            v[i] = if v[j] <= now {
                -1.
            } else if v[j + 2] == 0. && now - v[j + 1] >= ms {
                1.
            } else {
                0.
            };
        }
    })
}

#[no_mangle]
pub extern "C" fn eligible_reads(n: usize, now: f64, window: f64) -> usize {
    floats(|v| {
        let mut j = 0;
        for i in 0..n {
            if now - v[2 * i] <= window {
                let origin = if v[2 * i + 1] == 0. {
                    (i + 1) as f64
                } else {
                    -((i + 1) as f64)
                };
                v[j] = origin;
                j += 1;
            }
        }
        j
    })
}

#[no_mangle]
pub extern "C" fn relay(now: f64, last: f64, window: f64, same: bool) -> u32 {
    if !last.is_finite() || now < last || now - last > window {
        0
    } else if same {
        2
    } else {
        1
    }
}

#[no_mangle]
pub extern "C" fn relay_match(n: usize, now: f64) -> i32 {
    floats(|v| {
        v[..n]
            .iter()
            .position(|&t| now - t < 2500.)
            .map(|i| i as i32)
            .unwrap_or(-1)
    })
}

/// Return a stable compact set of per-path flags in the order in which the
/// host resolved its note handles. A plan and an actual target are different
/// facts, and multiple observations from one Bot do not imply a collision.
#[no_mangle]
pub extern "C" fn plan_actual(paths: usize, planned: usize, actual: usize) {
    words(|v| {
        let mut mask = vec![0_u32; paths];
        let mut owner = vec![0_u32; paths];
        for pair in v[..planned * 2].chunks_exact(2) {
            let i = pair[0] as usize;
            mask[i] |= 1;
            if pair[1] > 0 {
                if owner[i] > 0 && owner[i] != pair[1] {
                    mask[i] |= 8
                }
                owner[i] = pair[1];
            }
        }
        for pair in v[planned * 2..(planned + actual) * 2].chunks_exact(2) {
            let i = pair[0] as usize;
            if pair[1] & 3 != 0 {
                mask[i] |= 2
            }
            if pair[1] & 4 != 0 {
                mask[i] |= 4
            }
            if pair[1] & 1 != 0 && owner[i] != 0 {
                mask[i] |= 16
            }
        }
        for m in &mut mask {
            *m |= match *m & 3 {
                3 => 32,
                1 => 64,
                2 => 128,
                _ => 0,
            };
        }
        v[..paths].copy_from_slice(&mask);
    })
}

// Return non-blank records only. Keep original contents and CRLF semantics
// of the historical dispatch queue without passing the payload into JSON.
#[no_mangle]
pub extern "C" fn queue_rows(n: usize, limit: usize) -> usize {
    text(|s| {
        words(|v| {
            let mut pos = n;
            let mut k = 0;
            while k < limit && pos > 0 {
                let mut end = pos;
                let start = s[..end].iter().rposition(|&c| c == 10).map_or(0, |i| i + 1);
                if end < n && end > start && s[end - 1] == 13 {
                    end -= 1
                }
                if s[start..end].iter().any(|&u| !crate::health::space(u)) {
                    v[2 * k] = start as u32;
                    v[2 * k + 1] = end as u32;
                    k += 1;
                }
                pos = start.saturating_sub(1);
            }
            k
        })
    })
}

#[no_mangle]
pub extern "C" fn capsule_hash(n: usize) -> u32 {
    text(|s| {
        s[..n]
            .iter()
            .fold(2166136261, |h, &u| (h ^ u as u32).wrapping_mul(16777619))
    })
}

// Output is a dictionary key and a selected text source. Inputs are only
// state and presence flags; actual labels and Unicode parsing stay native.
fn capsule(state: &str, flags: u32, available: u32) -> (&'static str, u32) {
    let error = flags & 1 != 0 || state == "error";
    let stalled = flags & 4 != 0;
    let kind = if error || stalled || flags & 2 != 0 {
        "blocked"
    } else {
        match state {
            "waiting" => "waiting",
            "writing" | "coding" => "writing",
            "reading" | "searching" => "reading",
            "testing" => "testing",
            "reviewing" => "reviewing",
            _ => "active",
        }
    };
    let choice = if available & 1 != 0 {
        0
    } else if flags & 8 != 0 {
        if error || stalled {
            4
        } else if state == "waiting" {
            5
        } else {
            3
        }
    } else if available & 2 != 0 {
        1
    } else if available & 4 != 0 {
        2
    } else {
        6
    };
    (kind, choice)
}

pub(crate) fn plan(op: &str, a: &Value) -> Option<Value> {
    match op {
        "feedback" => Some(json!(match a.as_str()? {
            "delete" | "deleted" | "error" | "alert" | "conflict" => "error",
            "write" | "writing" | "create" | "created" | "modify" | "coding" | "patch" => "write",
            _ => "read",
        })),
        "capsule" => Some(json!(capsule(
            a[0].as_str()?,
            a[1].as_u64()? as u32,
            a[2].as_u64()? as u32
        ))),
        "dispatch-text" => {
            let mut result = a[0].as_str()?.to_owned();
            let rows = a[1].as_array()?;
            result.push('\n');
            for (i, row) in rows.iter().enumerate() {
                if i != 0 {
                    result.push('\n')
                }
                result.push_str(&format!(
                    "- [[{}]] (\x60{}\x60)",
                    row[0].as_str()?,
                    row[1].as_str()?
                ));
            }
            Some(Value::String(result))
        }
        "report-link" => {
            let base = a[0].as_str()?;
            let p = a[1].as_str()?;
            let stem = p
                .get(p.len().saturating_sub(3)..)
                .filter(|s| s.eq_ignore_ascii_case(".md"))
                .map(|_| &p[..p.len() - 3])
                .unwrap_or(p);
            Some(Value::String(if base.is_empty() {
                format!("[[{p}]]")
            } else if a[2].as_bool()? && stem.contains('/') {
                format!("[[{stem}|{base}]]")
            } else {
                format!("[[{base}]]")
            }))
        }
        _ => None,
    }
}

#[cfg(test)]
mod work_labels {
    use super::*;
    #[test]
    fn priorities_and_demo_fallback() {
        assert_eq!(capsule("waiting", 1, 7), ("blocked", 0));
        assert_eq!(capsule("testing", 2, 2), ("blocked", 1));
        assert_eq!(capsule("reading", 4, 4), ("blocked", 2));
        assert_eq!(capsule("waiting", 8, 6), ("waiting", 5));
        assert_eq!(capsule("writing", 8, 6), ("writing", 3));
        assert_eq!(capsule("error", 8, 0), ("blocked", 4));
        assert_eq!(capsule("coding", 0, 0), ("writing", 6));
    }
}

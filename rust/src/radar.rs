//! Parsers for the existing optional read-only radar. No OS, timer or
//! network APIs here. Unknown measurements stay distinct from zero.
use crate::bridge::{floats, text};
use serde_json::{json, Value};
use std::collections::HashMap;

fn ports(rows: &[Value]) -> Vec<Value> {
    let mut out = Vec::new();
    for raw in rows.iter().filter_map(Value::as_str) {
        let s = raw.trim();
        let tail = s.trim_start_matches(|c: char| c.is_ascii_digit());
        let digits = s.len() - tail.len();
        if digits == 0 || digits > 5 {
            continue;
        }
        let Ok(port) = s[..digits].parse::<u16>() else {
            continue;
        };
        if port == 0 {
            continue;
        }
        let label = if tail.is_empty() {
            port.to_string()
        } else {
            let Some(l) = tail.trim_start().strip_prefix([':', '=']) else {
                continue;
            };
            if l.trim().is_empty() || l.trim().contains(['\r', '\n']) {
                continue;
            }
            l.trim().to_string()
        };
        out.push(json!({"port":port,"label":label}));
    }
    out
}

fn channels(a: &Value) -> Option<Value> {
    let mut order = Vec::new();
    let mut by: HashMap<&str, (f64, f64, Vec<&str>)> = HashMap::new();
    for e in a[0].as_array()? {
        let name = e["channel"].as_str()?;
        let row = by.entry(name).or_insert_with(|| {
            order.push(name);
            (0., f64::NEG_INFINITY, Vec::new())
        });
        row.0 += e["count"].as_f64()?;
        row.1 = row.1.max(e["ts"].as_f64()?);
        let label = e["kind"].as_str()?;
        if row.2.len() < 4 && !row.2.contains(&label) {
            row.2.push(label)
        }
    }
    let now = a[1].as_f64()?;
    let duration = a[2].as_f64()?;
    Some(Value::Array(
        order
            .into_iter()
            .map(|name| {
                let (count, last, kinds) = &by[name];
                json!({"id":format!("channel:{name}"),"kind":"channel","name":name,
            "status":if now-last<=duration{"active"}else{"dormant"},"badge":count.to_string(),
            "detail":kinds.join(", "),"health":null})
            })
            .collect(),
    ))
}

pub(crate) fn plan(op: &str, a: &Value) -> Option<Value> {
    match op {
        "ports" => Some(Value::Array(ports(a.as_array()?))),
        "channels" => channels(a),
        "tests" => {
            let (mut n, mut pass, mut fail) = (a[0].as_f64(), a[1].as_f64(), a[2].as_f64());
            pass = pass.or(a[3].as_f64());
            n = n.or(a[4].as_f64());
            if let (None, Some(t), Some(ok)) = (fail, n, pass) {
                fail = Some((t - ok).max(0.))
            }
            if let (None, Some(ok), Some(bad)) = (n, pass, fail) {
                n = Some(ok + bad)
            }
            let rate = n
                .filter(|&x| x > 0.)
                .and_then(|t| pass.map(|k| (k / t * 1000.).round() / 10.));
            let build = if a[5].as_bool()? {
                Some(false)
            } else if a[6].as_bool()? {
                Some(true)
            } else {
                None
            };
            Some(json!({"tests":n,"pass":pass,"fail":fail,"passRate":rate,"buildOk":build}))
        }
        "github" => {
            let (repo, ci, release) = (a[0].as_str()?, a[1].as_str()?, a[2].as_str()?);
            let (prs, issues) = (a[3].as_f64()?, a[4].as_f64()?);
            let failed = ["fail", "error", "cancel"].iter().any(|w| ci.contains(w));
            let mut detail = format!("PR {prs} · Issue {issues}");
            if !ci.is_empty() {
                detail.push_str(&format!(" · CI {ci}"))
            }
            if !release.is_empty() {
                detail.push_str(" · ");
                detail.push_str(release)
            }
            let status = if failed {
                "alert"
            } else if prs + issues > 0. || matches!(ci, "pending" | "in_progress") {
                "active"
            } else {
                "dormant"
            };
            Some(
                json!({"id":format!("github:{repo}"),"kind":"github","name":repo,"status":status,
                "badge":if failed{"CI".to_owned()}else{(prs+issues).to_string()},"detail":detail,
                "health":if failed{Some(0)}else if matches!(ci,"success"|"passed"){Some(1)}else{None}}),
            )
        }
        _ => None,
    }
}

#[no_mangle]
pub extern "C" fn git_status(n: usize) {
    let mut found = [0.; 6];
    text(|s| {
        let mut start = 0;
        for row in s[..n].split(|&u| u == 10) {
            let line = row.strip_suffix(&[13]).unwrap_or(row);
            if line.starts_with(&[35, 35, 32]) {
                found[4] = (start + 3) as f64;
                found[5] = (start
                    + line
                        .windows(3)
                        .position(|v| v == [46, 46, 46])
                        .unwrap_or(line.len())) as f64;
            } else if line.len() >= 3 {
                found[0] += 1.;
                if line[..2] == [63, 63] {
                    found[3] += 1.
                } else {
                    if !matches!(line[0], 32 | 63) {
                        found[1] += 1.
                    }
                    if !matches!(line[1], 32 | 63) {
                        found[2] += 1.
                    }
                }
            }
            start += row.len() + 1;
        }
    });
    crate::motion::out(&found)
}

#[no_mangle]
pub extern "C" fn resources(
    cpu: f64,
    mem: f64,
    disk: f64,
    cpu_warn: f64,
    mem_warn: f64,
    disk_warn: f64,
    disk_alert: f64,
) {
    let level = |x: f64, w: f64| {
        if x.is_nan() {
            0_f64
        } else if x >= w {
            2.
        } else {
            1.
        }
    };
    let c = level(cpu, cpu_warn);
    let m = level(mem, mem_warn);
    let d = if disk.is_nan() {
        0.
    } else if disk <= disk_alert {
        3.
    } else if disk <= disk_warn {
        2.
    } else {
        1.
    };
    crate::motion::out(&[c, m, d, c.max(m).max(d)]);
}
#[no_mangle]
pub extern "C" fn cpu_times(n: usize) {
    floats(|v| {
        let (mut idle, mut total) = (0., 0.);
        for p in v[..5 * n].chunks_exact(5) {
            idle += p[3];
            total += p[0] + p[1] + p[2] + p[3] + p[4];
        }
        v[0] = idle;
        v[1] = total;
    })
}
#[no_mangle]
pub extern "C" fn usage(idle: f64, total: f64) -> f64 {
    if total <= 0. {
        return -1.;
    }
    (((1. - idle / total) * 1000.).round() / 10.).clamp(0., 100.)
}

#[no_mangle]
pub extern "C" fn changed_files(n: usize) -> usize {
    floats(|v| {
        let mut k = 0;
        for i in 0..n {
            let j = i * 4;
            let new = v[j + 2].is_nan();
            if new || v[j] > v[j + 2] || v[j + 1] != v[j + 3] {
                v[k] = if new {
                    (i + 1) as f64
                } else {
                    -((i + 1) as f64)
                };
                k += 1;
            }
        }
        k
    })
}
#[no_mangle]
pub extern "C" fn host_online(online: bool, seen: f64, now: f64, seconds: f64) -> bool {
    online && (!seen.is_finite() || now - seen <= seconds * 1000.)
}
#[no_mangle]
pub extern "C" fn radar_verdict(
    worst: usize,
    known: bool,
    failed: bool,
    port_down: bool,
    platform_error: bool,
) -> usize {
    let test = if !known {
        0
    } else if failed {
        3
    } else {
        1
    };
    worst
        .max(test)
        .max(if port_down || platform_error { 2 } else { 0 })
}

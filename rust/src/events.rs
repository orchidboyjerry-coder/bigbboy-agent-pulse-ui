//! HTTP policy and normalized Bot events. Never receive an authorization
//! header, token, URL query or raw tool payload.
use crate::bridge::words;
use serde_json::{json, Value};
fn route(a: &Value) -> Value {
    let verb = a[0].as_str().unwrap_or_default();
    let path = a[1].as_str().unwrap_or_default();
    let origin = a[2].as_str().unwrap_or_default();
    let allow = matches!(origin, "app://obsidian.md" | "capacitor://localhost")
        || ["http://localhost", "http://127.0.0.1"].iter().any(|p| {
            origin.strip_prefix(p).is_some_and(|rest| {
                rest.is_empty()
                    || rest.strip_prefix(':').is_some_and(|s| {
                        !s.is_empty()
                            && s.bytes().all(|b| b.is_ascii_digit())
                            && s.parse::<u16>().is_ok()
                    })
            })
        });
    let required = verb == "POST" || matches!(path, "/telemetry" | "/graph/context" | "/stream");
    let (name, bytes) = match (verb, path) {
        ("OPTIONS", _) => ("options", 0),
        ("GET", "/health") => ("health", 0),
        ("GET", "/agents") => ("agents", 0),
        ("GET", "/telemetry") => ("telemetry", 0),
        ("GET", "/graph/context") => ("context", 0),
        ("GET", "/stream") => ("stream", 0),
        ("POST", "/agents/sync") => ("sync", 2097152),
        ("POST", "/event") => ("event", 524288),
        ("POST", "/events/batch") => ("batch", 1048576),
        _ => ("missing", 0),
    };
    json!([name, required, bytes, allow])
}
fn state(raw: &str, dir: &str) -> &'static str {
    match raw {
        "idle" | "done" | "finished" | "complete" | "completed" | "clear" | "end" => "idle",
        "thinking" | "think" | "reasoning" | "planning" => "thinking",
        "coding" | "code" | "building" | "compiling" | "running" => "coding",
        "searching" | "search" | "query" => "searching",
        "reading" | "read" | "input" => "reading",
        "writing" | "write" | "output" | "edit" | "editing" => "writing",
        "testing" | "test" => "testing",
        "reviewing" | "review" => "reviewing",
        "waiting" | "wait" | "approval" => "waiting",
        "error" | "fail" | "failed" | "blocked" => "error",
        _ => match dir {
            "read" => "reading",
            "bidirectional" => "reviewing",
            "none" => "thinking",
            "write" => "writing",
            _ => "unknown",
        },
    }
}

fn normalized(a: &Value) -> Option<Value> {
    let phase = match a[0].as_str()? {
        x @ ("start" | "progress" | "done" | "error") => x,
        _ => "",
    };
    let mut raw = a[1].as_str()?;
    if raw.is_empty() && !a[8].as_bool()? {
        raw = match phase {
            "done" => "idle",
            "error" => "error",
            _ => a[2].as_str()?,
        };
    }
    let dir = a[3].as_str()?;
    let mut state = state(raw, dir);
    if state == "unknown" && a[5].as_u64().unwrap_or(0) != 0 { state = "writing"; }
    if state == "unknown" && a[4].as_u64().unwrap_or(0) != 0 { state = "reading"; }
    let input = a[4].as_u64()?;
    let output = a[5].as_u64()?;
    let extras = a[6].as_array()?;
    let explicit = dir == "write" || state == "writing";
    let write = explicit || output != 0;
    let none = state == "unknown" || matches!(state, "thinking" | "coding" | "waiting")
        && input == 0
        && output == 0
        && extras.is_empty();
    let mut targets = Vec::new();
    let mut reads = Vec::new();
    let mut writes = Vec::new();
    if input != 0 {
        reads.push(input);
        targets.push(input)
    }
    if output != 0 {
        writes.push(output);
        if output != input {
            targets.push(output)
        }
    }
    let mut seen = std::collections::HashSet::new();
    for id in extras.iter().filter_map(Value::as_u64) {
        if state == "unknown" || id == 0 || !seen.insert(id) {
            continue;
        }
        if id != input && id != output {
            targets.push(id)
        }
        if explicit {
            if id != input && id != output {
                writes.push(id)
            }
        } else if id != input {
            reads.push(id)
        }
    }
    Some(json!([
        state,
        phase,
        if none {
            "none"
        } else if write {
            "write"
        } else {
            "read"
        },
        write,
        state == "error" || phase == "error" || a[7].as_bool()?,
        reads,
        writes,
        targets
    ]))
}

pub(crate) fn plan(op: &str, a: &Value) -> Option<Value> {
    match op {
        "route" => Some(route(a)),
        "bot-state" => Some(Value::from(state(a[0].as_str()?, a[1].as_str()?))),
        "normalize" => normalized(a),
        "stream" => {
            let mut obj = serde_json::Map::new();
            for key in [
                "type",
                "ts",
                "node",
                "done",
                "total",
                "count",
                "bot_id",
                "state",
                "target_path",
            ] {
                if matches!(
                    a.get(key),
                    Some(Value::Number(_) | Value::String(_) | Value::Null)
                ) {
                    obj.insert(key.into(), a[key].clone());
                }
            }
            Some(Value::Object(obj))
        }
        _ => None,
    }
}

#[no_mangle]
pub extern "C" fn accepted(n: usize) -> usize {
    words(|v| {
        let mut count = 0;
        for i in 0..n {
            if v[i] > 0 {
                v[count] = i as u32;
                count += 1
            }
        }
        count
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_origins_only() {
        for origin in [
            "app://obsidian.md",
            "capacitor://localhost",
            "http://localhost:3000",
            "http://127.0.0.1:80",
        ] {
            assert_eq!(
                route(&json!(["POST", "/event", origin])),
                json!(["event", true, 524288, true])
            );
        }
        assert_eq!(
            route(&json!(["GET", "/stream", "http://localhost.invalid"]))[3],
            false
        );
    }
}

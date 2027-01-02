//! OTLP/HTTP logs, restricted to metadata. Skip LogRecord.body, prompt,
//! tool outputs, traces and resource attributes, including account fields.
//! Wire numbers follow the public OpenTelemetry Protocol Logs v1 schema.
use crate::bridge::{bytes_mut, write_result};
use serde_json::{json, Value as V};
fn allowed(key: &str) -> bool {
    matches!(
        key,
        "event.name"
            | "event_name"
            | "request_id"
            | "response_id"
            | "span_id"
            | "skill_name"
            | "skillName"
            | "parent_session_id"
            | "session.id"
            | "session_id"
            | "sessionId"
            | "turn_id"
            | "prompt_id"
            | "tool_call_id"
            | "tool_use_id"
            | "invocation_id"
            | "tool_name"
            | "operation"
            | "lines"
            | "file_path"
            | "filePath"
            | "model"
            | "model_name"
            | "duration_ms"
            | "success"
            | "status"
            | "decision"
            | "decision_source"
            | "cost_usd"
            | "input_tokens"
            | "output_tokens"
            | "total_tokens"
            | "total_token_count"
            | "input_token_count"
            | "candidates_token_count"
            | "cached_input_tokens"
    )
}
fn varint(buf: &mut &[u8]) -> Option<u64> {
    let mut n = 0u64;
    for i in (0..64).step_by(7) {
        let (&b, rest) = buf.split_first()?;
        *buf = rest;
        if i == 63 && b > 1 {
            return None;
        }
        n |= ((b & 127) as u64) << i;
        if b < 128 {
            return Some(n);
        }
    }
    None
}
fn take<'a>(buf: &mut &'a [u8], len: usize) -> Option<&'a [u8]> {
    if len > buf.len() {
        return None;
    }
    let (a, b) = buf.split_at(len);
    *buf = b;
    Some(a)
}
fn fields(mut buf: &[u8], mut f: impl FnMut(u64, u64, &[u8]) -> Option<()>) -> Option<()> {
    while !buf.is_empty() {
        let k = varint(&mut buf)?;
        if k < 8 {
            return None;
        }
        let (n, data) = match k & 7 {
            0 => (varint(&mut buf)?, &[][..]),
            1 => {
                let b = take(&mut buf, 8)?;
                (u64::from_le_bytes(b.try_into().ok()?), b)
            }
            2 => {
                let len = usize::try_from(varint(&mut buf)?).ok()?;
                (0, take(&mut buf, len)?)
            }
            5 => (0, take(&mut buf, 4)?),
            _ => return None,
        };
        f(k >> 3, n, data)?;
    }
    Some(())
}
fn scalar(buf: &[u8]) -> Option<V> {
    let mut value = V::Null;
    fields(buf, |k, n, b| {
        value = match k {
            1 if b.len() < 2048 => json!(std::str::from_utf8(b).ok()?),
            2 => json!(n != 0),
            3 => json!(n),
            4 => json!(f64::from_bits(n)),
            _ => V::Null,
        };
        Some(())
    })?;
    Some(value)
}
fn record(buf: &[u8]) -> Option<V> {
    let mut row = json!({});
    fields(buf, |k, n, b| {
        match k {
            1 => row["at"] = json!(n / 1_000_000),
            12 if b.len() < 128 => row["event.name"] = json!(std::str::from_utf8(b).ok()?),
            6 => {
                let (mut key, mut value) = (String::new(), Vec::new());
                fields(b, |key_tag, _, part| {
                    if key_tag == 1 && part.len() <= 64 {
                        key = std::str::from_utf8(part).ok()?.to_owned()
                    }
                    if key_tag == 2 && part.len() < 2100 {
                        value = part.to_vec()
                    }
                    Some(())
                })?;
                if allowed(&key) {
                    row[key] = scalar(&value)?
                }
            }
            _ => {}
        }
        Some(())
    })?;
    Some(row)
}
fn collect(buf: &[u8], depth: usize, output: &mut Vec<V>) -> Option<()> {
    fields(buf, |key, _, b| {
        if key == if depth == 0 { 1 } else { 2 } {
            if output.len() >= 1024 {
                return None;
            }
            if depth == 2 {
                output.push(record(b)?)
            } else {
                collect(b, depth + 1, output)?
            }
        }
        Some(())
    })
}
#[no_mangle]
pub extern "C" fn trace_otlp(len: usize) -> usize {
    let data = bytes_mut(|buf| {
        let raw = buf.get_mut(..len)?;
        let mut output = Vec::new();
        let ok = collect(raw, 0, &mut output);
        raw.fill(0);
        ok.map(|_| V::Array(output))
    });
    write_result(&data.unwrap_or(V::Null))
}

pub(crate) fn json_logs(v: &V) -> V {
    let mut out = vec![];
    for resource in crate::trace::rows(&v["resourceLogs"]) {
        for scope in crate::trace::rows(&resource["scopeLogs"]) {
            for log in crate::trace::rows(&scope["logRecords"]) {
                if out.len() >= 1024 {
                    return V::Null;
                }
                let mut row = json!({});
                let time = log["timeUnixNano"]
                    .as_u64()
                    .or_else(|| log["timeUnixNano"].as_str().and_then(|s| s.parse().ok()));
                if let Some(t) = time {
                    row["at"] = json!(t / 1_000_000)
                }
                if let Some(name) = log["eventName"].as_str().filter(|n| n.len() < 128) {
                    row["event.name"] = json!(name)
                }
                for a in crate::trace::rows(&log["attributes"]) {
                    let key = crate::trace::s(a, "key");
                    if !allowed(key) {
                        continue;
                    }
                    for ty in ["stringValue", "boolValue", "intValue", "doubleValue"] {
                        if let Some(n) = a["value"].get(ty).filter(|n| {
                            n.is_number()
                                || n.is_boolean()
                                || n.as_str().is_some_and(|s| s.len() < 2048)
                        }) {
                            row[key] = n.clone();
                            break;
                        }
                    }
                }
                out.push(row)
            }
        }
    }
    V::Array(out)
}

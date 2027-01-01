//! One local, display-only ingress. HTTP credentials never enter this module.
use serde_json::{json, Value};

const MAX_BODY: usize = 512 * 1024;
const MAX_EVENTS: usize = 128;

fn route(a: &Value) -> Value {
    let status = if a[1] != "/event" {
        404
    } else if a[0] != "POST" {
        405
    } else if a[2] != false {
        403
    } else {
        match a[3].as_str() {
            Some(
                "application/json"
                | "application/jsonl"
                | "application/x-ndjson"
                | "application/ndjson",
            ) => 200,
            _ => 415,
        }
    };
    json!([status, MAX_BODY, a[3] != "application/json"])
}

fn label(s: &Value, limit: usize) -> Option<&str> {
    let s = s.as_str()?.trim();
    (!s.is_empty() && s.len() <= limit && !s.chars().any(char::is_control)).then_some(s)
}

fn note(s: &Value) -> Option<String> {
    let p = label(s, 1024)?.replace('\\', "/");
    if p.contains(':') || p.split('/').any(|part| matches!(part, "" | "." | "..")) {
        return None;
    }
    Some(p)
}

// Forward only display data. There is no callback URL, task execution,
// authenticated identity, demo switch or access to local edits on this path.
fn event(row: &Value) -> Option<Value> {
    let obj = row.as_object()?;
    let id = label(obj.get("actor").or_else(|| obj.get("bot_id"))?, 128)?;
    if id.eq_ignore_ascii_case("local-edit")
        || ["is_test", "is_local_edit"]
            .iter()
            .any(|k| obj.get(*k).is_some_and(|v| v != false))
        || obj.contains_key("selfCheck")
    {
        return None;
    }

    let phase = obj.get("phase").map_or(Some(""), |v| label(v, 16))?;
    if !matches!(phase, "" | "start" | "progress" | "done" | "error") {
        return None;
    }
    let action = ["state", "activity", "status", "action", "stage"]
        .iter()
        .find_map(|k| obj.get(*k))
        .map_or(Some(""), |v| label(v, 384))?;
    let direction = obj.get("direction").map_or(Some(""), |v| label(v, 16))?;
    if !matches!(direction, "" | "read" | "write" | "bidirectional" | "none")
        || action.is_empty() && phase.is_empty() && direction.is_empty()
    {
        return None;
    }
    let raw = action.to_ascii_lowercase();
    let status = match (phase, raw.as_str()) {
        ("done", _) => "idle",
        ("error", _) => "error",
        (_, "offline" | "disconnected") => "offline",
        (_, raw) => state(raw, direction),
    };
    let mut out = json!({"bot_id": id, "state": status});
    if status == "unknown" {
        // A free-form action still has a note target; it cannot imply a write.
        out["state"] = json!(if obj.contains_key("output_path") {
            "writing"
        } else {
            "thinking"
        });
        if !action.is_empty() {
            out["action_text"] = json!(action);
        }
    }
    for (k, limit) in [
        ("bot_name", 160),
        ("duty", 240),
        ("task_id", 256),
        ("direction", 16),
        ("phase", 16),
        ("process_label", 384),
        ("action_text", 384),
        ("status_text", 384),
        ("summary", 2048),
        ("timestamp", 64),
    ] {
        if let Some(v) = obj.get(k) {
            out[k] = json!(label(v, limit)?);
        }
    }
    if let Some(v) = obj.get("started_at") {
        if !v.is_number() && label(v, 64).is_none() {
            return None;
        }
        out["started_at"] = v.clone();
    }
    if let Some(v) = obj.get("ttl_ms").or_else(|| obj.get("duration_ms")) {
        out["ttl_ms"] = json!(v.as_u64()?.min(300000));
    }
    for (key, alias) in [
        ("target_path", "note"),
        ("input_path", "source_note"),
        ("output_path", "output_note"),
    ] {
        if let Some(v) = obj.get(alias).or_else(|| obj.get(key)) {
            out[key] = json!(note(v)?);
        }
    }
    for (key, alias) in [
        ("target_paths", "target_notes"),
        ("context_paths", "context_paths"),
    ] {
        if let Some(v) = obj.get(key).or_else(|| obj.get(alias)) {
            let list = v.as_array()?;
            if list.len() > 32 {
                return None;
            }
            out[key] = json!(list.iter().map(note).collect::<Option<Vec<_>>>()?);
        }
    }
    if let Some(url) = obj
        .get("avatar")
        .or_else(|| obj.get("avatar_url"))
        .and_then(Value::as_str)
    {
        // Local inline raster data only. An event cannot initiate a network load.
        if url.len() <= 65536 && url.starts_with("data:image/") {
            if let Some((kind, data)) = url.split_once(";base64,") {
                if matches!(
                    kind,
                    "data:image/png" | "data:image/jpeg" | "data:image/webp" | "data:image/gif"
                ) && !data.is_empty()
                    && data
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"+/=".contains(&b))
                {
                    out["avatar_url"] = json!(url);
                }
            }
        }
    }
    Some(out)
}

// Validate all rows before the host applies any part of the batch.
fn ingest(a: &Value) -> Option<Vec<Value>> {
    let raw = a[1].as_str()?;
    if raw.len() > MAX_BODY {
        return None;
    }
    let mut out = Vec::new();
    if a[0].as_bool()? {
        for line in raw.lines().filter(|s| !s.trim().is_empty()) {
            if out.len() >= MAX_EVENTS {
                return None;
            }
            out.push(event(&serde_json::from_str(line).ok()?)?);
        }
    } else {
        let batch: Value = serde_json::from_str(raw).ok()?;
        let rows = batch
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_else(|| std::slice::from_ref(&batch));
        if rows.len() > MAX_EVENTS {
            return None;
        }
        for row in rows {
            out.push(event(row)?);
        }
    }
    (!out.is_empty()).then_some(out)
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
    if state == "unknown" && a[5].as_u64().unwrap_or(0) != 0 {
        state = "writing";
    }
    if state == "unknown" && a[4].as_u64().unwrap_or(0) != 0 {
        state = "reading";
    }
    let input = a[4].as_u64()?;
    let output = a[5].as_u64()?;
    let extras = a[6].as_array()?;
    let explicit = dir == "write" || state == "writing";
    let write = explicit || output != 0;
    let none = state == "unknown"
        || matches!(state, "thinking" | "coding" | "waiting")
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
        "ingest" => Some(ingest(a).map(Value::Array).unwrap_or(Value::Null)),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_ingress_no_browser_requests() {
        for media in [
            "application/json",
            "application/jsonl",
            "application/x-ndjson",
        ] {
            assert_eq!(route(&json!(["POST", "/event", false, media]))[0], 200);
            assert_eq!(route(&json!(["POST", "/event", true, media]))[0], 403);
        }
        assert_eq!(
            route(&json!(["POST", "/event", false, "text/plain"]))[0],
            415
        );
        assert_eq!(
            route(&json!(["GET", "/event", false, "application/json"]))[0],
            405
        );
        assert_eq!(
            route(&json!(["POST", "/events/batch", false, "application/json"]))[0],
            404
        );
    }

    #[test]
    fn rows_only_carry_display_fields() {
        let first = json!({"actor":"editor", "action":"write", "note":"folder\\note.md", "task_id":"a",
            "avatar":"https://invalid.example/icon", "command":"ignored", "private":"ignored"});
        let second = json!({"bot_id":"editor", "phase":"done", "task_id":"a"});
        let expected = vec![
            json!({"bot_id":"editor","state":"writing","target_path":"folder/note.md","task_id":"a"}),
            json!({"bot_id":"editor","phase":"done","state":"idle","task_id":"a"}),
        ];
        assert_eq!(
            ingest(&json!([true, format!("{first}\r\n{second}\n")])),
            Some(expected.clone())
        );
        assert_eq!(
            ingest(&json!([false, json!([first, second]).to_string()])),
            Some(expected)
        );
        for rejected in [
            json!({"actor":"m","action":"read","note":"../private.md"}),
            json!({"actor":"m","action":"read","is_test":true}),
            json!({"actor":"m","action":"read","is_local_edit":true}),
            json!({"actor":"m","action":"read","target_paths":[5]}),
            json!({"actor":"m","state":false}),
            json!({"actor":"m"}),
        ] {
            assert!(ingest(&json!([true, format!("{first}\n{rejected}")])).is_none());
        }
        assert!(ingest(&json!([true, format!("{first}\n").repeat(MAX_EVENTS + 1)])).is_none());
    }
}

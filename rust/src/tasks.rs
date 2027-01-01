//! Decisions over the host's current snapshot. JS supplies elapsed time and
//! ephemeral handles. No native credentials, filesystem or network here.
use serde_json::{json, Value};

// Only evicted task keys are compressed. The result is a bounded lookup hint,
// never an account, a source identity or an authorization decision.
#[no_mangle]
pub extern "C" fn retired_fingerprint(len: usize) -> f64 {
    use std::hash::{DefaultHasher, Hash, Hasher};
    crate::bridge::text(|s| {
        let mut h = DefaultHasher::new();
        s[..len].hash(&mut h);
        (h.finish() >> 11) as f64
    })
}

pub const ACCEPT: u32 = 1;
pub const TAKEOVER: u32 = 2;
pub const INHERIT: u32 = 3;
pub const FINISH: u32 = 4;
pub const RETIRE_OTHER: u32 = 5;

#[no_mangle]
pub extern "C" fn bot_action(
    keyed: bool,
    current: bool,
    same: bool,
    idle: bool,
    start: bool,
    earlier: bool,
    previous: bool,
    idle_seen: bool,
    retired: bool,
    ended: bool,
    replay: bool,
    offline: bool,
) -> u32 {
    // An older disconnect must not remove a live session. A current legacy
    // sender may still announce a real disconnect without a task identifier.
    if !replay && offline && earlier && !same {
        return 0;
    }
    if !replay && keyed && (idle_seen || (retired && (ended || !idle))) {
        return 0;
    }
    if idle {
        if same || (!current && !keyed) {
            return FINISH;
        }
        return if keyed && !replay { RETIRE_OTHER } else { 0 };
    }
    if !keyed && current && !offline {
        return if start || earlier { 0 } else { INHERIT };
    }
    if replay || !keyed || !current {
        return ACCEPT;
    }
    if !same {
        if !start || earlier || previous {
            return 0;
        }
        return TAKEOVER;
    }
    if start {
        0
    } else {
        ACCEPT
    }
}

#[no_mangle]
pub extern "C" fn task_ttl(value: f64, default_value: f64) -> f64 {
    (if value == 0. || value.is_nan() {
        default_value.max(4000.)
    } else {
        value
    })
    .clamp(2500., 300000.)
}

// Item tags: 1 ignored trailing item, 2 non-message, 3 empty/interim,
// 4 unknown phase, 5 explicit final. Text never crosses for this decision.
fn terminal(kind: &str, status: &str, reason: &str) -> &'static str {
    match kind {
        "turn_aborted" | "task_cancelled" | "turn_cancelled" | "task_aborted" => "cancelled",
        "task_failed" | "turn_failed" => "error",
        "task_complete" | "turn_complete" | "turn/completed" => match status {
            "interrupted" | "cancelled" | "canceled" | "aborted" => "cancelled",
            "failed" | "error" => "error",
            "" if matches!(reason, "cancelled" | "interrupted" | "aborted") => "cancelled",
            "" | "completed" | "success" | "succeeded" => "complete",
            _ => "error",
        },
        "task_started" | "turn_started" => "started",
        _ => "",
    }
}

fn counter(v: &Value) -> Option<u64> {
    v.as_u64().filter(|n| *n <= 9_007_199_254_740_991)
}
fn increase(m: &mut Value, key: &str, n: u64) {
    m[key] = json!(counter(&m[key]).unwrap_or(0).saturating_add(n));
}
fn observation(a: &Value) -> Option<Value> {
    let mut m = if a[0].is_object() { a[0].clone() } else { json!({}) };
    let data = &a[2];
    match a[1].as_str()? {
        "usage" => {
            let total = counter(&data["total"]["totalTokens"])
                .or_else(|| counter(&data["total_token_usage"]["total_tokens"]));
            let input = counter(&data["last"]["inputTokens"])
                .or_else(|| counter(&data["last_token_usage"]["input_tokens"]));
            let window = counter(&data["modelContextWindow"])
                .or_else(|| counter(&data["model_context_window"]));
            if total.is_some() || input.is_some() {
                for key in ["tokens","contextTokens","contextWindow","contextLoad"] {
                    m.as_object_mut()?.remove(key);
                }
                if let Some(n) = total { m["tokens"] = json!(n); }
                if let Some(n) = input { m["contextTokens"] = json!(n); }
                if let Some(n) = window.filter(|n| *n > 0) {
                    m["contextWindow"] = json!(n);
                    if let Some(i) = input {
                        m["contextLoad"] = json!((i as f64 / n as f64).min(1.0));
                    }
                }
            }
        }
        "plan" => {
            if let Some(statuses) = data.as_array().filter(|list| list.iter().all(|v|
                matches!(v.as_str(), Some("pending" | "inProgress" | "in_progress" | "completed")))) {
                m["planDone"] = json!(statuses.iter().filter(|s| **s == "completed").count());
                m["planTotal"] = json!(statuses.len());
            }
        }
        "diff" => {
            // Git and unified diff: count only headers outside hunks. File
            // counts are a snapshot, never a cumulative write claim.
            for key in ["changed","added","removed"] { m.as_object_mut()?.remove(key); }
            if let Some(diff) = data.as_str() {
                let (mut files, mut pairs, mut plus, mut minus) = (0, 0, 0, 0);
                let (mut old, mut new) = (0usize, 0usize);
                let mut header = false;
                for line in diff.lines() {
                    if line.starts_with("diff --git ") {
                        files += 1;
                        (old,new) = (0,0);
                        header = false;
                    } else if let Some(hunk) = line.strip_prefix("@@ -") {
                        let mut ranges = hunk.split_whitespace();
                        let count = |r:&str| r.split_once(',').map_or(1, |(_,n)| n.parse().unwrap_or(0));
                        old = ranges.next().map_or(0,count);
                        new = ranges.next().map_or(0,count);
                    } else if old > 0 || new > 0 {
                        match line.as_bytes().first() {
                            Some(b'+') if new > 0 => { plus += 1; new -= 1; }
                            Some(b'-') if old > 0 => { minus += 1; old -= 1; }
                            Some(b' ') => { old = old.saturating_sub(1); new = new.saturating_sub(1); }
                            _ => {}
                        }
                    } else if header && line.starts_with("+++ ") {
                        pairs += 1;
                        header = false;
                    } else { header = line.starts_with("--- "); }
                }
                if files > 0 || pairs > 0 || diff.is_empty() {
                    m["changed"] = json!(files.max(pairs));
                    m["added"] = json!(plus);
                    m["removed"] = json!(minus);
                }
            }
        }
        "tool" => {
            increase(&mut m, "tools", 1);
            if let Some(ms) = counter(&data["durationMs"]) { increase(&mut m, "toolMs", ms); }
            if data["failed"] == true { increase(&mut m, "errors", 1); }
            if let Some(n) = counter(&data["children"]) { increase(&mut m, "children", n); }
        }
        "error" => {
            increase(&mut m, "errors", 1);
            if data == &Value::Bool(true) { increase(&mut m, "retries", 1); }
        }
        "approval" => increase(&mut m, "approvals", 1),
        _ => return None,
    }
    Some(m)
}

pub(crate) fn plan(op: &str, a: &Value) -> Option<Value> {
    match op {
        "cx-monitor" => observation(a),
        "desktop-state" => Some(json!(terminal(
            a[0].as_str()?,
            a[1].as_str()?,
            a[2].as_str()?
        ))),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn observation_is_idempotent_for_aggregate_frames() {
        let data = "--- a/file\n+++ b/file\n@@ -1 +1 @@\n--- a/data\n+++ b/data\n";
        let m = observation(&json!([{}, "diff",data])).unwrap();
        assert_eq!(m,json!({"changed":1, "added":1, "removed":1}));
        let again = observation(&json!([m,"diff",data])).unwrap();
        assert_eq!(again,m);
        let usage=observation(&json!([{}, "usage",{"total":{"totalTokens":1000},"last":{"inputTokens":12},"modelContextWindow":48}])).unwrap();
        assert_eq!(usage["contextLoad"],0.25);
        let partial=observation(&json!([usage,"usage",{"total":{"totalTokens":1100}}])).unwrap();
        assert_eq!(partial,json!({"tokens":1100}));
    }
    #[test]
    fn no_id_is_not_an_owner_change() {
        assert_eq!(
            bot_action(
                false, true, false, false, false, false, false, false, false, false, false, false
            ),
            INHERIT
        );
        assert_eq!(
            bot_action(
                false, true, false, true, false, false, false, false, false, false, false, false
            ),
            0
        );
        assert_eq!(
            bot_action(
                true, true, true, true, false, false, true, false, false, false, false, false
            ),
            FINISH
        );
        assert_eq!(
            bot_action(
                true, true, false, false, true, false, false, false, true, true, false, false
            ),
            0
        );
    }
    #[test]
    fn distinguish_terminals() {
        assert_eq!(terminal("turn_aborted", "", ""), "cancelled");
        assert_eq!(terminal("task_complete", "failed", ""), "error");
        assert_eq!(terminal("task_complete", "", ""), "complete");
    }
}

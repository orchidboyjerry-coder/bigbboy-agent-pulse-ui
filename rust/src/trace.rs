//! Local operation records. Neither a raw tool payload nor a command is a record.
//! Only the allow-listed fields below are eligible for storage.
use crate::{trace_files as files, trace_history as history, trace_hosts as hosts};
use serde_json::{json, Value};
use std::hash::{DefaultHasher, Hash, Hasher};

pub(crate) type V = Value;
pub(crate) fn s<'a>(v: &'a V, k: &str) -> &'a str {
    v[k].as_str().unwrap_or("")
}
pub(crate) fn first<'a>(v: &'a V, keys: &[&str]) -> &'a str {
    keys.iter()
        .find_map(|k| v[*k].as_str().filter(|s| !s.is_empty()))
        .unwrap_or("")
}
pub(crate) fn num(v: &V, k: &str) -> i64 {
    v[k].as_i64().unwrap_or(0)
}
pub(crate) fn rows(v: &V) -> &[V] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
pub(crate) fn fingerprint(t: impl Hash) -> String {
    let mut h = DefaultHasher::new();
    t.hash(&mut h);
    format!("{:016x}", h.finish())
}
pub(crate) fn token(t: &str) -> bool {
    !t.is_empty()
        && t.len() <= 145
        && t.chars()
            .all(|c| c.is_alphanumeric() || "_.-:@+".contains(c))
        && !secret(t)
}
pub(crate) fn secret(t: &str) -> bool {
    let l = t.to_ascii_lowercase();
    [
        "sk-",
        "ghp_",
        "github_pat_",
        "xoxb-",
        "bearer ",
        "-----begin ",
        "password=",
        "token=",
        "api_key=",
        "access_token",
        "authorization:",
        "oauth_token",
        "eyjh",
    ]
    .iter()
    .any(|x| l.contains(x))
}
pub(crate) fn safeput(r: &mut V, k: &str, t: &str) {
    if token(t) {
        r[k] = json!(t)
    }
}
pub(crate) fn put_num(r: &mut V, k: &str, n: &V) {
    if let Some(v) = n
        .as_f64()
        .or_else(|| n.as_str().and_then(|x| x.parse().ok()))
    {
        if v.is_finite() && (0.0..=9_007_199_254_740_991.).contains(&v) {
            r[k] = if v.fract() == 0.0 {
                json!(v as u64)
            } else {
                json!(v)
            }
        }
    }
}
pub(crate) fn result(item: &V, fallback: &str) -> &'static str {
    let status = first(item, &["status", "outcome", "state", "result"]).to_ascii_lowercase();
    match status.as_str() {
        "denied" | "declined" | "rejected" | "refused" | "blocked" => "refused",
        "interrupted" | "aborted" | "canceled" | "cancelled" | "timeout" | "timed_out" => {
            "interrupted"
        }
        "failed" | "failure" | "error" => "failed",
        _ if item["success"] == false
            || item["is_error"] == true
            || item["isError"] == true
            || !matches!(
                item.get("error"),
                None | Some(V::Null) | Some(V::Bool(false))
            )
            || item["exit_code"]
                .as_i64()
                .or(item["exitCode"].as_i64())
                .is_some_and(|n| n != 0) =>
        {
            "failed"
        }
        "accepted" | "succeeded" | "completed" | "success" | "done" | "ok" | "returned"
        | "finished" => "success",
        "paused" | "suspended" | "on_hold" => "paused",
        "quota_exceeded" | "rate_limited" | "usage_limit_reached" | "out_of_quota" => "limited",
        "waiting_for_input"
        | "waiting_reply"
        | "waiting_for_user"
        | "waiting_for_user_input"
        | "waiting"
        | "waiting_for_approval"
        | "pending_approval"
        | "pending_input" => "waiting",
        "running" | "in_progress" | "started" | "executing" | "background" => "running",
        "requested" | "intent" | "pending" | "proposed" => "intent",
        _ if item["success"] == true || item["exit_code"] == 0 || item["exitCode"] == 0 => {
            "success"
        }
        _ => match fallback {
            "success" => "success",
            "failed" => "failed",
            "running" => "running",
            "waiting" => "waiting",
            "intent" => "intent",
            "paused" => "paused",
            "limited" => "limited",
            "refused" => "refused",
            "interrupted" => "interrupted",
            _ => "unknown",
        },
    }
}
pub(crate) fn mutating(op: &str) -> bool {
    matches!(
        op,
        "create"
            | "modify"
            | "write"
            | "delete"
            | "move"
            | "rename"
            | "copy"
            | "config"
            | "install"
            | "update"
            | "uninstall"
    )
}
pub(crate) fn active(r: &V) -> bool {
    matches!(s(r, "state"), "running" | "intent" | "waiting")
}
pub(crate) fn meaningful(op: &str) -> bool {
    mutating(op) || matches!(op, "read" | "search" | "image" | "open" | "attachment")
}
pub(crate) const TEXT_KEYS: &[&str] = &[
    "session",
    "turn",
    "call",
    "parent",
    "child",
    "origin",
    "tool",
    "plugin",
    "skill",
    "model",
    "effort",
    "tier",
    "policy",
    "reviewer",
    "goal",
    "trigger",
    "batch",
    "request",
    "delegator",
    "handoff",
    "task",
    "agent",
    "project",
    "channel",
    "quota",
    "version",
    "metric",
    "currency",
    "signature",
    "reason",
    "protocol",
    "client",
    "phase",
    "server",
    "parentSession",
    "parentTurn",
];
pub(crate) const NUMBER_KEYS: &[&str] = &[
    "duration",
    "added",
    "removed",
    "properties",
    "tags",
    "links",
    "count",
    "bytes",
    "tokens",
    "input",
    "outputTokens",
    "context",
    "window",
    "load",
    "cost",
    "remainingPercent",
    "windowMinutes",
    "remaining",
    "used",
    "reset",
    "limit",
    "cached",
    "cpu",
    "memory",
    "connections",
    "unread",
    "elapsed",
    "lines",
];
pub(crate) fn base(c: &V, op: &str, state: &str) -> V {
    let mut r = json!({"at":num(c,"at"),"actor":s(c,"actor"),"op":op,"state":state,"via":s(c,"via"),"evidence":"direct"});
    for k in [
        "session",
        "turn",
        "parent",
        "child",
        "trigger",
        "call",
        "project",
        "origin",
        "agent",
        "client",
        "batch",
        "task",
        "model",
        "parentSession",
        "parentTurn",
        "effort",
        "tier",
    ] {
        safeput(&mut r, k, s(c, k))
    }
    r
}
pub(crate) fn details(r: &mut V, x: &V) {
    for &k in TEXT_KEYS {
        safeput(r, k, s(x, k))
    }
    for &k in NUMBER_KEYS {
        put_num(r, k, &x[k])
    }
    for k in [
        "background",
        "readOnlyHint",
        "foreground",
        "limited",
        "miss",
        "protected",
        "repeated",
    ] {
        if x[k].is_boolean() {
            r[k] = x[k].clone()
        }
    }
}
fn provenance(r: &mut V, c: &V, x: &V) {
    let session = s(r, "session");
    if !session.is_empty() {
        if let Some(title) = crate::trace_sessions::display_title(
            first(
                x,
                &[
                    "session_title",
                    "sessionTitle",
                    "thread_title",
                    "thread_name",
                    "threadName",
                    "session_name",
                ],
            ),
            session,
        ) {
            r["sessionTitle"] = json!(title);
        }
    }
    // Only the transport supplies the non-secret principal. A report cannot
    // set it, or select a different authenticated actor.
    let id = s(c, "principal");
    if token(id) {
        r["principal"] = json!(id);
        r["actor"] = c["actor"].clone();
        let name = s(c, "caller");
        if name.chars().count() <= 52
            && !name.is_empty()
            && !secret(name)
            && name
                .chars()
                .all(|v| v.is_alphanumeric() || " ._()-".contains(v))
        {
            r["caller"] = json!(name);
        }
    }
    for (k, keys) in [
        ("device", &["device_id", "deviceId", "device"][..]),
        (
            "collaborator",
            &["collaborator_id", "collaboratorId", "collaborator"],
        ),
        (
            "automation",
            &["automation_id", "automationId", "automation"],
        ),
    ] {
        safeput(r, k, first(x, keys));
    }
    let scope = first(x, &["device_scope", "deviceScope"]);
    if matches!(scope, "local" | "other" | "remote") && token(s(r, "device")) {
        r["location"] = json!(if scope == "local" { "local" } else { "other" })
    } else if c["via"] == "editor" {
        r["location"] = json!("local")
    }
    if s(r, "op") == "search" && s(r, "state") == "success" {
        put_num(r, "count", &x["result_count"]);
        if r["count"] == 0 || x["miss"] == true {
            r["miss"] = json!(true);
        }
    }
}

pub(crate) fn finish(mut r: V, c: &V) -> V {
    let call = if matches!(s(&r, "op"), "usage" | "quota") {
        first(&r, &["request", "call"])
    } else {
        first(&r, &["call", "request"])
    };
    // A task id is not an operation id. Two actions in a task can share a target.

    let actor = s(&r, "actor");
    let scope = s(&r, "session");
    let op = s(&r, "op");
    let path = s(&r, "path");
    let lifecycle = matches!(op, "turn" | "goal" | "child");
    let distinct = if op == "quota" {
        s(&r, "quota")
    } else if op == "skill" {
        s(&r, "skill")
    } else {
        ""
    };
    let seed = if op == "child" && !s(&r, "child").is_empty() {
        format!("{}|{}|child|{}", actor, scope, s(&r, "child"))
    } else if !call.is_empty() {
        format!(
            "{}|{}|{}|{}|{}|{}|{}",
            actor,
            scope,
            s(&r, "turn"),
            call,
            op,
            path,
            s(&r, "previous")
        )
    } else if lifecycle && !s(&r, "turn").is_empty() {
        format!(
            "{}|{}|{}|{}|{}",
            actor,
            scope,
            s(&r, "turn"),
            op,
            s(&r, "child")
        )
    } else {
        format!(
            "{}|{}|{}|{}|{}|{}|{}|{}|{}",
            actor,
            scope,
            s(&r, "turn"),
            s(&r, "via"),
            op,
            path,
            s(&r, "previous"),
            num(c, "at"),
            s(c, "seq")
        )
    };
    let seed = if distinct.is_empty() {
        seed
    } else {
        format!("{seed}|{distinct}")
    };
    let namespace = if r["evidence"] == "declared" {
        s(&r, "via")
    } else {
        "observed"
    };
    // Two clients can legally reuse an operation id in different channels.
    r["id"] = if let Some(peer) = r["peer"].as_str() {
        json!(fingerprint((namespace, peer, seed)))
    } else {
        json!(fingerprint((namespace, seed)))
    };
    if r["evidence"] == "declared" && r["principal"].is_string() {
        r["id"] = json!(fingerprint((s(&r, "principal"), s(&r, "id"))));
    }
    if active(&r) {
        r["began"] = r["at"].clone()
    }
    if c["past"] == true {
        r["past"] = json!(true)
    }
    r
}
pub(crate) fn declaration(c: &V, x: &V) -> Vec<V> {
    let name = first(x, &["op", "action", "operation", "state"]);
    let op = match name {
        "read" | "reading" => "read",
        "open" => "open",
        "search" | "searching" => "search",
        "create" | "created" => "create",
        "write" | "writing" | "edit" | "modify" | "modified" => "modify",
        "delete" | "remove" => "delete",
        "copy" => "copy",
        "move" | "rename" => name,
        "image" | "view_image" => "image",
        "assign" | "handoff" | "delegate" => "handoff",
        "failure" | "error" => "error",
        "skill" | "plugin" | "retry" | "quota" | "approval" | "model" | "activity" | "child"
        | "automation" | "goal" | "mcp" | "command" | "sync" | "usage" | "turn" | "input"
        | "web" | "compact" => name,
        _ => "activity",
    };
    let mut r = base(
        c,
        op,
        result(
            x,
            match s(x, "phase") {
                "start" | "progress" => "running",
                "done" => "success",
                _ => "unknown",
            },
        ),
    );
    details(&mut r, x);
    let client = s(c, "actor");
    let claimed = first(x, &["actor", "bot_id", "host", "who"]);
    if client == "external" {
        safeput(&mut r, "actor", claimed)
    } else {
        r["client"] = json!(client);
        r["actor"] = json!(client);
        if !claimed.is_empty() && claimed != client {
            safeput(&mut r, "agent", claimed)
        }
    }
    safeput(&mut r, "task", first(x, &["task_id", "taskId", "task"]));
    safeput(
        &mut r,
        "session",
        first(x, &["session_id", "threadId", "session"]),
    );
    safeput(&mut r, "turn", first(x, &["turn_id", "turnId", "turn"]));
    safeput(
        &mut r,
        "call",
        first(x, &["call_id", "tool_use_id", "operation_id", "call"]),
    );
    r["evidence"] = json!("declared");
    let p = first(x, &["path", "note", "target_path", "file", "target"]);
    if !p.is_empty()
        && !files::attach(
            &mut r,
            c,
            p,
            first(x, &["previous", "old_path", "from"]),
            true,
        )
    {
        return vec![];
    }
    safeput(
        &mut r,
        "handoff",
        first(x, &["handoff_id", "handoffId", "transfer_id"]),
    );
    r.as_object_mut().unwrap().remove("delegator");
    if op == "handoff" && !s(&r, "handoff").is_empty() {
        r["delegator"] = r["actor"].clone();
        safeput(
            &mut r,
            "executor",
            first(x, &["executor", "to", "executor_id", "target_client_id"]),
        );
        safeput(
            &mut r,
            "executorPrincipal",
            first(x, &["target_client_id", "executor_id"]),
        );
    }
    vec![r]
}

pub(crate) fn parse(c: &V, x: &V) -> V {
    if num(c, "at") <= 0 || !token(s(c, "actor")) {
        return json!([]);
    }
    let rows = match s(c, "via") {
        "gateway" => {
            let mut r = base(c, "access", result(x, "failed"));
            safeput(&mut r, "reason", s(x, "reason"));
            safeput(&mut r, "protocol", s(x, "protocol"));
            if s(c, "actor") == "unknown" {
                r["evidence"] = json!("unknown")
            }
            vec![r]
        }
        "vault" | "editor" | "config" | "signature" | "alert" => files::observed(c, x),
        "rest" | "mcp" => hosts::channel(c, x),
        "report" | "uri" => declaration(c, x),
        "codex" => hosts::codex(c, x),
        "session" | "hook" => hosts::tool_events(c, x),
        "daemon" | "status" | "inventory" | "otel" => hosts::machine(c, x),
        _ => vec![],
    };
    V::Array(
        rows.into_iter()
            .take(512)
            .filter_map(|mut r| {
                provenance(&mut r, c, x);
                crate::trace_dashboard::failure(&mut r, x);
                crate::peers::identify(c, x, &mut r);
                if c["checkin"] == true {
                    if !r["peer"].is_string() && !r["principal"].is_string() {
                        return None;
                    }
                    if meaningful(s(&r, "op"))
                        && s(&r, "op") != "search"
                        && s(&r, "path").is_empty()
                    {
                        return None;
                    }
                }
                Some(finish(r, c))
            })
            .collect(),
    )
}
pub(crate) fn plan(op: &str, a: &V) -> Option<V> {
    if let Some(answer) = crate::trace_policy::plan(op, a) {
        return Some(answer);
    }
    if let Some(answer) = crate::trace_stream::plan(op, a) {
        return Some(answer);
    }
    if let Some(answer) = crate::trace_ledger::plan(op, a) {
        return Some(answer);
    }
    if let Some(answer) = crate::trace_rail::plan(op, a) {
        return Some(answer);
    }
    if let Some(answer) = crate::trace_dashboard::plan(op, a) {
        return Some(answer);
    }
    Some(match op {
        "trace-plugins" => crate::peers::plugins(a),
        "trace-channel-files" => crate::peers::logs(a),
        "trace-peers" => crate::peers::projection(a),
        "trace-otel" => crate::trace_otel::json_logs(a),
        "trace-hook" => {
            let c = &a[0];
            let mut output = Vec::new();
            for x in rows(&a[1]).iter().take(256) {
                let op = s(x, "op");
                if !meaningful(op)
                    && !matches!(
                        op,
                        "model"
                            | "turn"
                            | "child"
                            | "approval"
                            | "input"
                            | "compact"
                            | "skill"
                            | "plugin"
                            | "command"
                            | "tool"
                            | "web"
                            | "goal"
                            | "handoff"
                            | "mcp"
                            | "error"
                            | "retry"
                    )
                {
                    continue;
                }
                let mut r = base(c, op, result(x, "unknown"));
                details(&mut r, x);
                if !s(x, "path").is_empty()
                    && !files::attach(&mut r, c, s(x, "path"), s(x, "previous"), true)
                {
                    continue;
                }
                if x["indirect"] == true {
                    r["indirect"] = json!(true);
                    r["evidence"] = json!("inferred");
                    r["strict"] = json!(x["strict"] == true)
                }
                if x["applied"] == true && op == "modify" && s(c, "actor") == "cursor" {
                    r["applied"] = json!(true)
                }
                r["client"] = c["actor"].clone();
                provenance(&mut r, c, x);
                crate::trace_dashboard::failure(&mut r, x);
                output.push(finish(r, c));
            }
            V::Array(output)
        }
        "trace-skills" => hosts::references(a.as_str()?),
        "trace-parse" => parse(&a[0], &a[1]),
        "trace-contribution" => crate::trace_content::contribution(a),
        "trace-preview" => crate::trace_content::preview(a),
        "trace-witness" => crate::trace_content::witness(a),
        "trace-digest" => files::digest(a.as_str()?),
        "trace-delta" => files::delta(&a[0], &a[1]),
        "trace-path" => json!(files::relative(
            &a[0],
            a[1].as_str()?,
            a[2].as_bool().unwrap_or(false)
        )),
        "trace-reconcile" => history::reconcile(&a[0], rows(&a[1])),
        "trace-collisions" => json!(crate::trace_metrics::collisions(
            &rows(a).iter().collect::<Vec<_>>()
        )),
        "trace-report" => crate::trace_report::make(a),
        "trace-session-index" => crate::trace_sessions::index_names(a),
        "trace-sessions" => crate::trace_sessions::tree(a),
        "trace-stats" => history::stats(a),
        "trace-growth" => history::growth(rows(a)),
        "trace-live" => history::live(rows(&a[0]), num(a, "now").max(a[1].as_i64().unwrap_or(0))),
        "trace-redact" => hosts::project_hook(a),
        _ => return None,
    })
}

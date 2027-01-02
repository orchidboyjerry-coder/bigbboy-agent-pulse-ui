//! Coding-tool readers. Only normalized event rows, opaque dedup keys and
//! the bounded cursor metadata leave this parser. Raw JSON is never retained.
use crate::trace::*;
use serde_json::json;
use std::collections::{HashSet, VecDeque};
fn value<'a>(v: &'a V, keys: &[&str]) -> &'a V {
    keys.iter()
        .map(|k| &v[*k])
        .find(|p| !p.is_null())
        .unwrap_or(&V::Null)
}
fn utc(stamp: &V) -> Option<i64> {
    if let Some(v) = stamp.as_f64().filter(|v| *v > 0.) {
        return Some(if v < 1e11 {
            (v * 1000.) as i64
        } else {
            v as i64
        });
    }
    let t = stamp.as_str()?;
    if !t.is_ascii() || t.len() < 20 {
        return None;
    }
    let part = |i, j| t.get(i..j)?.parse::<i64>().ok();
    let (mut year, m, d, h, min, sec) = (
        part(0, 4)?,
        part(5, 7)?,
        part(8, 10)?,
        part(11, 13)?,
        part(14, 16)?,
        part(17, 19)?,
    );
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) || h > 23 || min > 59 || sec > 60 {
        return None;
    }
    let rest = &t[19..];
    let sep = rest.find(['Z', 'z', '+', '-'])?;
    let suffix = &rest[sep..];
    let offset = if suffix.eq_ignore_ascii_case("Z") {
        0
    } else {
        let hour = part(20 + sep, 22 + sep)?;
        let minute = part(23 + sep, 25 + sep)?;
        if hour > 23 || minute > 59 {
            return None;
        }
        (hour * 60 + minute) * if suffix.starts_with('+') { 1 } else { -1 }
    };
    let ms = rest[..sep]
        .trim_start_matches('.')
        .bytes()
        .take(3)
        .zip([100, 10, 1])
        .map(|(b, unit)| i64::from(b.saturating_sub(b'0')) * unit)
        .sum::<i64>();
    year -= i64::from(m <= 2);
    let era = year.div_euclid(400);
    let y = year - era * 400;
    let day = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let days = era * 146097 + y * 365 + y / 4 - y / 100 + day - 719468;
    Some(((days * 1440 + h * 60 + min - offset) * 60 + sec) * 1000 + ms)
}
fn scoped(a: &V, meta: &V, actor: &str, via: &str, at: i64, seq: &str) -> V {
    let mut c = json!({"actor":actor,"via":via,"at":at,"seq":seq,"win":a["win"],"config":a["config"],"root":a["root"]});
    for field in [
        "session",
        "turn",
        "agent",
        "child",
        "parent",
        "parentSession",
        "parentTurn",
        "trigger",
        "model",
        "tier",
        "effort",
        "cwd",
    ] {
        if meta[field].is_string() {
            c[field] = meta[field].clone()
        }
    }
    if let Some(part) = s(meta, "cwd")
        .trim_end_matches(['\\', '/'])
        .rsplit(['\\', '/'])
        .next()
    {
        safeput(&mut c, "project", part)
    }
    c
}
fn push(c: &V, row: &V, out: &mut Vec<V>) {
    let parsed = crate::trace::parse(c, row);
    out.extend_from_slice(rows(&parsed));
}
fn references(c: &V, body: &V, out: &mut Vec<V>) {
    let mut names = std::collections::BTreeSet::new();
    let mut inspect = |v: &str| {
        if v.contains('$') {
            let text = v.chars().take(65536).collect::<String>();
            for k in rows(&crate::trace_hosts::references(&text)) {
                if let Some(n) = k.as_str() {
                    names.insert(n.to_string());
                }
            }
        }
    };
    if let Some(v) = body.as_str() {
        inspect(v)
    }
    for x in rows(body).iter().take(32) {
        if matches!(s(x, "type"), "Text" | "text" | "input_text" | "") {
            inspect(s(x, "text"))
        }
    }
    for name in names {
        push(c, &json!({"type":"skill_reference","name":name}), out)
    }
}
fn overlay(target: &mut V, input: &V) {
    if let Some(map) = target.as_object_mut() {
        for (k, v) in input.as_object().into_iter().flatten() {
            map.insert(k.to_string(), v.clone());
        }
    }
}
fn hand_data(a: &V) -> V {
    let task = s(a, "task");
    let actor = s(a, "host");
    let mut meta = if a["meta"].is_object() {
        a["meta"].clone()
    } else {
        json!({"session":task})
    };
    let mut pending = rows(&meta["waiting"]).to_vec();
    meta.as_object_mut().unwrap().remove("waiting");
    let mut output = vec![];
    let mut signals = vec![];
    let now = num(a, "now");
    let prime = a["prime"] == true;
    let mut seen = rows(&a["revisions"])
        .iter()
        .filter_map(V::as_str)
        .collect::<HashSet<_>>();
    let mut new_ids = vec![];
    let stream = a["stream"] == true;
    let mut events = vec![];
    if stream {
        let mut offset = num(a, "offset");
        for text in s(a, "text").split_inclusive('\n') {
            let seq = offset;
            offset += text.len() as i64;
            if let Ok(x) = serde_json::from_str::<V>(text) {
                let id = first(&x, &["uuid", "id", "timestamp"]);
                let key = if id.is_empty() {
                    fingerprint((seq, text))
                } else {
                    fingerprint((id, text))
                };
                events.push((key, x))
            }
        }
    } else if let Ok(x) = serde_json::from_str::<V>(s(a, "text")) {
        let list = rows(value(&x, &["messages", "entries", "events"]));
        if list.is_empty() {
            events.push((fingerprint(x.to_string()), x))
        } else {
            for (i, row) in list.iter().enumerate() {
                let mut item = json!({"sessionId":first(&x,&["sessionId","session_id"]),"cwd":x["cwd"],"directories":x["directories"]});
                overlay(&mut item, row);
                events.push((
                    fingerprint((if s(row, "id").is_empty() { i } else { 0 }, row.to_string())),
                    item,
                ));
            }
        }
    } else {
        return json!({"incomplete":true});
    }
    for (key, _) in &events {
        if seen.insert(key) {
            new_ids.push(key.clone());
        }
    }
    let mut accepted = new_ids.iter().collect::<HashSet<_>>();
    for (key, mut item) in events {
        if !accepted.remove(&key) || !item.is_object() {
            continue;
        }
        let patch = value(&item, &["$set", "$patch", "$push"]).clone();
        overlay(&mut item, &patch);
        let cwd = if s(&item, "cwd").is_empty() {
            item["directories"][0].as_str().unwrap_or("")
        } else {
            s(&item, "cwd")
        };
        if !cwd.is_empty()
            && cwd.len() < 4096
            && (cwd.starts_with('/') || cwd.as_bytes().get(1) == Some(&b':'))
        {
            meta["cwd"] = json!(cwd)
        }
        safeput(
            &mut meta,
            "session",
            first(
                &item,
                &["sessionId", "session_id", "conversation_id", "thread_id"],
            ),
        );
        safeput(
            &mut meta,
            "turn",
            first(&item, &["turnId", "turn_id", "generation_id", "prompt_id"]),
        );
        if prime {
            continue;
        }
        let msg = &item["message"];
        let kind = if first(&item, &["type", "role"]).is_empty() {
            s(msg, "role")
        } else {
            first(&item, &["type", "role"])
        }
        .to_ascii_lowercase();
        let stamp = utc(&item["timestamp"]).unwrap_or(now);
        let mut ctx = scoped(a, &meta, actor, "session", stamp, &key);
        for (field, keys) in [
            ("model", &["model", "modelId"][..]),
            ("agent", &["agentName", "agentType"]),
            (
                "parentSession",
                &[
                    "parentSessionId",
                    "parent_session_id",
                    "parentConversationId",
                ],
            ),
            ("child", &["agentId", "agent_id"]),
            ("parent", &["parentAgentId", "parent_session_id"]),
        ] {
            safeput(&mut ctx, field, first(&item, keys))
        }
        safeput(&mut ctx, "model", s(msg, "model"));
        if !first(&item, &["hook_event_name", "event"]).is_empty() {
            push(&ctx, &item, &mut output);
            continue;
        }
        let usage = if msg["usage"].is_object() {
            &msg["usage"]
        } else {
            value(&item, &["usage", "tokens", "usageMetadata"])
        };
        if usage.is_object() {
            let mut request = first(&item, &["requestId", "request_id"]);
            if request.is_empty() {
                request = s(msg, "id")
            }
            if request.is_empty() {
                request = s(&item, "id")
            }
            if request.is_empty() {
                request = &key
            }
            push(
                &ctx,
                &json!({"type":"token_usage_record","request_id":request,"usage":usage,
                "model":ctx["model"],"cost_usd":if item["cost_usd"].is_null(){&usage["cost_usd"]}else{&item["cost_usd"]}}),
                &mut output,
            );
        }
        let content = if msg["content"].is_null() {
            &item["content"]
        } else {
            &msg["content"]
        };
        if kind == "user" {
            references(&ctx, content, &mut output)
        }
        let mut blocks = rows(content)
            .iter()
            .filter(|v| matches!(s(v, "type"), "tool_use" | "tool_result"))
            .collect::<Vec<_>>();
        if matches!(
            kind.as_str(),
            "tool_use" | "tool_result" | "tool" | "tool_call" | "toolcall"
        ) {
            blocks.push(&item)
        }
        blocks.extend(rows(value(&item, &["toolCalls", "tool_calls"])));
        blocks.extend(rows(&msg["tool_calls"]));
        let can_draw = a["tracking"] != true || (now - stamp).abs() < 30000;
        if blocks.is_empty() {
            let state = crate::hand::event(&json!([
                kind,
                "",
                s(&item, "status"),
                if msg["stop_reason"].is_null() {
                    s(&item, "stop_reason")
                } else {
                    s(msg, "stop_reason")
                }
            ]))
            .unwrap_or(V::Null);
            if can_draw && state != "" {
                signals.push(json!({"state":state}))
            }
            if state == "complete" {
                push(
                    &ctx,
                    &json!({"type":"turn_completed","status":item["status"]}),
                    &mut output,
                )
            } else if !matches!(
                kind.as_str(),
                "assistant" | "user" | "gemini" | "message" | "text" | "reasoning" | "thinking"
            ) {
                push(&ctx, &item, &mut output);
            }
        }
        for b in blocks.into_iter().take(256) {
            let result = matches!(first(b, &["type", "role"]), "tool_result" | "tool");
            let call = first(b, &["tool_use_id", "tool_call_id", "id"]);
            let prior = if result && !call.is_empty() {
                pending
                    .iter()
                    .position(|p| p["call"] == call)
                    .map(|idx| pending.remove(idx))
            } else {
                None
            };
            let mut name = first(b, &["name", "tool_name"]);
            if name.is_empty() {
                name = s(&b["function"], "name")
            }
            let mut args = value(b, &["input", "args", "arguments"]);
            if args.is_null() {
                args = &b["function"]["arguments"]
            }
            let parsed = args
                .as_str()
                .filter(|v| v.len() <= 65536)
                .and_then(|v| serde_json::from_str::<V>(v).ok());
            if let Some(v) = &parsed {
                args = v
            }
            if let Some(old) = &prior {
                name = s(old, "tool");
                args = &old["args"]
            }
            let Ok(name) = normalize_tool(name) else {
                continue;
            };
            let status = if b["is_error"] == true || !b["error"].is_null() {
                "error".to_owned()
            } else if b["status"].is_string() {
                s(b, "status").to_ascii_lowercase()
            } else if result
                && (b["is_error"] == false
                    || actor == "claude-code" && !item["toolUseResult"].is_null())
            {
                "success".to_owned()
            } else {
                String::new()
            };
            let waiting = matches!(status.as_str(), "" | "pending" | "running" | "in_progress");
            if !result && waiting && token(call) {
                let mut safe = json!({});
                for k in [
                    "file_path",
                    "filePath",
                    "path",
                    "target_file",
                    "absolute_path",
                    "destination",
                    "from",
                    "to",
                    "old_path",
                    "new_path",
                    "skill",
                    "name",
                    "run_in_background",
                ] {
                    if (args[k].is_string() && s(args, k).len() <= 2048 && !secret(s(args, k)))
                        || args[k].is_boolean()
                    {
                        safe[k] = args[k].clone()
                    }
                }
                pending.retain(|p| p["call"] != call);
                pending.push(json!({"call":call,"tool":name,"args":safe}));
                if pending.len() > 32 {
                    pending.remove(0);
                }
            }
            if !result || !status.is_empty() {
                let event = if status == "error" {
                    "postToolUseFailure"
                } else if waiting {
                    "preToolUse"
                } else {
                    "postToolUse"
                };
                let data = json!({"hook_event_name":event,"tool_name":name,"tool_input":args,"tool_use_id":call,"status":status,
                  "tool_response":if item["toolUseResult"].is_null(){&b["result"]}else{&item["toolUseResult"]},
                  "duration_ms":b["duration_ms"],"readOnlyHint":b["readOnlyHint"],"error":b["error"],"exit_code":b["exit_code"]});
                push(&ctx, &data, &mut output);
            }
            let state = crate::hand::event(&json!(["tool", name, status, ""])).unwrap_or_default();
            if can_draw && state != "" {
                let path = first(
                    args,
                    &[
                        "file_path",
                        "filePath",
                        "path",
                        "target_file",
                        "absolute_path",
                    ],
                );
                let path = if matches!(state.as_str(), Some("writing" | "reading"))
                    && a["tracking"] != true
                {
                    crate::trace_files::relative(&ctx, path, false)
                } else {
                    None
                };
                signals.push(json!({"state":state,"path":path}))
            }
        }
    }
    if !pending.is_empty() {
        meta["waiting"] = json!(pending)
    }
    let mut revisions = rows(&a["revisions"])
        .iter()
        .cloned()
        .chain(new_ids.into_iter().map(V::String))
        .collect::<VecDeque<_>>();
    while revisions.len() > 8192 {
        revisions.pop_front();
    }
    json!({"meta":meta,"revisions":revisions,"signals":signals,"records":output})
}
fn normalize_tool(name: &str) -> Result<String, ()> {
    if token(name) {
        Ok(name.to_ascii_lowercase())
    } else {
        Err(())
    }
}

fn session(raw: &str) -> &str {
    let Some(suffix) = raw.get(raw.len().saturating_sub(36)..) else {
        return raw;
    };
    if suffix.len() == 36
        && suffix.bytes().enumerate().all(|(i, b)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
    {
        suffix
    } else {
        raw
    }
}
fn command_exit(output: &str) -> Option<i64> {
    let first = output.lines().next()?.trim().to_ascii_lowercase();
    for prefix in ["exit code", "exit_code", "process exited with code"] {
        if let Some(t) = first.strip_prefix(prefix) {
            return t.trim_start_matches([' ', ':', '=']).parse().ok();
        }
    }
    None
}
fn cx_frame(a: &V) -> Option<V> {
    let line = s(a, "line");
    if line.len() > 2_097_152 || line.encode_utf16().take(524289).count() > 524288 {
        return None;
    }
    let row: V = serde_json::from_str(line).ok()?;
    let p = if row["payload"].is_object() {
        &row["payload"]
    } else {
        &row
    };
    let top = s(&row, "type").to_ascii_lowercase();
    let sub = s(p, "type").to_ascii_lowercase();
    let kind = if sub.is_empty() {
        top.as_str()
    } else {
        sub.as_str()
    };
    let mut meta = if a["meta"].is_object() {
        a["meta"].clone()
    } else {
        json!({"session":session(s(a,"session")),"cwd":a["cwd"]})
    };
    if top == "session_meta" {
        safeput(&mut meta, "session", s(p, "id"));
        let spawn = &p["source"]["subagent"]["thread_spawn"];
        safeput(&mut meta, "parentSession", s(spawn, "parent_thread_id"));
        safeput(&mut meta, "parent", s(spawn, "parent_thread_id"));
        safeput(
            &mut meta,
            "agent",
            first(spawn, &["agent_nickname", "agent_role", "agent_id"]),
        );
        safeput(&mut meta, "parentTurn", s(spawn, "parent_turn_id"));
    }
    if !s(p, "cwd").is_empty() && s(p, "cwd").len() < 4096 {
        meta["cwd"] = p["cwd"].clone()
    }
    let item = &p["item"];
    let mut thread = first(p, &["thread_id", "threadId"]);
    if thread.is_empty() {
        thread = first(&row, &["thread_id", "threadId"])
    }
    let thread = if token(thread) {
        thread.to_owned()
    } else {
        s(&meta, "session").to_owned()
    };
    let mut reference = first(p, &["call_id", "callId", "item_id", "itemId"]);
    if reference.is_empty() {
        reference = s(item, "id")
    }
    if reference.is_empty() {
        reference = s(&row, "item_id")
    }
    let mut explicit = first(p, &["turn_id", "turnId"]);
    if explicit.is_empty() {
        explicit = first(&row, &["turn_id", "turnId"])
    }
    if explicit.is_empty() {
        explicit = s(item, "turn_id")
    }
    let now = num(a, "now");
    let timestamp = utc(&row["timestamp"]).or_else(|| utc(&p["timestamp"]));
    let at = timestamp.unwrap_or(now);
    if matches!(kind, "turn_context" | "task_started" | "turn_started") {
        if token(explicit) && s(&meta, "turn") != explicit {
            meta["turn"] = json!(explicit);
            meta["effort"] = V::Null;
            meta["trigger"] = V::Null;
        }
        safeput(
            &mut meta,
            "trigger",
            first(p, &["trigger_source", "turn_source"]),
        );
        safeput(
            &mut meta,
            "trigger",
            s(&p["turn_attribution"], "turn_trigger"),
        );
    }
    if matches!(
        kind,
        "turn_context" | "thread_settings_applied" | "token_usage_record" | "model_changed"
    ) && (explicit.is_empty() || s(&meta, "turn").is_empty() || s(&meta, "turn") == explicit)
    {
        let options = if p["thread_settings"].is_object() {
            &p["thread_settings"]
        } else {
            p
        };
        safeput(&mut meta, "turn", explicit);
        safeput(&mut meta, "model", s(options, "model"));
        safeput(&mut meta, "tier", s(options, "service_tier"));
        safeput(
            &mut meta,
            "effort",
            first(options, &["effort", "reasoning_effort"]),
        );
    }
    let mut seq = if let Some(n) = row["ordinal"].as_i64() {
        n.to_string()
    } else {
        reference.to_owned()
    };
    if seq.is_empty() {
        seq = fingerprint(line)
    }
    let mut scope = scoped(a, &meta, "codex", "codex", at, &seq);
    scope["session"] = json!(thread);
    safeput(&mut scope, "call", reference);
    let mut items = rows(&meta["items"]).to_vec();
    let mapped = items
        .iter()
        .rev()
        .find(|e| e[0] == reference)
        .and_then(|r| r[1].as_str());
    let turn = if !explicit.is_empty() {
        explicit
    } else {
        mapped.unwrap_or_default()
    }
    .to_owned();
    if !turn.is_empty() && turn != s(&meta, "turn") {
        for k in ["model", "trigger", "effort", "tier"] {
            scope.as_object_mut()?.remove(k);
        }
    }
    safeput(&mut scope, "turn", &turn);
    let tool_result = matches!(kind, "function_call_output" | "custom_tool_call_output");
    if token(reference) && scope["turn"].is_string() && !tool_result {
        items.retain(|v| v[0] != reference);
        items.push(json!([reference, scope["turn"]]));
        if items.len() > 96 {
            items.remove(0);
        }
        meta["items"] = V::Array(items);
    }
    let prime = a["prime"] == true;
    let mut records = Vec::new();
    if a["tracking"] == true && (!prime || kind == "token_count") {
        if kind == "item_completed" && item["type"] == "UserMessage" {
            references(&scope, &item["content"], &mut records)
        } else if !matches!(
            kind,
            "message"
                | "reasoning"
                | "user_message"
                | "agent_message"
                | "encrypted"
                | "agent_reasoning"
                | "additional_tools"
        ) {
            if prime {
                scope["past"] = json!(true);
                push(
                    &scope,
                    &json!({"type":"token_count","rate_limits":p["rate_limits"]}),
                    &mut records,
                );
            } else if s(p, "type").is_empty() {
                let mut x = p.clone();
                x["type"] = json!(kind);
                push(&scope, &x, &mut records)
            } else {
                push(&scope, p, &mut records)
            }
        }
    }
    let outcome = crate::tasks::plan(
        "desktop-state",
        &json!([
            kind,
            if p["status"].is_string() {
                s(p, "status")
            } else if !p["error"].is_null() {
                "failed"
            } else {
                ""
            },
            s(p, "reason")
        ]),
    )
    .unwrap_or_default();
    let start = outcome == "started";
    let end = !start && outcome != "";
    // Keep a separate, metadata-only presence cursor. On startup the live
    // rail needs lifecycle state, never historical tool rows or chat text.
    if at >= num(&meta, "presenceAt") {
        if start || kind == "turn_context" && !turn.is_empty() {
            meta["presenceTurn"] = json!(turn);
            meta["running"] = json!(true);
            meta["presenceAt"] = json!(at);
        } else if end
            && (explicit.is_empty()
                || s(&meta, "presenceTurn").is_empty()
                || explicit == s(&meta, "presenceTurn"))
        {
            meta["running"] = json!(false);
            meta["presenceAt"] = json!(at);
        } else if !end
            && matches!(
                kind,
                "function_call"
                    | "custom_tool_call"
                    | "exec_command_begin"
                    | "agent_reasoning"
                    | "token_count"
            )
            && (meta["running"] == true || meta["running"].is_null() && kind != "token_count")
        {
            meta["running"] = json!(true);
            meta["presenceAt"] = json!(at);
        }
    }
    if end && (explicit.is_empty() || explicit == s(&meta, "turn")) {
        meta["turn"] = V::Null;
        meta["trigger"] = V::Null;
    }
    let mut frame = json!({"thread":thread,"reference":reference,"turn":turn,"explicit":!explicit.is_empty(),
        "at":at,"dated":timestamp.is_some(),"start":start,"context":start||top=="turn_context","end":end,
        "outcome":outcome,"toolOutput":tool_result,"type":kind,"tracked":a["tracking"]==true});
    if !prime {
        if start || end {
            frame["mode"] = outcome
        } else if tool_result
            || matches!(
                kind,
                "exec_command_end"
                    | "patch_apply_end"
                    | "mcp_tool_call_end"
                    | "web_search_end"
                    | "collab_agent_spawn_end"
            )
        {
            let exit = p["exit_code"].as_i64().or_else(|| {
                if tool_result {
                    command_exit(s(p, "output"))
                } else {
                    None
                }
            });
            let failed = exit.is_some_and(|v| v != 0)
                || p["success"] == false
                || p["status"] == "failed"
                || (!p["error"].is_null() && p["error"] != false);
            let ms = p["duration_ms"].as_u64().or_else(|| {
                let d = &p["duration"];
                Some(
                    d["secs"]
                        .as_u64()?
                        .saturating_mul(1000)
                        .saturating_add((d["nanos"].as_u64()? + 500000) / 1000000),
                )
            });
            let child =
                kind == "collab_agent_spawn_end" && !failed && p["new_thread_id"].is_string();
            frame["metric"] =
                json!(["tool",{"failed":failed,"durationMs":ms,"children":child.then_some(1)}]);
            frame["exit"] = json!(exit);
            frame["mode"] = json!(if failed { "toolFailed" } else { "returned" });
            if !failed && a["tracking"] != true {
                if kind == "patch_apply_end" && (p["success"] == true || p["status"] == "completed")
                {
                    frame["write"] = json!(true);
                    frame["paths"] = json!(p["changes"]
                        .as_object()
                        .into_iter()
                        .flat_map(|m| m.keys())
                        .collect::<Vec<_>>());
                } else if kind == "exec_command_end" && exit == Some(0) {
                    frame["paths"] = json!(rows(value(p, &["parsed_cmd", "parsed_command"]))
                        .iter()
                        .filter(|r| r["type"] == "read")
                        .map(|r| s(r, "path"))
                        .collect::<Vec<_>>())
                }
            }
        } else if matches!(kind, "function_call" | "custom_tool_call") {
            let tool = first(p, &["name", "tool_name"]).to_ascii_lowercase();
            frame["mode"] = json!(if matches!(tool.as_str(), "read" | "read_file") {
                "reading"
            } else {
                "command"
            });
            safeput(&mut frame, "tool", &tool);
            // Older graph clients can ask for a transient hint. The active
            // journal never receives arguments as hints or confirmed targets.
            if a["tracking"] != true {
                let raw = value(p, &["arguments", "input"]);
                let text = raw
                    .as_str()
                    .map(str::to_owned)
                    .unwrap_or_else(|| raw.to_string());
                frame["hint"] = json!(text.chars().take(4096).collect::<String>());
            }
        } else {
            match kind {
                "token_count" => frame["metric"] = json!(["usage", p["info"]]),
                "plan_update" | "turn_plan_updated" => {
                    frame["metric"] = json!([
                        "plan",
                        rows(&p["plan"])
                            .iter()
                            .take(1000)
                            .map(|step| s(step, "status"))
                            .collect::<Vec<_>>()
                    ])
                }
                "turn_diff" => {
                    frame["metric"] = json!(["diff", value(p, &["unified_diff", "diff"])])
                }
                "approval"
                | "request_approval"
                | "exec_approval_request"
                | "apply_patch_approval_request"
                | "request_permissions"
                | "request_user_input" => {
                    frame["mode"] = json!("waiting");
                    frame["metric"] = json!(["approval", null])
                }
                "error" | "stream_error" => {
                    frame["mode"] = json!("failed");
                    frame["metric"] = json!(["error", value(p, &["will_retry", "willRetry"])])
                }
                "reasoning" | "agent_reasoning" => frame["mode"] = json!("reasoning"),
                "agent_message" => frame["mode"] = json!("generating"),
                "message" if p["role"] == "assistant" => frame["mode"] = json!("generating"),
                _ => {}
            }
        }
    }
    if frame["metric"].is_array() {
        let metric = &frame["metric"];
        if metric[0] == "diff" {
            frame["delta"] = crate::tasks::plan("cx-monitor", &json!([null, "diff", metric[1]]))
                .unwrap_or_default();
            frame.as_object_mut()?.remove("metric");
        }
    }
    Some(json!({"meta":meta,"records":records,"frame":if prime{V::Null}else{frame}}))
}
fn step(a: &V) -> V {
    let f = &a["frame"];
    let mut head = a["head"].clone();
    let at = num(f, "at");
    let now = num(a, "now");
    let mut turn = s(f, "turn").to_owned();
    let reference = s(f, "reference");
    let old = s(&head, "current").to_owned();
    let mut dead = rows(&head["retired"]).to_vec();
    let mut items = rows(&head["items"]).to_vec();
    if turn.is_empty() && token(reference) {
        if let Some(v) = items.iter().rev().find(|v| v[0] == reference) {
            turn = v[1].as_str().unwrap_or("").into()
        }
    }
    let id = if turn.is_empty() {
        old.clone()
    } else {
        turn.clone()
    };
    let other = !old.is_empty() && !id.is_empty() && old != id;
    let closed = !old.is_empty() && dead.iter().any(|v| v == &old);
    let end = f["end"] == true;
    let action = crate::watcher::desktop_action(
        !id.is_empty() && dead.iter().any(|v| v == &id),
        !turn.is_empty() && f["context"] == true,
        other,
        a["owned"] == true,
        a["all"] == true,
        f["dated"] == true && at < num(&head, "at"),
        end,
        closed,
        !turn.is_empty(),
        old.is_empty(),
        f["toolOutput"] == true,
    );
    if token(reference) && !id.is_empty() && f["toolOutput"] != true {
        items.retain(|r| r[0] != reference);
        items.push(json!([reference, id]));
        if items.len() > 96 {
            items.remove(0);
        }
        head["items"] = json!(items);
    }
    if action & 1 != 0 && !id.is_empty() {
        if other {
            if !closed {
                dead.push(json!(old))
            }
            head["announced"] = json!(false);
            head["snapshot"] = V::Null;
            head["completed"] = json!([]);
        }
        head["current"] = json!(id);
        head["at"] = json!(at.max(num(&head, "at")));
    }
    if action & 2 != 0 && !id.is_empty() {
        dead.push(json!(id));
        head["at"] = json!(at.max(num(&head, "at")));
    }
    if dead.len() > 16 {
        dead.remove(0);
    }
    head["retired"] = V::Array(dead);
    let mode = s(f, "mode");
    if action & 4 == 0 || mode.is_empty() && f["metric"].is_null() && f["delta"].is_null() {
        return json!({"head":head});
    }
    if mode == "started" && !turn.is_empty() {
        if head["announced"] == true {
            return json!({"head":head});
        }
        head["announced"] = json!(true);
    }
    let thread = s(f, "thread");
    let mut record = head["snapshot"].clone();
    if !record.is_object() || s(&record, "turnId") != id {
        head["completed"] = json!([]);
        let dest = if id.is_empty() { thread } else { &id };
        record = json!({"id":format!("desktop:{dest}"),"threadId":thread,"state":"unknown","startedAt":0,"terminal":false,"label":"unknown"});
        if !id.is_empty() {
            record["turnId"] = json!(id)
        }
    }
    record["updatedAt"] = json!(at.max(num(&record, "updatedAt")));
    if mode == "started" {
        record["startedAt"] = json!(at)
    }
    if matches!(mode, "returned" | "toolFailed") && token(reference) {
        let mut done = rows(&head["completed"]).to_vec();
        if done.iter().any(|k| k == reference) {
            return json!({"head":head});
        }
        done.push(json!(reference));
        if done.len() > 128 {
            done.remove(0);
        }
        head["completed"] = V::Array(done);
    }
    if let Some(metric) = f["metric"].as_array() {
        if let Some(result) = crate::tasks::plan(
            "cx-monitor",
            &json!([record["metrics"], metric[0], metric[1]]),
        ) {
            if result.as_object().is_some_and(|m| !m.is_empty()) {
                record["metrics"] = result
            }
        }
    }
    if f["delta"].is_object() {
        if record["metrics"].is_null() {
            record["metrics"] = json!({})
        }
        overlay(&mut record["metrics"], &f["delta"]);
    }
    let protected = a["protected"] == true;
    let has_target = !rows(&a["targets"]).is_empty();
    let state = match mode {
        "returned" if has_target && protected => "error",
        "returned" if has_target && f["write"] == true => "writing",
        "returned" if has_target => "reading",
        "returned" if matches!(s(&record, "state"), "waiting" | "command" | "reading") => {
            "thinking"
        }
        "waiting" | "complete" | "cancelled" => mode,
        "failed" | "error" | "toolFailed" => "error",
        "started" | "generating" | "reasoning" => "thinking",
        "command" | "reading" if protected => "error",
        "reading" | "command" => mode,
        _ => "",
    };
    if state.is_empty() {
        head["snapshot"] = record;
        return json!({"head":head});
    }
    record["state"] = json!(state);
    record["terminal"] = json!(end);
    let ttl = match mode {
        "started" | "waiting" => 60000,
        "failed" | "toolFailed" => 15000,
        "reasoning" => 9000,
        "returned" if has_target => 7000,
        _ if end => 5000,
        _ => 11000,
    };
    let key = fingerprint((
        thread,
        &id,
        state,
        mode,
        reference,
        a["targets"].to_string(),
    ));
    let draw = !(f["tracked"] == true && f["dated"] == true && (now - at).abs() > 30000
        || head["last"] == key && now - num(&head, "lastAt") < 450);
    if draw {
        head["last"] = json!(key);
        head["lastAt"] = json!(now)
    }
    head["snapshot"] = record;
    json!({"head":head,"mode":mode,"state":state,"ttl":ttl,"draw":draw})
}
fn anchor(a: &V) -> V {
    let dir = s(a, "cwd")
        .trim_end_matches(['\\', '/'])
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or("")
        .to_lowercase();
    if dir.is_empty() {
        return V::Null;
    }
    let names = rows(&a["notes"])
        .iter()
        .filter_map(V::as_str)
        .collect::<Vec<_>>();
    for prefer in [true, false] {
        for search in std::iter::once(dir.as_str()).chain(
            dir.split(|c: char| c == '-' || c == '_' || c.is_whitespace())
                .filter(|v| v.chars().count() >= 2),
        ) {
            for p in &names {
                let lower = p.to_lowercase();
                if prefer
                    && !["projects/", "进度快照", "索引"]
                        .iter()
                        .any(|k| lower.contains(k))
                {
                    continue;
                }
                if lower.contains(search) {
                    return json!(p);
                }
            }
        }
    }
    V::Null
}
fn hand_file(a: &V) -> bool {
    let path = s(a, "name").to_ascii_lowercase();
    let dir = s(a, "dir").replace('\\', "/").to_ascii_lowercase();
    let name = path.as_str();
    if [
        ".",
        "auth.",
        "config.",
        "credentials.",
        "settings.",
        "history.",
        "keys.",
        "secrets.",
    ]
    .iter()
    .any(|p| name.starts_with(p))
    {
        return false;
    }
    let folder = |t: &str| dir.split('/').any(|s| s == t);
    let root = a["depth"] == 0;
    let json = name.ends_with(".json");
    let lines = name.ends_with(".jsonl");
    let text = name.ends_with(".txt");
    let log = lines || name.ends_with(".log");
    let any = |labels: &[&str]| labels.iter().any(|v| name.contains(v));
    match s(a, "host") {
        "claude-code" => lines,
        "gemini-cli" => {
            (root || dir.ends_with("/chats")) && name.starts_with("session-") && (lines || json)
        }
        "cursor" => {
            (lines || json || text)
                && (folder("chats")
                    || folder("agent-transcripts")
                    || root
                        && (name.starts_with("session-")
                            || name.as_bytes().get(8) == Some(&b'-')
                                && name[..8].bytes().all(|b| b.is_ascii_hexdigit())))
        }
        "windsurf" => (log || text) && any(&["session", "trajectory", "event", "cascade"]),
        "opencode" => {
            (log || json)
                && (name.starts_with("ses_")
                    || name.starts_with("msg_")
                    || any(&["session", "event", "opencode"]))
        }
        "copilot" => {
            (log || json)
                && (name.starts_with("event")
                    || any(&["session", "transcript", "timeline", "copilot"]))
        }
        _ => false,
    }
}
pub(crate) fn plan(op: &str, a: &V) -> Option<V> {
    Some(match op {
        "trace-hand-file" => json!(hand_file(a)),
        "trace-hand-data" => hand_data(a),
        "trace-codex-frame" => cx_frame(a).unwrap_or(V::Null),
        "trace-codex-step" => step(a),
        "trace-anchor" => anchor(a),
        "trace-prime" => {
            let mut selected = vec![];
            let mut latest = None;
            for line in s(a, "text").lines() {
                let prefix = line.chars().take(256).collect::<String>();
                if [
                    "task_started",
                    "turn_started",
                    "task_complete",
                    "turn_complete",
                    "turn_aborted",
                    "task_aborted",
                    "turn_failed",
                    "turn_cancelled",
                    "turn_context",
                    "session_meta",
                    "thread_settings_applied",
                    "token_usage_record",
                ]
                .iter()
                .any(|t| prefix.contains(t))
                {
                    selected.push(line);
                } else if prefix.contains("token_count") {
                    latest = Some(line)
                }
            }
            if let Some(last) = latest {
                selected.push(last)
            }
            json!(selected)
        }
        "trace-open-sessions" => {
            let mut active = std::collections::BTreeMap::new();
            for row in rows(&a["entries"]) {
                let id = s(row, "session");
                if token(id)
                    && row["running"] == true
                    && (-5000..1800000).contains(&(num(a, "now") - num(row, "at")))
                {
                    active.insert(id, num(row, "at"));
                }
            }
            json!(active.keys().collect::<Vec<_>>())
        }
        "trace-snapshots" => {
            let mut snapshots = rows(&a["entries"]).to_vec();
            for row in &mut snapshots {
                if row["terminal"] != true && num(a, "now") - num(row, "updatedAt") > 120000 {
                    row["state"] = json!("unknown");
                    row["label"] = a["unknown"].clone()
                }
            }
            snapshots.sort_by_key(|r| std::cmp::Reverse(num(r, "updatedAt")));
            json!(snapshots)
        }
        _ => return None,
    })
}

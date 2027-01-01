//! Discovery is based on file **metadata** and the plugin manifest only.
//! A named client is a reporting channel, not proof of who changed a file.
use crate::trace::{first, mutating, num, rows, s, secret, token, V};
use serde_json::json;
use std::collections::{BTreeMap, HashSet};

fn label(value: &str) -> Option<String> {
    let v = value.trim();
    if v.is_empty()
        || v.chars().count() > 80
        || secret(v)
        || v.chars()
            .any(|ch| !ch.is_alphanumeric() && !" ._-+@()·".contains(ch))
    {
        return None;
    }
    Some(v.split_whitespace().collect::<Vec<_>>().join(" "))
}
fn host(value: &str) -> Option<&'static str> {
    match value
        .to_ascii_lowercase()
        .replace([' ', '-', '_'], "")
        .as_str()
    {
        "claude" | "claudedesktop" => Some("claude"),
        "chatgpt" | "chatgptdesktop" => Some("chatgpt"),
        "grok" | "grokbot" => Some("grok"),
        _ => None,
    }
}
fn key(kind: &str, parent: &str, id: &str) -> String {
    format!("{}:{}:{}", kind, parent, id.to_lowercase())
}
fn is_ai(id: &str, name: &str, description: &str) -> bool {
    if id == "bigbboy-agent-pulse-ui" {
        return false;
    }
    let t = format!("{} {}", id, name).to_lowercase();
    let desc = description.to_lowercase();
    let word = |v: &str| {
        v.split(|c: char| !c.is_alphanumeric()).any(|w| {
            matches!(
                w,
                "copilot"
                    | "smartconnections"
                    | "chatgpt"
                    | "gpt"
                    | "llm"
                    | "llms"
                    | "openai"
                    | "ollama"
                    | "textgenerator"
                    | "claude"
                    | "gemini"
                    | "embeddings"
                    | "ai"
                    | "anthropic"
                    | "chatbot"
                    | "deepseek"
                    | "mistral"
                    | "rag"
            )
        })
    };
    if matches!(
        id,
        "similarity"
            | "smart-connections"
            | "obsidian-smart-connections"
            | "obsidian-copilot"
            | "copilot"
    ) || t.contains("smart connections")
        || word(&t)
    {
        return true;
    }
    if [
        "without ai",
        "no ai",
        "not ai",
        "non-ai",
        "ai-free",
        "无需 ai",
        "不用 ai",
    ]
    .iter()
    .any(|k| desc.contains(k))
    {
        return false;
    }
    word(&desc)
        || [
            "artificial intelligence",
            "language model",
            "semantic embedding",
            "人工智能",
            "大语言模型",
        ]
        .iter()
        .any(|k| desc.contains(k))
}
fn blank(kind: &str, parent: &str, id: &str, name: &str) -> V {
    json!({"id":key(kind,parent,id),"parent":parent,"name":name,"kind":kind,"state":"missing","reads":0,"writes":0,"last":0})
}
pub(crate) fn plugins(a: &V) -> V {
    let mut hits = BTreeMap::new();
    let parsed: Option<V> = a["enabled"]
        .as_str()
        .and_then(|x| serde_json::from_str(x).ok());
    let enabled = parsed
        .as_ref()
        .unwrap_or(&a["enabled"])
        .as_array()
        .filter(|list| list.iter().all(V::is_string));
    for item in rows(&a["installed"]) {
        if item["main"] != true {
            continue;
        }
        let doc: Option<V> = item["manifest"]
            .as_str()
            .and_then(|x| serde_json::from_str(x).ok());
        let row = doc.as_ref().unwrap_or(item);
        let id = s(row, "id");
        if !token(id)
            || id.contains(':')
            || s(row, "name").trim().is_empty()
            || !is_ai(id, s(row, "name"), s(row, "description"))
        {
            continue;
        }
        let name = label(s(row, "name")).unwrap_or_else(|| id.to_owned());
        let mut p = blank("plugin", "obsidian", id, &name);
        p["plugin"] = json!(id);
        p["installed"] = json!(true);
        if let Some(list) = enabled {
            let on = list.iter().any(|v| v.as_str() == Some(id));
            p["enabled"] = json!(on);
            p["state"] = json!(if on { "enabled" } else { "disabled" });
        }
        if token(s(row, "version")) {
            p["version"] = row["version"].clone()
        }
        hits.insert(id.to_owned(), p);
    }
    json!(hits.into_values().collect::<Vec<_>>())
}

/// A collector never opens any of these logs, including the combined log.
/// A custom-named connector may establish its Obsidian scope through an
/// authenticated check-in. Do not show unrelated filesystem/search servers.
pub(crate) fn logs(a: &V) -> V {
    let mut out = BTreeMap::<String, V>::new();
    for item in rows(&a["entries"]) {
        let Some(parent) = host(s(item, "host")) else {
            continue;
        };
        let file = s(item, "name");
        if file.len() > 210 || file.contains(['/', '\\']) {
            continue;
        }
        let lower = file.to_ascii_lowercase();
        if !lower.starts_with("mcp-server-") || !lower.ends_with(".log") || lower.len() <= 15 {
            continue;
        }
        let Some(name) = label(&file[11..file.len() - 4]) else {
            continue;
        };
        let id = key("mcp", parent, &name);
        if !name
            .to_ascii_lowercase()
            .split(|c: char| !c.is_alphanumeric())
            .any(|w| {
                matches!(
                    w,
                    "obsidian" | "obsidianmd" | "bigbboy" | "黑曜石" | "黑曜脉冲"
                )
            })
            && !rows(&a["bindings"]).iter().any(|b| b == &id)
        {
            continue;
        }
        let ts = num(item, "mtime");
        let target = out
            .entry(id)
            .or_insert_with(|| blank("mcp", parent, &name, &name));
        if item["size"].as_u64().is_some_and(|n| n > 0)
            && ts > num(target, "last")
            && ts <= num(a, "now") + 5000
        {
            target["last"] = json!(ts)
        }
        target["metadata"] = json!(true);
        if item["running"] == false {
            target["state"] = json!("offline")
        }
    }
    json!(out.into_values().collect::<Vec<_>>())
}

fn lifecycle(x: &V) -> Option<&'static str> {
    let field = first(
        x,
        &[
            "connection",
            "event",
            "connection_state",
            "phase",
            "status",
            "op",
            "action",
        ],
    );
    match field.to_ascii_lowercase().as_str() {
        "connect" | "connected" | "online" | "open_channel" | "heartbeat" | "ready" => {
            Some("connected")
        }
        "disconnect" | "disconnected" | "offline" | "closed" | "stop_channel" => Some("offline"),
        _ => None,
    }
}
/// Apply authenticated source precedence before accepting any self-report.
pub(crate) fn identify(c: &V, x: &V, r: &mut V) {
    if !matches!(s(c, "via"), "report" | "mcp" | "rest") || r["evidence"] != "declared" {
        return;
    }
    let explicit = c["checkin"] == true;
    let caller = s(c, "actor");
    let claimed = first(x, &["actor", "bot_id", "host", "who"]);
    let owner = host(caller)
        .or_else(|| host(first(x, &["brain", "parent_host", "host", "parent"])))
        .or_else(|| host(claimed));
    let parent = owner.unwrap_or("obsidian");
    let plugin = first(x, &["plugin_id", "pluginId", "obsidian_plugin"]);
    let raw = first(
        x,
        &[
            "subagent_id",
            "agent_id",
            "child_id",
            "subagent",
            "agent",
            "child",
            "client_id",
        ],
    );
    let sub = if raw.is_empty() && !claimed.is_empty() && host(claimed) != owner {
        claimed
    } else {
        raw
    };
    let protocol = first(x, &["protocol", "transport"]);
    let channel = first(
        x,
        &[
            "channel",
            "channel_id",
            "server",
            "server_name",
            "mcp_server",
        ],
    );
    let mcp = s(c, "via") == "mcp"
        || protocol.eq_ignore_ascii_case("mcp")
        || !s(x, "mcp_server").is_empty()
        || !s(x, "server").is_empty();
    let kind = if !plugin.is_empty() {
        "plugin"
    } else if mcp && !channel.is_empty() && owner.is_some() {
        "mcp"
    } else {
        "report"
    };
    if owner.is_none()
        && plugin.is_empty()
        && raw.is_empty()
        && matches!(
            claimed.to_ascii_lowercase().as_str(),
            "codex"
                | "cursor"
                | "gemini-cli"
                | "claude-code"
                | "claude code"
                | "gemini cli"
                | "local-edit"
                | "human"
                | "unknown"
        )
    {
        return;
    }
    if !explicit && owner.is_none() && plugin.is_empty() && raw.is_empty() {
        return;
    }
    let default_name = if owner.is_some() { parent } else { claimed };
    let value = if kind == "plugin" {
        plugin
    } else if kind == "mcp" {
        channel
    } else if !sub.is_empty() {
        sub
    } else if !channel.is_empty() {
        channel
    } else {
        default_name
    };
    let Some(name) = label(value) else { return };
    let holder = if kind == "plugin" { "obsidian" } else { parent };
    r["peer"] = json!(key(kind, holder, &name));
    r["peerName"] = json!(name);
    r["peerKind"] = json!(kind);
    r["brain"] = json!(holder);
    if kind == "plugin" {
        r["plugin"] = json!(plugin)
    }
    if mcp {
        r["protocol"] = json!("mcp")
    }
    if let Some(signal) = lifecycle(x) {
        r["connection"] = json!(signal)
    }
    if s(r, "call").is_empty() {
        let id = first(x, &["event_id", "operation_id", "request_id", "id"]);
        if token(id) {
            r["call"] = json!(id)
        }
    }
    if explicit
        && !s(r, "path").is_empty()
        && (mutating(s(r, "op")) || r["op"] == "read")
        && r["state"] == "unknown"
    {
        r["reported"] = json!(true);
    }
    if explicit && r["op"] == "activity" && !r["connection"].is_string() {
        r["connection"] = json!("reported")
    }
    if caller == "external" && owner.is_some() {
        r["actor"] = json!(parent)
    }
    if !sub.is_empty() && kind == "mcp" && sub.to_lowercase() != channel.to_lowercase() {
        if let Some(child) = label(sub) {
            r["mcpPeer"] = r["peer"].clone();
            r["mcpName"] = r["peerName"].clone();
            r["peer"] = json!(key("report", holder, &child));
            r["peerKind"] = json!("report");
            r["agent"] = json!(child);
            r["peerName"] = json!(child)
        }
    }
}

pub(crate) fn projection(a: &V) -> V {
    let now = num(a, "now");
    let mut cards = BTreeMap::<String, V>::new();
    let mut recent = BTreeMap::<(String, String), V>::new();
    let mut latest = BTreeMap::<String, i64>::new();
    let mut seen = HashSet::new();
    let disabled: HashSet<_> = rows(&a["disabled"]).iter().filter_map(V::as_str).collect();
    for src in rows(&a["discovered"]) {
        if disabled.contains(s(src, "parent")) {
            continue;
        }
        cards.insert(s(src, "id").to_owned(), src.clone());
    }
    let mut reports: Vec<_> = rows(&a["reports"])
        .iter()
        .filter(|r| {
            r["evidence"] == "declared"
                && r["joined"].is_null()
                && num(r, "at") >= now - 7 * 86400000
                && num(r, "at") <= now + 5000
                && !disabled.contains(s(r, "brain"))
        })
        .collect();
    reports.sort_by_key(|r| num(r, "at"));
    let mut expires = i64::MAX;
    for r in reports {
        let id = s(r, "peer");
        let at = num(r, "at");
        let old = r["past"] == true;
        if id.is_empty() || !seen.insert(s(r, "id")) {
            continue;
        }
        let channel = s(r, "mcpPeer");
        if !old && !channel.is_empty() {
            let item = cards
                .entry(channel.to_owned())
                .or_insert_with(|| blank("mcp", s(r, "brain"), s(r, "mcpName"), s(r, "mcpName")));
            item["last"] = json!(at);
            item["reported"] = json!(true);
            if !s(r, "connection").is_empty() {
                item["state"] = r["connection"].clone()
            }
        }
        if old && !cards.contains_key(id) {
            continue;
        }
        let item = cards.entry(id.to_owned()).or_insert_with(|| {
            let mut row = blank(
                s(r, "peerKind"),
                s(r, "brain"),
                s(r, "peerName"),
                s(r, "peerName"),
            );
            if r["peerKind"] == "plugin" {
                row["plugin"] = r["peerName"].clone()
            }
            row
        });
        if !old {
            item["reported"] = json!(true);
            if item["state"] == "missing" {
                item["state"] = json!("reported")
            }
            if r["connection"] == "offline" || r["connection"] == "connected" {
                item["state"] = r["connection"].clone();
                if r["connection"] == "offline" {
                    recent.retain(|(k, _), _| k != id)
                }
            }
            if at > num(item, "last") {
                item["last"] = json!(at)
            }
        }
        let op = s(r, "op");
        let file = s(r, "path");
        if file.is_empty()
            || !file.to_ascii_lowercase().ends_with(".md")
            || !(op == "read" || mutating(op))
        {
            continue;
        }
        let k = (id.to_owned(), file.to_owned());
        if matches!(s(r, "state"), "failed" | "refused" | "interrupted") {
            if !old {
                recent.remove(&k);
            }
            continue;
        }
        if r["state"] == "success" {
            let field = if op == "read" { "reads" } else { "writes" };
            item[field] = json!(num(item, field) + 1);
        }
        if old || r["state"] == "intent" || r["state"] == "waiting" || r["connection"] == "offline"
        {
            continue;
        }
        if !matches!(s(r, "state"), "success" | "running") && r["reported"] != true {
            continue;
        }
        if item["state"] == "offline" {
            item["state"] = json!("reported")
        }
        let end = at + if r["state"] == "running" { 30000 } else { 6800 };
        if end <= now {
            continue;
        }
        recent.insert(k,json!({"id":id,"path":file,"at":at,"until":end,"write":op!="read","pending":r["state"]!="success"}));
        latest.insert(id.to_owned(), end);
    }
    let mut list = Vec::new();
    for (id, mut row) in cards {
        let last = num(&row, "last");
        let mark = latest.get(&id).copied().unwrap_or(last + 12000);
        if last > 0 && mark > now && row["state"] != "offline" {
            row["recent"] = json!(true);
            expires = expires.min(mark);
        }
        list.push(row);
    }
    for beam in recent.values() {
        expires = expires.min(num(beam, "until"))
    }
    json!({"peers":list,"rays":recent.into_values().collect::<Vec<_>>(),"expires":if expires<i64::MAX{expires}else{0}})
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn separates_manifests_and_enablement() {
        let input = json!({"installed":[
   {"id":"smart-connections","name":"Smart Connections","main":true},
   {"id":"copilot","name":"Copilot","main":true},
   {"id":"meaning","name":"Meaning","description":"Using a tiny AI running on-device","main":true},
   {"id":"rain","name":"Daily Tasks","description":"No AI support","main":true},
   {"id":"bigbboy-agent-pulse-ui","name":"AI Pulse","main":true},
   {"id":"ghost","name":"AI example","main":false}
  ],"enabled":["copilot","meaning"]});
        let result = plugins(&input);
        assert_eq!(rows(&result).len(), 3);
        assert!(rows(&result)
            .iter()
            .any(|p| p["plugin"] == "smart-connections" && p["enabled"] == false));
        assert!(rows(&result)
            .iter()
            .any(|p| p["plugin"] == "meaning" && p["enabled"] == true));
    }
    #[test]
    fn metadata_does_not_imply_a_connection() {
        let result = logs(&json!({"now":90000,"entries":[
   {"host":"claude","name":"mcp-server-Obsidian.log","size":42,"running":true,"mtime":88000},
   {"host":"claude","name":"mcp-server-files.log","size":40,"mtime":89999},
   {"host":"chatgpt","name":"mcp-server-Obsidian-Work.log","running":false},
   {"host":"grok","name":"mcp-server-notes.log","size":3,"mtime":87000},
   {"host":"codex","name":"mcp-server-obsidian.log"}
  ],"bindings":["mcp:grok:notes"]}));
        assert_eq!(rows(&result).len(), 3);
        assert!(rows(&result)
            .iter()
            .any(|v| v["parent"] == "claude" && v["state"] == "missing" && v["last"] == 88000));
        assert!(rows(&result)
            .iter()
            .any(|v| v["parent"] == "chatgpt" && v["state"] == "offline"));
    }
}

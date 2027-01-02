//! Data shared by the native panel, the daily report and replay.
//! Labels and local date strings are supplied by the host. Tool output,
//! command lines, prompts and exception text never enter a failure record.
use crate::trace::*;
use serde_json::json;
use std::collections::{BTreeMap, BTreeSet, HashSet};

fn known_reason(raw: &str) -> Option<&'static str> {
    let code = raw.trim().to_ascii_lowercase().replace([' ', '-'], "_");
    match code.as_str() {
        "enoent"
        | "file_not_found"
        | "not_found"
        | "missing_file"
        | "no_such_file_or_directory" => Some("fileMissing"),
        "eacces" | "eperm" | "permission_denied" | "unauthorized" | "forbidden"
        | "access_denied" => Some("permissionDenied"),
        "eexist" | "file_exists" | "already_exists" => Some("fileExists"),
        "etimedout" | "timeout" | "timed_out" | "deadline_exceeded" => Some("timedOut"),
        "econnrefused" | "connection_refused" => Some("connectionRefused"),
        "econnreset" | "network_error" | "unreachable" | "enotfound" => Some("networkError"),
        "quota_exceeded" | "rate_limit_exceeded" | "usage_limit_reached" | "rate_limited" => {
            Some("limited")
        }
        "aborted" | "cancelled" | "interrupted" | "canceled" => Some("interrupted"),
        "invalid_arguments" | "invalid_input" | "invalid_params" | "invalid_request" => {
            Some("invalidArguments")
        }
        "rejected" | "denied" | "refused" | "blocked" => Some("refused"),
        "enospc" | "disk_full" => Some("storageFull"),
        _ => None,
    }
}
fn code_reason(t: &str) -> bool {
    let bytes = t.as_bytes();
    (2..=44).contains(&bytes.len())
        && (t.starts_with("ERR_") || t.starts_with('E') || t.contains('_'))
        && bytes
            .iter()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || *c == b'_')
        && !secret(t)
}
pub(crate) fn failure(r: &mut V, input: &V) {
    if !matches!(s(r, "state"), "failed" | "refused" | "interrupted") {
        return;
    }
    let x = if input["item"].is_object() {
        &input["item"]
    } else {
        input
    };
    for data in [
        x,
        &x["error"],
        &x["result"],
        &x["result"]["Err"],
        &x["tool_response"],
        &x["tool_output"],
        input,
    ] {
        for k in ["exit_code", "exitCode"] {
            if let Some(n) = data[k].as_i64().filter(|v| *v != 0) {
                r["exitCode"] = json!(n)
            }
        }
        for k in [
            "status_code",
            "statusCode",
            "http_status",
            "httpStatus",
            "status",
        ] {
            if let Some(n) = data[k].as_i64().filter(|n| (400..=599).contains(n)) {
                r["httpStatus"] = json!(n)
            }
        }
        if let Some(n) = data["code"]
            .as_i64()
            .filter(|n| (-99999..=99999).contains(n))
        {
            r["errorCode"] = json!(n)
        }
        for k in [
            "reason",
            "error_code",
            "code",
            "errorCode",
            "error",
            "message",
            "error_type",
            "reasonCode",
        ] {
            let raw = s(data, k);
            if raw.is_empty() {
                continue;
            }
            if let Some(key) = known_reason(raw) {
                r["reasonKey"] = json!(key)
            } else if code_reason(raw) {
                r["errorCode"] = json!(raw)
            }
        }
        if let Some(code) = s(data, "reason")
            .strip_prefix("http-")
            .and_then(|s| s.parse::<i64>().ok())
            .filter(|n| (400..=599).contains(n))
        {
            r["httpStatus"] = json!(code)
        }
        if r["reasonKey"].is_null()
            && matches!(
                s(data, "reasonKey"),
                "fileMissing"
                    | "permissionDenied"
                    | "fileExists"
                    | "timedOut"
                    | "connectionRefused"
                    | "networkError"
                    | "limited"
                    | "interrupted"
                    | "invalidArguments"
                    | "refused"
                    | "storageFull"
            )
        {
            r["reasonKey"] = data["reasonKey"].clone()
        }
    }
    if r["tool"].is_null() {
        let method = first(x, &["tool", "tool_name", "toolName", "method", "name"]);
        safeput(r, "tool", method)
    }
}
fn tool(r: &V) -> String {
    let name = s(r, "tool");
    let server = first(r, &["server", "plugin"]);
    if !server.is_empty() && !name.is_empty() && r["protocol"] == "mcp" {
        format!("{server}/{name}")
    } else {
        name.to_owned()
    }
}
pub(crate) fn alert(r: &V, kind: &str, other: &str) -> V {
    let mut a = json!({"id":s(r,"id"),"at":num(r,"at"),"actor":s(r,"actor"),"path":s(r,"path"),
        "kind":kind,"other":other,"op":s(r,"op"),"tool":tool(r),"declared":r["evidence"]=="declared"});
    for field in [
        "caller",
        "exitCode",
        "errorCode",
        "httpStatus",
        "reasonKey",
        "protocol",
        "via",
    ] {
        if !r[field].is_null() {
            a[field] = r[field].clone()
        }
    }
    if a["reasonKey"].is_null() {
        if let Some(k) = known_reason(s(r, "reason")) {
            a["reasonKey"] = json!(k)
        } else if code_reason(s(r, "reason")) {
            a["errorCode"] = r["reason"].clone()
        } else if let Some(n) = s(r, "reason")
            .strip_prefix("http-")
            .and_then(|s| s.parse::<u16>().ok())
        {
            a["httpStatus"] = json!(n)
        }
    }
    a
}
pub(crate) fn groups(alerts: &[V]) -> V {
    let mut by = BTreeMap::<&str, Vec<&V>>::new();
    for a in alerts.iter().rev() {
        by.entry(s(a, "kind")).or_default().push(a)
    }
    let mut groups = Vec::new();
    for (kind, list) in by {
        let n = list.len();
        let last = num(list[0], "at");
        let first = num(list[n - 1], "at");
        let mut dots = BTreeMap::<i64, usize>::new();
        for a in &list {
            let pos = if first == last {
                0
            } else {
                (num(a, "at") - first) * 31 / (last - first)
            };
            *dots.entry(pos).or_default() += 1;
        }
        let line = dots
            .iter()
            .map(|(k, count)| json!({"offset":k*1000/31,"n":count}))
            .collect::<Vec<_>>();
        let entries = list.iter().take(240).copied().collect::<Vec<_>>();
        groups.push(json!({"kind":kind,"count":n,"items":entries,"dots":line,"first":first,"last":last,"clipped":entries.len()<n}));
    }
    groups.sort_by_key(|v| std::cmp::Reverse(num(v, "last")));
    V::Array(groups)
}
fn ratio(v: f64, total: f64) -> f64 {
    if total <= 0. {
        return 0.;
    }
    ((v / total).clamp(0., 1.) * 10000.).round() / 100.
}
fn hours(input: &V) -> V {
    let peak = rows(input).iter().filter_map(V::as_f64).fold(0., f64::max);
    V::Array(
        (0..24)
            .map(|i| {
                let n = &input[i];
                json!({"hour":i,"n":n,"height":ratio(n.as_f64().unwrap_or(0.),peak)})
            })
            .collect(),
    )
}
fn chart(data: &V, total: f64) -> V {
    let mut list = data
        .as_object()
        .into_iter()
        .flatten()
        .map(|(key, n)| json!({"id":key,"n":n,"share":ratio(n.as_f64().unwrap_or(0.),total)}))
        .collect::<Vec<_>>();
    list.sort_by_key(|p| std::cmp::Reverse(num(p, "n")));
    V::Array(list)
}
fn usage(data: &V) -> V {
    let mut combined = [None::<i64>; 24];
    let mut days = vec![];
    for (day, items) in data["heat"].as_object().into_iter().flatten() {
        for (idx, n) in rows(items).iter().take(24).enumerate() {
            if let Some(value) = n.as_i64() {
                *combined[idx].get_or_insert(0) += value
            }
        }
        days.push(json!({"day":day.parse::<i64>().ok(),"hours":hours(items)}));
    }
    days.sort_by_key(|d| std::cmp::Reverse(num(d, "day")));
    let mut points = rows(&data["points"]).to_vec();
    points.reverse();
    let total = data["total"].as_f64().unwrap_or(0.);
    json!({"days":days,"hours":hours(&json!(combined)),"actors":chart(&data["actors"],total),
      "models":chart(&data["models"],total),"points":points,"total":data["total"],"cost":data["cost"]})
}
fn tone(label: &str) -> usize {
    label
        .bytes()
        .fold(0usize, |a, b| a.wrapping_mul(31).wrapping_add(b as usize))
        % 5
}
fn actions(data: &V) -> V {
    let mut list = vec![];
    for (name, v) in data.as_object().into_iter().flatten() {
        let (read, search, write) = (num(v, "reads"), num(v, "searches"), num(v, "writes"));
        let total = read + search + write;
        if total == 0 {
            continue;
        }
        let again = num(v, "repeated").min(read);
        let miss = num(v, "misses").min(search);
        // Repeat reads and misses are subsets, so each action contributes once.
        let parts = [
            ("read", read - again),
            ("search", search - miss),
            ("write", write),
            ("repeated", again),
            ("misses", miss),
        ]
        .into_iter()
        .filter(|(_, n)| *n > 0)
        .map(|(k, n)| json!({"key":k,"n":n,"share":ratio(n as f64,total as f64)}))
        .collect::<Vec<_>>();
        list.push(json!({"id":name,"tone":tone(name),"total":total,"parts":parts}));
    }
    list.sort_by_key(|r| std::cmp::Reverse(num(r, "total")));
    V::Array(list)
}
fn notes(data: &V) -> V {
    let mut list = vec![];
    for (path, actors) in data.as_object().into_iter().flatten() {
        let n = actors
            .as_object()
            .into_iter()
            .flat_map(|m| m.values())
            .filter_map(V::as_i64)
            .sum::<i64>();
        list.push(json!({"path":path,"actors":actors,"n":n}));
    }
    list.sort_by_key(|r| std::cmp::Reverse(num(r, "n")));
    list.truncate(20);
    V::Array(list)
}
fn signals(selected: &[&V]) -> V {
    let mut devices = BTreeMap::new();
    let mut skills = BTreeMap::new();
    let mut observed = HashSet::new();
    let mut quotas = BTreeMap::new();
    let mut children = BTreeSet::new();
    for &r in selected {
        let actor = s(r, "actor");
        let (device, person, run) = (s(r, "device"), s(r, "collaborator"), s(r, "automation"));
        if !device.is_empty() || !person.is_empty() || !run.is_empty() {
            let location = if s(r, "location").is_empty() {
                "unknown"
            } else {
                s(r, "location")
            };
            let entry=devices.entry((actor,device,person,run,location,s(r,"evidence"))).or_insert_with(||json!({
                "actor":actor,"device":device,"collaborator":person,"automation":run,"location":location,"evidence":r["evidence"]}));
            crate::trace_history::increment(entry, "count", 1);
            entry["at"] = r["at"].clone();
            entry["id"] = r["id"].clone();
        }
        if r["op"] == "quota" && r["evidence"] == "direct" {
            quotas.insert((actor, s(r, "quota")), r);
        }
        if r["op"] == "child" && r["child"].is_string() {
            children.insert((actor, s(r, "child")));
        }
        if r["parentSession"].is_string()
            && r["session"].is_string()
            && r["parentSession"] != r["session"]
        {
            children.insert((actor, s(r, "session")));
        }
        if r["op"] != "skill" || r["via"] == "inventory" || s(r, "skill").is_empty() {
            continue;
        }
        let name = s(r, "skill");
        let kind = s(r, "phase");
        if !matches!(kind, "called" | "reference" | "accessed" | "loaded") {
            continue;
        }
        if !observed.insert((
            actor,
            s(r, "session"),
            kind,
            name,
            first(r, &["call", "request", "id"]),
        )) {
            continue;
        }
        let entry = skills
            .entry((actor, name))
            .or_insert_with(|| json!({"actor":actor,"name":name}));
        crate::trace_history::increment(entry, kind, 1);
        entry["at"] = r["at"].clone();
    }
    let mut by = BTreeMap::<_, Vec<&V>>::new();
    for ((actor, _), r) in quotas {
        by.entry(actor).or_default().push(r)
    }
    let mut d = devices.into_values().collect::<Vec<_>>();
    d.sort_by_key(|e| std::cmp::Reverse(num(e, "at")));
    let mut k = skills.into_values().collect::<Vec<_>>();
    k.sort_by_key(|e| std::cmp::Reverse(num(e, "at")));
    json!({"devices":d,"skills":k,"quotas":by,"childCount":children.len()})
}
pub(crate) fn compose(summary: &V, selected: &[&V], alerts: &[V]) -> V {
    let mut head = signals(selected);
    head["hours"] = hours(&summary["hours"]);
    head["bars"] = actions(&summary["actors"]);
    head["notes"] = notes(&summary["files"]);
    head["usage"] = usage(&summary["usage"]);
    head["groups"] = groups(alerts);
    head["recent"] = json!(rows(&summary["visible"])
        .iter()
        .rev()
        .take(6)
        .collect::<Vec<_>>());
    head["transfers"] = json!(rows(&summary["transfers"])
        .iter()
        .rev()
        .map(|t| {
            let mut v = (*t).clone();
            let actions = rows(&v["actions"]);
            if let Some(id) = actions.first() {
                if let Some(r) = selected.iter().find(|r| r["id"] == *id) {
                    v["target"] = json!(first(r, &["caller", "actor"]))
                }
            }
            v["stage"] = json!(if rows(&v["actions"]).is_empty() {
                "delegated"
            } else {
                "taken"
            });
            v
        })
        .collect::<Vec<_>>());
    head
}
fn member(item: &V, now: i64) -> V {
    let name = s(item, "name");
    let active = num(item, "active");
    json!({"name":name,"tone":tone(name),"unread":item["unread"],"active":item["active"],
        "recent":active>0&&(-5000..300000).contains(&(now-active))})
}
pub(crate) fn cards(input: &V) -> V {
    let now = num(input, "now");
    let list = rows(&input["hosts"]);
    let count = list
        .iter()
        .map(|h| num(&h["process"], "count"))
        .sum::<i64>();
    let bytes = list
        .iter()
        .map(|h| num(&h["process"], "memory"))
        .sum::<i64>();
    let mut result = vec![];
    for h in list {
        let profile = &h["profile"];
        let p = &h["process"];
        let mut bars = vec![];
        for (key, source, den, div) in [
            ("process", "count", count as f64, 1.),
            ("cpu", "cpu", 100., 1.),
            ("memory", "memory", bytes as f64, 1048576.),
        ] {
            let value = p[source].as_f64();
            bars.push(json!({"key":key,"value":value.map(|v|(v*10./div).round()/10.),"share":value.map(|v|ratio(v,den))}));
        }
        let people = rows(&profile["roles"])
            .iter()
            .map(|r| member(r, now))
            .collect::<Vec<_>>();
        let teams=rows(&profile["groups"]).iter().map(|g|{
            let avatars=rows(&g["members"]).iter().map(|name|{
                people.iter().find(|person|person["name"]==*name).cloned().unwrap_or_else(||member(&json!({"name":name}),now))
            }).collect::<Vec<_>>();
            json!({"name":g["name"],"avatars":avatars,"found":avatars.len(),"members":g["membersCount"],"unread":g["unread"]})
        }).collect::<Vec<_>>();
        let mut indicators = vec![];
        for (signal, label) in [
            ("installation", "installed"),
            ("package", "installed"),
            ("process", "online"),
            ("session", "logging"),
        ] {
            if rows(&h["evidence"]).iter().any(|v| v == signal) && !indicators.contains(&label) {
                indicators.push(label)
            }
        }
        result.push(json!({"id":h["id"],"indicators":indicators,"roles":people,"teams":teams,"gauges":bars,"tone":tone(s(h,"id")),
            "channel":channel(h),"active":rows(&input["live"]).iter().any(|id|*id==h["id"])}));
    }
    json!(result)
}
pub(crate) fn channel(h: &V) -> V {
    let status = s(h, "channel");
    let (label, kind, help) = match status {
        "off" => ("restricted", "restricted", "whyPermission"),
        "unavailable" => ("restricted", "restricted", "whyRecords"),
        "noNode" => ("restricted", "restricted", "whyNode"),
        "hookOnly" => ("restricted", "restricted", "whyHook"),
        "waitingTrust" => ("restricted", "restricted", "whyTrust"),
        "conflict" => ("setupConflict", "error", ""),
        "offline" => ("offline", "offline", ""),
        other => (other, "ok", ""),
    };
    json!({"label":label,"kind":kind,"help":help})
}
pub(crate) fn playback(a: &V) -> V {
    let speed = a["speed"]
        .as_f64()
        .filter(|n| n.is_finite())
        .unwrap_or(1.)
        .round()
        .clamp(1., 1200.);
    let n = num(a, "size").max(0) as usize;
    if n == 0 {
        return json!(speed);
    }
    crate::bridge::floats(|buf| {
        let Some(times) = buf.get(..n) else {
            return V::Null;
        };
        let end = times.last().copied().unwrap_or_default();
        let cursor = (a["cursor"].as_f64().unwrap_or(0.)
            + a["elapsed"].as_f64().unwrap_or_default().max(0.) * speed)
            .min(end);
        let frame = times.partition_point(|&t| t <= cursor).saturating_sub(1);
        let wait = times
            .get(frame + 1)
            .map(|next| ((*next - cursor) / speed).clamp(25., 250.));
        json!({"frame":frame,"cursor":cursor,"delay":wait})
    })
}
pub(crate) fn plan(op: &str, a: &V) -> Option<V> {
    Some(match op {
        "trace-cards" => cards(a),
        "trace-channel" => channel(a),
        "trace-clock" => playback(a),
        "trace-quota-display" => usage(a),
        _ => return None,
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn activity_segments_count_each_action_once() {
        let plot = actions(
            &json!({"codex":{"reads":3,"searches":2,"writes":1,"misses":1,"repeated":2},"empty":{}}),
        );
        assert_eq!(rows(&plot).len(), 1);
        assert_eq!(
            rows(&plot[0]["parts"])
                .iter()
                .map(|v| num(v, "n"))
                .sum::<i64>(),
            6
        );
    }
    #[test]
    fn safe_failure_metadata_only() {
        let mut item = json!({"state":"failed"});
        failure(
            &mut item,
            &json!({"exit_code":2,"error":{"message":"private body","code":"ENOENT"}}),
        );
        assert_eq!(item["reasonKey"], "fileMissing");
        assert_eq!(item["exitCode"], 2);
        assert!(!item.to_string().contains("private body"));
    }
}

//! Evidence joins are constrained by operation, result, vault-relative path,
//! identities and lifecycle. Timestamps only bound the set to search.
use crate::trace::*;
use serde_json::json;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
const DAY: i64 = 86_400_000;
fn physical(r: &V) -> bool {
    matches!(s(r, "via"), "vault" | "config" | "editor") && r["applied"] == true
}
fn matching(old: &V, new: &V, k: &str) -> bool {
    !s(old, k).is_empty() && old[k] == new[k]
}
fn compatible(a: &V, b: &V, k: &str) -> bool {
    s(a, k).is_empty() || s(b, k).is_empty() || a[k] == b[k]
}
fn equivalent(a: &str, b: &str) -> bool {
    a == b
        || matches!(
            (a, b),
            ("write", "modify" | "create")
                | ("create" | "modify", "write")
                | ("edit", "modify")
                | ("modify", "edit")
                | ("move", "rename")
                | ("rename", "move")
                | ("copy", "create")
                | ("create", "copy")
        )
}
fn certainty(r: &V) -> i32 {
    if s(r, "evidence") == "inferred" {
        0
    } else if s(r, "evidence") == "declared" {
        1
    } else if s(r, "via") == "otel" {
        2
    } else if s(r, "via") == "hook" {
        3
    } else {
        4
    }
}
fn joinable(a: &V, b: &V) -> bool {
    if (a["evidence"] == "declared") != (b["evidence"] == "declared") {
        return false;
    }
    if a["evidence"] == "declared" && a["principal"] != b["principal"] {
        return false;
    }
    if a["op"] == "quota" && a["quota"] != b["quota"] {
        return false;
    }
    if a["op"] == "skill" && b["op"] == "skill" && a["skill"] != b["skill"] {
        return false;
    }
    if !compatible(a, b, "peer") || !compatible(a, b, "client") {
        return false;
    }
    if a["id"] == b["id"] {
        return true;
    }
    if a["actor"] != b["actor"]
        || physical(a)
        || physical(b)
        || !compatible(a, b, "session")
        || !compatible(a, b, "turn")
    {
        return false;
    }
    let call = matching(a, b, "call") || matching(a, b, "request");
    if !call {
        return false;
    }
    let old = s(a, "op");
    let new = s(b, "op");
    if matches!(new, "returned") {
        return active(a);
    }
    if !compatible(a, b, "path") || !compatible(a, b, "previous") {
        return false;
    }
    if matches!(old, "fileMetric") {
        return equivalent(s(a, "metric"), new);
    }
    if matches!(new, "fileMetric") {
        return equivalent(old, s(b, "metric"));
    }
    if (old == "tool" || new == "tool") && (a["via"] == "otel" || b["via"] == "otel") {
        return matching(a, b, "tool");
    }
    equivalent(old, new)
        || (active(a) && matches!(old, "tool" | "command" | "mcp" | "approval") && meaningful(new))
}
fn finish_state(r: &V) -> bool {
    matches!(
        s(r, "state"),
        "success" | "failed" | "interrupted" | "refused"
    )
}
fn combine(old: &V, new: &V) -> V {
    // Closed calls are never reopened by a rewritten log or a delayed hook.
    if finish_state(old)
        && finish_state(new)
        && old["state"] == new["state"]
        && old["op"] == new["op"]
        && (matching(old, new, "call") || matching(old, new, "request"))
        && new
            .as_object()
            .into_iter()
            .flatten()
            .all(|(k, v)| matches!(k.as_str(), "at" | "id" | "past" | "began") || old[k] == *v)
    {
        return old.clone();
    }
    if finish_state(old) && active(new) {
        return old.clone();
    }
    let mut out = old.clone();
    let take = (!finish_state(old) && finish_state(new))
        || (finish_state(old) == finish_state(new)
            && certainty(new) >= certainty(old)
            && num(new, "at") >= num(old, "at"));
    for (key, val) in new.as_object().into_iter().flatten() {
        if matches!(key.as_str(), "id" | "began") || val.is_null() {
            continue;
        }
        if matches!(key.as_str(), "state" | "op" | "at" | "via" | "evidence")
            && new["op"] == "fileMetric"
            && old["op"] != "fileMetric"
        {
            continue;
        }
        if key == "op" && new["op"] == "returned" {
            continue;
        }
        if key == "op" && new["op"] == "tool" && meaningful(s(old, "op")) {
            continue;
        }
        if take || out[key].is_null() || (old["op"] == "fileMetric" && new["op"] != "fileMetric") {
            out[key] = val.clone()
        }
    }
    if active(old) && s(new, "op") == "returned" {
        out["state"] = new["state"].clone();
        out["at"] = new["at"].clone();
    }
    if take && new["evidence"] == "direct" && new["indirect"] != true {
        out.as_object_mut().unwrap().remove("indirect");
    }
    if !active(&out)
        && num(&out, "began") > 0
        && out["duration"].is_null()
        && num(&out, "at") >= num(&out, "began")
    {
        out["duration"] = json!(num(&out, "at") - num(&out, "began"));
    }
    out
}
fn supports(f: &V, t: &V) -> bool {
    if !physical(f)
        || physical(t)
        || !matching(f, t, "path")
        || !mutating(s(t, "op"))
        || !equivalent(s(f, "op"), s(t, "op"))
        || s(t, "state") != "success"
        || !compatible(f, t, "previous")
        || (t["indirect"] == true && t["strict"] != true)
    {
        return false;
    }
    if matches!(s(t, "op"), "rename" | "move") && !matching(f, t, "previous") {
        return false;
    }
    if t["evidence"] == "inferred" && t["strict"] != true {
        return false;
    }
    if t["via"] == "report" || t["via"] == "mcp" || t["via"] == "rest" || t["via"] == "uri" {
        return matching(f, t, "request") || matching(f, t, "call");
    }
    let file = num(f, "at");
    let end = num(t, "at");
    let start = if num(t, "began") > 0 {
        num(t, "began")
    } else {
        end - num(t, "duration").clamp(0, 120_000)
    };
    file >= start - 1500 && file <= end + 4000
}
fn projected(f: &V, candidates: &[usize], all: &[V]) -> V {
    if f["via"] == "editor" {
        return f.clone();
    }
    let mut v = f.clone();
    if candidates.is_empty() {
        return v;
    }
    if candidates.len() != 1 {
        // A single external effect and competing writers: no last-writer guess.
        for k in TEXT_KEYS {
            if !matches!(*k, "version" | "reason") {
                v.as_object_mut().unwrap().remove(*k);
            }
        }
        for key in [
            "principal",
            "caller",
            "device",
            "collaborator",
            "automation",
            "location",
            "origin",
        ] {
            v.as_object_mut().unwrap().remove(key);
        }
        v["actor"] = json!("unknown");
        v["evidence"] = json!("unknown");
        v["ambiguous"] = json!(true);
        v["candidates"] = json!(candidates.len());
        return v;
    }
    let tool = &all[candidates[0]];
    for k in TEXT_KEYS.iter().copied().chain([
        "duration",
        "actor",
        "background",
        "readOnlyHint",
        "began",
        "previous",
        "principal",
        "caller",
        "device",
        "collaborator",
        "automation",
        "location",
        "server",
    ]) {
        if !tool[k].is_null() {
            v[k] = tool[k].clone()
        }
    }
    for k in ["added", "removed", "links", "properties", "tags"] {
        if v[k].is_null() && !tool[k].is_null() {
            v[k] = tool[k].clone()
        }
    }
    if tool["op"] == "copy" {
        v["op"] = json!("copy")
    }
    v["evidence"] = json!(if tool["evidence"] == "declared" {
        "declared"
    } else if tool["applied"] == true && tool["evidence"] == "direct" {
        "direct"
    } else {
        "correlated"
    });
    v["origin"] = tool["via"].clone();
    v
}
pub(crate) fn reconcile(input: &V, near: &[V]) -> V {
    let mut x = input.clone();
    let matched = near.iter().find(|r| joinable(r, input));
    if let Some(prior) = matched {
        x = combine(prior, input)
    } else if input["op"] == "returned" {
        return json!([]);
    }
    let mut changed = vec![];
    // Recompute the local join on each side, including late competing evidence.
    let mut all: Vec<_> = near
        .iter()
        .filter(|r| r["id"] != x["id"])
        .cloned()
        .collect();
    let added = all.len();
    all.push(x.clone());
    if x["op"] == "turn" && !active(&x) && !s(&x, "session").is_empty() {
        for row in &mut all[..added] {
            if active(row)
                && (row["evidence"] == "declared") == (x["evidence"] == "declared")
                && row["actor"] == x["actor"]
                && matching(row, &x, "session")
                && compatible(row, &x, "turn")
                && num(row, "at") <= num(&x, "at")
                && row["background"] != true
            {
                row["state"] = json!(if matches!(s(&x, "state"), "paused" | "limited") {
                    s(&x, "state")
                } else if x["state"] == "success" {
                    "unknown"
                } else {
                    "interrupted"
                });
                row["ended"] = x["at"].clone();
            }
        }
    }
    if x["op"] == "handoff" && !s(&x, "handoff").is_empty() && x["state"] == "success" {
        for r in &mut all[..added] {
            if crate::trace_metrics::addresses(&x, r) {
                r["delegator"] = x["actor"].clone()
            }
        }
    } else if !s(&x, "handoff").is_empty() {
        let mut eligible = near
            .iter()
            .filter(|r| crate::trace_metrics::addresses(r, &x));
        if let Some(link) = eligible.next() {
            if eligible.next().is_none() {
                all[added]["delegator"] = link["actor"].clone()
            }
        }
    }
    if mutating(s(&x, "op")) && !s(&x, "path").is_empty() {
        let obs: Vec<_> = all
            .iter()
            .enumerate()
            .filter(|(_, v)| physical(v) && matching(v, &x, "path"))
            .map(|(i, _)| i)
            .collect();
        let mut groups = BTreeMap::<usize, Vec<usize>>::new();
        for ti in 0..all.len() {
            if physical(&all[ti]) {
                continue;
            }
            let mut eligible: Vec<_> = obs
                .iter()
                .copied()
                .filter(|&i| supports(&all[i], &all[ti]))
                .collect();
            if eligible.len() > 1 {
                // Prefer the already identified observation. Equal-path races never
                // resolve using timestamp distance alone.
                eligible.retain(|&i| {
                    matching(&all[i], &all[ti], "call")
                        || matching(&all[i], &all[ti], "request")
                        || all[ti]["joined"] == all[i]["id"]
                });
            }
            if eligible.len() != 1 {
                continue;
            }
            let fi = eligible[0];
            if all[fi]["via"] == "editor" && all[ti]["actor"] != "human" {
                continue;
            }
            groups.entry(fi).or_default().push(ti);
            all[ti]["joined"] = all[fi]["id"].clone();
        }
        for (index, group) in groups {
            all[index] = projected(&all[index], &group, &all)
        }
    }
    // Some native adapters report an external rename as remove + add.
    // Only an exact, successful two-ended operation can connect that pair.
    let moves: Vec<usize> = all
        .iter()
        .enumerate()
        .filter(|(_, v)| {
            matches!(s(v, "op"), "move" | "rename")
                && !physical(v)
                && v["state"] == "success"
                && !s(v, "previous").is_empty()
                && (v["strict"] == true || matches!(s(v, "evidence"), "direct" | "correlated"))
        })
        .map(|(i, _)| i)
        .collect();
    for &i in &moves {
        let t = &all[i];
        if t["joined"].is_string()
            || moves.iter().any(|&k| {
                k != i && (matching(t, &all[k], "path") || matching(t, &all[k], "previous"))
            })
        {
            continue;
        }
        let mut source = Vec::new();
        let mut dest = Vec::new();
        for (k, f) in all.iter().enumerate() {
            if !physical(f)
                || (f["joined"].is_string() && f["joined"] != t["id"])
                || f["ambiguous"] == true
                || f["actor"] != "unknown"
            {
                continue;
            }
            if num(f, "at") < num(t, "at") - num(t, "duration").clamp(0, 120000) - 1500
                || num(f, "at") > num(t, "at") + 4000
            {
                continue;
            }
            if f["op"] == "delete" && f["path"] == t["previous"] {
                source.push(k)
            }
            if f["op"] == "create" && f["path"] == t["path"] {
                dest.push(k)
            }
        }
        if source.len() != 1 || dest.len() != 1 {
            continue;
        }
        let claim = t["id"].clone();
        // Windows can deliver deletion, creation and completion before the
        // destination has been read. Only identical revisions prove a zero diff.
        let before = &all[source[0]]["beforeHash"];
        if before.is_string() && *before == all[dest[0]]["afterHash"] {
            let hash = before.clone();
            all[i]["added"] = json!(0);
            all[i]["removed"] = json!(0);
            all[i]["beforeHash"] = hash.clone();
            all[i]["afterHash"] = hash;
        }
        all[source[0]]["joined"] = claim.clone();
        all[dest[0]]["joined"] = claim;
        all[i]["applied"] = json!(true);
        all[i]["evidence"] = json!("correlated");
        all[i].as_object_mut().unwrap().remove("indirect");
    }
    for r in all {
        if !near.iter().any(|v| v["id"] == r["id"] && v == &r) {
            changed.push(r)
        }
    }
    V::Array(changed)
}
pub(crate) fn live(rows: &[V], now: i64) -> V {
    let mut seen = HashSet::new();
    let mut turns = HashSet::new();
    let mut list = vec![];
    let is_hand = |v: &V| {
        matches!(
            s(v, "actor"),
            "codex"
                | "claude-code"
                | "cursor"
                | "gemini-cli"
                | "windsurf"
                | "aider"
                | "opencode"
                | "copilot"
        )
    };
    let mut terminals = HashSet::new();
    for row in rows {
        if row["op"] == "turn" && !active(row) && !s(row, "turn").is_empty() {
            terminals.insert((s(row, "actor"), s(row, "session"), s(row, "turn")));
        }
    }
    for pass in [false, true] {
        for r in rows.iter().rev() {
            if (r["op"] == "turn") != pass
                || !is_hand(r)
                || !active(r)
                || r["past"] == true
                || r["joined"].is_string()
                || matches!(s(r, "evidence"), "declared" | "inferred" | "unknown")
                    && r["strict"] != true
            {
                continue;
            }
            if matches!(
                s(r, "op"),
                "goal"
                    | "model"
                    | "usage"
                    | "quota"
                    | "retry"
                    | "activity"
                    | "fileMetric"
                    | "signature"
            ) {
                continue;
            }
            let age = now - num(r, "at");
            let ttl = if r["background"] == true {
                DAY
            } else if r["state"] == "waiting" {
                3600_000
            } else {
                30 * 60_000
            };
            if !(-5000..ttl).contains(&age) {
                continue;
            }
            let scope = (s(r, "actor"), s(r, "session"), s(r, "turn"));
            if (terminals.contains(&scope) && r["background"] != true)
                || (pass && turns.contains(&scope))
            {
                continue;
            }
            let id = first(r, &["call", "task", "request", "id"]);
            if !seen.insert((scope, id)) {
                continue;
            }
            turns.insert(scope);
            list.push(r);
        }
    }
    json!(list)
}

pub(crate) fn increment(v: &mut V, k: &str, by: i64) {
    if k.is_empty() || matches!(k, "__proto__" | "constructor" | "prototype") {
        return;
    }
    v[k] = json!(num(v, k).saturating_add(by))
}
fn alert(alerts: &mut Vec<V>, r: &V, kind: &str, other: &str) {
    alerts.push(crate::trace_dashboard::alert(r, kind, other));
}
pub(crate) fn verified(r: &V) -> bool {
    matches!(s(r, "evidence"), "correlated" | "direct")
        && s(r, "state") == "success"
        && r["indirect"] != true
        && r["ambiguous"] != true
}
pub(crate) fn stats(a: &V) -> V {
    query(a, rows(&a["rows"]).iter().collect())
}
pub(crate) fn query(a: &V, input: Vec<&V>) -> V {
    let now = num(a, "now");
    let since = num(a, "since").max(now - 7 * DAY);
    let start = num(a, "day");
    let tz = num(a, "offset");
    let mut by_actor = json!({});
    let mut by_file = json!({});
    let mut models = json!({});
    let mut totals = json!({});
    let mut hours = [0i64; 24];
    let mut alerts = vec![];
    let mut sessions = BTreeSet::new();
    let mut children = BTreeSet::new();
    let mut last_read = HashMap::new();
    let mut previous = HashMap::new();
    let mut spans = vec![];
    let mut handoffs = vec![];
    let mut changed = 0;
    let mut claim_counts = json!({});
    let mut rows: Vec<_> = input
        .into_iter()
        .filter(|r| !r["joined"].is_string() && num(r, "at") >= since && num(r, "at") <= now + 5000)
        .collect();
    rows.sort_by_key(|r| num(r, "at"));
    let mut aliases = BTreeSet::new();
    let focus = s(a, "path");
    if !focus.is_empty() {
        let mut target = focus;
        for r in rows.iter().rev() {
            let current = s(r, "path");
            let effect = r["state"] == "success" && (r["applied"] == true || verified(r));
            if current == target {
                aliases.insert(s(r, "id"));
                if effect && matches!(s(r, "op"), "move" | "rename") && !s(r, "previous").is_empty()
                {
                    target = s(r, "previous")
                } else if effect && (r["op"] == "create" || r["op"] == "copy") {
                    break;
                }
            } else if r["previous"] == target && matches!(s(r, "op"), "move" | "rename") {
                aliases.insert(s(r, "id"));
                if effect {
                    break;
                }
            }
        }
    }
    let mut visible = Vec::new();
    let mut selected = vec![];
    for r in rows {
        let at = num(r, "at");
        let op = s(r, "op");
        let path = s(r, "path");
        let action = s(r, "actor");
        let id = s(r, "id");
        if !focus.is_empty() && !aliases.contains(id) {
            continue;
        }
        if !s(a, "actor").is_empty() && s(a, "actor") != action {
            continue;
        }
        if !s(a, "peer").is_empty() && a["peer"] != r["peer"] && a["peer"] != r["mcpPeer"] {
            continue;
        }
        selected.push(r);
        visible.push(id);
        let session = s(r, "session");
        let child = s(r, "child");
        let reliable = verified(r);
        let writer = mutating(op);
        let metric = crate::trace_metrics::category(r);
        let actor = crate::trace_metrics::owner(r);
        if op == "signature" && r["phase"] != "removed" {
            increment(&mut claim_counts, action, 1)
        }
        if !session.is_empty() {
            sessions.insert((action, session));
        }
        if !child.is_empty() {
            children.insert((action, child));
        }
        if r["parentSession"].is_string()
            && !session.is_empty()
            && r["parentSession"] != r["session"]
        {
            children.insert((action, session));
        }
        if (op == "turn" || op == "child") && !session.is_empty() && num(r, "began") > 0 {
            let end = if active(r) {
                now.min(at + 1_800_000)
            } else {
                at
            };
            let typ = if op == "turn" { 0usize } else { 1 };
            spans.push((num(r, "began"), 1i32, typ));
            spans.push((end.max(num(r, "began")), -1, typ))
        }
        if !s(r, "model").is_empty() {
            increment(&mut models, s(r, "model"), 1)
        }
        if op == "handoff" || (!s(r, "delegator").is_empty() && !s(r, "handoff").is_empty()) {
            handoffs.push(id);
        }
        if matches!(s(r, "state"), "failed" | "refused" | "interrupted") {
            increment(&mut totals, "failures", 1);
            alert(&mut alerts, r, s(r, "state"), "")
        }
        if r["limited"] == true {
            alert(&mut alerts, r, "limited", "")
        }
        if matches!(op, "risk" | "sync" | "conflict" | "health") {
            alert(&mut alerts, r, op, "")
        }
        let Some(category) = metric else { continue };
        hours[(at + tz).rem_euclid(DAY) as usize / 3_600_000] += 1;
        increment(&mut totals, category, 1);
        increment(&mut by_actor[actor], category, 1);
        if !path.is_empty() {
            increment(&mut by_file[path], actor, 1);
            if crate::trace::rows(&a["watch"])
                .iter()
                .filter_map(V::as_str)
                .map(|p| p.trim_matches('/'))
                .any(|p| {
                    !p.is_empty()
                        && (p == path
                            || path
                                .strip_prefix(p)
                                .is_some_and(|rest| rest.starts_with('/')))
                })
            {
                alert(&mut alerts, r, "watched", "")
            }
        }
        if r["miss"] == true && op == "search" && reliable {
            increment(&mut by_actor[actor], "misses", 1)
        }
        if r["ambiguous"] == true {
            alert(&mut alerts, r, "ambiguous", "")
        }
        if !reliable || actor == "unknown" || path.is_empty() {
            continue;
        }
        if writer {
            if num(r, "added") > 0 && r["applied"] == true {
                increment(&mut by_actor[actor], "added", num(r, "added"));
                changed += num(r, "added");
            }
            previous.insert(path, at);
        } else if matches!(op, "read" | "image" | "open") {
            if let Some(last) = last_read.insert((path, actor), at) {
                if last >= *previous.get(path).unwrap_or(&0) {
                    increment(&mut by_actor[actor], "repeated", 1)
                }
            }
        }
    }
    let report = crate::trace_metrics::day(&selected, start);
    let usage = crate::trace_metrics::usage(&selected, tz, &mut by_actor);
    let transfers = crate::trace_metrics::transfers(&selected);
    alerts.extend(crate::trace_metrics::collisions(&selected));
    alerts.sort_by_key(|a| num(a, "at"));
    spans.sort_by_key(|(at, delta, _)| (*at, -*delta));
    let mut concurrent = [0i32; 2];
    let mut peak = [0i32; 2];
    for (_, d, i) in spans {
        concurrent[i] += d;
        peak[i] = peak[i].max(concurrent[i]);
    }
    let count = alerts.len();
    let cut = if a["cmd"]=="report"{0}else{count.saturating_sub(240)};
    let mut result = json!({"actors":by_actor,"files":by_file,"models":models,"total":totals,"hours":hours,"daily":report["activity"],"report":report,"usage":usage,"transfers":transfers,"claims":claim_counts,
  "sessions":sessions.len(),"children":children.len(),"peak":peak,"alerts":&alerts[cut..],"alertsTotal":count,
  "handoffs":handoffs,"attributedLines":changed,"visible":visible});
    if a["panel"] == true {
        result["dashboard"] = crate::trace_dashboard::compose(&result, &selected, &alerts, now);
    }
    result
}

// Net observed changes, never an invented initial vault size. A delete
// belongs to this trail even when the original node has since disappeared.
pub(crate) fn growth(data: &[V]) -> V {
    let mut values = Vec::with_capacity(data.len());
    let mut count = 0i64;
    let (mut lo, mut hi) = (0i64, 0i64);
    for e in data {
        if e["applied"] == true
            && e["state"] == "success"
            && s(e, "path").to_ascii_lowercase().ends_with(".md")
            && e["joined"].is_null()
        {
            count += match s(e, "op") {
                "create" | "copy" => 1,
                "delete" => -1,
                _ => 0,
            };
        }
        lo = lo.min(count);
        hi = hi.max(count);
        values.push(count)
    }
    let start = data.first().map_or(0, |e| num(e, "at"));
    let span = data.last().map_or(0, |e| num(e, "at") - start);
    let height = |v| {
        if hi == lo {
            0.5
        } else {
            (hi - v) as f64 / (hi - lo) as f64
        }
    };
    let xs: Vec<_> = data
        .iter()
        .enumerate()
        .map(|(i, e)| {
            if span > 0 {
                (num(e, "at") - start) as f64 / span as f64
            } else {
                i as f64 / data.len().saturating_sub(1).max(1) as f64
            }
        })
        .collect();
    let ys: Vec<_> = values.iter().copied().map(height).collect();
    let steps: Vec<_> = values
        .iter()
        .enumerate()
        .filter_map(|(i, v)| (i == 0 || *v != values[i - 1]).then_some(i))
        .collect();
    json!({"min":lo,"max":hi,"points":values,"xs":xs,"ys":ys,"zero":height(0),"steps":steps})
}

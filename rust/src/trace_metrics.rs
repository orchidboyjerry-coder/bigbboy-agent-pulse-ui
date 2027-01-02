//! Usage, collaboration and daily projections over the same event ids.
//! Keep reports separate from independently observed actions.
use crate::trace::*;
use crate::trace_history::{increment, verified};
use serde_json::json;
use std::collections::{BTreeMap, HashMap, HashSet};

const DAY: i64 = 86400000;
fn active_source(r: &V) -> bool {
    r["state"] == "success"
        && !r["joined"].is_string()
        && r["ambiguous"] != true
        && (verified(r) || r["evidence"] == "declared" && r["principal"].is_string())
}
fn host(r: &V) -> &str {
    first(r, &["principal", "actor"])
}
fn display(r: &V) -> &str {
    first(r, &["caller", "actor"])
}
fn writer(r: &V) -> bool {
    matches!(
        s(r, "op"),
        "modify" | "write" | "create" | "delete" | "move" | "rename" | "copy"
    )
}
fn reader(r: &V) -> bool {
    matches!(s(r, "op"), "read" | "image")
}
pub(crate) fn collisions(rows: &[&V]) -> Vec<V> {
    let mut writes: HashMap<&str, HashMap<&str, &V>> = HashMap::new();
    let mut reads: HashMap<&str, HashMap<&str, &V>> = HashMap::new();
    let mut seen = HashSet::new();
    let mut out = vec![];
    for &r in rows {
        let (path, actor, at) = (s(r, "path"), host(r), num(r, "at"));
        if !active_source(r)
            || path.is_empty()
            || matches!(actor, "human" | "unknown" | "external" | "sync" | "")
            || !seen.insert(s(r, "id"))
        {
            continue;
        }
        if reader(r) {
            reads.entry(path).or_default().insert(actor, r);
            continue;
        }
        if !writer(r) {
            continue;
        }
        for (kind, group) in [("stale", &mut reads), ("coedit", &mut writes)] {
            let peers = group.entry(path).or_default();
            peers.retain(|_, prev| at - num(prev, "at") <= 120000);
            for (&who, &prev) in peers.iter() {
                if who == actor || matching_action(r, prev) {
                    continue;
                }
                out.push(json!({"kind":kind,"path":path,"actor":s(r,"actor"),"other":s(prev,"actor"),
                    "caller":display(r),"otherName":display(prev),"at":at,"id":s(r,"id"),"prior":s(prev,"id"),
                    "op":s(r,"op"),"otherOp":s(prev,"op"),"declared":r["evidence"]=="declared"||prev["evidence"]=="declared"}));
            }
            if kind == "coedit" {
                peers.insert(actor, r);
            } else {
                peers.clear()
            }
        }
    }
    out
}
fn matching_action(a: &V, b: &V) -> bool {
    a["actor"] == b["actor"]
        && a["op"] == b["op"]
        && a["session"].is_string()
        && a["session"] == b["session"]
        && a["call"].is_string()
        && a["call"] == b["call"]
        && (!a["principal"].is_string() || !b["principal"].is_string())
}

pub(crate) fn category(r: &V) -> Option<&'static str> {
    let op = s(r, "op");
    if !meaningful(op) || r["state"] != "success" || !(verified(r) || r["applied"] == true) {
        return None;
    }
    Some(if mutating(op) {
        "writes"
    } else if op == "search" {
        "searches"
    } else {
        "reads"
    })
}
pub(crate) fn owner(r: &V) -> &str {
    if r["evidence"] == "declared" || r["ambiguous"] == true {
        "unknown"
    } else {
        s(r, "actor")
    }
}
pub(crate) fn day(rows: &[&V], start: i64) -> V {
    let (mut activity, mut reported) = (json!({}), json!({}));
    let mut targets = BTreeMap::<(&str, &str, bool), usize>::new();
    let mut last = HashMap::<(&str, bool), HashSet<&str>>::new();
    for &r in rows {
        if num(r, "at") < start {
            continue;
        }
        let (op, path) = (s(r, "op"), s(r, "path"));
        let claim = r["evidence"] == "declared" && r["applied"] != true;
        let metric = if claim && active_source(r) && meaningful(op) {
            if mutating(op) {
                "writes"
            } else if op == "search" {
                "searches"
            } else {
                "reads"
            }
        } else if let Some(k) = category(r) {
            k
        } else {
            continue;
        };
        let actor = if claim { display(r) } else { owner(r) };
        let group = if claim { &mut reported } else { &mut activity };
        let v = &mut group[actor];
        if metric == "writes" {
            increment(v, "writes", 1);
            last.remove(&(path, claim));
            last.remove(&(s(r, "previous"), claim));
        } else if metric == "reads" {
            increment(v, "reads", 1);
            if !path.is_empty()
                && (claim || verified(r))
                && actor != "unknown"
                && !last.entry((path, claim)).or_default().insert(host(r))
            {
                increment(v, "repeated", 1)
            }
        } else {
            increment(v, "searches", 1);
            if r["miss"] == true || r["count"] == 0 {
                increment(v, "misses", 1)
            } else if r["count"].is_null() && r["miss"] != false {
                increment(v, "unknownResults", 1)
            }
        }
        if !path.is_empty() && op != "search" {
            *targets.entry((path, actor, claim)).or_default() += 1
        }
    }
    let mut notes=targets.into_iter().map(|((path,actor,declared),n)|json!({"actor":actor,"path":path,"n":n,"declared":declared})).collect::<Vec<_>>();
    notes.sort_by_key(|v| std::cmp::Reverse(num(v, "n")));
    json!({"activity":activity,"reported":reported,"top":notes})
}

pub(crate) fn usage(rows: &[&V], tz: i64, totals: &mut V) -> V {
    let mut requests = HashSet::new();
    let mut reported = HashSet::new();
    let mut last = HashMap::new();
    let mut points = BTreeMap::new();
    let mut models = json!({});
    let mut actors = json!({});
    let mut heat = json!({});
    let mut total = 0;
    let mut known = false;

    let mut cost = 0.0;
    let mut charged = false;
    let eligible =
        |r: &V| r["op"] == "usage" && r["evidence"] == "direct" && r["state"] == "success";
    for &r in rows {
        if eligible(r)
            && r["metric"] == "request"
            && (r["tokens"].is_number() || r["input"].is_number() || r["outputTokens"].is_number())
        {
            requests.insert((s(r, "actor"), s(r, "session")));
        }
    }
    for &r in rows {
        if !eligible(r) {
            continue;
        }
        let actor = s(r, "actor");
        let session = s(r, "session");
        let model = if r["model"].is_string() {
            s(r, "model")
        } else {
            "unknown"
        };
        let at = num(r, "at");
        let key = (actor, session);
        let request = first(r, &["request", "call", "id"]);
        if !reported.insert((actor, session, request)) {
            continue;
        }
        let mut measured = None;
        if r["metric"] == "request" {
            if let Some(tokens) = r["tokens"].as_i64() {
                measured = Some(tokens)
            } else if r["input"].is_number() || r["outputTokens"].is_number() {
                measured = Some(num(r, "input") + num(r, "outputTokens"));
            }
        } else if let Some(tokens) = r["tokens"].as_i64() {
            // Legacy rows lacked the counter type. Two unrelated counters
            // could alternate in them, so never subtract untyped readings.
            if r["metric"] == "snapshot" && !requests.contains(&key) && !session.is_empty() {
                // The first absolute snapshot may include months of activity.
                // Never bill that baseline to a single day, hour or model.
                let previous = last.entry(key).or_insert(tokens);
                if tokens > *previous {
                    measured = Some(tokens - *previous);
                    *previous = tokens
                }
            }
        }
        let dollars = r["cost"].as_f64().filter(|n| {
            n.is_finite()
                && *n >= 0.
                && r["currency"] == "USD"
                && (r["metric"] == "request" || r["metric"] == "charge")
        });
        if measured.is_none() && dollars.is_none() {
            continue;
        }
        let when = at + tz;
        let day = when.div_euclid(DAY) * DAY - tz;
        let hour = (when.rem_euclid(DAY) / 3600000) as usize;
        let point = points
            .entry((day, actor, model))
            .or_insert_with(|| json!({"day":day,"actor":actor,"model":model}));
        if let Some(tokens) = measured {
            known = true;
            total += tokens;
            increment(&mut actors, actor, tokens);
            increment(&mut models, model, tokens);
            increment(&mut totals[actor], "requestTokens", tokens);
            increment(point, "tokens", tokens);
            let key = day.to_string();
            if heat[&key].is_null() {
                heat[&key] = json!(vec![V::Null; 24])
            }
            heat[&key][hour] = json!(heat[&key][hour].as_i64().unwrap_or(0) + tokens);
        }
        if let Some(amount) = dollars {
            cost += amount;
            charged = true;
            totals[actor]["cost"] = json!(totals[actor]["cost"].as_f64().unwrap_or(0.) + amount);
            point["cost"] = json!(point["cost"].as_f64().unwrap_or(0.) + amount)
        }
    }
    json!({"total":known.then_some(total),"cost":charged.then_some(cost),"actors":actors,"models":models,
        "heat":heat,"points":points.into_values().collect::<Vec<_>>()})
}

pub(crate) fn addresses(sender: &V, receiver: &V) -> bool {
    !s(sender, "handoff").is_empty()
        && sender["handoff"] == receiver["handoff"]
        && sender["op"] == "handoff"
        && sender["state"] == "success"
        && receiver["op"] != "handoff"
        && (sender["executor"] == receiver["actor"]
            || sender["executor"].is_string() && sender["executor"] == receiver["principal"])
        && (sender["executorPrincipal"].is_null()
            || sender["executorPrincipal"] == receiver["principal"])
        && !(host(sender) == host(receiver) && sender["session"] == receiver["session"])
}
pub(crate) fn transfers(rows: &[&V]) -> V {
    let mut offers: BTreeMap<&str, Vec<&V>> = BTreeMap::new();
    let mut links = BTreeMap::<&str, Vec<&str>>::new();
    for &r in rows {
        if r["op"] == "handoff"
            && r["state"] == "success"
            && !s(r, "handoff").is_empty()
            && r["executor"].is_string()
        {
            offers.entry(s(r, "handoff")).or_default().push(r);
        }
    }
    for &r in rows {
        if r["op"] == "handoff" || s(r, "handoff").is_empty() {
            continue;
        }
        if let Some(peers) = offers.get(s(r, "handoff")) {
            let mut matches = peers.iter().filter(|p| addresses(p, r));
            if let Some(peer) = matches.next() {
                if matches.next().is_none() {
                    links.entry(s(peer, "id")).or_default().push(s(r, "id"))
                }
            }
        }
    }
    let mut output = Vec::new();
    for &row in rows {
        if row["op"] != "handoff" || row["state"] != "success" {
            continue;
        }
        if row["executor"].is_null() && row["child"].is_null() {
            continue;
        }
        let id = s(row, "id");
        output.push(
            json!({"id":id,"source":display(row),"target":first(row,&["executor","child"]),
            "actions":links.remove(id).unwrap_or_default()}),
        );
    }
    json!(output)
}

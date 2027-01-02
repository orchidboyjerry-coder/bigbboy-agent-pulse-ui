//! Project local identities and live operations. Never infer note ownership
//! from the mere existence of a process, a roster entry or a session title.
use crate::trace::*;
use crate::trace_dashboard::role_label;
use crate::trace_sessions::{display_title, key};
use serde_json::json;
use std::collections::{BTreeMap, HashMap, HashSet};

fn short(text: &str) -> String {
    text.chars()
        .take(20)
        .collect::<String>()
        .trim_end()
        .to_owned()
}

fn person(host: &str, identity: &str, title: &str, glyph: &str, kind: &str) -> V {
    let mark = fingerprint((host, kind, identity));
    json!({"key":mark,"host":host,"title":short(title),"glyph":glyph,"kind":kind,
        "state":"idle","paths":[]})
}

fn note(row: &mut V, path: &str, write: bool) {
    if path.is_empty() {
        return;
    }
    if let Some(paths) = row["paths"].as_array_mut() {
        if !paths.iter().any(|p| p == path) {
            paths.push(json!(path))
        }
    }
    if write || row["state"] != "write" {
        row["state"] = json!(if write { "write" } else { "read" })
    }
}

fn roster(a: &V) -> V {
    let mut people = Vec::<V>::new();
    let mut by_actor = HashMap::new();
    let mut role_index = HashMap::<String, usize>::new();
    let mut seen = HashSet::new();
    let mut tasks = BTreeMap::<String, usize>::new();
    let mut distinct = HashSet::new();
    let mut names = HashMap::new();
    for h in rows(&a["hosts"]) {
        if h["enabled"] != true || h["detected"] != true {
            continue;
        }
        let id = s(h, "id");
        names.insert(id, s(h, "name"));
        if id == "codex" {
            for session in rows(&a["running"])
                .iter()
                .filter_map(V::as_str)
                .filter(|x| token(x))
            {
                if !seen.insert((id, session)) {
                    continue;
                }
                let title_id = key(&json!({"actor":id}), session);
                let title = display_title(s(&a["titles"], session), session)
                    .or_else(|| display_title(s(&a["local"], &title_id), session))
                    .unwrap_or_else(|| {
                        format!(
                            "{} · {}",
                            s(h, "name"),
                            session.chars().take(8).collect::<String>()
                        )
                    });
                by_actor.insert((id, session), people.len());
                let mut row = person(id, session, &title, "", "thread");
                row["ports"] = json!([fingerprint(session)]);
                people.push(row);
            }
        } else if id == "grok" && !rows(&h["roles"]).is_empty() {
            for role in rows(&h["roles"]) {
                let name = s(role, "name");
                if name.is_empty() || secret(name) {
                    continue;
                }
                let (glyph, caption) = role_label(name);
                let display = if caption.is_empty() {
                    name
                } else {
                    caption.as_str()
                };
                let index = people.len();
                // Ambiguous aliases never acquire another person's activity.
                for raw in [name, display] {
                    role_index
                        .entry(raw.trim().to_lowercase())
                        .and_modify(|k| {
                            if *k != index {
                                *k = usize::MAX
                            }
                        })
                        .or_insert(index);
                }
                let hashed = first(role, &["source", "name"]);
                let mut row = person(id, hashed, display, &glyph, "role");
                row["ports"] = json!([hashed, fingerprint(name), fingerprint(display)]);
                people.push(row);
            }
        } else if s(h, "role") == "brain" {
            by_actor.insert((id, ""), people.len());
            people.push(person(id, id, s(h, "name"), "", "brain"));
        }
    }
    for job in rows(&a["jobs"]) {
        if !active(job) || job["past"] == true || job["joined"].is_string() {
            continue;
        }
        let actor = s(job, "actor");
        let session = s(job, "session");
        let Some(product) = names.get(actor) else {
            continue;
        };
        let index = if actor == "codex" {
            let Some(k) = by_actor.get(&(actor, session)) else {
                continue;
            };
            *k
        } else {
            *by_actor.entry((actor, "")).or_insert_with(|| {
                let i = people.len();
                people.push(person(actor, actor, product, "", "hand"));
                i
            })
        };
        let operation = first(job, &["call", "request", "task", "id"]);
        if !distinct.insert((actor, session, s(job, "turn"), operation)) {
            continue;
        }
        if crate::trace_dashboard::note_action(job) {
            note(&mut people[index], s(job, "path"), mutating(s(job, "op")))
        }
        tasks.insert(s(job, "id").to_owned(), index);
    }
    for peer in rows(&a["peers"]) {
        if peer["enabled"] == false {
            continue;
        }
        let name = s(peer, "name");
        let host = s(peer, "parent");
        let index = if let Some(k) = role_index
            .get(&name.trim().to_lowercase())
            .filter(|_| host == "grok")
        {
            if *k == usize::MAX {
                continue;
            }
            *k
        } else {
            let k = people.len();
            let mut row = person(host, s(peer, "id"), name, "", "channel");
            row["channel"] = peer["kind"].clone();
            row["peer"] = peer["id"].clone();
            people.push(row);
            k
        };
        for ray in rows(&a["rays"])
            .iter()
            .filter(|r| r["id"] == peer["id"] && num(r, "until") > num(a, "now"))
        {
            note(&mut people[index], s(ray, "path"), ray["write"] == true);
        }
    }
    // Assign stable relative marks. No private ID or title is included in the key itself.
    let task_keys = tasks
        .into_iter()
        .map(|(id, k)| (id, people[k]["key"].clone()))
        .collect::<Vec<_>>();
    people.sort_by_key(|r| match s(r, "kind") {
        "thread" => 0,
        "hand" => 1,
        "role" => 2,
        "brain" => 3,
        _ => 4,
    });
    // Task links are joined by the pre-sort key in the caller. Avoid a second ambiguous name lookup.
    let mut owners = BTreeMap::new();
    for (i, p) in people.iter_mut().enumerate() {
        p["mark"] = json!(i % 12)
    }
    for (id, owner_key) in task_keys {
        if let Some(row) = people.iter().find(|p| p["key"] == owner_key) {
            owners.insert(
                id,
                json!({"key":owner_key,"mark":row["mark"],"title":row["title"]}),
            );
        }
    }
    // The host panel still sees every channel. Graph portraits are per
    // active conversation and per configured role, never a duplicate host.
    if a["scope"] == "graph" {
        people.retain(|p| matches!(s(p, "kind"), "thread" | "role"));
    }
    json!({"people":people,"owners":owners})
}

/// The participant strip has no note coordinates. Its only endpoints are
/// neighbouring faces (or the outside of their expanded capsules).
fn layout(a: &V) -> V {
    let px = |k: &str| a[k].as_f64().unwrap_or(0.).max(0.);
    let h = px("height").floor() as i64;
    let w = px("width").floor() as i64;
    let bottom = px("bottom").ceil() as i64;
    let side = a["controlRight"] == true && (a["expanded"] == true || bottom > h - 105);
    let inset = if side {
        (px("inset").ceil() as i64 + 20).min((w - 56).max(4))
    } else {
        20
    };
    let top = if a["controlRight"] == true && !side {
        bottom + 12
    } else {
        62
    };
    let top = top.min((h - 54).max(2));
    let available = (h - top - 10).max(36);
    let list_width = (w - inset - 60).clamp(70, 284);
    let full = a["full"] == true;
    let capsule = (w - inset - 24).clamp(48, 196);
    let demo = rows(&a["duty"]);
    let mut routes = BTreeMap::new();
    for endpoint in rows(&a["handoffs"]).iter().filter_map(V::as_str) {
        let id = json!(fingerprint(endpoint));
        let mut matched = rows(&a["people"])
            .iter()
            .filter(|p| p["key"] == endpoint || rows(&p["ports"]).contains(&id));
        if let Some(p) = matched.next() {
            if matched.next().is_none() {
                routes.insert(endpoint, s(p, "key"));
            }
        }
    }
    let mut order = Vec::new();
    for (i, p) in rows(&a["people"]).iter().enumerate() {
        let state = if !demo.is_empty() {
            demo.iter()
                .filter(|d| d["key"] == p["key"])
                .map(|d| s(d, "state"))
                .max_by_key(|v| *v == "write")
                .unwrap_or("idle")
        } else if s(p, "state") != "idle" {
            s(p, "state")
        } else if p["kind"] == "thread" || routes.values().any(|k| *k == s(p, "key")) {
            // A running conversation alone can be busy, but cannot claim a note.
            "running"
        } else {
            "idle"
        };
        let busy = state != "idle";
        let size = match (full, busy) {
            (true, true) => 48,
            (false, false) => 28,
            _ => 36,
        };
        order.push((i, state, size));
    }
    // Keep the old stable two bands. Project into the viewport only after ranking.
    order.sort_by_key(|(_, state, _)| {
        crate::actors::dock_order(
            0,
            *state != "idle",
            false,
            false,
            matches!(*state, "read" | "write"),
        )
    });
    let fits = order.iter().map(|(_, _, size)| size + 10).sum::<i64>() <= available + 10;
    let mut y = 0;
    let mut visible = Vec::new();
    let mut ports = Vec::new();
    let mut span = 36;
    for (i, state, size) in &order {
        let reserve = if fits { 0 } else { 46 };
        if y + size + reserve > available {
            break;
        }
        let wide = full && *state != "idle" && capsule >= 104;
        let width = if wide { capsule } else { *size };
        span = span.max(width);
        ports.push((width, y + size / 2));
        visible
            .push(json!({"index":i,"state":state,"top":y,"size":size,"width":width,"wide":wide}));
        y += size + 10;
    }
    let direct = visible.len();
    let overflow = order.len() - direct;
    let mut traces = Vec::new();
    let edge = (span + 20) as f64;
    for (i, pair) in ports.windows(2).enumerate() {
        let [(wa, ya), (wb, yb)] = [pair[0], pair[1]];
        // Alternate the two sides. Cross the wide/compact boundary on its
        // aligned edge, so a trace never runs through a caption.
        let left = wa == wb && i % 2 == 0;
        let port = |w: i64| {
            if left {
                edge - w as f64 - 2.
            } else {
                edge + 2.
            }
        };
        let points = crate::circuit::elbow(
            [port(wa), ya as f64],
            [port(wb), yb as f64],
            0.,
            left,
            edge + 20.,
            f64::NAN,
        );
        traces.push(points);
    }
    let ranked: Vec<_> = order
        .iter()
        .map(|(i, state, _)| json!({"index":i,"state":state}))
        .collect();
    json!({"ranked":ranked,"routes":routes,"top":top,"direct":direct,"overflow":overflow,"left":inset,"width":list_width,
           "height":available,"span":span,"visible":visible,"traces":traces,"next":y})
}

pub(crate) fn plan(op: &str, a: &V) -> Option<V> {
    Some(match op {
        "trace-rail" => roster(a),
        "trace-rail-fit" => layout(a),
        "trace-demo-owners" => {
            let cast = rows(&a["people"]);
            let offset = num(a, "offset") as usize;
            let mut duty = Vec::new();
            if !cast.is_empty() {
                for (i, task) in rows(&a["tasks"]).iter().enumerate() {
                    let p = &cast[(i + offset) % cast.len()];
                    duty.push(json!({"key":p["key"],"title":p["title"],"mark":p["mark"],"path":task["path"],"state":task["mode"]}))
                }
            }
            json!(duty)
        }
        _ => return None,
    })
}

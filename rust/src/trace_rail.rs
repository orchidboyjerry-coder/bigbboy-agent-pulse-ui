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
                people.push(person(id, session, &title, "", "thread"));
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
                people.push(person(id, hashed, display, &glyph, "role"));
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
    json!({"people":people,"owners":owners})
}

pub(crate) fn plan(op: &str, a: &V) -> Option<V> {
    Some(match op {
        "trace-rail" => roster(a),
        "trace-rail-fit" => {
            // getBoundingClientRect returns fractional CSS pixels under UI zoom.
            let px = |key: &str| a[key].as_f64().unwrap_or(0.).max(0.);
            let h = px("height").floor() as i64;
            let w = px("width").floor() as i64;
            let bottom = px("bottom").ceil() as i64;
            let side = a["controlRight"] == true && (a["expanded"] == true || bottom > h - 105);
            let inset = if side {
                (px("inset").ceil() as i64 + 12).min((w - 50).max(4))
            } else {
                16
            };
            let top = if a["controlRight"] == true && !side {
                bottom + 12
            } else {
                62
            };
            let top = top.min((h - 54).max(2));
            let slots = ((h - top) / 46).max(1);
            let n = num(a, "count");
            let direct = if n > slots { slots - 1 } else { n };
            json!({"top":top,"direct":direct,"overflow":n-direct,"left":inset,"width":(w-inset-56).clamp(70,284),"height":(h-top-10).max(30)})
        }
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

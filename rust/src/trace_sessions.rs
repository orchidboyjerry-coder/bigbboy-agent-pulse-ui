//! A scoped session is one node even if its events come from multiple
//! transports. Only an explicit spawn or parent-session field adds an edge.
use crate::trace::*;
use serde_json::json;
use std::collections::{BTreeMap, BTreeSet, HashSet};

#[derive(Default)]
struct Totals {
    files: BTreeMap<String, [i64; 4]>,
    seen: HashSet<String>,
    added: i64,
    removed: i64,
    incomplete: usize,
    descendants: usize,
}
impl Totals {
    fn count(&mut self, row: &V, own: bool) {
        if !self.seen.insert(s(row, "id").into()) {
            return;
        }
        let file = self.files.entry(s(row, "path").into()).or_default();
        if !own {
            self.descendants += 1;
            file[3] += 1
        }
        if !row["added"].is_number() || !row["removed"].is_number() {
            self.incomplete += 1;
            file[2] += 1
        }
        let (added, removed) = (num(row, "added"), num(row, "removed"));
        self.added += added;
        self.removed += removed;
        file[0] += added;
        file[1] += removed;
    }
    fn dump(&self) -> V {
        let files = self
            .files
            .iter()
            .map(
                |(p, v)| json!({"path":p,"added":v[0],"removed":v[1],"missing":v[2],"nested":v[3]}),
            )
            .collect::<Vec<_>>();
        json!({"added":self.added,"removed":self.removed,"missing":self.incomplete,"actions":self.seen.len(),"nested":self.descendants,"files":files})
    }
}
#[derive(Default)]
struct Node<'a> {
    actor: &'a str,
    session: &'a str,
    name: &'a str,
    caller: &'a str,
    caption: Option<String>,
    parents: BTreeSet<String>,
    parent_turn: &'a str,
    ids: Vec<&'a str>,
    status: &'a str,
    live: &'a str,
    at: i64,
    first: i64,
    skills: BTreeMap<&'a str, [usize; 4]>,
    proofs: BTreeSet<(&'a str, &'a str, &'a str)>,
    own: Vec<&'a V>,
    total: Totals,
    declared: bool,
}
// Titles are display-only metadata. Never infer one from prompts, files
// or tool arguments, and never expose the full identifier as a label.
pub(crate) fn display_title(raw: &str, id: &str) -> Option<String> {
    let value = raw.trim();
    if value.is_empty()
        || value.chars().count() > 256
        || value.chars().any(char::is_control)
        || secret(value)
        || value == id
        || id.len() > 8 && value.contains(id)
    {
        return None;
    }
    Some(value.split_whitespace().collect::<Vec<_>>().join(" "))
}

pub(crate) fn index_names(a: &V) -> V {
    let wanted = rows(&a["sessions"])
        .iter()
        .filter_map(V::as_str)
        .filter(|id| token(id))
        .collect::<HashSet<_>>();
    let mut output = BTreeMap::new();
    // The local index is append-oriented. For a renamed thread the newest
    // matching record wins. Ignore damaged lines and unrelated entries.
    let mut resolved = HashSet::new();
    for text in s(a, "text").lines().rev() {
        if resolved.len() == wanted.len() {
            break;
        }
        if text.len() > 8192 {
            continue;
        }
        let Ok(meta) = serde_json::from_str::<V>(text.trim_start_matches('\u{feff}')) else {
            continue;
        };
        let id = first(&meta, &["id", "thread_id"]);
        if !wanted.contains(id) || !resolved.insert(id.to_owned()) {
            continue;
        }
        if let Some(title) = display_title(
            first(
                &meta,
                &["thread_name", "thread_title", "session_title", "title"],
            ),
            id,
        ) {
            output.insert(id.to_owned(), title);
        }
    }
    json!(output)
}

pub(crate) fn key(r: &V, session: &str) -> String {
    let realm = if r["evidence"] == "declared" {
        first(r, &["principal", "peer", "via"])
    } else {
        "observed"
    };
    fingerprint((s(r, "actor"), realm, session))
}
fn note<'a>(r: &'a V, session: &'a str) -> Node<'a> {
    Node {
        actor: s(r, "actor"),
        session,
        caller: s(r, "caller"),
        declared: r["evidence"] == "declared",
        ..Node::default()
    }
}
fn label(r: &V) -> &str {
    if r["limited"] == true {
        return "limited";
    }
    if r["state"] == "waiting" {
        return match s(r, "op") {
            "approval" => "awaitApproval",
            "input" => "awaitInput",
            _ => "waiting",
        };
    }
    s(r, "state")
}
pub(crate) fn tree(a: &V) -> V {
    let mut nodes = BTreeMap::<String, Node>::new();
    let live = rows(&a["live"])
        .iter()
        .filter_map(V::as_str)
        .collect::<HashSet<_>>();
    let mut sorted = rows(&a["rows"]).iter().collect::<Vec<_>>();
    sorted.sort_by_key(|r| num(r, "at"));
    let mut seen = HashSet::new();
    for r in sorted {
        let (session, id, op, child) = (s(r, "session"), s(r, "id"), s(r, "op"), s(r, "child"));
        if session.is_empty() || id.is_empty() || r["joined"].is_string() || !seen.insert(id) {
            continue;
        }
        let at = num(r, "at");
        let mut owner = key(r, session);
        nodes
            .entry(owner.clone())
            .or_insert_with(|| note(r, session));
        if let Some(name) = display_title(
            first(
                r,
                &[
                    "sessionTitle",
                    "session_title",
                    "thread_name",
                    "thread_title",
                ],
            ),
            session,
        ) {
            if let Some(node) = nodes.get_mut(&owner) {
                node.caption = Some(name)
            }
        }
        let explicit = s(r, "parentSession");
        if !explicit.is_empty() && explicit != session {
            let pk = key(r, explicit);
            nodes.entry(pk.clone()).or_insert_with(|| note(r, explicit));
            let current = nodes.get_mut(&owner).unwrap();
            current.parents.insert(pk);
            if !s(r, "parentTurn").is_empty() {
                current.parent_turn = s(r, "parentTurn")
            }
        }
        if child != session
            && !child.is_empty()
            && explicit.is_empty()
            && op != "handoff"
            && (op == "child" || meaningful(op) || r["agent"].is_string())
        {
            let ck = key(r, child);
            let n = nodes.entry(ck.clone()).or_insert_with(|| note(r, child));
            n.parents.insert(owner.clone());
            if !s(r, "turn").is_empty() {
                n.parent_turn = s(r, "turn")
            }
            if !s(r, "agent").is_empty() {
                n.name = s(r, "agent")
            }
            if op == "child" {
                n.status = if active(r) && !live.contains(id) {
                    "past"
                } else {
                    label(r)
                };
                n.at = at;
                if n.first == 0 {
                    n.first = num(r, "began").max(1);
                    if n.first == 1 {
                        n.first = at
                    }
                }
            } else {
                owner = ck
            }
        }
        let n = nodes.get_mut(&owner).unwrap();
        if n.first == 0 {
            n.first = at
        }
        if !s(r, "agent").is_empty() && op != "child" && op != "handoff" {
            n.name = s(r, "agent")
        }
        if !s(r, "caller").is_empty() {
            n.caller = s(r, "caller")
        }
        n.at = at;
        if live.contains(id) {
            if r["state"] == "waiting" || n.live.is_empty() {
                n.live = label(r)
            }
        } else if op == "turn"
            || op == "error"
            || op == "approval"
            || op == "input"
            || n.status.is_empty()
            || (meaningful(op) && n.status != "paused" && n.status != "limited")
        {
            n.status = if active(r) { "past" } else { label(r) }
        }
        if op == "skill" && !s(r, "skill").is_empty() && r["via"] != "inventory" {
            let k = s(r, "skill");
            let phase = s(r, "phase");
            let proof = first(r, &["call", "request", "id"]);
            if n.proofs.insert((k, phase, proof)) {
                let i = match phase {
                    "called" => 0,
                    "reference" => 1,
                    "accessed" => 2,
                    "loaded" => 3,
                    _ => continue,
                };
                n.skills.entry(k).or_default()[i] += 1;
            }
        }
        n.ids.push(id);
        if matches!(
            op,
            "modify" | "write" | "create" | "delete" | "move" | "rename" | "copy"
        ) && !s(r, "path").is_empty()
            && r["state"] == "success"
            && r["ambiguous"] != true
            && ((r["applied"] == true || r["indirect"] != true)
                && matches!(s(r, "evidence"), "direct" | "correlated")
                || r["principal"].is_string() && r["evidence"] == "declared")
        {
            n.own.push(r);
        }
    }
    // Refuse cycles and conflicting parents, including a stale claim after
    // session-id reuse. Each operation travels one unique path to its root.
    let mut links = BTreeMap::<String, String>::new();
    for (k, n) in &nodes {
        if n.parents.len() != 1 {
            continue;
        }
        let candidate = n.parents.first().unwrap();
        let mut scan = candidate;
        let mut depth = 0;
        while let Some(next) = links.get(scan) {
            depth += 1;
            if depth > 128 {
                break;
            }
            scan = next;
        }
        if scan != k && depth <= 128 {
            links.insert(k.to_owned(), candidate.clone());
        }
    }
    let work = nodes
        .iter()
        .map(|(k, n)| (k.clone(), n.own.clone(), n.at))
        .collect::<Vec<_>>();
    for (key, changes, at) in work {
        let mut current = Some(&key);
        while let Some(id) = current {
            let row = nodes.get_mut(id).unwrap();
            for r in &changes {
                row.total.count(r, id == &key)
            }
            row.at = row.at.max(at);
            current = links.get(id);
        }
    }
    let mut result = Vec::with_capacity(nodes.len());
    for (k, n) in nodes {
        let state = if !n.live.is_empty() {
            n.live
        } else if !n.status.is_empty() {
            n.status
        } else {
            "unknown"
        };
        let skills=n.skills.iter().map(|(name,c)|json!({"name":name,"called":c[0],"reference":c[1],"accessed":c[2],"loaded":c[3]})).collect::<Vec<_>>();
        let indexed = if n.actor == "codex" && !n.declared {
            display_title(s(&a["index"], n.session), n.session)
        } else {
            None
        };
        let caption = indexed
            .or(n.caption)
            .or_else(|| display_title(s(&a["titles"], &k), n.session))
            .unwrap_or_else(|| n.session.chars().take(8).collect());
        result.push(json!({"key":k,"caption":caption,"actor":n.actor,"session":n.session,"parent":links.get(&k),"parentTurn":n.parent_turn,
            "agent":n.name,"caller":n.caller,"at":n.at,"first":n.first,"ids":n.ids,"skills":skills,
            "changes":n.total.dump(),"state":state,"declared":n.declared}));
    }
    result.sort_by_key(|v| std::cmp::Reverse(num(v, "at")));
    let nodes_by_key = result
        .iter()
        .map(|n| (s(n, "key").to_owned(), s(n, "session").to_owned()))
        .collect::<BTreeMap<_, _>>();
    let mut children = BTreeMap::<String, Vec<String>>::new();
    for n in &result {
        if let Some(key) = n["parent"].as_str() {
            children
                .entry(key.to_owned())
                .or_default()
                .push(s(n, "key").to_owned())
        }
    }
    for n in &mut result {
        n["children"] = json!(children.remove(s(n, "key")).unwrap_or_default());
        n["parentId"] = if let Some(key) = n["parent"].as_str() {
            json!(nodes_by_key.get(key))
        } else {
            V::Null
        };
    }
    V::Array(result)
}

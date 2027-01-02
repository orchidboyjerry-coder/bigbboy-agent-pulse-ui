//! Per-vault in-memory journal index. IndexedDB owns durability and the
//! browser owns UI handles. All decisions refer to the same normalized rows.
use crate::trace::*;
use crate::trace_history as history;
use serde_json::json;
use std::{
    cell::RefCell,
    collections::{BTreeSet, HashMap, HashSet, VecDeque},
};

const DAY: i64 = 86_400_000;
const MAX: usize = 50_000;
const RECENT: usize = 800;
#[derive(Default)]
struct Book {
    records: HashMap<String, (usize, V)>,
    order: BTreeSet<(i64, usize, String)>,
    recent: VecDeque<String>,
    running: BTreeSet<String>,
    handoffs: HashMap<String, BTreeSet<String>>,
    receipts: HashMap<String, i64>,
    contexts: VecDeque<(String, V)>,
    titles: HashMap<String, (i64, String)>,
    warned: HashMap<String, i64>,
    counter: usize,
    start: i64,
}
#[derive(Default)]
struct Changes {
    edits: Vec<V>,
    append: Vec<V>,
    drop: Vec<String>,
    forget: Vec<String>,
    clipped: bool,
}
impl Changes {
    fn value(self) -> V {
        json!({"edits":self.edits,"append":self.append,"drop":self.drop,"forget":self.forget,"clipped":self.clipped})
    }
}
fn valid(r: &V, now: i64) -> bool {
    let id = s(r, "id");
    id.len() == 16
        && id.bytes().all(|b| b.is_ascii_hexdigit())
        && r["op"].is_string()
        && r["actor"].is_string()
        && r["state"].is_string()
        && r["evidence"].is_string()
        && (now - 7 * DAY..=now + 5000).contains(&num(r, "at"))
}
fn time(value: &V, now: i64) -> i64 {
    if let Some(n) = value.as_f64().filter(|v| *v > 0. && v.is_finite()) {
        if n < 1e11 {
            (n * 1000.) as i64
        } else {
            n as i64
        }
    } else {
        now
    }
}
fn receipt(r: &V) -> Option<String> {
    if r["joined"].is_string() || matches!(s(r, "via"), "status" | "inventory") || r["op"] == "open"
    {
        return None;
    }
    // Preserve pre-upgrade IDs, including the empty fields in Array.join.
    let mut id = String::new();
    for k in [
        "id",
        "state",
        "phase",
        "principal",
        "actor",
        "evidence",
        "op",
        "at",
        "model",
        "tokens",
        "duration",
        "added",
        "removed",
        "afterHash",
        "applied",
        "delegator",
        "ambiguous",
    ] {
        if k != "id" {
            id.push('|')
        }
        match &r[k] {
            V::String(v) => id.push_str(v),
            V::Number(n) => id.push_str(&n.to_string()),
            V::Bool(b) => id.push_str(if *b { "true" } else { "false" }),
            _ => {}
        }
    }
    Some(id)
}
fn accepts(r: &V, f: &V) -> bool {
    let peer = s(f, "peer");
    (peer.is_empty() || f["peer"] == r["peer"] || f["peer"] == r["mcpPeer"])
        && ["actor", "principal"]
            .iter()
            .all(|k| s(f, k).is_empty() || f[*k] == r[*k])
}
fn path_matches(r: &V, q: &str) -> bool {
    q.is_empty()
        || s(r, "path").to_lowercase().contains(q)
        || s(r, "previous").to_lowercase().contains(q)
}
fn start(f: &V) -> i64 {
    num(f, "now") - num(f, "hours").clamp(1, 168) * 3_600_000
}
fn pick(list: &V, opts: &V) -> Vec<usize> {
    let q = s(opts, "q").to_lowercase();
    let path = s(opts, "path");
    let mut entries: Vec<_> = rows(list)
        .iter()
        .enumerate()
        .filter(|(_, r)| {
            num(r, "at") >= start(opts)
                && accepts(r, opts)
                && (path.is_empty() || r["path"] == path || r["previous"] == path)
                && path_matches(r, &q)
        })
        .collect();
    entries.sort_by_key(|(_, r)| num(r, "at"));
    entries.iter().map(|(i, _)| *i).collect()
}
impl Book {
    fn get(&self, id: &str) -> Option<&V> {
        self.records.get(id).map(|(_, r)| r)
    }
    fn ordered(&self) -> impl DoubleEndedIterator<Item = &V> {
        self.order
            .iter()
            .filter_map(|(_, _, id)| self.get(id))
            .filter(|v| !v["joined"].is_string())
    }
    fn remember(&mut self, mut r: V, past: bool, out: &mut Changes) {
        let id = s(&r, "id").to_owned();
        if past {
            r["past"] = json!(true)
        }
        if let Some((seq, prior)) = self.records.get(&id) {
            if past {
                return;
            }
            self.order.remove(&(num(prior, "at"), *seq, id.clone()));
        }
        self.counter += 1;
        self.order.insert((num(&r, "at"), self.counter, id.clone()));
        if r["handoff"].is_string() {
            self.handoffs
                .entry(s(&r, "handoff").into())
                .or_default()
                .insert(id.clone());
        }
        if !past {
            self.recent.retain(|v| v != &id);
            self.recent.push_back(id.clone());
            if self.recent.len() > RECENT {
                self.recent.pop_front();
            }
            if active(&r) && r["past"] != true {
                self.running.insert(id.clone());
            } else {
                self.running.remove(&id);
            }
            if let Some(receipt) = receipt(&r) {
                if !self.receipts.contains_key(&receipt) {
                    self.receipts.insert(receipt.clone(), num(&r, "at"));
                    let mut v = r.clone();
                    v["receiptId"] = json!(receipt);
                    out.append.push(v);
                }
            }
            out.edits.push(r.clone());
        }
        self.records.insert(id, (self.counter, r));
    }
    fn context(&mut self, r: &mut V) {
        if s(r, "session").is_empty()
            || s(r, "turn").is_empty()
            || r["evidence"] == "declared"
            || r["via"] == "vault"
        {
            return;
        }
        let key = format!("{}|{}|{}", s(r, "actor"), s(r, "session"), s(r, "turn"));
        let mut meta = self
            .contexts
            .iter()
            .position(|(k, _)| *k == key)
            .and_then(|i| self.contexts.remove(i))
            .map(|(_, v)| v)
            .unwrap_or_else(|| json!({}));
        for field in [
            "model",
            "trigger",
            "effort",
            "tier",
            "parentSession",
            "parentTurn",
        ] {
            if r[field].is_string() && matches!(s(r, "op"), "model" | "turn" | "usage") {
                meta[field] = r[field].clone()
            }
            if r[field].is_null() && meta[field].is_string() {
                r[field] = meta[field].clone()
            }
        }
        if meta.as_object().is_some_and(|m| !m.is_empty()) {
            self.contexts.push_front((key, meta));
            if self.contexts.len() > 1024 {
                self.contexts.pop_back();
            }
        }
    }
    fn apply(&mut self, mut r: V, now: i64, out: &mut Changes) {
        if !valid(&r, now) {
            return;
        }
        if num(&r, "at") < self.start - 2000 {
            r["past"] = json!(true)
        }
        // Strip presentation-only metadata before indexing a durable event
        // or deriving an immutable receipt.
        if let Some(V::String(title)) = r.as_object_mut().and_then(|m| m.remove("sessionTitle")) {
            let at = num(&r, "at");
            let id = s(&r, "session");
            let key = crate::trace_sessions::key(&r, id);
            if !id.is_empty() && self.titles.get(&key).is_none_or(|old| old.0 <= at) {
                if let Some(clean) = crate::trace_sessions::display_title(&title, id) {
                    self.titles.insert(key, (at, clean));
                }
            }
        }
        self.context(&mut r);
        let mut nearby = BTreeSet::new();
        if !r["call"].is_string() && r["session"].is_string() && r["via"] == "hook" && !active(&r) {
            let mut matches = self
                .running
                .iter()
                .filter_map(|id| self.get(id))
                .filter(|e| {
                    !e["call"].is_string()
                        && num(e, "at") <= num(&r, "at")
                        && ["actor", "session", "op", "path", "tool", "via"]
                            .iter()
                            .all(|k| e[*k] == r[*k])
                });
            if let Some(prior) = matches.next() {
                if matches.next().is_none() {
                    r["id"] = prior["id"].clone()
                }
            }
        }
        let id = s(&r, "id");
        let p = s(&r, "path");
        let when = num(&r, "at");
        if let Some(e) = self.get(id) {
            nearby.insert(s(e, "id"));
        }
        if let Some(list) = self.handoffs.get(s(&r, "handoff")) {
            nearby.extend(list.iter().map(String::as_str));
        }
        let mut previous = BTreeSet::new();
        for e in self
            .recent
            .iter()
            .chain(&self.running)
            .filter_map(|k| self.get(k))
        {
            if (r["call"].is_string() && r["call"] == e["call"])
                || (r["request"].is_string() && r["request"] == e["request"])
                || (r["op"] == "turn" && !active(&r) && active(e) && r["session"] == e["session"])
                || (!p.is_empty()
                    && (p == s(e, "path")
                        || p == s(e, "previous")
                        || r["previous"].is_string() && r["previous"] == e["path"])
                    && (when - num(e, "at")).abs() < 125000)
            {
                nearby.insert(s(e, "id"));
                if e["previous"].is_string() {
                    previous.insert(s(e, "previous"));
                }
            }
        }
        if !previous.is_empty() {
            for e in self.recent.iter().filter_map(|k| self.get(k)) {
                if previous.contains(s(e, "path")) && (when - num(e, "at")).abs() < 125000 {
                    nearby.insert(s(e, "id"));
                }
            }
        }
        let mut near = nearby
            .into_iter()
            .filter_map(|id| self.records.get(id))
            .collect::<Vec<_>>();
        near.sort_by_key(|(i, v)| (s(v, "id") != id, *i));
        let list = near.into_iter().map(|(_, v)| v.clone()).collect::<Vec<_>>();
        if let V::Array(edits) = history::reconcile(&r, &list) {
            for e in edits {
                if valid(&e, now) {
                    self.remember(e, false, out)
                }
            }
        }
    }
    fn effect(&mut self, a: &V, now: i64, out: &mut Changes) {
        let Some(mut r) = self
            .get(s(a, "id"))
            .filter(|v| v["via"] == "vault")
            .cloned()
        else {
            return;
        };
        for (k, v) in a["delta"].as_object().into_iter().flatten() {
            if matches!(
                k.as_str(),
                "added"
                    | "removed"
                    | "properties"
                    | "tags"
                    | "links"
                    | "linksAdded"
                    | "linksRemoved"
                    | "beforeHash"
                    | "afterHash"
                    | "hunks"
                    | "truncated"
            ) {
                r[k] = v.clone()
            }
        }
        if a["manual"] == true {
            if r["evidence"] == "unknown" && r["ambiguous"] != true {
                r["actor"] = json!("human");
                r["location"] = json!("local");
                r["via"] = json!("editor");
                r["evidence"] = json!("correlated");
            } else if r["actor"] != "human" {
                r["actor"] = json!("unknown");
                r["evidence"] = json!("unknown");
                r["ambiguous"] = json!(true);
            }
        }
        let motion = self
            .get(s(&r, "joined"))
            .filter(|f| matches!(s(f, "op"), "move" | "rename") && f["afterHash"].is_null())
            .cloned();
        self.remember(r, false, out);
        if let Some(m) = motion {
            self.apply(m, now, out)
        }
    }
    fn prune(&mut self, now: i64, out: &mut Changes) {
        self.titles.retain(|_, (at, _)| *at >= now - 7 * DAY);
        let overflow = self.records.len().saturating_sub(MAX);
        let extra = self.receipts.len().saturating_sub(MAX);
        out.clipped = overflow > 0 || extra > 0;
        while let Some((at, _, _)) = self.order.first() {
            if *at >= now - 7 * DAY
                && self.records.len() <= MAX.saturating_sub(if overflow > 0 { 500 } else { 0 })
            {
                break;
            }
            let Some((_, _, id)) = self.order.pop_first() else {
                break;
            };
            if let Some((_, r)) = self.records.remove(&id) {
                if let Some(list) = self.handoffs.get_mut(s(&r, "handoff")) {
                    list.remove(&id);
                    if list.is_empty() {
                        self.handoffs.remove(s(&r, "handoff"));
                    }
                }
            }
            self.running.remove(&id);
            out.drop.push(id);
        }
        self.recent.retain(|k| self.records.contains_key(k));
        self.running.retain(|k| {
            self.records
                .get(k)
                .is_some_and(|(_, r)| num(r, "at") >= now - DAY)
        });
        self.receipts.retain(|id, t| {
            if *t < now - 7 * DAY {
                out.forget.push(id.clone());
                false
            } else {
                true
            }
        });
        if self.receipts.len() > MAX {
            let mut sorted = self
                .receipts
                .iter()
                .map(|(id, t)| (*t, id.clone()))
                .collect::<Vec<_>>();
            sorted.sort();
            for (_, id) in sorted.into_iter().take(self.receipts.len() - MAX + 500) {
                self.receipts.remove(&id);
                out.forget.push(id);
            }
        }
    }
    fn warn(&mut self, changes: &V, now: i64) -> V {
        self.warned.retain(|_, t| now - *t < 120000);
        let ids = rows(changes)
            .iter()
            .filter_map(V::as_str)
            .collect::<HashSet<_>>();
        let paths = ids
            .iter()
            .filter_map(|id| self.get(id))
            .filter(|r| {
                r["past"] != true
                    && r["state"] == "success"
                    && !s(r, "path").is_empty()
                    && now - num(r, "at") < 120000
                    && (mutating(s(r, "op")) || matches!(s(r, "op"), "read" | "image"))
            })
            .map(|r| s(r, "path"))
            .collect::<HashSet<_>>();
        if paths.is_empty() {
            return json!([]);
        }
        let mut recent = self
            .ordered()
            .rev()
            .take_while(|r| now - num(r, "at") < 120000)
            .filter(|r| paths.contains(s(r, "path")))
            .collect::<Vec<_>>();
        recent.reverse();
        let alerts = crate::trace_metrics::collisions(&recent);
        V::Array(
            alerts
                .into_iter()
                .filter(|a| {
                    let key = fingerprint((s(a, "id"), s(a, "kind"), s(a, "prior")));
                    if self.warned.contains_key(&key)
                        || !(ids.contains(s(a, "id")) || ids.contains(s(a, "prior")))
                    {
                        return false;
                    }
                    self.warned.insert(key, num(a, "at"));
                    true
                })
                .collect(),
        )
    }
    fn stats(&self, a: &V) -> V {
        let mut f = a.clone();
        f["since"] = json!(start(a));
        let since = start(a);
        let path = s(a, "note");
        let list = self
            .ordered()
            .filter(|r| {
                num(r, "at") >= since
                    && accepts(r, a)
                    && (path.is_empty() || s(r, "path") == path || s(r, "previous") == path)
            })
            .collect::<Vec<_>>();
        let mut result = history::query(&f, list);
        let q = s(a, "q").to_lowercase();
        let events = rows(&result["visible"])
            .iter()
            .filter_map(|id| self.get(id.as_str()?))
            .filter(|r| path_matches(r, &q) && (a["changes"] != true || mutating(s(r, "op"))))
            .map(|r| s(r, "id"))
            .collect::<Vec<_>>();
        if a["changes"] == true {
            result["unknownChanges"] = json!(events
                .iter()
                .filter(|id| self.get(id).is_some_and(|e| e["actor"] == "unknown"))
                .count());
        }
        result["matches"] = json!(events);
        result
    }
    fn run(&mut self, a: &V) -> V {
        let now = num(a, "now");
        let mut out = Changes::default();
        match s(a, "cmd") {
            "list" => return json!(self.ordered().map(|r| s(r, "id")).collect::<Vec<_>>()),
            "latest" => {
                return json!(self
                    .ordered()
                    .rev()
                    .find(|r| r["actor"] == a["actor"]
                        && (!a["op"].is_string() || r["op"] == a["op"]))
                    .map(|r| s(r, "id")))
            }
            "restore" => {
                for r in rows(&a["records"]) {
                    if valid(r, now) {
                        self.remember(r.clone(), true, &mut out)
                    }
                }
                for r in rows(&a["receipts"]) {
                    if valid(r, now) && r["receiptId"].is_string() {
                        self.receipts.insert(s(r, "receiptId").into(), num(r, "at"));
                    }
                }
            }
            "stars" => {
                // Walk the merged journal once. A vault receipt joined to an AI operation
                // describes the same edit, and moving a note carries its history forward.
                let mut count = HashMap::<&str, usize>::new();
                for r in self.ordered() {
                    let path = s(r, "path");
                    if path.is_empty()
                        || !r["joined"].is_null()
                        || num(r, "at") < now - 7 * DAY
                        || num(r, "at") > now + 5000
                        || r["state"] != "success"
                    {
                        continue;
                    }
                    let op = s(r, "op");
                    if matches!(op, "move" | "rename")
                        && (r["applied"] == true || history::verified(r))
                    {
                        if let Some(n) = count.remove(s(r, "previous")) {
                            *count.entry(path).or_default() += n;
                        }
                    }
                    if op == "delete" && (r["applied"] == true || history::verified(r)) {
                        count.remove(path);
                        continue;
                    }
                    if !history::verified(r)
                        || matches!(
                            s(r, "actor"),
                            "" | "human" | "external" | "unknown" | "sync"
                        )
                        || r["miss"] == true
                        || !path.to_ascii_lowercase().ends_with(".md")
                    {
                        continue;
                    }
                    if matches!(
                        op,
                        "read"
                            | "image"
                            | "open"
                            | "search"
                            | "modify"
                            | "write"
                            | "create"
                            | "move"
                            | "rename"
                            | "copy"
                    ) {
                        *count.entry(path).or_default() += 1;
                    }
                }
                return json!(count);
            }
            "titles" => {
                return json!(self
                    .titles
                    .iter()
                    .map(|(k, (_, title))| (k, title))
                    .collect::<HashMap<_, _>>())
            }
            "summary" => return self.stats(a),
            "report" => {
                let mut filter = a.clone();
                filter["since"] = a["day"].clone();
                let list = self
                    .ordered()
                    .filter(|e| num(e, "at") >= num(a, "day"))
                    .collect::<Vec<_>>();
                let summary = history::query(&filter, list.clone());
                return crate::trace_report::packet(&summary, &list, num(a, "day"));
            }
            "live" => {
                let mut active = self
                    .running
                    .iter()
                    .filter_map(|k| self.get(k))
                    .cloned()
                    .collect::<Vec<_>>();
                active.sort_by_key(|r| num(r, "at"));
                return history::live(&active, now);
            }
            "project" => {
                let mut ctx = a["scope"].clone();
                let at = ctx["at"].as_i64().unwrap_or(now);
                if at < now - 7 * DAY || at > now + 5000 {
                    return json!([]);
                }
                ctx["past"] = json!(ctx["past"] == true || at < self.start - 2000);
                ctx["at"] = json!(at);
                let mut list = crate::trace::parse(&ctx, &a["raw"]);
                if let Some(output) = list.as_array_mut().filter(|l| l.len() > 1) {
                    let group = first(&output[0], &["call", "id"]).to_owned();
                    for e in output {
                        if !e["batch"].is_string() {
                            e["batch"] = json!(group)
                        }
                    }
                }
                return list;
            }
            "checkin" => {
                let mut batch = Vec::new();
                if !(1..=128).contains(&rows(&a["items"]).len()) {
                    return V::Null;
                }
                for (i, raw) in rows(&a["items"]).iter().enumerate() {
                    if !raw.is_object() || raw["is_test"] == true || raw["is_local_edit"] == true {
                        return V::Null;
                    }
                    let mut scope = a["scope"].clone();
                    scope["at"] = a["times"][i].clone();
                    scope["seq"] = json!(format!("{}-{i}", s(&scope, "seq")));
                    let data =
                        self.run(&json!({"cmd":"project","now":now,"scope":scope,"raw":raw}));
                    if rows(&data).is_empty()
                        || rows(&data).iter().any(|e| {
                            e["evidence"] != "declared"
                                || e["peer"].is_null() && e["principal"].is_null()
                        })
                    {
                        return V::Null;
                    }
                    batch.extend_from_slice(rows(&data));
                }
                return V::Array(batch);
            }
            "apply" => {
                for row in rows(&a["rows"]) {
                    self.apply(row.clone(), now, &mut out)
                }
            }
            "effect" => self.effect(a, now, &mut out),
            "release" => {
                let active = self
                    .running
                    .iter()
                    .filter_map(|id| self.get(id))
                    .filter(|e| e["actor"] == a["actor"])
                    .cloned()
                    .collect::<Vec<_>>();
                for mut r in active {
                    r["state"] = json!("unknown");
                    r["at"] = json!(now);
                    self.remember(r, false, &mut out)
                }
            }
            "warnings" => return self.warn(&a["changes"], now),
            "prune" => self.prune(now, &mut out),
            "signals" => return crate::trace_content::signature_changes(a, self.ordered()),
            "contribution" => {
                let mut path = s(a, "path");
                let mut history = vec![];
                for r in self.ordered().rev() {
                    if r["applied"] != true || s(r, "path") != path || r["state"] != "success" {
                        continue;
                    }
                    if matches!(s(r, "op"), "move" | "rename") && !s(r, "previous").is_empty() {
                        path = s(r, "previous")
                    }
                    history.push(r);
                    if r["op"] == "create" {
                        break;
                    }
                }
                history.reverse();
                let mut req = a.clone();
                req["history"] = json!(history);
                return crate::trace_content::contribution(&req);
            }
            _ => return V::Null,
        }
        if self.records.len() > MAX || self.receipts.len() > MAX {
            self.prune(now, &mut out)
        }
        out.value()
    }
}
thread_local! {static BOOKS:RefCell<(u32,HashMap<u32,Book>)>=RefCell::new((0,HashMap::new()));}
pub(crate) fn plan(op: &str, a: &V) -> Option<V> {
    Some(match op {
        "trace-rows" => json!(pick(&a["rows"], a)),
        "trace-valid" => {
            json!(valid(&a["row"], num(a, "now")) && (num(a, "count") as usize) <= MAX)
        }
        "trace-time" => json!(time(&a["value"], num(a, "now"))),
        "trace-flags" => json!({"write":mutating(s(a,"op")),"pending":active(a)}),
        "trace-book" => BOOKS.with_borrow_mut(|(seq, books)| {
            let id = num(a, "book") as u32;
            match s(a, "cmd") {
                "new" => {
                    *seq = seq.wrapping_add(1);
                    books.insert(
                        *seq,
                        Book {
                            start: num(a, "now"),
                            ..Book::default()
                        },
                    );
                    json!(*seq)
                }
                "close" => {
                    books.remove(&id);
                    json!(true)
                }
                _ => books.get_mut(&id).map(|b| b.run(a)).unwrap_or(V::Null),
            }
        }),
        _ => return None,
    })
}

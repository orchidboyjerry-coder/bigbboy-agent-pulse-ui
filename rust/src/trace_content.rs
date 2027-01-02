//! Note provenance uses non-whitespace characters and one-based line ranges.
//! Bodies exist in the observation cache only. Neither a diff nor a declaration
//! gives the observer permission to change a note.
use crate::trace::*;
use crate::trace_files::claimed;
use serde_json::json;
use std::collections::BTreeMap;

fn block_source(comment: &str) -> Option<&'static str> {
    let comment = comment.trim();
    let rest = comment.strip_prefix("ai-block")?;
    if !rest.starts_with(char::is_whitespace) {
        return None;
    }
    let mut attrs = rest;
    while let Some((key, rest)) = attrs.trim().split_once('=') {
        let rest = rest.trim_start();
        let (value, left) = if let Some(quote @ ('\'' | '"')) = rest.chars().next() {
            rest[1..].split_once(quote)?
        } else {
            rest.split_once(char::is_whitespace).unwrap_or((rest, ""))
        };
        if key.trim() == "source" {
            return Some(claimed(value).unwrap_or("unknown"));
        }
        attrs = left;
    }
    None
}
fn authored(raw: &str) -> Option<Option<&'static str>> {
    let word = raw
        .trim_matches(|c: char| " ,;，。'\"[]()".contains(c))
        .trim_start_matches('#');
    if word.eq_ignore_ascii_case("agent-authored") {
        return Some(None);
    }
    word.strip_prefix("agent-authored/").map(claimed)
}
fn measure(piece: &str, index: usize, owner: Option<&str>, parts: &mut Vec<V>, width: &mut usize) {
    let count = piece.chars().filter(|c| !c.is_whitespace()).count();
    if count == 0 {
        return;
    }
    *width += count;
    if let Some(name) = owner {
        let line = index + 1;
        if let Some(last) = parts
            .last_mut()
            .filter(|b| b["actor"] == name && num(b, "end") as usize + 1 >= line)
        {
            last["end"] = json!(line);
            last["chars"] = json!(num(last, "chars") + count as i64);
        } else {
            parts.push(json!({"actor":name,"start":line,"end":line,"chars":count}));
        }
    }
}
pub(crate) fn annotations(body: &str, out: &mut V) {
    let mut yaml = false;
    let mut in_tags = false;
    let mut tagged = false;
    let mut tag_name = None;
    let mut source = None;
    let mut fence = None;
    let mut parts = vec![];
    let mut owner = None;
    let mut marked_comment = false;
    let mut widths = Vec::new();
    let mut boundary = None;
    let mut opened = 0usize;
    for (idx, raw) in body
        .trim_start_matches('\u{feff}')
        .lines()
        .take(20000)
        .enumerate()
    {
        let l = raw.trim();
        widths.push(0usize);
        if idx == 0 && l == "---" {
            yaml = true;
            continue;
        }
        if yaml {
            if l == "---" || l == "..." {
                yaml = false;
                continue;
            }
            if let Some((k, v)) = l.split_once(':') {
                in_tags = k.trim().eq_ignore_ascii_case("tags");
                if matches!(
                    k.trim(),
                    "source"
                        | "agent"
                        | "ai-source"
                        | "agent-source"
                        | "ai_source"
                        | "author"
                        | "ai_author"
                        | "ai-author"
                ) {
                    source = claimed(v).or(source);
                }
                if in_tags {
                    for value in v.split(',') {
                        if let Some(n) = authored(value) {
                            tagged = true;
                            tag_name = n.or(tag_name)
                        }
                    }
                }
            } else if in_tags {
                if let Some(n) = l.strip_prefix('-').and_then(authored) {
                    tagged = true;
                    tag_name = n.or(tag_name)
                }
            }
            continue;
        }
        if l.starts_with("```") || l.starts_with("~~~") {
            let marker = &l[..3];
            if fence.is_none() {
                fence = Some(marker)
            } else if fence == Some(marker) {
                fence = None
            }
            continue;
        }
        if fence.is_some() || raw.starts_with("    ") || raw.starts_with('\t') {
            measure(l, idx, None, &mut parts, &mut widths[idx]);
            continue;
        }
        if l.is_empty() && owner.is_some() && parts.len() > opened && boundary.is_none() {
            boundary = Some(parts.len())
        }
        let mut cursor = l;
        while !cursor.is_empty() {
            if marked_comment {
                if let Some((_, rest)) = cursor.split_once("-->") {
                    cursor = rest;
                    marked_comment = false;
                    continue;
                }
                break;
            }
            let n = cursor.find("<!--").unwrap_or(cursor.len());
            let q = cursor.find('`').unwrap_or(cursor.len());
            let prefix = &cursor[..n.min(q)];
            for word in prefix.split_whitespace() {
                if word.starts_with('#') {
                    if let Some(name) = authored(word) {
                        tagged = true;
                        tag_name = name.or(tag_name);
                        continue;
                    }
                }
                measure(word, idx, owner, &mut parts, &mut widths[idx]);
            }
            if n == cursor.len() && q == n {
                break;
            }
            if q < n {
                let len = cursor[q..].chars().take_while(|&c| c == '`').count();
                let delim = &cursor[q..q + len];
                if let Some((code, rest)) = cursor[q + len..].split_once(delim) {
                    measure(code, idx, None, &mut parts, &mut widths[idx]);
                    cursor = rest;
                    continue;
                }
                break;
            }
            let Some((comment, rest)) = cursor[n + 4..].split_once("-->") else {
                marked_comment = true;
                break;
            };
            let tag = comment.trim().to_ascii_lowercase();
            if matches!(tag.as_str(), "/ai-block" | "end-ai-block" | "ai-block-end") {
                owner = None;
                boundary = None
            } else if let Some(actor) = block_source(&tag) {
                if let Some(idx) = boundary.take() {
                    parts.truncate(idx)
                }
                opened = parts.len();
                owner = Some(actor);
            }
            cursor = rest;
        }
    }
    if let Some(idx) = boundary {
        parts.truncate(idx)
    }
    let tagger = tag_name.or(source);
    let mut people: Vec<_> = rows(&out["signatures"])
        .iter()
        .filter_map(V::as_str)
        .collect();
    if tagged {
        if let Some(actor) = tagger {
            people.push(actor)
        }
    }
    for part in &parts {
        if part["actor"] != "unknown" {
            people.push(s(part, "actor"))
        }
    }
    people.sort_unstable();
    people.dedup();
    out["signatures"] = json!(people);
    out["blocks"] = V::Array(parts);
    out["widths"] = json!(widths);
    out["agentAuthored"] = json!(tagged);
    if tagged {
        out["tagSource"] = json!(tagger.unwrap_or("unknown"))
    }
}

// Exact LCS on the changed window. Long sparse edits are split at a
// common line, with a finite work budget for pathological rewrites.
fn align(
    a: &[&str],
    b: &[&str],
    i: usize,
    j: usize,
    matched: &mut Vec<(usize, usize)>,
    depth: usize,
) {
    let front = a.iter().zip(b).take_while(|(x, y)| x == y).count();
    for k in 0..front {
        matched.push((i + k, j + k))
    }
    let tail = a[front..]
        .iter()
        .rev()
        .zip(b[front..].iter().rev())
        .take_while(|(x, y)| x == y)
        .count();
    let left = &a[front..a.len() - tail];
    let right = &b[front..b.len() - tail];
    let (m, n) = (left.len(), right.len());
    if m > 0 && n > 0 {
        if m * n <= 800_000 {
            let w = n + 1;
            let mut dp = vec![0u16; (m + 1) * w];
            for x in (0..m).rev() {
                for y in (0..n).rev() {
                    dp[x * w + y] = if left[x] == right[y] {
                        1 + dp[(x + 1) * w + y + 1]
                    } else {
                        dp[(x + 1) * w + y].max(dp[x * w + y + 1])
                    };
                }
            }
            let (mut x, mut y) = (0, 0);
            while x < m && y < n {
                if left[x] == right[y] {
                    matched.push((i + front + x, j + front + y));
                    x += 1;
                    y += 1
                } else if dp[(x + 1) * w + y] >= dp[x * w + y + 1] {
                    x += 1
                } else {
                    y += 1
                }
            }
        } else if depth < 18 {
            let mut keys = std::collections::HashMap::with_capacity(n);
            for (y, &v) in right.iter().enumerate() {
                keys.entry(v).or_insert(y);
            }
            if let Some((x, y)) = left
                .iter()
                .enumerate()
                .filter_map(|(x, k)| keys.get(k).map(|&y| (x, y)))
                .min_by_key(|(x, y)| x.abs_diff(m / 2) + y.abs_diff(n / 2))
            {
                align(
                    &left[..x],
                    &right[..y],
                    i + front,
                    j + front,
                    matched,
                    depth + 1,
                );
                matched.push((i + front + x, j + front + y));
                align(
                    &left[x + 1..],
                    &right[y + 1..],
                    i + front + x + 1,
                    j + front + y + 1,
                    matched,
                    depth + 1,
                );
            }
        }
    }
    for k in 0..tail {
        matched.push((i + a.len() - tail + k, j + b.len() - tail + k))
    }
}
pub(crate) fn diff(a: &[&str], b: &[&str], d: &mut V) {
    let mut pairs = vec![];
    align(a, b, 0, 0, &mut pairs, 0);
    d["added"] = json!(b.len() - pairs.len());
    d["removed"] = json!(a.len() - pairs.len());
    let mut changes = Vec::new();
    let (mut old, mut new) = (0, 0);
    for (x, y) in pairs.into_iter().chain([(a.len(), b.len())]) {
        if old != x || new != y {
            changes.push(
                json!({"oldLine":old+1,"newLine":new+1,"before":x-old,"after":y-new,
                "kind":if x==old{"add"}else if y==new{"delete"}else{"modify"}}),
            );
        }
        old = x + 1;
        new = y + 1;
    }
    if changes.len() > 256 {
        d["truncated"] = json!(true);
        changes.truncate(256)
    }
    d["hunks"] = V::Array(changes);
}
// Current, same-revision evidence. A whole-note tag never promotes every
// character to a confirmed author. Only unambiguously inserted lines from
// an independently matched effect count towards tracked contributions.
// Walk exact revision hashes backwards. Only pure insertions can identify
// whole new lines. A replacement may retain words from an unknown author.
fn line_sources(a: &V) -> Vec<Option<&V>> {
    let n = rows(&a["widths"]).len();
    let mut sources = vec![None; n];
    let mut indices = (0..n).map(Some).collect::<Vec<_>>();
    let mut rev = s(a, "hash");
    let mut path = s(a, "path");
    let mut budget = 2_000_000usize;
    for op in rows(&a["history"]).iter().rev() {
        if s(op, "path") != path || op["state"] != "success" || op["applied"] != true {
            continue;
        }
        if matches!(s(op, "op"), "move" | "rename") {
            path = s(op, "previous");
            continue;
        }
        if !matches!(
            s(op, "op"),
            "create" | "copy" | "modify" | "delete" | "write"
        ) {
            continue;
        }
        if rev.is_empty()
            || rev != s(op, "afterHash")
            || op["truncated"] == true
            || !op["hunks"].is_array()
        {
            break;
        }
        if budget < indices.len() {
            break;
        }
        budget -= indices.len();
        let changes = rows(&op["hunks"]);
        let mut h = 0;
        let mut offset = 0i64;
        for (idx, entry) in indices.iter_mut().enumerate() {
            let Some(line) = *entry else { continue };
            let pos = line as i64 + 1;
            while h < changes.len()
                && pos >= num(&changes[h], "newLine") + num(&changes[h], "after")
            {
                offset += num(&changes[h], "before") - num(&changes[h], "after");
                h += 1;
            }
            if h < changes.len() && pos >= num(&changes[h], "newLine") {
                if num(&changes[h], "before") == 0 && op["op"] != "copy" {
                    sources[idx] = Some(op)
                }
                *entry = None;
            } else {
                *entry = (line as i64 + offset).try_into().ok()
            }
        }
        rev = s(op, "beforeHash");
    }
    sources
}
pub(crate) fn contribution(a: &V) -> V {
    let sources = line_sources(a);
    let widths = rows(&a["widths"]);
    let mut used = vec![0i64; widths.len()];
    let mut total = 0;
    let mut counts = BTreeMap::new();
    for n in widths {
        total += n.as_i64().unwrap_or(0)
    }
    for block in rows(&a["blocks"]) {
        let start = num(block, "start").max(1) as usize - 1;
        let end = (num(block, "end").max(0) as usize).min(widths.len());
        let mut left = num(block, "chars");
        for idx in start..end {
            let size = left.min(widths[idx].as_i64().unwrap_or(0) - used[idx]);
            used[idx] += size;
            left -= size;
            let key = if block["actor"] == "unknown" {
                ("unknown", "unknown")
            } else {
                (s(block, "actor"), "declared")
            };
            *counts.entry(key).or_insert(0) += size;
        }
    }
    let mut rest = 0;
    for (i, n) in widths.iter().enumerate() {
        let count = n.as_i64().unwrap_or(0) - used[i];
        if count <= 0 {
            continue;
        }
        let row = sources[i].unwrap_or(&V::Null);
        let actor = s(row, "actor");
        let proof = s(row, "evidence");
        if used[i] == 0
            && !actor.is_empty()
            && actor != "unknown"
            && actor != "external"
            && matches!(proof, "direct" | "correlated")
            && row["applied"] == true
            && row["ambiguous"] != true
            && row["state"] == "success"
        {
            *counts.entry((actor, proof)).or_insert(0) += count;
        } else {
            rest += count;
        }
    }
    *counts.entry(("unknown", "unknown")).or_insert(0) += rest;
    let list=counts.into_iter().filter(|(_,v)|*v>0).map(|((actor,evidence),chars)|json!({
        "actor":actor,"evidence":evidence,"chars":chars,"share":(chars*1000+total.max(1)/2)/total.max(1)
    })).collect::<Vec<_>>();
    json!({"total":total,"list":list,"blocks":a["blocks"],"agentAuthored":a["agentAuthored"],"tagSource":a["tagSource"]})
}

pub(crate) fn preview(a: &V) -> V {
    let old = s(a, "old");
    let new = s(a, "new");
    let before = old.lines().collect::<Vec<_>>();
    let after = new.lines().collect::<Vec<_>>();
    let mut parts = vec![];
    for h in rows(&a["hunks"]).iter().take(24) {
        let mut pair = json!({});
        for (key, line, n, body, available) in [
            (
                "minus",
                "oldLine",
                "before",
                &before,
                a["original"] == true || (a["hash"].is_string() && a["hash"] == fingerprint(old)),
            ),
            ("plus", "newLine", "after", &after, true),
        ] {
            if !available {
                continue;
            }
            let start = num(h, line).max(1) as usize - 1;
            let length = (num(h, n).max(0) as usize).min(10);
            let mut snippet = Vec::new();
            for text in body.iter().skip(start).take(length) {
                snippet.push(if secret(text) {
                    "…".to_owned()
                } else {
                    text.chars().take(240).collect()
                });
            }
            pair[key] = json!(snippet);
        }
        parts.push(pair)
    }
    V::Array(parts)
}

// Resolve declarations against the durable history only after it has loaded.
pub(crate) fn signature_changes<'a>(a: &V, history: impl Iterator<Item = &'a V>) -> V {
    use std::collections::BTreeSet;
    let summary = &a["summary"];
    let path = s(a, "path");
    let mut prior = BTreeSet::new();
    let mut next = rows(&summary["signatures"])
        .iter()
        .filter_map(V::as_str)
        .collect::<BTreeSet<_>>();
    if summary["agentAuthored"] == true && summary["tagSource"] == "unknown" {
        next.insert("unknown");
    }
    for r in history {
        if r["op"] != "signature" || r["path"] != path {
            continue;
        }
        if r["phase"] == "removed" {
            prior.remove(s(r, "actor"));
        } else {
            prior.insert(s(r, "actor"));
        }
    }
    let mut out = vec![];
    for actor in prior.symmetric_difference(&next) {
        let phase = if next.contains(actor) {
            "declared"
        } else {
            "removed"
        };
        let mut scope = a["scope"].clone();
        scope["at"] = a["now"].clone();
        scope["actor"] = json!(actor);
        out.extend_from_slice(rows(&crate::trace::parse(
            &scope,
            &json!({"op":"signature","phase":phase,"path":path}),
        )));
    }
    V::Array(out)
}
fn config_path(path: &str) -> bool {
    let p = path.replace('\\', "/").to_ascii_lowercase();
    let bad = p.split('/').any(|piece| {
        piece.is_empty()
            || piece.starts_with('.')
            || piece.contains(':')
            || matches!(
                piece,
                "node_modules"
                    | "workspace.json"
                    | "workspace-mobile.json"
                    | "cache"
                    | "log"
                    | "logs"
            )
    });
    !bad && !p.starts_with("plugins/bigbboy-agent-pulse-ui/")
        && p != "plugins/bigbboy-agent-pulse-ui"
        && ![".tmp", ".swp", "~"].iter().any(|ext| p.ends_with(ext))
}
pub(crate) fn witness(a: &V) -> V {
    let now = num(a, "now");
    let mark = &a["mark"];
    let time = num(mark, "at");
    match s(a, "op") {
        "limits" => json!({"bytes":524288,"lines":180000,"notes":8000,"previews":24}),
        "config" => json!(config_path(s(a, "path"))),
        "configChange" => {
            let key = s(a, "path");
            let status = if a["deleted"] == true {
                "deleted"
            } else if a["existing"] == true {
                "modified"
            } else {
                "created"
            };
            let op = if key.starts_with("plugins/") && key.ends_with("/manifest.json") {
                match status {
                    "deleted" => "uninstall",
                    "created" => "install",
                    _ => "update",
                }
            } else if key.ends_with("/main.js") {
                "update"
            } else {
                "config"
            };
            json!({"op":op,"phase":status})
        }
        "view" => json!(if matches!(
            s(a, "extension").to_ascii_lowercase().as_str(),
            "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "avif" | "svg" | "tiff" | "tif"
        ) {
            "image"
        } else {
            "open"
        }),
        "input" => json!(
            a["trusted"] == true
                && a["focused"] == true
                && matches!(
                    s(a, "inputType"),
                    "insertText"
                        | "insertCompositionText"
                        | "insertLineBreak"
                        | "insertParagraph"
                        | "deleteContentBackward"
                        | "deleteContentForward"
                        | "deleteWordBackward"
                        | "deleteWordForward"
                        | "deleteSoftLineBackward"
                        | "deleteSoftLineForward"
                )
        ),
        "edit" => json!(
            mark["path"] == a["path"]
                && mark["hash"].is_null()
                && (0..=800).contains(&(now - time))
                && num(a, "len") <= 524288
        ),
        "save" => json!(
            mark["hash"].is_string()
                && mark["hash"] == a["hash"]
                && mark["path"] == a["path"]
                && (0..30000).contains(&(now - time))
        ),
        "signature" => {
            let mut stamp = rows(&a["signatures"])
                .iter()
                .filter_map(V::as_str)
                .collect::<Vec<_>>()
                .join("|");
            if a["tag"] == true {
                stamp.push_str(":tag:");
                stamp.push_str(s(a, "tagSource"))
            }
            json!({"changed":stamp!=s(a,"prior"),"key":stamp})
        }
        "retain" => json!(num(a, "at") >= now - 7 * 86400000 && a["known"] == true),
        _ => V::Null,
    }
}

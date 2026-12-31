//! On-demand vault review. Index names first; only the user-selected
//! orphan contributes text. No graph proximity or degree guesses.
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

fn safe_target(path: &str) -> Option<&str> {
    let stem = path.strip_suffix(".md")?;
    if stem.contains(['#', '^', '[', ']', '|', '%', '\n', '\r', '\\'])
        || stem.split('/').any(|p| p.is_empty() || p.trim() != p || p.starts_with('.'))
    {
        return None;
    }
    Some(stem)
}

fn tags(row: &Value) -> BTreeSet<&str> {
    row[2].as_array().into_iter().flatten().filter_map(Value::as_str)
        .map(|s| s.trim().trim_start_matches('#')).filter(|s| !s.is_empty()).collect()
}

fn links(body: &str, source: &Value, catalog: &[Value]) -> Value {
    let header = crate::markdown::header(body);
    if body.trim().is_empty() || header.as_ref().is_some_and(|h| !h.closed) {
        return json!([]);
    }
    let mut by_first = BTreeMap::<char, Vec<(&str,usize)>>::new();
    for (i, row) in catalog.iter().enumerate() {
        let title = row[1].as_str().unwrap_or("");
        if row[0] == source[0] || title.chars().count() < 2 || row[1] == source[1] {
            continue;
        }
        if let Some(c) = title.chars().next() {
            by_first.entry(c).or_default().push((title,i));
        }
    }
    // Match in the same Markdown prose ranges used by the repair engine.
    // Never treat frontmatter, code or a broken wikilink as title evidence.
    let mut mentions = BTreeMap::new();
    let mut line = 1;
    let mut offset = 0;
    let ascii = |c: char| c.is_ascii_alphanumeric() || c == '_';
    for range in crate::markdown::editable(body, header.map_or(0, |h| h.end)) {
        let prose = &body[range.clone()];
        if prose.contains("[[") || prose.contains("](") { continue }
        for (at, ch) in prose.char_indices() {
            if ch.is_whitespace() { continue; }
            let Some(candidates) = by_first.get(&ch) else { continue };
            for &(title,i) in candidates {
                if mentions.contains_key(&i) || !prose[at..].starts_with(title) { continue }
                let before = prose[..at].chars().next_back();
                let rest = &prose[at+title.len()..];
                if before == Some('#') || (ascii(ch) && before.is_some_and(ascii))
                    || (title.chars().next_back().is_some_and(ascii) && rest.chars().next().is_some_and(ascii)) {
                    continue;
                }
                let absolute = range.start + at;
                line += body[offset..absolute].bytes().filter(|&b| b == b'\n').count();
                offset = absolute;
                let context = prose[..at].char_indices().rev().nth(18).map_or(0, |(i,_)| i);
                let excerpt: String = prose[context..].chars().take(110).collect();
                mentions.insert(i,(line,excerpt.trim().to_string()));
            }
        }
    }
    let source_tags = tags(source);
    let mut found = vec![];
    for (i,row) in catalog.iter().enumerate() {
        if row[0] == source[0] { continue; }
        let Some(path) = row[0].as_str().and_then(safe_target) else { continue };
        let shared: Vec<_> = tags(row).intersection(&source_tags).copied().collect();
        let mention = mentions.remove(&i);
        if shared.is_empty() && mention.is_none() { continue; }
        found.push((mention.is_some(), shared.len(), path, json!({
            "index": i, "target": path, "tags": shared, "mention": mention
        })));
    }
    found.sort_by(|a,b| b.0.cmp(&a.0).then(b.1.cmp(&a.1)).then(a.2.cmp(b.2)));
    Value::Array(found.into_iter().take(6).map(|r| r.3).collect())
}

pub(crate) fn review(a: &Value) -> Value {
    let Some(rows) = a[1].as_array() else { return json!([]) };
    match a[0].as_str() {
        Some("links") => links(a[3].as_str().unwrap_or_default(), &a[2], rows),
        Some("groups") => {
            let mut names = BTreeMap::<_, Vec<usize>>::new();
            for (i, name) in rows.iter().enumerate() {
                if let Some(name) = name.as_str().filter(|s| !s.is_empty()) {
                    names.entry(name.to_lowercase()).or_default().push(i);
                }
            }
            json!(names.into_values().filter(|g| g.len() > 1).collect::<Vec<_>>())
        }
        _ => json!([]),
    }
}

#[cfg(test)]
#[test]
fn orphan_rank_uses_actual_evidence_and_rejects_unsafe_links() {
    let rows = json!([
        ["one/notes.md","notes",["#dock"]],
        ["east/Bill.md","Bill",["dock"]],
        ["west/Bill.md","Bill",[]],
        ["Port.md","Port",[]],
        ["Bad#path.md","Bad#path",["dock"]],
        ["Other.md","Other",[]]
    ]);
    let result = review(&json!(["links", rows, ["shift.md","shift",["#dock"]],
        "---\nname: Other\n---\nPortland\n`Other`\n[[Port]]\nSee Bill.\n"]));
    assert_eq!(result.as_array().unwrap().len(),3);
    assert_eq!(result[0]["target"], "east/Bill");
    assert_eq!(result[0]["mention"][0], 7);
    assert_eq!(result[1]["target"], "west/Bill");
    assert!(result[2]["mention"].is_null());
    assert_eq!(review(&json!(["groups", ["Log","east","log"]])),json!([[0,2]]));
}

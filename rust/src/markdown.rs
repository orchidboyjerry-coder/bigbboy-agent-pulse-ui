//! Scoped note edits. All offsets crossing the host boundary are UTF-16.
use serde_json::{json, Value};
use std::collections::HashSet;
use std::ops::Range;

#[derive(Default)]
pub(crate) struct Header {
    pub body: Range<usize>,
    pub end: usize,
    pub closed: bool,
    pub tab_lines: Vec<usize>,
}

// A block indicator can follow a quoted key, a tag, an anchor or an
// explicit key separator. Only recognize the indicator outside quotes.
fn scalar(s: &str) -> bool {
    let value = s.trim_start();
    if !value.starts_with(['|', '>']) {
        return false;
    }
    let tail =
        value[1..].trim_start_matches(|c: char| c.is_ascii_digit() || matches!(c, '+' | '-'));
    tail.trim().is_empty() || (tail.starts_with([' ', '\t']) && tail.trim_start().starts_with('#'))
}

#[derive(Default)]
struct YamlLine {
    separator: Option<usize>,
    block: bool,
    continuation: bool,
}

fn yaml_line(s: &str, quote: &mut u8) -> YamlLine {
    let mut line = YamlLine {
        continuation: *quote != 0,
        ..Default::default()
    };
    let b = s.as_bytes();
    let mut i = 0;
    while i < b.len() {
        let c = b[i];
        if *quote == 0 {
            let boundary = i == 0 || b[i - 1].is_ascii_whitespace();
            if c == b'#' && boundary {
                break;
            }
            if matches!(c, b'\'' | b'"') && (boundary || b":,[{-".contains(&b[i - 1])) {
                *quote = c;
            } else if c == b':'
                && b.get(i + 1).is_none_or(u8::is_ascii_whitespace)
                && line.separator.is_none()
            {
                line.separator = Some(i);
            } else if boundary && matches!(c, b'|' | b'>') && scalar(&s[i..]) {
                line.block = true;
            }
        } else if *quote == b'"' && c == b'\\' {
            i += 1;
        } else if c == *quote {
            if *quote == b'\'' && b.get(i + 1) == Some(quote) {
                i += 1;
            } else {
                *quote = 0;
            }
        }
        i += 1;
    }
    line
}

// Return the span of a leading YAML document only. Never treat an arbitrary
// horizontal rule later in the note as a frontmatter terminator.
pub(crate) fn header(text: &str) -> Option<Header> {
    let mut lines = text.split_inclusive('\n');
    let first = lines.next()?;
    if !first.ends_with('\n') || first.trim_start_matches('\u{feff}').trim_end() != "---" {
        return None;
    }
    let mut h = Header {
        body: first.len()..text.len(),
        end: text.len(),
        ..Default::default()
    };
    let mut pos = first.len();
    let mut block = None;
    let mut quote = 0;
    for (line, full) in lines.enumerate() {
        let s = full.trim_end_matches(['\n', '\r']);
        if quote == 0 && matches!(s.trim_end(), "---" | "...") {
            h.body.end = pos;
            h.end = pos + full.len();
            h.closed = true;
            return Some(h);
        }
        pos += full.len();
        let t = s.trim_start_matches([' ', '\t']);
        if t.is_empty() || t.starts_with('#') {
            continue;
        }
        let depth = s.len() - t.len();
        if let Some(base) = block {
            if depth > base {
                continue;
            }
            block = None;
        }
        let token = yaml_line(t, &mut quote);
        if token.block {
            block = Some(depth)
        }
        if token.continuation {
            continue;
        }
        if s[..depth].contains('\t')
            && (t.starts_with("- ") || token.separator.is_some_and(|at| !t[..at].trim().is_empty()))
        {
            h.tab_lines.push(line + 1);
        }
    }
    Some(h)
}

fn quote_ok(value: &str) -> bool {
    let s = value.trim().as_bytes();
    let Some(&q @ (b'\'' | b'"')) = s.first() else {
        return true;
    };
    let mut n = 1;
    while n < s.len() {
        if s[n] == b'\\' && q == b'"' {
            n += 1
        } else if s[n] == q {
            if q == b'\'' && s.get(n + 1) == Some(&q) {
                n += 1
            } else {
                return true;
            }
        }
        n += 1;
    }
    false
}

pub(crate) fn yaml(block: &str) -> (Option<&'static str>, Vec<String>) {
    let mut keys = Vec::new();
    let mut seen = HashSet::new();
    let mut in_block = None;
    let mut quote = 0;
    let mut error = None;
    for raw in block.lines() {
        let t = raw.trim();
        if t.is_empty() || t.starts_with('#') {
            continue;
        }
        let indent = raw.len() - raw.trim_start_matches([' ', '\t']).len();
        if let Some(i) = in_block {
            if indent > i {
                continue;
            }
            in_block = None;
        }
        let token = yaml_line(t, &mut quote);
        if token.block {
            in_block = Some(indent);
        }
        if token.continuation {
            continue;
        }
        if raw[..indent].contains('\t') {
            error.get_or_insert("yaml-tab-indent");
        }
        if t == "-" || t.starts_with("- ") {
            let val = t[1..].trim();
            if !quote_ok(val) {
                error.get_or_insert("yaml-unclosed-quote");
            } else if !val.starts_with(['\'', '"', '[', '{'])
                && val.split_once(':').is_some_and(|(_, v)| {
                    !v.is_empty() && !v.starts_with(char::is_whitespace) && !v.starts_with('/')
                })
            {
                error.get_or_insert("yaml-missing-space-after-colon");
            }
            continue;
        }
        let colon = token.separator.or_else(|| t.find(':'));
        let Some(at) = colon else {
            error.get_or_insert(if quote_ok(t) {
                "yaml-invalid-line"
            } else {
                "yaml-unclosed-quote"
            });
            continue;
        };
        let key = t[..at].trim();
        let value = &t[at + 1..];
        if key.is_empty() {
            error.get_or_insert("yaml-invalid-line");
        }
        if !value.is_empty() && !value.starts_with(char::is_whitespace) {
            error.get_or_insert("yaml-missing-space-after-colon");
        }
        if !quote_ok(value) {
            error.get_or_insert("yaml-unclosed-quote");
        }
        if indent == 0 {
            let name = key.trim_matches(['\'', '"']);
            if !seen.insert(name) {
                error.get_or_insert("yaml-duplicate-key");
            } else {
                keys.push(name.to_owned())
            }
        }
    }
    (error, keys)
}

#[inline]
fn control(c: u8) -> bool {
    matches!(c,0..=8|11|12|14..=31|127)
}

#[derive(Default)]
struct Code {
    fence: Option<(u8, usize, usize)>,
    math: Option<&'static [u8]>,
    inline: usize,
    html: Option<&'static [u8]>,
    comment: bool,
    obsidian: bool,
}
fn can_open(t: &[u8], tag: &[u8]) -> bool {
    t.len() > tag.len()
        && t[..tag.len()].eq_ignore_ascii_case(tag)
        && (t[tag.len()] == b'>' || t[tag.len()].is_ascii_whitespace())
}
// Markdown indentation is measured in columns, with the next tab stop at
// a multiple of four. Track the quote container independently of list
// markers. A nested example in a fence can never close its parent.
fn block_prefix(mut row: &str) -> (usize, bool, bool, &str) {
    let mut quotes = 0;
    let mut col = 0;
    let mut list = false;
    loop {
        let base = col;
        while let Some(c @ (b' ' | b'\t')) = row.as_bytes().first().copied() {
            col += if c == b'\t' { 4 - col % 4 } else { 1 };
            row = &row[1..];
        }
        if col - base >= 4 {
            return (quotes, list, true, row);
        }
        if let Some(s) = row.strip_prefix('>') {
            quotes += 1;
            col += 1;
            row = s;
            if let Some(s) = row.strip_prefix(' ') {
                row = s;
                col += 1;
            }
            continue;
        }
        if !list {
            let tail = row.trim_start_matches(|c: char| c.is_ascii_digit());
            let item = if tail.len() != row.len() && row.len() - tail.len() <= 9 {
                tail.strip_prefix(['.', ')'])
            } else {
                row.strip_prefix(['-', '+', '*'])
            };
            if let Some(s) = item.filter(|s| s.starts_with([' ', '\t'])) {
                list = true;
                col += row.len() - s.len() + 1;
                row = &s[1..];
                continue;
            }
        }
        return (quotes, list, false, row);
    }
}
fn escaped(b: &[u8], pos: usize) -> bool {
    b[..pos].iter().rev().take_while(|&&c| c == b'\\').count() % 2 == 1
}
impl Code {
    fn line(&mut self, s: &str, offset: usize, ranges: &mut Vec<Range<usize>>) {
        let (quotes, list, indented, t) = block_prefix(s);
        let b = t.as_bytes();
        if let Some((c, len, opened_in)) = self.fence {
            let n = b.iter().take_while(|&&x| x == c).count();
            if !list && !indented && quotes == opened_in && n >= len && t[n..].trim().is_empty() {
                self.fence = None
            }
            return;
        }
        if indented && self.math.is_none() {
            return;
        }
        if self.math.is_none()
            && !self.comment
            && self.html.is_none()
            && !self.obsidian
            && matches!(b.first(), Some(b'`' | b'~'))
        {
            let len = b.iter().take_while(|&&v| v == b[0]).count();
            if len >= 3 {
                self.fence = Some((b[0], len, quotes));
                self.inline = 0;
                return;
            }
        }
        let bytes = s.as_bytes();
        let mut start = 0;
        let mut i = 0;
        if self.inline != 0 && s.trim().is_empty() {
            self.inline = 0;
        }
        while i < bytes.len() {
            if self.comment {
                if bytes[i..].starts_with(b"-->") {
                    self.comment = false;
                    i += 3;
                    start = i
                } else {
                    i += 1
                }
                continue;
            }
            if let Some(close) = self.html {
                if bytes[i..]
                    .get(..close.len())
                    .is_some_and(|v| v.eq_ignore_ascii_case(close))
                {
                    self.html = None;
                    i += close.len();
                    start = i;
                } else {
                    i += 1
                }
                continue;
            }
            if let Some(close) = self.math {
                if bytes[i..].starts_with(close) && !escaped(bytes, i) {
                    self.math = None;
                    i += close.len();
                    start = i;
                } else {
                    i += 1;
                }
                continue;
            }
            if !self.obsidian
                && self.inline == 0
                && matches!(bytes[i], b'$' | b'\\')
                && !escaped(bytes, i)
            {
                let rest = &bytes[i..];
                let pair: Option<(&'static [u8], usize)> = if rest.starts_with(b"$$") {
                    Some((b"$$", 2))
                } else if rest.starts_with(b"\\[") {
                    Some((b"\\]", 2))
                } else if rest.starts_with(b"\\(") {
                    Some((b"\\)", 2))
                } else if rest[0] == b'$'
                    && rest.get(1).is_some_and(|b| !b.is_ascii_whitespace())
                    && rest[1..]
                        .iter()
                        .enumerate()
                        .any(|(n, b)| *b == b'$' && !escaped(rest, n + 1))
                {
                    Some((b"$", 1))
                } else {
                    None
                };
                if let Some((close, n)) = pair {
                    if start < i {
                        ranges.push(offset + start..offset + i);
                    }
                    self.math = Some(close);
                    i += n;
                    continue;
                }
            }
            if self.inline == 0 && bytes[i..].starts_with(b"%%") {
                if !self.obsidian && start < i {
                    ranges.push(offset + start..offset + i)
                }
                self.obsidian = !self.obsidian;
                i += 2;
                start = i;
                continue;
            }
            if self.obsidian {
                i += 1;
                continue;
            }
            if self.inline == 0 && bytes[i..].starts_with(b"<!--") {
                if start < i {
                    ranges.push(offset + start..offset + i)
                }
                self.comment = true;
                i += 4;
                continue;
            }
            if self.inline == 0 && bytes[i] == b'<' {
                const RAW: &[(&[u8], &[u8])] = &[
                    (b"<pre", b"</pre>"),
                    (b"<code", b"</code>"),
                    (b"<script", b"</script>"),
                    (b"<style", b"</style>"),
                    (b"<textarea", b"</textarea>"),
                ];
                if let Some(&(_, close)) = RAW.iter().find(|(open, _)| can_open(&bytes[i..], open)) {
                    if start < i {
                        ranges.push(offset + start..offset + i)
                    }
                    self.html = Some(close);
                    i += 1;
                    continue;
                }
            }
            // Outside a span only an odd number of backslashes escapes a
            // backtick. Inside, the backslash itself is literal code.
            if bytes[i] == b'`' && (self.inline != 0 || !escaped(bytes, i)) {
                let n = bytes[i..].iter().take_while(|&&x| x == b'`').count();
                if self.inline == 0 {
                    if start < i {
                        ranges.push(offset + start..offset + i)
                    }
                    self.inline = n;
                } else if self.inline == n {
                    self.inline = 0;
                    start = i + n
                }
                i += n;
                continue;
            }
            i += 1;
        }
        if self.math.is_none()
            && self.html.is_none()
            && !self.comment
            && !self.obsidian
            && self.inline == 0
            && start < s.len()
        {
            ranges.push(offset + start..offset + s.len())
        }
    }
}

#[cfg(test)]
mod examples {
    use super::*;
    #[test]
    fn skip_list_fence_and_embedded_code() {
        let docs = [
            "- ~~~md\n  [[x]]\n  ~~~\n",
            "> > ```md\n> [[x]]\n> > ```\n",
            "<PRE class=demo><code>[[x]]</code>[[x]]</PRE>\n",
            "%% [[x]] %%\n",
            "\\\\`[[x]]`\n",
            "`tail\\` then `[[x]]`\n",
            "<TeXtArea rows=2>\n[[x]]\n</textarea>\n",
            "<script type=\"text/plain\">\n[[x]]\n</script>\n",
            "<style>/* [[x]] */</STYLE>\n",
        ];
        for example in docs {
            let action = json!({"kind":"relink-exact","fromRaw":"x","toTarget":"z"});
            assert_eq!(
                repair(&format!("{example}[[x]]"), &[action])["next"],
                format!("{example}[[z]]")
            );
        }
    }
}

pub(crate) fn editable(body: &str, start: usize) -> Vec<Range<usize>> {
    let mut code = Code::default();
    let mut ranges = Vec::new();
    let mut offset = start;
    for line in body[start..].split_inclusive('\n') {
        code.line(line, offset, &mut ranges);
        offset += line.len();
    }
    ranges
}

pub(crate) fn repair(body: &str, actions: &[Value]) -> Value {
    let front = header(body);
    let ranges = editable(body, front.as_ref().map_or(0, |h| h.end));
    let mut patches: Vec<(usize, usize, String)> = Vec::new();
    let mut applied = 0;
    for op in actions {
        let count = patches.len();
        let field = |k: &str| op[k].as_str().unwrap_or("");
        let kind = field("kind");
        // If Obsidian supplied token positions, require both an exact lexical
        // match and an authorized position in the very same UTF-16 document.
        let allowed = op["positions"].as_array();
        // Matches are visited in source order. Count each UTF-16 prefix
        // once rather than rescanning the document for each occurrence.
        let (mut consumed, mut offset) = (0usize, 0u64);
        let mut at_token = |pos: usize| {
            allowed.is_none_or(|a| {
                offset += body[consumed..pos].encode_utf16().count() as u64;
                consumed = pos;
                a.binary_search_by_key(&offset, |v| v.as_u64().unwrap_or(u64::MAX))
                    .is_ok()
            })
        };
        match kind {
            "fix-yaml-tabs" => {
                if let Some(h) = &front {
                    if !h.closed {
                        continue;
                    }
                    let mut start = h.body.start;
                    for (i, s) in body[h.body.clone()].split_inclusive('\n').enumerate() {
                        if h.tab_lines.binary_search(&(i + 1)).is_ok() {
                            let prefix = &s[..s.len() - s.trim_start_matches([' ', '\t']).len()];
                            patches.push((start, start + prefix.len(), prefix.replace('\t', "  ")));
                        }
                        start += s.len();
                    }
                }
            }
            "strip-control-chars" => {
                if body.starts_with('\u{feff}') {
                    patches.push((0, 3, String::new()));
                }
                for r in &ranges {
                    for (i, b) in body[r.clone()].bytes().enumerate() {
                        if control(b) {
                            patches.push((r.start + i, r.start + i + 1, String::new()))
                        }
                    }
                }
            }
            "relink-exact" | "relink" => {
                let name = if kind == "relink" {
                    field("fromToken")
                } else {
                    field("fromRaw")
                };
                let to = field("toTarget");
                if name.is_empty()
                    || to.is_empty()
                    || to.contains(['\n', '\r', '[', ']', '|'])
                    || to == name
                {
                    continue;
                }
                for r in &ranges {
                    let part = &body[r.clone()];
                    for (at, _) in part.match_indices("[[") {
                        if part[..at].bytes().rev().take_while(|&c| c == b'\\').count() % 2 != 0 {
                            continue;
                        }
                        let link = &part[at + 2..];
                        let Some(end) = link.find("]]") else { continue };
                        let current = link[..end].split(['#', '|']).next().unwrap_or("");
                        if current == name && at_token(r.start + at) {
                            patches.push((
                                r.start + at + 2,
                                r.start + at + 2 + name.len(),
                                to.to_string(),
                            ))
                        }
                    }
                }
            }
            "normalize-tag" => {
                let (from, to) = (field("fromTag"), field("toTag"));
                if !from.starts_with('#') || from.to_lowercase() != to.to_lowercase() || from == to
                {
                    continue;
                }
                for r in &ranges {
                    for (at, _) in body[r.clone()].match_indices(from) {
                        let p = r.start + at;
                        let l = body[..p].chars().next_back();
                        let right = body[p + from.len()..].chars().next();
                        if at_token(p)
                            && l.is_none_or(|c| c.is_whitespace() || c == '(')
                            && right.is_none_or(|c| c.is_whitespace() || "),.;!?".contains(c))
                        {
                            patches.push((p, p + from.len(), to.to_owned()));
                        }
                    }
                }
            }
            "append-link" => {
                let to = field("toTarget");
                if to.is_empty()
                    || to.contains(['[', ']', '|', '\n', '\r'])
                    || body.contains(&format!("[[{to}]]"))
                {
                    continue;
                }
                let nl = if body.contains("\r\n") { "\r\n" } else { "\n" };
                let pad = if body.ends_with('\n') { "" } else { nl };
                patches.push((body.len(), body.len(), format!("{pad}{nl}- [[{to}]]{nl}")));
            }
            _ => {}
        }
        if patches.len() > count {
            applied += 1
        }
    }
    if applied == 0 {
        return Value::Null;
    }
    patches.sort_by_key(|p| p.0);
    patches.dedup();
    let mut pos = 0;
    let mut out = String::with_capacity(body.len());
    for (a, b, s) in patches {
        if a < pos {
            return Value::Null;
        }
        out.push_str(&body[pos..a]);
        out.push_str(&s);
        pos = b;
    }
    out.push_str(&body[pos..]);
    if out == body {
        return Value::Null;
    }
    json!({"next":out,"count":applied,"edit":splice(body,&out)})
}

fn splice(before: &str, after: &str) -> Value {
    let head: usize = before
        .chars()
        .zip(after.chars())
        .take_while(|(a, b)| a == b)
        .map(|(c, _)| c.len_utf8())
        .sum();
    let tail: usize = before[head..]
        .chars()
        .rev()
        .zip(after[head..].chars().rev())
        .take_while(|(a, b)| a == b)
        .map(|(c, _)| c.len_utf8())
        .sum();
    json!({"at":before[..head].encode_utf16().count(),"removed":before[head..before.len()-tail].encode_utf16().count(),
        "inserted":&after[head..after.len()-tail]})
}

pub(crate) fn undo(args: &Value) -> Option<String> {
    let before = args[0].as_str()?;
    let edit = &args[1];
    let current = args[2].as_str()?;
    let at = edit["at"].as_u64()? as usize;
    let removed = edit["removed"].as_u64()? as usize;
    let inserted = edit["inserted"].as_str()?;
    let mut v: Vec<u16> = before.encode_utf16().collect();
    let end = at.checked_add(removed)?;
    if end > v.len() {
        return None;
    }
    let appended = at == v.len() && removed == 0;
    v.splice(at..end, inserted.encode_utf16());
    let after = String::from_utf16(&v).ok()?;
    if after == before {
        return None;
    }
    let tail = current.strip_prefix(&after)?;
    if tail.is_empty() {
        return Some(before.into());
    }
    let nl = if inserted.ends_with("\r\n") {
        "\r\n"
    } else {
        "\n"
    };
    let item = inserted.strip_prefix(nl)?.strip_suffix(nl)?;
    let item = item.strip_prefix(nl).unwrap_or(item);
    let link = item.strip_prefix("- [[")?.strip_suffix("]]")?;
    if !appended || link.is_empty() || link.contains(['\n', '\r']) || tail.contains(item) {
        return None;
    }
    let sep = if !before.is_empty() && !before.ends_with('\n') && !tail.starts_with(['\r', '\n']) {
        nl
    } else {
        ""
    };
    Some(format!("{before}{sep}{tail}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preserve_literals() {
        let source="---\r\nparent:\r\n\titem: value\r\nname: \"a\tb\"\r\ntext: |\r\n\tliteral: text\r\n---\r\n表\t格\r\n";
        let result = repair(source, &[json!({"kind":"fix-yaml-tabs"})]);
        assert_eq!(result["next"], source.replace("\titem", "  item"));
        assert_eq!(
            undo(&json!([source, result["edit"], result["next"]])),
            Some(source.into())
        );
        assert!(repair(
            "普通正文\n\t文本: old\n---\n",
            &[json!({"kind":"fix-yaml-tabs"})]
        )
        .is_null());
    }
    #[test]
    fn link_scope() {
        let original = "甲😀 [[B#c|text]]\n`[[B]]`\n~~~\n[[B]]\n~~~\n    [[B]]\n<!-- [[B]] -->";
        let fix = repair(
            original,
            &[json!({"kind":"relink","fromToken":"B","toTarget":"C"})],
        );
        assert_eq!(fix["next"], original.replacen("[[B", "[[C", 1));
        assert_eq!(
            undo(&json!([original, fix["edit"], fix["next"]])),
            Some(original.into())
        );
    }
}

// Protect actual scalar content and Markdown containers, not just a
// particular spelling of the example in a scan result.
#[cfg(test)]
mod syntax_tests {
    use super::*;
    #[test]
    fn scalar_attributes_and_quotes() {
        for key in [
            r#""a:b": |"#,
            r#"'a:b': >-"#,
            "text: !!str |",
            "text: &demo |",
            "text: &demo !!str >2- # block",
            "list:\n  - |",
        ] {
            let front =
                format!("---\n{key}\n    line\n    \titem: keep\nparent:\n\tfix: true\n---\nbody");
            assert_eq!(
                repair(&front, &[json!({"kind":"fix-yaml-tabs"})])["next"],
                front.replace("\tfix", "  fix"),
                "{key}"
            );
        }
    }
    #[test]
    fn fence_context_indentation_and_formulae() {
        for sample in [
            "~~~md\n> ~~~\n[[a]]\n~~~",
            "```md\n- ```\n[[a]]\n```",
            ">     [[a]]",
            " \t[[a]]",
            "\t[[a]]",
            "$$\n[[a]]\n$$",
            "$[[a]]$",
            r"\[[[a]]\]",
            "\\(x [[a]]\\)",
            "%% [[a]] %%",
            "`[[a]]`",
        ] {
            let body = format!("A [[a]]\n\n{sample}\n\nB [[a]]");
            let result = repair(
                &body,
                &[json!({"kind":"relink-exact","fromRaw":"a","toTarget":"new"})],
            );
            assert_eq!(
                result["next"],
                format!("A [[new]]\n\n{sample}\n\nB [[new]]"),
                "{sample}"
            );
        }
    }
    #[test]
    fn token_offsets_are_utf16() {
        let s = "📖 [[x]] [[x]]";
        let patch = repair(
            s,
            &[json!({"kind":"relink-exact","fromRaw":"x","toTarget":"n","positions":[9]})],
        );
        assert_eq!(patch["next"], "📖 [[x]] [[n]]");
    }
}

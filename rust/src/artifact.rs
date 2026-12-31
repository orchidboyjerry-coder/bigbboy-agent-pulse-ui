//! Safe Markdown for an explicit user create. The answer has no say over
//! destination, vault identity or which files become linked sources.
use serde_json::{json, Value};
use std::fmt::Write;

fn stem(name: &str) -> &str {
    if name.len() >= 3 && name.as_bytes()[name.len() - 3..].eq_ignore_ascii_case(b".md") {
        &name[..name.len() - 3]
    } else {
        name
    }
}

fn invalid(part: &str) -> bool {
    let device = part.split('.').next().unwrap_or("").to_ascii_lowercase();
    let reserved = matches!(device.as_str(), "con" | "prn" | "aux" | "nul")
        || (device.len() == 4
            && (device.starts_with("com") || device.starts_with("lpt"))
            && matches!(device.as_bytes()[3], b'1'..=b'9'));
    part.is_empty()
        || part.trim() != part
        || part.starts_with('.')
        || part.ends_with('.')
        || part.chars().any(|c| c < ' ' || "<>:\"\\|?*/".contains(c))
        || reserved
}
fn destination(folder: &str, title: &str) -> Option<String> {
    let name = stem(title);
    if invalid(name)
        || name.contains(['#', '^', '[', ']'])
        || name.encode_utf16().count() > 180
        || (!folder.is_empty() && folder.split('/').any(invalid))
    {
        return None;
    }
    Some(if folder.is_empty() {
        format!("{name}.md")
    } else {
        format!("{folder}/{name}.md")
    })
}

fn reference(target: &str, folder: &str, fallback: &str) -> Option<String> {
    if stem(target) == target || target.split('/').any(invalid) {
        return None;
    }
    // Obsidian treats '#' as a heading and keeps '%23' literal when it
    // resolves Markdown links. Neither form refers to this source. Preserve
    // its exact name as code, including any embedded backtick sequences.
    if target.contains('#') {
        let width = target.split(|c| c != '`').map(str::len).max().unwrap_or(0) + 1;
        let fence = "`".repeat(width);
        return Some(format!("{fence} {target} {fence} · {fallback}"));
    }
    if !target.contains(['[', ']', '^', '%', '|', '\n', '\r']) && target.ends_with(".md") {
        return Some(format!("[[{}]]", stem(target)));
    }
    // Wiki targets cannot disambiguate literal heading / block delimiters.
    // Encode the actual vault-relative filename for a normal Markdown link.
    let parts: Vec<_> = target.split('/').collect();
    let dir: Vec<_> = folder.split('/').filter(|v| !v.is_empty()).collect();
    let common = dir
        .iter()
        .zip(&parts)
        .take_while(|(a, b)| a == b)
        .count()
        .min(parts.len() - 1);
    let mut uri = "../".repeat(dir.len() - common);
    for (i, part) in parts[common..].iter().enumerate() {
        if i > 0 {
            uri.push('/')
        }
        for &c in part.as_bytes() {
            if c.is_ascii_alphanumeric() || b"-_.~".contains(&c) {
                uri.push(c as char)
            } else {
                let _ = write!(uri, "%{c:02X}");
            }
        }
    }
    let mut label = String::new();
    for c in stem(target).chars() {
        if "[]\\*_~`<>".contains(c) {
            label.push('\\')
        }
        label.push(c)
    }
    Some(format!("[{label}]({uri})"))
}

fn uuid(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(i, c)| {
            if [8, 13, 18, 23].contains(&i) {
                c == b'-'
            } else {
                c.is_ascii_hexdigit()
            }
        })
}

// Restrict escaping to citations in actual Markdown table headers and rows.
// The original result, clipboard text and source offsets are never rewritten.
fn separator(row: &str) -> Option<usize> {
    let row = row.trim();
    if !row.contains('|') {
        return None;
    }
    let row = row.strip_prefix('|').unwrap_or(row);
    let row = row.strip_suffix('|').unwrap_or(row);
    row.split('|').try_fold(0, |n, cell| {
        let s = cell.trim();
        let s = s.strip_prefix(':').unwrap_or(s);
        let s = s.strip_suffix(':').unwrap_or(s);
        (!s.is_empty() && s.bytes().all(|b| b == b'-')).then_some(n + 1)
    })
}

fn table_row(line: &str, out: &mut String) -> Option<usize> {
    let at = out.len();
    for piece in line.split_inclusive('】') {
        let Some(offset) = piece.rfind("【S") else {
            out.push_str(piece);
            continue;
        };
        let token = &piece[offset..];
        // Use the same bounded grammar as evidence navigation, including
        // fullwidth separators and pipes quoted from another table.
        if token.len() > 1024
            || !token.ends_with('】')
            || crate::notes::reference(&token.encode_utf16().collect::<Vec<_>>(), 0).is_none()
        {
            out.push_str(piece);
            continue;
        }
        out.push_str(&piece[..offset]);
        let mut escape = false;
        for c in token.chars() {
            if c == '|' && !escape {
                out.push('\\');
            }
            out.push(c);
            escape = c == '\\' && !escape;
        }
    }
    let row = out[at..].trim();
    let mut escape = false;
    let mut pipes = 0;
    let mut trailing = false;
    for b in row.bytes() {
        trailing = b == b'|' && !escape;
        pipes += trailing as usize;
        escape = b == b'\\' && !escape;
    }
    (pipes > 0).then(|| 1 + pipes - row.starts_with('|') as usize - trailing as usize)
}

fn append_answer(text: &str, out: &mut String) {
    if !text.contains("【S") || !text.contains('|') {
        out.push_str(text);
        return;
    }
    let mut rows = text.split_inclusive('\n').peekable();
    let mut active = false;
    while let Some(row) = rows.next() {
        if !row.contains('|') || row.starts_with("    ") || row.starts_with('\t') {
            active = false;
            out.push_str(row);
            continue;
        }
        let header = rows.peek().and_then(|next| separator(next));
        if !active && header.is_none() {
            out.push_str(row);
            continue;
        }
        let start = out.len();
        let count = table_row(row, out);
        active = count.is_some() && (active || count == header);
        if !active {
            out.truncate(start);
            out.push_str(row);
        }
    }
}

fn literal(s: &str) -> bool {
    s.contains(['<', '>', '`'])
        || ["![", "[[", "](", "~~~", "://", "%%", "$$"]
            .iter()
            .any(|p| s.contains(p))
        || s.lines().any(|l| {
            let p = l.trim_start();
            (p.starts_with("---") && separator(p).is_none())
                || p.starts_with("#+")
                || (p.starts_with('[') && p.contains("]:"))
                || p.split(']')
                    .skip(1)
                    .any(|t| t.trim_start().starts_with(['[', '(']))
                || p.split_whitespace().any(|w| w.contains(":/"))
        })
}
pub fn plan(op: &str, input: &Value) -> Option<Value> {
    let args = input.as_array()?;
    match op {
        "destination" => Some(json!(destination(
            args.first()?.as_str()?,
            args.get(1)?.as_str()?
        ))),
        "artifact" => {
            let title = args.first()?.as_str()?;
            let text = args.get(1)?.as_str()?;
            let when = args.get(2)?.as_str()?;
            let paths = args.get(3)?.as_array()?;
            let thread = args.get(4)?.as_str().unwrap_or("");
            let folder = args.get(5)?.as_str()?;
            if paths.is_empty() {
                return Some(Value::Null);
            }
            let fallback = args
                .get(6)
                .and_then(Value::as_str)
                .unwrap_or("Open from Codex results");
            let append_target = args.get(7).and_then(Value::as_str);
            let heading = if append_target.is_some() { "##" } else { "#" };
            let mut output = format!("{heading} {}\n\n> AI · {}", stem(title), when);
            if uuid(thread) {
                let _ = write!(output, " · [Codex](codex://threads/{thread})");
            }
            output.push_str("\n\n");
            for (k, path) in paths.iter().enumerate() {
                // Self-links would add a spurious loop to the native graph.
                if append_target == Some(path.as_str()?) {
                    let _ = writeln!(output, "- S{} · ↳", k + 1);
                    continue;
                }
                let Some(link) = reference(path.as_str()?, folder, fallback) else {
                    return Some(Value::Null);
                };
                let _ = writeln!(output, "- S{} · {link}", k + 1);
            }
            output.push('\n');
            if literal(text) {
                let mut width = 3;
                let mut n = 0;
                for b in text.bytes() {
                    if b == b'~' {
                        n += 1;
                        width = width.max(n + 1)
                    } else {
                        n = 0
                    }
                }
                let fence = "~".repeat(width);
                let _ = writeln!(output, "{fence}text\n{text}\n{fence}");
            } else {
                append_answer(text, &mut output);
                output.push('\n')
            }
            Some(Value::String(output))
        }
        _ => None,
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn table_cells_only() {
        let src = "| S | Qty |\n| :- | -: |\n| 【S1:1|A|B】 | 39 |\n\n说明【S1:1|A|B】";
        let expected = src.replacen("1|A|B", r"1\|A\|B", 1);
        for input in [src, expected.as_str()] {
            let mut out = String::new();
            append_answer(input, &mut out);
            assert_eq!(out, expected);
        }
        assert!(!literal("A | B\n---|---"));
        assert!(literal("---\nA | B\n---"));
    }
    #[test]
    fn special() {
        assert_eq!(
            reference("x/A[1].MD", "y", "-").unwrap(),
            r"[x/A\[1\]](../x/A%5B1%5D.MD)"
        );
        assert!(reference("../a.md", "", "-").is_none());
        assert!(destination("", "LPT2.txt").is_none());
        assert_eq!(destination("Notes", "周报.MD").unwrap(), "Notes/周报.md");
    }
    #[test]
    fn literal_hash_is_not_an_anchor_or_a_percent_filename() {
        let path = "x/A[1]#.MD";
        assert_eq!(
            reference(path, "y", "hint").unwrap(),
            "` x/A[1]#.MD ` · hint"
        );
        assert_eq!(
            reference("组#1/A``[[外部]].md", "", "hint").unwrap(),
            "``` 组#1/A``[[外部]].md ``` · hint"
        );
        assert!(reference("../A#1.md", "", "-").is_none());
        assert_eq!(
            reference("A%231.md", "", "-").unwrap(),
            "[A%231](A%25231.md)"
        );
    }
    #[test]
    fn untrusted() {
        for s in [
            "![[x]]",
            "[Go](obsidian://cmd)",
            "<script>",
            "~~~",
            "https://example.invalid",
        ] {
            assert!(literal(s))
        }
        assert!(!literal("已签收三箱"));
    }
}

//! Paths are resolved inside exactly one vault. No basename guessing, cross-vault
//! fallback, or interpretation of paths embedded in text or command output.
use crate::trace::*;
use serde_json::json;
use std::collections::HashMap;

fn absolute(path: &str) -> bool {
    path.starts_with('/')
        || (path.as_bytes().get(1..3) == Some(b":/") && path.as_bytes()[0].is_ascii_alphabetic())
}
fn clean(path: &str) -> Option<String> {
    let path = path.trim().replace('\\', "/");
    let path = path.strip_prefix("//?/").unwrap_or(&path);
    if path.is_empty()
        || path.starts_with("//")
        || path.len() > 2048
        || path.chars().any(char::is_control)
    {
        return None;
    }
    let mut parts: Vec<&str> = Vec::new();
    for (i, part) in path.split('/').enumerate() {
        match part {
            "" | "." => continue,
            ".." => {
                let last = parts.pop()?;
                if last.ends_with(':') {
                    return None;
                }
            }
            _ if part.contains(':') && !(i == 0 && part.len() == 2 && absolute(path)) => {
                return None
            }
            _ => parts.push(part),
        }
    }
    Some(format!(
        "{}{}",
        if path.starts_with('/') { "/" } else { "" },
        parts.join("/")
    ))
}
// ImageView reports a file URL on some desktop builds. Accept only
// local URLs, exactly one round of percent-decoding and UTF-8. Validate
// the resulting path against the same vault boundary as native paths.
fn local_file_url(raw: &str) -> Option<String> {
    let path = raw.strip_prefix("file://")?;
    let path = path
        .strip_prefix("localhost/")
        .map(|p| format!("/{p}"))
        .unwrap_or_else(|| path.to_owned());
    if !path.starts_with('/')
        || path.starts_with("//")
        || path.contains(['?', '#', '\\'])
        || path.len() > 8192
    {
        return None;
    }
    let mut bytes = path.bytes();
    let mut decoded = Vec::with_capacity(path.len());
    while let Some(c) = bytes.next() {
        if c != b'%' {
            decoded.push(c);
            continue;
        }
        let hi = (bytes.next()? as char).to_digit(16)?;
        let lo = (bytes.next()? as char).to_digit(16)?;
        let b = (hi * 16 + lo) as u8;
        if matches!(b, b'/' | b'\\' | 0) {
            return None;
        }
        decoded.push(b);
    }
    let mut text = String::from_utf8(decoded).ok()?;
    if text.as_bytes().get(2..4) == Some(b":/") && text.as_bytes()[1].is_ascii_alphabetic() {
        text.remove(0);
    }
    Some(text)
}
pub(crate) fn relative(c: &V, raw: &str, local: bool) -> Option<String> {
    let p = if raw.starts_with("file://") {
        local_file_url(raw)?
    } else {
        raw.trim().replace('\\', "/")
    };
    if p.is_empty()
        || p.starts_with("//") && !p.starts_with("//?/")
        || p.contains("://")
        || p.contains('\0')
    {
        return None;
    }
    let root = clean(s(c, "root")).unwrap_or_default();
    let wd = s(c, "cwd");
    let file = if absolute(&p) {
        clean(&p)?
    } else if local {
        clean(&format!("{root}/{p}"))?
    } else if let Some(cwd) = clean(wd).filter(|w| absolute(w)) {
        clean(&format!("{cwd}/{p}"))?
    } else {
        return None;
    };
    let rel = if root.is_empty() {
        if !local || absolute(&p) || p.split('/').any(|p| p == "..") {
            return None;
        }
        file.trim_start_matches('/').to_owned()
    } else {
        let prefix = format!("{}/", root.trim_end_matches('/'));
        let f = file.get(..prefix.len())?;
        if if c["win"] == true || root.as_bytes().get(1) == Some(&b':') {
            !f.eq_ignore_ascii_case(&prefix)
        } else {
            f != prefix
        } {
            return None;
        }
        file.get(prefix.len()..)?.to_owned()
    };
    let lower = rel.to_ascii_lowercase();
    let conf = if s(c, "config").is_empty() {
        ".obsidian"
    } else {
        s(c, "config")
    };
    let own = format!(
        "{}/plugins/bigbboy-agent-pulse-ui/",
        conf.to_ascii_lowercase()
    );
    if lower.starts_with(&own)
        || lower.trim_end_matches('/') == own.trim_end_matches('/')
        || rel.is_empty()
        || rel.chars().count() > 650
        || secret(&rel)
        || lower.contains('?')
        || lower.split('/').any(|k| {
            matches!(
                k,
                ".git"
                    | ".trash"
                    | "node_modules"
                    | ".env"
                    | "credentials.json"
                    | "auth.json"
                    | "cookies"
                    | "login data"
                    | ".ssh"
                    | ".gnupg"
                    | "secrets.json"
            ) || k.starts_with(".env.")
                || k.ends_with(".pem")
                || k.ends_with(".key")
        })
    {
        return None;
    }
    Some(rel)
}
pub(crate) fn attach(r: &mut V, c: &V, path: &str, previous: &str, local: bool) -> bool {
    let Some(path) = relative(c, path, local) else {
        return false;
    };
    if !previous.is_empty() {
        let Some(old) = relative(c, previous, local) else {
            return false;
        };
        if matches!(s(r, "op"), "move" | "rename") {
            let folder = |v: &str| {
                v.rsplit_once('/')
                    .map(|(a, _)| a.to_owned())
                    .unwrap_or_default()
            };
            r["op"] = json!(if folder(&old) == folder(&path) {
                "rename"
            } else {
                "move"
            });
        }
        r["previous"] = json!(old);
    }
    let ext = path.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    if path.starts_with(&format!(
        "{}/",
        if s(c, "config").is_empty() {
            ".obsidian"
        } else {
            s(c, "config")
        }
    )) {
        r["kind"] = json!("config")
    } else if ext != "md" {
        r["kind"] = json!(if matches!(
            ext.as_str(),
            "png" | "jpg" | "jpeg" | "gif" | "bmp" | "svg" | "avif" | "webp" | "tif" | "tiff"
        ) {
            "image"
        } else {
            "attachment"
        })
    }
    r["path"] = json!(path);
    true
}
pub(crate) fn observed(c: &V, x: &V) -> Vec<V> {
    let op = s(x, "op");
    if !matches!(
        op,
        "create"
            | "modify"
            | "copy"
            | "delete"
            | "rename"
            | "move"
            | "open"
            | "read"
            | "search"
            | "image"
            | "config"
            | "install"
            | "update"
            | "uninstall"
            | "signature"
            | "sync"
            | "conflict"
            | "risk"
            | "health"
            | "attachment"
            | "edit"
    ) {
        return vec![];
    }
    let mut r = base(c, op, if op == "edit" { "intent" } else { "success" });
    if !s(x, "path").is_empty() && !attach(&mut r, c, s(x, "path"), s(x, "previous"), true) {
        return vec![];
    }
    if s(&r, "path").is_empty() && meaningful(op) && op != "search" {
        return vec![];
    }
    details(&mut r, x);
    if s(c, "actor") == "unknown" {
        r["evidence"] = json!("unknown")
    }
    if op == "signature" {
        r["evidence"] = json!("declared")
    }
    if mutating(op) {
        r["applied"] = json!(true)
    }
    vec![r]
}

// Do not interpret mentions in prose, pasted source, fences or the note's
// project owner as authorship. A signature never rewrites the actual actor.
pub(crate) fn claimed(t: &str) -> Option<&'static str> {
    let raw = t
        .trim_matches(|x: char| x.is_whitespace() || "\"'#[]".contains(x))
        .to_ascii_lowercase()
        .replace(['_', ' '], "-");
    Some(match raw.as_str() {
        "claude-code" | "claudecode" => "claude-code",
        "claude" | "claude-desktop" => "claude",
        "codex" | "openai-codex" => "codex",
        "chatgpt" | "chat-gpt" => "chatgpt",
        "cursor" => "cursor",
        "gemini-cli" | "geminicli" => "gemini-cli",
        "grok" | "grok-bot" | "grokbot" => "grok",
        _ => return None,
    })
}
fn get_signature(t: &str) -> Option<&'static str> {
    let (k, v) = t.split_once([':', '=', '：'])?;
    if matches!(
        k.trim().to_ascii_lowercase().as_str(),
        "by" | "ai"
            | "author"
            | "ai_author"
            | "ai-author"
            | "created_by"
            | "written_by"
            | "generated_by"
            | "generated-by"
            | "edited_by"
            | "作者"
            | "署名"
            | "生成者"
            | "ai生成"
            | "ai署名"
    ) {
        claimed(v)
    } else {
        None
    }
}
fn rowkeys(v: &V) -> Vec<&str> {
    rows(v).iter().filter_map(V::as_str).collect()
}
pub(crate) fn digest(body: &str) -> V {
    let mut signatures = Vec::new();
    let mut tags = Vec::new();
    let mut props = Vec::new();
    let mut links = Vec::new();
    let mut hashes = Vec::new();
    let mut yaml = false;
    let mut fence = false;
    for (i, line) in body.trim_start_matches('\u{feff}').lines().enumerate() {
        if i >= 20000 {
            break;
        }
        hashes.push(fingerprint(line));
        let l = line.trim();
        if l.starts_with("```") || l.starts_with("~~~") {
            fence = !fence;
            continue;
        }
        if fence {
            continue;
        }
        if i == 0 && l == "---" {
            yaml = true;
            continue;
        }
        if yaml && matches!(l, "---" | "...") {
            yaml = false;
            continue;
        }
        if yaml {
            props.push(fingerprint(l));
            if let Some(h) = get_signature(l) {
                signatures.push(h)
            }
            if let Some(values) = l.strip_prefix("tags:") {
                for tag in values
                    .trim_matches(|ch: char| " []".contains(ch))
                    .split(',')
                {
                    let tag = tag.trim().trim_matches('"').trim_start_matches('#');
                    if !tag.is_empty() {
                        tags.push(fingerprint(tag))
                    }
                    if let Some(h) = tag
                        .strip_prefix("ai/")
                        .or_else(|| tag.strip_prefix("ai-"))
                        .and_then(claimed)
                    {
                        signatures.push(h)
                    }
                }
            }
        }
        for segment in l.split("<!--").skip(1) {
            if let Some((t, _)) = segment.split_once("-->") {
                if let Some(h) = get_signature(t) {
                    signatures.push(h)
                }
            }
        }
        for word in l.split_whitespace() {
            if let Some(tag) = word
                .strip_prefix('#')
                .filter(|v| !v.is_empty() && !v.starts_with('#'))
            {
                tags.push(fingerprint(tag));
                let tag = tag.to_ascii_lowercase();
                if let Some(h) = tag
                    .strip_prefix("ai/")
                    .or_else(|| tag.strip_prefix("ai-"))
                    .or_else(|| tag.strip_prefix("by/"))
                    .and_then(claimed)
                {
                    signatures.push(h)
                }
            }
        }
        for (start, stop) in [("[[", "]]"), ("](", ")")] {
            for chunk in l.split(start).skip(1) {
                if let Some((p, _)) = chunk.split_once(stop) {
                    links.push(fingerprint(p))
                }
            }
        }
    }
    signatures.sort_unstable();
    signatures.dedup();
    let mut out = json!({"hash":fingerprint(body),"rows":hashes,"properties":props,"tags":tags,"links":links,"signatures":signatures,"cut":hashes.len()>=20000});
    crate::trace_content::annotations(body, &mut out);
    out
}
fn compare(old: &[&str], new: &[&str]) -> (usize, usize) {
    let mut bag = HashMap::<&str, usize>::new();
    for &v in old {
        *bag.entry(v).or_default() += 1
    }
    let mut kept = 0;
    for &v in new {
        if let Some(n) = bag.get_mut(v) {
            if *n > 0 {
                kept += 1;
                *n -= 1
            }
        }
    }
    (new.len() - kept, old.len() - kept)
}
pub(crate) fn delta(a: &V, b: &V) -> V {
    if a.is_null() || b.is_null() || a["cut"] == true || b["cut"] == true {
        return json!({});
    }
    let mut d = json!({"beforeHash":a["hash"],"afterHash":b["hash"]});
    for field in ["rows", "properties", "tags", "links"] {
        let left = rowkeys(&a[field]);
        let right = rowkeys(&b[field]);
        let (plus, minus) = compare(&left, &right);
        if field == "rows" {
            crate::trace_content::diff(&left, &right, &mut d);
        } else {
            if field == "links" {
                d["linksAdded"] = json!(plus);
                d["linksRemoved"] = json!(minus)
            }
            d[field] = json!(plus + minus)
        }
    }
    d
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn names_stay_in_one_vault() {
        let c = json!({"root":"D:/Notes","cwd":"d:/Notes/A"});
        assert_eq!(relative(&c, "../B.md", false), Some("B.md".into()));
        for bad in [
            "D:/Notes2/A.md",
            "C:/Notes/A.md",
            "../../B.md",
            "\\\\server\\share\\A.md",
            "/other/vault.md",
            "../.obsidian/plugins/bigbboy-agent-pulse-ui/data.json",
        ] {
            assert_eq!(relative(&c, bad, false), None)
        }
    }
    #[test]
    fn projection_uses_signatures_not_prose() {
        let a = digest("---\nauthor: Codex\n---\nClaude\n[[A]]");
        let b = digest("---\nauthor: Cursor\n---\n#ai/grok\n[[B]]\n<!-- ai: Gemini CLI -->");
        assert_eq!(a["signatures"], json!(["codex"]));
        assert_eq!(b["signatures"], json!(["cursor", "gemini-cli", "grok"]));
        assert_eq!(delta(&a, &b)["links"], 2);
        assert_eq!(delta(&a, &b)["tags"], 1);
        assert!(digest("```\n#ai/cursor\n```\nClaude Code")["signatures"]
            .as_array()
            .unwrap()
            .is_empty());
    }
}

// Free ends have no file identity. Keep their stem away from unrelated
// graph nodes and the viewport edge. One selection per new arm / resize.
#[no_mangle]
pub extern "C" fn free_vessel(n: usize) -> f64 {
    crate::bridge::floats(|v| {
        if v.len() < 7 {
            return 0.;
        }
        let (x, y, r, len, width, height, angle) = (v[0], v[1], v[2], v[3], v[4], v[5], v[6]);
        let mut best = angle;
        let mut score = f64::NEG_INFINITY;
        for i in 0_i32..18 {
            let a = angle + f64::from((i + 1) / 2) * if i % 2 == 0 { 0.349066 } else { -0.349066 };
            let (sy, sx) = a.sin_cos();
            let (tx, ty) = (x + sx * len, y + sy * len);
            let mut gap = (tx - 40.)
                .min(ty - 20.)
                .min(width - tx - 40.)
                .min(height - ty - 42.)
                .min(36.);
            for p in v[7..].chunks_exact(3).take(n) {
                let dx = p[0] - x;
                let dy = p[1] - y;
                let t = (dx * sx + dy * sy).clamp(r.min(len), len);
                gap = gap.min((dx - t * sx).hypot(dy - t * sy) - p[2].max(6.));
                if gap <= score {
                    break;
                }
            }
            let quality = gap - (i as f64) * 1.2;
            if quality > score {
                score = quality;
                best = a
            }
            if gap >= 32. {
                break;
            }
        }
        best
    })
}

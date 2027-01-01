//! Single UTF-16 walk for native statistics, dates and issue locations.
use crate::bridge::{text, words};

pub(crate) fn template_roots(configured: &str) -> Vec<String> {
    let mut roots = vec!["模板/".to_owned()];
    let parts: Vec<_> = configured.trim().split(['/', '\\'])
        .filter(|p| !p.is_empty() && *p != ".").collect();
    if !parts.is_empty() && !parts.contains(&"..") {
        let folder = parts.join("/").to_lowercase() + "/";
        if folder != roots[0] {
            roots.push(folder);
        }
    }
    roots
}

pub(crate) fn space(c: u16) -> bool {
    matches!(c,9..=13|32|160|0x1680|0x2000..=0x200a|0x2028|0x2029|0x202f|0x205f|0x3000|0xfeff)
}
pub(crate) fn word(c: u16) -> bool {
    matches!(c,48..=57|65..=90|95|97..=122)
}
fn skip(row: &[u16], mut i: usize) -> usize {
    while i < row.len() && space(row[i]) {
        i += 1
    }
    i
}
fn ascii(value: &[u16], pattern: &[u8]) -> bool {
    value.len() >= pattern.len()
        && value
            .iter()
            .zip(pattern)
            .all(|(&c, b)| c < 128 && (c as u8).eq_ignore_ascii_case(b))
}
fn date(value: &[u16]) -> bool {
    value.len() >= 10
        && value[..10].iter().enumerate().all(|(i, &c)| {
            if i == 4 || i == 7 {
                c == 45
            } else {
                matches!(c, 48..=57)
            }
        })
}

fn deadline(row: &[u16], health: bool) -> Option<usize> {
    let mut i = skip(row, 0);
    if !matches!(row.get(i), Some(45 | 42 | 43)) || !row.get(i + 1).is_some_and(|&x| space(x)) {
        return None;
    }
    i = skip(row, i + 1);
    if i + 3 > row.len() || row[i] != 91 || !space(row[i + 1]) || row[i + 2] != 93 {
        return None;
    }
    for j in i + 3..row.len().saturating_sub(9) {
        let tail = &row[j..];
        let mut k = match row[j] {
            0xd83d if tail.starts_with(&[0xd83d, 0xdcc5]) => j + 2,
            0x23f3 if health => j + 1,
            64 if ascii(tail, b"@due(") => j + 5,
            68 | 100 => {
                if !health {
                    if !ascii(tail, b"due:") {
                        continue;
                    }
                    j + 4
                } else {
                    let end = if ascii(tail, b"due") {
                        j + 3
                    } else if ascii(tail, b"deadline") {
                        j + 8
                    } else {
                        continue;
                    };
                    let p = skip(row, end);
                    if row.get(p) == Some(&58) {
                        p + 1
                    } else if (j == 0 || !word(row[j - 1]))
                        && !row.get(end).is_some_and(|&c| word(c))
                    {
                        end
                    } else {
                        continue;
                    }
                }
            }
            _ => continue,
        };
        k = skip(row, k);
        if health && matches!(row.get(k), Some(58 | 0xff1a)) {
            k = skip(row, k + 1)
        }
        if date(&row[k..]) {
            return Some(k);
        }
    }
    None
}

#[no_mangle]
pub extern "C" fn note_metrics(n: usize, day_len: usize, health: bool) {
    text(|s| {
        words(|v| {
            let content = &s[..n];
            let today = &s[n..n + day_len];
            let (mut lines, mut total, mut first, mut count, mut offset) =
                (0_u32, 0_u32, u32::MAX, 0, 0);
            for row in content.split(|&c| c == 10) {
                if !health {
                    let mut latin = false;
                    for &c in row {
                        let part = word(c) || matches!(c, 39 | 45);
                        if (part && !latin)
                            || matches!(c,0x4e00..=0x9fff|0x3040..=0x30ff|0xac00..=0xd7af)
                        {
                            total += 1
                        }
                        latin = part;
                    }
                    if first == u32::MAX && row.len() >= 15 {
                        if let Some(i) = row.windows(5).position(|w| w == [45, 32, 91, 32, 93]) {
                            if row[i + 5..].windows(10).any(date)
                                && row.windows(10).find(|w| date(w)).is_some_and(|d| d < today)
                            {
                                first = lines;
                            }
                        }
                    }
                }
                if let Some(i) = deadline(row, health) {
                    if &row[i..i + 10] < today {
                        if health {
                            v[4 + count] = (offset + i) as u32
                        }
                        count += 1;
                    }
                }
                offset += row.len() + 1;
                lines += 1;
            }
            v[..4].copy_from_slice(&[total, if n == 0 { 0 } else { lines }, first, count as u32]);
        })
    })
}

#[no_mangle]
pub extern "C" fn frontmatter(n: usize) {
    text(|s| {
        words(|v| {
            let content = &s[..n];
            let mut start = 0;
            v[..3].fill(0);
            for (i, raw) in content.split(|&c| c == 10).enumerate() {
                let mut line = raw.strip_suffix(&[13]).unwrap_or(raw);
                if i == 0 {
                    line = line.strip_prefix(&[0xfeff]).unwrap_or(line);
                }
                while matches!(line.last(), Some(32 | 9)) {
                    line = &line[..line.len() - 1]
                }
                if i == 0 {
                    if line != [45; 3] || raw.len() == n {
                        return;
                    }
                    v[0] = (raw.len() + 1) as u32;
                    v[1] = n as u32;
                } else if line == [45; 3] || line == [46; 3] {
                    v[1] = start as u32;
                    v[2] = 1;
                    return;
                }
                start += raw.len() + 1;
            }
        })
    })
}

#[no_mangle]
pub extern "C" fn health_preset(kind: u32, mask: u32, values: u32) -> u32 {
    let enabled = match kind {
        0 => 1 | 128 | 256,
        2 => 1023,
        _ => 1023 ^ 4,
    };
    (enabled & !mask) | (values & mask)
}
#[no_mangle]
pub extern "C" fn note_flags(
    enabled: u32,
    isolated: bool,
    empty: bool,
    duplicates: usize,
    active: bool,
    age: f64,
    days: f64,
    baseline: u32,
    sync: bool,
) -> u32 {
    let mut flags = 0;
    if isolated {
        flags |= 4
    }
    if empty {
        flags |= 8
    }
    if duplicates > 1 {
        flags |= 32
    }
    if active && age > days.max(1.) * 86400000. {
        flags |= 64
    }
    if baseline != 0 {
        flags |= 256
    }
    if sync {
        flags |= 512
    }
    flags & enabled
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn deadlines() {
        for (s, extended, ok) in [
            ("- [ ] 📅 2000-02-04", false, true),
            ("- [x] due: 2000-02-04", true, false),
            ("  * [ ] DEADLINE： 2026-06-06", true, true),
            ("  * [ ] DEADLINE： 2026-06-06", false, false),
            ("- [ ] unpaid: 2026-04-18", true, false),
        ] {
            let row: Vec<_> = s.encode_utf16().collect();
            assert_eq!(deadline(&row, extended).is_some(), ok);
        }
    }
}

/// Only the first two *other* files are suggested to any orphan. Keep the
/// top three distinct positions for a folder, breaking ties by original order.
#[no_mangle]
pub extern "C" fn peer_candidates(n: usize) -> usize {
    words(|v| {
        let mut best = [(0_u32, 0_u32); 3];
        let mut used = 0;
        for i in 0..n {
            let score = v[2 * i] + v[2 * i + 1] * 100;
            let at = best[..used].partition_point(|&(s, _)| s >= score);
            if at >= 3 {
                continue;
            }
            for j in (at + 1..=used.min(2)).rev() {
                best[j] = best[j - 1];
            }
            best[at] = (score, i as u32);
            used = (used + 1).min(3);
        }
        for j in 0..used {
            v[j] = best[j].1;
        }
        used
    })
}

#[no_mangle]
pub extern "C" fn link_repair(attachment: bool, count: usize, protected: bool) -> u32 {
    if attachment {
        1
    } else if count == 1 && !protected {
        2
    } else if count > 1 {
        3
    } else {
        0
    }
}
#[cfg(test)]
mod peers {
    #[test]
    fn stable_top_three() {
        crate::bridge::integers(12);
        crate::bridge::words(|v| v[..12].copy_from_slice(&[5, 0, 9, 0, 1, 1, 1, 1, 2, 0, 21, 0]));
        assert_eq!(super::peer_candidates(6), 3);
        crate::bridge::words(|v| assert_eq!(&v[..3], [2, 3, 5]));
    }
}

// One catalog pass per scan or repair batch. The host keeps TFile objects.
// Indices point into that immutable host input, never an unrelated re-listing.
pub(crate) fn catalog(args: &serde_json::Value) -> Option<serde_json::Value> {
    use serde_json::json;
    use std::collections::HashMap;
    let bases = args[0].as_array()?;
    let mut by_base: HashMap<String, Vec<usize>> = HashMap::new();
    for (i, name) in bases.iter().enumerate() {
        by_base
            .entry(name.as_str()?.to_lowercase())
            .or_default()
            .push(i);
    }
    let mut groups = HashMap::<String, Vec<(&str, usize)>>::new();
    for tag in args[1].as_array()? {
        let name = tag.as_str()?;
        let variants = groups.entry(name.to_lowercase()).or_default();
        match variants.iter_mut().find(|v| v.0 == name) {
            Some(v) => v.1 += 1,
            None => variants.push((name, 1)),
        }
    }
    let mut replace = Vec::new();
    for variants in groups.values() {
        // Strictly greater preserves first appearance for ties.
        let mut best = variants[0];
        for &variant in &variants[1..] {
            if variant.1 > best.1 {
                best = variant;
            }
        }
        for &(tag, _) in variants {
            if tag != best.0 {
                replace.push([tag, best.0]);
            }
        }
    }
    let mut choices = Vec::new();
    for query in args[2].as_array()? {
        let raw = query[0].as_str()?;
        let protected = query[1].as_bool()?;
        let target = raw.split(['#', '|']).next()?.trim();
        let name = target.rsplit('/').next()?.to_lowercase();
        let attachment = name.rsplit_once('.').is_some_and(|(_, ext)| {
            matches!(
                ext,
                "png"
                    | "jpg"
                    | "jpeg"
                    | "gif"
                    | "webp"
                    | "svg"
                    | "pdf"
                    | "mp4"
                    | "mov"
                    | "mp3"
                    | "wav"
                    | "zip"
            )
        });
        let key = name.strip_suffix(".md").unwrap_or(&name);
        let found = by_base.get(key).map_or(&[][..], Vec::as_slice);
        let action = link_repair(attachment, found.len(), protected);
        let ids = &found[..found.len().min(3)];
        choices.push(json!([target, action, found.len(), ids]));
    }
    Some(json!([replace, choices]))
}

// The original target, the current resolution and the scan proposal are
// distinct facts. Only explicit, path-qualified user choices allow ambiguity.
#[no_mangle]
pub extern "C" fn valid_relink(
    auto: bool,
    current: u32,
    same: bool,
    resolves: bool,
    still_broken: bool,
    relation_changed: bool,
    dirty: bool,
) -> bool {
    same && resolves && still_broken && !relation_changed && !dirty && (!auto || current == 2)
}

#[cfg(test)]
mod relinks {
    use super::*;
    use serde_json::json;
    #[test]
    fn canonical_ties_and_unique_targets() {
        let v = catalog(&json!([
            ["B", "a", "A"],
            ["#Rust", "#rust", "#优", "#优"],
            [
                ["old/B.md#p", false],
                ["a", false],
                ["B.PDF", false],
                ["B", true],
                ["gone", false]
            ]
        ]))
        .unwrap();
        assert_eq!(v[0], json!([["#rust", "#Rust"]]));
        assert_eq!(v[1][0], json!(["old/B.md", 2, 1, [0]]));
        assert_eq!(v[1][1], json!(["a", 3, 2, [1, 2]]));
        assert_eq!(v[1][2][1], 1);
        assert_ne!(v[1][3][1], 2);
        assert_eq!(v[1][4][1], 0);
        assert_eq!(
            catalog(&json!([[], ["#Tag", "#TAG", "#TAG"], []])).unwrap()[0],
            json!([["#Tag", "#TAG"]])
        );
        assert!(!valid_relink(true, 3, true, true, true, false, false));
        assert!(!valid_relink(true, 2, true, false, true, false, false));
        assert!(valid_relink(true, 2, true, true, true, false, false));
    }
}

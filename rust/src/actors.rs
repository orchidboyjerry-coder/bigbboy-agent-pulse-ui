//! Actor source indices follow ACTOR_SOURCES. Timelines are host-owned.
use crate::bridge::{floats, text, words};
use crate::motion::unit;
use std::collections::HashMap;

const GROUPS: [usize; 17] = [0, 0, 0, 0, 1, 1, 1, 1, 2, 3, 2, 0, 3, 2, 3, 1, 2];
#[no_mangle]
pub extern "C" fn actor_group(source: usize) -> usize {
    GROUPS.get(source).copied().unwrap_or(0)
}
#[no_mangle]
pub extern "C" fn actor_status(
    live: bool,
    error: bool,
    blocked: bool,
    stalled: bool,
    patrol: bool,
) -> u32 {
    if live && error {
        0
    } else if live && (blocked || stalled) {
        1
    } else if live || patrol {
        2
    } else {
        3
    }
}

#[no_mangle]
pub extern "C" fn actor_flags(preset: u32, mask: u32, values: u32, features: bool) -> u32 {
    let default = if features {
        if preset == 0 {
            0b010101
        } else {
            0b111111
        }
    } else {
        match preset {
            0 => 1 | 1 << 5 | 1 << 11,
            2 => 0x1ffff,
            _ => 0x1ffff ^ (1 << 12),
        }
    };
    (default & !mask) | (values & mask)
}

#[no_mangle]
pub extern "C" fn actor_source(id_length: usize, total: usize, explicit: i32) -> u32 {
    text(|s| {
        let id = &s[..id_length];
        for (k, prefix) in ["github:", "host:", "process:", "channel:"]
            .iter()
            .enumerate()
        {
            if id.len() >= prefix.len()
                && id[..prefix.len()].iter().copied().eq(prefix.encode_utf16())
            {
                return 13 + k as u32;
            }
        }
        if explicit >= 0 {
            return explicit as u32;
        }
        let raw = String::from_utf16_lossy(&s[..total]);
        let h = raw.to_lowercase();
        let has = |list: &[&str]| list.iter().any(|key| h.contains(key));
        let token = |list: &[&str]| {
            h.split(|c: char| c.is_whitespace() || matches!(c, ':' | '_' | '-'))
                .any(|p| list.contains(&p))
        };
        if token(&["self", "me", "jerry", "focus"]) {
            11
        } else if token(&["human", "person", "collaborator", "teammate", "user"]) {
            10
        } else if has(&["cron", "routine", "schedul", "timer", "例程", "定时"]) {
            8
        } else if token(&["mcp"]) {
            7
        } else if h.contains("ollama") {
            4
        } else if has(&["chatgpt", "openai"])
            || h.match_indices("gpt").any(|(i, _)| {
                h[i + 3..]
                    .strip_prefix('-')
                    .unwrap_or(&h[i + 3..])
                    .as_bytes()
                    .first()
                    .is_some_and(u8::is_ascii_digit)
            })
            || h.split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
                .any(|s| s == "gpt")
        {
            1
        } else if h.contains("claude") {
            2
        } else if h.contains("gemini") {
            3
        } else if h.contains("codex") {
            5
        } else if has(&["cursor", "windsurf", "aider", "opencode", "copilot"]) {
            6
        } else if token(&["domain", "folder", "directory", "vault"]) {
            9
        } else if has(&["device", "host", "machine", "server", "docker", "github"]) {
            12
        } else {
            0
        }
    })
}

// Reserve separate flex bands for full-width cards and compact avatars.
// A paused handoff can postpone activity sorting, but never the band change.
#[no_mangle]
pub extern "C" fn dock_order(group: u32, full: bool, header: bool, urgent: bool, live: bool) -> u32 {
    let base = if full { 0 } else { 32 } + group.min(3) * 8;
    base + if header { 0 } else if urgent { 1 } else if live { 2 } else { 3 }
}

#[no_mangle]
pub extern "C" fn actor_layout(n: usize, expanded: u32) -> usize {
    words(|w| {
        let mut groups: [Vec<(usize, u32)>; 4] = Default::default();
        for (i, &code) in w[..n].iter().enumerate() {
            groups[actor_group(code as usize / 4)].push((i, code % 4));
        }
        let mut count = 0;
        let mut cursor = 4 * 4;
        for (i, list) in groups.iter_mut().enumerate() {
            if list.is_empty() {
                continue;
            }
            list.sort_by_key(|&(_, s)| s.max(1));
            let visible = if expanded & (1 << i) != 0 {
                list.len()
            } else {
                list.iter().take_while(|(_, s)| *s != 3).count()
            };
            w[4 * count..4 * count + 4].copy_from_slice(&[
                i as u32,
                list.len() as u32,
                visible as u32,
                (list[0].1 < 2) as u32,
            ]);
            for &(index, _) in list.iter() {
                w[cursor] = index as u32;
                cursor += 1
            }
            count += 1;
        }
        count
    })
}

fn spaced(h: &str, left: &str, right: &str, optional: bool) -> bool {
    h.match_indices(left).any(|(i, _)| {
        let tail = &h[i + left.len()..];
        optional && tail.starts_with(right)
            || tail
                .strip_prefix([' ', '-', '_'])
                .is_some_and(|s| s.starts_with(right))
    })
}
#[no_mangle]
pub extern "C" fn workflow(n: usize, rejected: bool, write: bool, read: bool) -> u32 {
    text(|s| {
        let h = String::from_utf16_lossy(&s[..n]);
        let has = |list: &[&str]| list.iter().any(|key| h.contains(key));
        if rejected
            || has(&["reject", "returned", "打回", "退回", "驳回"])
            || spaced(&h, "review", "return", true)
            || spaced(&h, "changes", "requested", false)
        {
            0
        } else if has(&["archiv", "归档", "snapshot saved", "meditate"]) {
            2
        } else if has(&[
            "research",
            "verify",
            "verification",
            "investigat",
            "audit",
            "查证",
            "调研",
            "核实",
            "验证",
        ]) || spaced(&h, "fact", "check", false)
        {
            3
        } else if write || has(&["draft", "起草", "撰写"]) {
            1
        } else if read {
            3
        } else {
            4
        }
    })
}

#[no_mangle]
pub extern "C" fn arc(n: usize, outbound: bool, inbound: bool) -> i32 {
    if !outbound && !inbound {
        return 0;
    }
    let dispatch = text(|s| {
        let h = String::from_utf16_lossy(&s[..n]);
        ["dispatch", "assign", "派单", "委派", "分派"]
            .iter()
            .any(|w| h.contains(w))
    });
    (if outbound { 1 } else { -1 }) * if dispatch { 2 } else { 1 }
}

#[no_mangle]
pub extern "C" fn load_ratio(active: f64, cap: f64, quota: f64, limit: f64, provided: bool) -> f64 {
    if limit > 0. && provided {
        unit(quota / limit)
    } else {
        unit(active / cap.max(1.))
    }
}

#[no_mangle]
pub extern "C" fn bundles(n: usize, window: f64, now: f64) -> usize {
    floats(|v| {
        let mut map = HashMap::new();
        let mut groups: Vec<[f64; 9]> = Vec::new();
        for i in 0..n {
            let event = &v[i * 3..i * 3 + 3];
            if now - event[2] > window {
                continue;
            }
            let j = *map.entry(event[0] as u32).or_insert_with(|| {
                groups.push([i as f64, 0., 0., 4., 0., 0., 0., 0., 0.]);
                groups.len() - 1
            });
            let row = &mut groups[j];
            let phase = (event[1] as usize).min(4);
            row[1] += 1.;
            row[2] = row[2].max(event[2]);
            row[3] = row[3].min(phase as f64);
            row[phase + 4] += 1.;
        }
        for (out, g) in v.chunks_exact_mut(9).zip(&groups) {
            out.copy_from_slice(g)
        }
        groups.len()
    })
}

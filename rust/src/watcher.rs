//! The watcher receives local observations only, never executes a command.
//! Input names use V8's lowercase mapping and original UTF-16 offsets.
use crate::bridge::{bytes_mut, text, words};
use crate::health::{space, word};

fn contains(s: &[u16], key: &[u16]) -> bool {
    if key.is_empty() {
        return true;
    }
    if key.len() > s.len() {
        return false;
    }
    // Paths almost always have the same extension. Check the first code
    // unit before comparing the rest.
    let Some(last) = s.len().checked_sub(key.len()) else {
        return false;
    };
    for i in 0..=last {
        if s[i] == key[0] && s[i..].starts_with(key) {
            return true;
        }
    }
    false
}
fn leaf(s: &[u16]) -> &[u16] {
    s.rsplit(|&x| x == 47).next().unwrap_or_default()
}

/// Table order: actual paths, absolute-vault candidates, relative tokens,
/// normalized text. Return indices, not copies of private strings.
#[no_mangle]
pub extern "C" fn note_hits(paths: usize, absolute: usize, candidates: usize) -> usize {
    text(|s| {
        words(|w| {
            let mut start = 0;
            let rows: Vec<_> = w[..paths + absolute + candidates + 1]
                .iter()
                .map(|&end| {
                    let item = &s[start..end as usize];
                    start = end as usize;
                    item
                })
                .collect();
            let names = &rows[..paths];
            let raw = rows[paths + absolute + candidates];
            let mut found = Vec::<usize>::with_capacity(4);
            let push = |found: &mut Vec<usize>, i| {
                if !found.iter().any(|&k| rows[k] == rows[i]) {
                    found.push(i)
                }
            };
            for (i, &candidate) in rows.iter().enumerate().skip(paths).take(absolute) {
                if found.len() == 4 {
                    break;
                }
                push(
                    &mut found,
                    names.iter().position(|&p| p == candidate).unwrap_or(i),
                );
            }
            for &token in &rows[paths + absolute..paths + absolute + candidates] {
                if found.len() == 4 {
                    break;
                }
                let mut rest = token;
                loop {
                    let arg = rest
                        .strip_prefix(&[46, 47])
                        .or_else(|| rest.strip_prefix(&[47]))
                        .unwrap_or(rest);
                    let base = leaf(arg);
                    if arg.ends_with(&[46, 109, 100]) {
                        if let Some(index) = names.iter().position(|&p| p == arg).or_else(|| {
                            if base.len() >= 4 {
                                names.iter().position(|p| leaf(p) == base)
                            } else {
                                None
                            }
                        }) {
                            push(&mut found, index);
                            break;
                        }
                    }
                    let Some(i) = rest.iter().position(|&x| x == 32) else {
                        break;
                    };
                    rest = &rest[i + 1..];
                    while rest.first().is_some_and(|&c| space(c)) {
                        rest = &rest[1..];
                    }
                }
            }
            for (i, &p) in names.iter().enumerate() {
                if found.len() == 4 {
                    break;
                }
                let b = leaf(p);
                if contains(raw, p) || (b.len() >= 5 && contains(raw, b)) {
                    push(&mut found, i);
                }
            }
            for (j, &i) in found.iter().enumerate() {
                w[j] = i as u32;
            }
            found.len()
        })
    })
}

fn matches_at(s: &[u16], pos: usize, p: &[u8]) -> bool {
    if pos + p.len() > s.len() {
        return false;
    }
    s[pos..].iter().zip(p).all(|(&u, &b)| u == b as u16)
}
fn token(s: &[u16], pos: usize, p: &[u8]) -> bool {
    matches_at(s, pos, p) && s.get(pos + p.len()).is_none_or(|&u| !word(u))
}
fn skip(s: &[u16], mut i: usize) -> usize {
    while i < s.len() && space(s[i]) {
        i += 1
    }
    i
}
fn command(s: &[u16]) -> u32 {
    const WRITE: &[&[u8]] = &[
        b"apply_patch",
        b"set-content",
        b"out-file",
        b"add-content",
        b"new-item",
        b"remove-item",
        b"copy-item",
        b"move-item",
        b"tee",
        b"mv",
        b"cp",
        b"mkdir",
        b"rm",
    ];
    const READ: &[&[u8]] = &[
        b"rg",
        b"grep",
        b"find",
        b"ls",
        b"dir",
        b"cat",
        b"head",
        b"tail",
        b"type",
        b"get-content",
        b"get-childitem",
    ];
    const GIT: &[&[u8]] = &[b"status", b"log", b"diff", b"show"];
    let mut read = false;
    for (i, &c) in s.iter().enumerate() {
        if c == 62
            && (i == 0
                || space(s[i - 1])
                || word(s[i - 1])
                || matches!(s[i - 1], 34 | 39 | 41 | 93))
        {
            // Mirror the original greedy one/two-character redirection.
            let p = i + 1;
            if !matches!(s.get(p), Some(61 | 38))
                && s.get(skip(s, p))
                    .is_some_and(|&v| !matches!(v, 38 | 124 | 59))
            {
                return 2;
            }
        }
        if !word(c) || i > 0 && word(s[i - 1]) {
            continue;
        }
        if WRITE.iter().any(|p| token(s, i, p)) {
            return 2;
        }
        if c == 115
            && matches_at(s, i, b"sed")
            && s.get(i + 3).is_some_and(|&x| space(x))
            && token(s, skip(s, i + 3), b"-i")
        {
            return 2;
        }
        if !read && READ.iter().any(|p| token(s, i, p)) {
            read = true;
        }
        if c == 103 && matches_at(s, i, b"git") && s.get(i + 3).is_some_and(|&x| space(x)) {
            let j = skip(s, i + 3);
            read |= GIT.iter().any(|p| token(s, j, p));
        }
    }
    u32::from(read)
}

#[no_mangle]
pub extern "C" fn command_mode(len: usize) -> u32 {
    text(|s| command(&s[..len]))
}

#[no_mangle]
pub extern "C" fn agent_mode(error: bool, note: bool, write: bool, shell: bool, read: bool) -> u32 {
    if error && note {
        4
    } else if write {
        2
    } else if shell {
        3
    } else if read {
        1
    } else if note {
        5
    } else {
        0
    }
}

// Per thread, a new context supersedes the previous head even if the old
// terminal has not arrived. An identified current tool may be delivered late.
// A timestamp alone is not a reason to reject a current, identified event.
#[no_mangle]
pub extern "C" fn desktop_action(
    retired: bool,
    context: bool,
    other: bool,
    owned: bool,
    owns_thread: bool,
    stale: bool,
    finished: bool,
    closed: bool,
    identified: bool,
    initial: bool,
    tool_output: bool,
) -> u32 {
    // A late tool result may outlive its bounded call-to-turn mapping.
    if (tool_output && !identified) || retired || (stale && (other || !identified)) {
        return 0;
    }
    if other && (owned && !owns_thread || (!context && (!closed || finished))) {
        return 0;
    }
    let adopt = context || (identified && (initial || (other && closed)));
    let mut bits = u32::from(adopt);
    if finished {
        bits |= 2;
    }
    if !owned {
        bits |= 4;
    }
    bits
}

// Share a scan across all pending sessions. Spare capacity from short logs
// is automatically redistributed to the remaining writers.
#[no_mangle]
pub extern "C" fn tail_budget(remaining: u32, writers: u32, per_file: u32) -> u32 {
    (remaining / writers.max(1)).min(per_file)
}

/// Cursors are byte offsets. Do not decode partial UTF-8 or treat the end of
/// a filesystem read as the end of a JSON record.
#[no_mangle]
pub extern "C" fn lines(len: usize, skip_first: bool, carry: usize, limit: usize) {
    bytes_mut(|buf| {
        words(|out| {
            let chunk = &mut buf[..len];
            let mut start = 0;
            let mut end = 0;
            for (i, &c) in chunk.iter().enumerate() {
                if c == 10 {
                    if skip_first && end == 0 {
                        start = i + 1
                    }
                    end = i + 1;
                }
            }
            out[0] = start as u32;
            out[1] = end as u32;
            out[2] = u32::from(
                (end == 0 && skip_first) || len - end + (if end == 0 { carry } else { 0 }) > limit,
            );
            chunk.fill(0);
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tail_budget_bounds_bursts_and_guarantees_progress() {
        let mut remaining = 1536*1024;
        for count in (1..=96).rev() {
            let share = tail_budget(remaining, count, 512*1024);
            assert_eq!(share,16*1024);
            remaining -= share;
        }
        assert_eq!(remaining,0);
        assert_eq!(tail_budget(800,1,400),400);
    }
    #[test]
    fn mixed() {
        for (cmd, expect) in [
            ("rg x 2>&1", 1),
            ("git log | tee output", 2),
            ("cat a > b", 2),
            ("rg -n", 1),
            ("echo a", 0),
        ] {
            assert_eq!(command(&cmd.encode_utf16().collect::<Vec<_>>()), expect);
        }
    }
}

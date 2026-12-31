//! Codex protocol decisions. No credential or account identifier enters this
//! module. Native OS APIs remain authoritative for signatures and ownership.
use crate::bridge::text;
use serde_json::{json, Value};
use std::collections::HashSet;

fn candidate_order(a: &Value) -> Option<Value> {
    let windows = a[0].as_bool()?;
    let key = |p: &str| {
        if windows {
            p.to_lowercase()
        } else {
            p.to_owned()
        }
    };
    let preferred = a[1].as_str().map(key);
    let desktop: HashSet<_> = a[2]
        .as_array()?
        .iter()
        .filter_map(Value::as_str)
        .map(key)
        .collect();
    let mut seen = HashSet::new();
    let mut candidates = Vec::new();
    // On Windows the input is the signature-verified set only. A preferred
    // path can change order, never promote an unverified executable.
    for (index, item) in a[3].as_array()?.iter().enumerate() {
        let p = item.as_str()?;
        if p.is_empty() || p.contains('\0') {
            continue;
        }
        if windows {
            let bytes = p.as_bytes();
            if bytes.len() < 4
                || !bytes[0].is_ascii_alphabetic()
                || bytes[1] != b':'
                || !matches!(bytes[2], b'/' | b'\\')
            {
                continue;
            }
        } else if !p.starts_with('/') {
            continue;
        }
        let id = key(p);
        if seen.insert(id.clone()) {
            let source = if desktop.contains(&id) {
                "desktop"
            } else {
                "cli"
            };
            let row = json!([index, source]);
            if preferred.as_ref() == Some(&id) {
                candidates.insert(0, row)
            } else {
                candidates.push(row)
            }
        }
    }
    Some(Value::Array(candidates))
}

fn version(s: &str) -> bool {
    let Some(mut rest) = s.strip_prefix("codex-cli ") else {
        return false;
    };
    for i in 0..3 {
        let tail = rest.trim_start_matches(|c: char| c.is_ascii_digit());
        if tail.len() == rest.len() {
            return false;
        }
        if i < 2 {
            let Some(t) = tail.strip_prefix('.') else {
                return false;
            };
            rest = t;
        } else {
            return tail
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"._+-".contains(&c));
        }
    }
    false
}

pub(crate) fn plan(op: &str, a: &Value) -> Option<Value> {
    match op {
        "candidates" => candidate_order(a),
        "cli-version" => Some(json!(version(a.as_str()?))),
        "thread-url" => Some(json!(a
            .as_str()?
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == 45)
            .then(|| format!("codex://threads/{}", a.as_str().unwrap_or_default())))),
        _ => None,
    }
}

// -1 system discovery error, -2 incompatible, 0 absent, 1 accepted.
#[no_mangle]
pub extern "C" fn discovery(count: usize, problem: bool, registered: bool, existing: bool) -> i32 {
    if count > 0 {
        1
    } else if problem {
        -1
    } else if registered || existing {
        -2
    } else {
        0
    }
}
#[no_mangle]
pub extern "C" fn trust(
    platform: u32,
    signed: bool,
    pinned: bool,
    root_owner: bool,
    mode: u32,
) -> bool {
    if platform == 0 || platform == 1 {
        signed
    } else {
        pinned || (root_owner && mode & 0o022 == 0)
    }
}

#[no_mangle]
pub extern "C" fn capabilities(n: usize) -> bool {
    text(|s| {
        let has = |tok: &[u8]| {
            s[..n]
                .windows(tok.len())
                .any(|w| w.iter().zip(tok).all(|(&x, &y)| x == y as u16))
        };
        has(b"stdio://") && has(b"--forced-login-method")
    })
}

#[no_mangle]
pub extern "C" fn wire(n: usize, reasoning: bool, id: f64, seq: f64, pending: bool) -> u32 {
    if n == 0 {
        return if id > 0. && id <= seq && id.fract() == 0. && pending {
            2
        } else {
            0
        };
    }
    if reasoning {
        return 0;
    }
    text(|s| {
        let name = &s[..n];
        let prefix = |p: &[u8]| n >= p.len() && name.iter().zip(p).all(|(&a, &b)| a == b as u16);
        if prefix(b"rawResponseItem")
            || prefix(b"codex/event")
            || name
                .windows(9)
                .any(|w| w.iter().copied().eq("reasoning".encode_utf16()))
        {
            0
        } else {
            1
        }
    })
}

// Account decisions use equality facts from the host, not email, user,
// account or workspace values. An unknown quota can never authorize a turn.
#[no_mangle]
pub extern "C" fn account_gate(
    exists: bool,
    chatgpt: bool,
    identified: bool,
    confirming: bool,
    same: bool,
) -> u32 {
    if !exists {
        1
    } else if !chatgpt && !confirming {
        2
    } else if !chatgpt || !identified || !same {
        3
    } else {
        0
    }
}
#[no_mangle]
pub extern "C" fn quota(workspace: bool, same: bool, limit: bool, ordinary: i32) -> i32 {
    if !workspace || !same {
        -2
    } else if limit {
        0
    } else {
        ordinary
    }
}
#[no_mangle]
pub extern "C" fn authenticated(
    connected: bool,
    epoch: bool,
    owner: bool,
    for_turn: bool,
    usage: i32,
) -> u32 {
    if !connected {
        1
    } else if !epoch || !owner {
        2
    } else if !for_turn || usage == 1 {
        0
    } else if usage == 0 {
        3
    } else {
        4
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn versions() {
        assert!(version("codex-cli 0.100.0-alpha.4"));
        assert!(!version("codex-cli 1.0"));
        assert!(!version("codex-cli 1.2.3\nmore"));
    }
    #[test]
    fn order() {
        let r = candidate_order(&json!([
            true,
            "C:/other.exe",
            ["C:/app.exe"],
            ["C:/app.exe", "C:/cli.exe", "c:/APP.exe"]
        ]));
        assert_eq!(r, Some(json!([[0, "desktop"], [1, "cli"]])));
        assert!(!trust(0, false, true, true, 0));
        assert_eq!(quota(true, false, false, 1), -2);
        assert_eq!(authenticated(true, true, true, true, -1), 4);
    }
}

//! Security policies. Compile their ECMAScript expressions once in V8 so
//! secrets, environment values and untrusted text never need a JSON round trip.
//! Export replacement order is part of the format. Sending is intentionally
//! case-insensitive and stricter than the historical export patterns.
use crate::bridge::{text, words};
use serde_json::{json, Value};

pub(crate) fn policies() -> Value {
    let tokens = [
        r#"\b(?:sk|pk|rk)-[A-Za-z0-9_-]{8,}"#,
        r#"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}"#,
        r#"\bgithub_pat_[A-Za-z0-9_]{16,}"#,
        r#"\bxox[abprs]-[A-Za-z0-9-]{8,}"#,
        r#"\bAKIA[0-9A-Z]{12,}"#,
        r#"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}"#,
        r#"\bBearer\s+[A-Za-z0-9._~+/=-]{8,}"#,
        r#"((?:api[_-]?key|token|secret|password|passwd|pwd|auth)\s*[:=]\s*)["']?[^\s"',;]{4,}"#,
    ];
    let paths = [
        r#"\b[A-Za-z]:[\\/][^\s"'`|)\]]*"#,
        r#"\\\\[^\s"'`|)\]]+"#,
        r#"(^|[\s"'(=])\/(?:home|Users|root|mnt|workspace|tmp|var|private)\/[^\s"'`|)\]]*"#,
    ];
    let health = [
        (
            "openai-style-key",
            r#"\bsk-(?:proj-|ant-|live-|or-)?[A-Za-z0-9_-]{20,}"#,
        ),
        (
            "github-token",
            r#"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b"#,
        ),
        (
            "github-fine-grained-pat",
            r#"\bgithub_pat_[A-Za-z0-9_]{30,}\b"#,
        ),
        ("xai-api-key", r#"\bxai-[A-Za-z0-9]{20,}\b"#),
        ("google-api-key", r#"\bAIza[0-9A-Za-z_-]{35}\b"#),
        ("aws-access-key-id", r#"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"#),
        ("slack-token", r#"\bxox[baprs]-[A-Za-z0-9-]{16,}\b"#),
        (
            "private-key-block",
            r#"-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED |PGP )?PRIVATE KEY(?: BLOCK)?-----"#,
        ),
    ];
    let telemetry = [
        r#"\bsk-[A-Za-z0-9_-]{20,}\b"#,
        r#"\bghp_[A-Za-z0-9]{25,}\b"#,
        r#"\bgho_[A-Za-z0-9]{25,}\b"#,
        r#"\bAKIA[0-9A-Z]{16}\b"#,
        r#"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"#,
        r#"\bxox[baprs]-[A-Za-z0-9-]{16,}\b"#,
    ];
    let mut edits = Vec::new();
    for (i, pattern) in tokens.iter().enumerate() {
        edits.push((
            *pattern,
            if i >= 6 { "gi" } else { "g" },
            if i == 7 { "$1[REDACTED]" } else { "[REDACTED]" },
        ));
    }
    for (i, pattern) in paths.iter().enumerate() {
        edits.push((*pattern, "g", if i == 2 { "$1[PATH]" } else { "[PATH]" }));
    }
    json!({"credentials":tokens.join("|"),"edits":edits,"health":health,"telemetry":telemetry.join("|")})
}

fn includes(hay: &[u16], needle: &[u16]) -> bool {
    !needle.is_empty() && hay.windows(needle.len()).any(|w| w == needle)
}

#[no_mangle]
pub extern "C" fn guard_path(len: usize, count: usize, kind: u32) -> u32 {
    text(|input| {
        let path = &input[..len];
        if kind == 0 {
            return 0;
        }
        words(|ends| {
            let mut start = len;
            for &end in &ends[..count] {
                let rule = &input[start..end as usize];
                start = end as usize;
                if rule.is_empty() {
                    continue;
                }
                let hit = if kind == 1 {
                    path.starts_with(rule)
                        && (path.len() == rule.len() || path.get(rule.len()) == Some(&47))
                } else {
                    includes(path, rule)
                };
                if hit {
                    return 1;
                }
            }
            0
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_configured_directories_are_locked() {
        let name: Vec<_> = "Archive/Private/Note.md".encode_utf16().collect();
        let rule: Vec<_> = "Archive/Private".encode_utf16().collect();
        crate::bridge::units(name.len() + rule.len());
        crate::bridge::integers(1);
        text(|data| data[..name.len()+rule.len()].copy_from_slice(&[name.as_slice(),rule.as_slice()].concat()));
        words(|ends| ends[0] = (name.len() + rule.len()) as u32);
        assert_eq!(guard_path(name.len(), 0, 2), 0);
        assert_eq!(guard_path(name.len(), 1, 2), 1);
    }
}

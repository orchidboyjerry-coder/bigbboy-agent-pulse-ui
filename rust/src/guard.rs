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

fn uuid(name: &[u16]) -> bool {
    name.len() == 36
        && name.iter().enumerate().all(|(i, &u)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                u == 45
            } else {
                matches!(u,48..=57|65..=70|97..=102)
            }
        })
}

fn includes(hay: &[u16], needle: &[u16]) -> bool {
    !needle.is_empty() && hay.windows(needle.len()).any(|w| w == needle)
}

fn protections(name: &[u16]) -> u32 {
    let mut inside = false;
    let mut flags = 0;
    let mut file = &[][..];
    for segment in name.split(|&u| u == 47 || u == 92) {
        if inside && uuid(segment) {
            flags |= 1
        }
        inside |= segment.ends_with(&[0x9879, 0x76ee]);
        file = segment;
    }
    if includes(file, &[109, 99, 48, 52])
        && (includes(file, &[0x9501, 0x5b9a]) || includes(file, &[108, 111, 99, 107, 101, 100]))
    {
        flags |= 2;
    }
    flags
}

#[no_mangle]
pub extern "C" fn guard_path(len: usize, count: usize, kind: u32) -> u32 {
    text(|input| {
        let path = &input[..len];
        if kind == 0 {
            return protections(path);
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
    fn flags(s: &str) -> u32 {
        protections(&s.to_lowercase().encode_utf16().collect::<Vec<_>>())
    }
    #[test]
    fn nested_rules() {
        assert_eq!(
            flags("🖋️/我的项目/目录/0123ABCD-1234-1234-1234-123456789abc/MC04锁定.md"),
            3
        );
        assert_eq!(
            flags("项目外/0123ABCD-1234-1234-1234-123456789abc/工作.md"),
            0
        );
        assert_eq!(flags("MC04Project/My-locked.md"), 0);
        assert_eq!(flags("项目/MC04_LOCKED.md"), 2);
    }
}

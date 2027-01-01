//! Validate the user-selected report destination.
use serde_json::{json, Value};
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

pub fn destination_request(input: &Value) -> Option<Value> {
    Some(json!(destination(input[0].as_str()?, input[1].as_str()?)))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn daily_report_stays_inside_the_vault() {
        assert!(destination("", "LPT2.txt").is_none());
        assert!(destination("../outside", "report").is_none());
        assert_eq!(destination("Notes", "周报.MD").unwrap(), "Notes/周报.md");
    }
}

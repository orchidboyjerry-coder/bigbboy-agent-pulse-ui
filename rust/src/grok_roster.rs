//! Only parse identity, membership flags, and names. All other values, including
//! the roster's nested previews, remain borrowed, unparsed JSON slices.
use crate::bridge::{bytes_mut, write_result};
use serde_json::{json, value::RawValue};
use std::collections::{BTreeMap, HashSet};

type Fields<'a> = BTreeMap<&'a str, &'a RawValue>;

fn field<'a>(fields: &Fields<'a>, key: &str) -> Option<&'a str> {
    Some(fields.get(key)?.get())
}

fn names(mount: &[u8], roster: &[u8]) -> Option<Vec<String>> {
    let current: Fields = serde_json::from_slice(mount).ok()?;
    let active: String = serde_json::from_str(field(&current, "agentId")?).ok()?;
    if active.is_empty() {
        return None;
    }
    let doc: Fields = serde_json::from_slice(roster).ok()?;
    if field(&doc, "schemaVersion")? != "4" {
        return None;
    }
    let value: Fields = serde_json::from_str(field(&doc, "value")?).ok()?;
    let rows: Vec<&RawValue> = serde_json::from_str(field(&value, "rows")?).ok()?;
    let mut linked = false;
    let mut seen = HashSet::new();
    let mut result = Vec::new();
    for raw in rows {
        let row: Fields = serde_json::from_str(raw.get()).ok()?;
        let id: String = serde_json::from_str(field(&row, "id")?).ok()?;
        let selected = active == id;
        linked |= selected;
        if id.is_empty()
            || field(&row, "isGroup") != Some("false")
            || ["isRemovedFromSidebar", "isHiddenFromSidebar", "isDeleted", "isArchived"]
                .iter().any(|key| field(&row, key) == Some("true"))
            || !seen.insert(id)
        {
            continue;
        }
        let name: String = serde_json::from_str(field(&row, "name")?).ok()?;
        let name = name.trim();
        if name.is_empty() || name.chars().any(char::is_control) {
            continue;
        }
        if selected {
            result.insert(0, name.to_owned());
        } else {
            result.push(name.to_owned());
        }
    }
    linked.then_some(result)
}

#[no_mangle]
pub extern "C" fn grok_roster(mount_len: usize, total: usize) -> usize {
    let bots = bytes_mut(|bytes| {
        let data = bytes.get_mut(..total)?;
        let selected = data.get(..mount_len).and_then(|mount| names(mount, &data[mount_len..]));
        data.fill(0);
        selected
    });
    write_result(&json!(bots))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_active_individuals_from_the_selected_roster_are_returned() {
        let mount = br#"{"agentId":"current"}"#;
        let data = json!({"schemaVersion":4,"value":{"rows":[
            {"id":"group","name":"Room","isGroup":true},
            {"id":"former","name":"Retired","isGroup":false,"isRemovedFromSidebar":true},
            {"id":"other","name":"Assistant","isGroup":false,"lastEntry":{"body":"not a name"}},
            {"id":"current","name":"Lead","isGroup":false},
            {"id":"hidden","name":"Hidden","isGroup":false,"isHiddenFromSidebar":true}
        ]}}).to_string();
        assert_eq!(names(mount, data.as_bytes()).unwrap(), ["Lead", "Assistant"]);
        assert!(names(br#"{"agentId":"absent"}"#, data.as_bytes()).is_none());
    }
}

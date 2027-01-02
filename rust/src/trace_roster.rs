//! Parse only a verified roster and its corresponding automation metadata.
//! In particular, never deserialize embedded previews, prompts or delivery targets.
use crate::bridge::{bytes_mut, write_result};
use serde_json::{json, value::RawValue, Value};
use std::collections::{BTreeMap, BTreeSet};
type Fields<'a> = BTreeMap<&'a str, &'a RawValue>;
fn raw<'a>(o: &Fields<'a>, key: &str) -> &'a str {
    o.get(key).map(|t| t.get()).unwrap_or("null")
}
fn field(o: &Fields, key: &str) -> String {
    serde_json::from_str(raw(o, key)).unwrap_or_default()
}
fn list<'a>(o: &Fields<'a>, key: &str) -> Vec<Fields<'a>> {
    serde_json::from_str(raw(o, key)).unwrap_or_default()
}
fn when(o: &Fields, key: &str) -> Option<i64> {
    let n = raw(o, key).parse::<i64>().ok()?;
    if n > 1000000000000 {
        Some(n)
    } else if n > 1000000000 {
        Some(n * 1000)
    } else {
        None
    }
}
fn project(mount: &[u8], roster: &[u8], automations: &[u8]) -> Option<Value> {
    let mounted: Fields = serde_json::from_slice(mount).ok()?;
    let selected = field(&mounted, "agentId");
    if selected.is_empty() {
        return None;
    }
    let doc: Fields = serde_json::from_slice(roster).ok()?;
    let value: Fields = serde_json::from_str(raw(&doc, "value")).ok()?;
    if raw(&doc, "schemaVersion") != "4" {
        return None;
    }
    let entries = list(&value, "rows");
    let mut allowed = BTreeMap::new();
    for row in &entries {
        let id = field(row, "id");
        let n = field(row, "name");
        if id.is_empty()
            || n.trim().is_empty()
            || n.len() > 160
            || n.chars().any(char::is_control)
            || crate::trace::secret(&n)
            || [
                "isRemovedFromSidebar",
                "isDeleted",
                "isArchived",
                "isHiddenFromSidebar",
            ]
            .iter()
            .any(|k| raw(row, k) == "true")
        {
            continue;
        }
        allowed.insert(id, n);
    }
    if !allowed.contains_key(&selected) {
        return None;
    }
    let mut groups = Vec::new();
    let mut roles = Vec::new();
    for row in &entries {
        let id = field(row, "id");
        let Some(name) = allowed.get(&id) else {
            continue;
        };
        let unread = raw(row, "unreadCount").parse::<u32>().ok();
        let mut r = json!({"name":name,"unread":unread,"active":when(row,"lastActivityAt")});
        if raw(row, "isGroup") == "true" {
            let ids: Vec<String> = serde_json::from_str(raw(row, "memberIds")).unwrap_or_default();
            let members: Vec<_> = ids.iter().filter_map(|k| allowed.get(k)).collect();
            r["members"] = json!(members);
            r["membersCount"] = json!(ids.len());
            groups.push(r)
        } else if raw(row, "isGroup") == "false" {
            r["source"]=json!(crate::trace::fingerprint(&id));
            if id == selected {
                roles.insert(0, r)
            } else {
                roles.push(r)
            }
        }
    }
    let mut runs = Vec::new();
    let mut seen = BTreeSet::new();
    let mut installed = 0;
    if let Ok(auto) = serde_json::from_slice::<Fields>(automations) {
        if let Ok(body) = serde_json::from_str::<Fields>(raw(&auto, "value")) {
            for user in list(&body, "agents") {
                let Some(role) = allowed.get(&field(&user, "agentId")) else {
                    continue;
                };
                for item in list(&user, "automations") {
                    installed += 1;
                    let id = field(&item, "id");
                    let observations = list(&item, "runs");
                    for run in std::iter::once(&item).chain(observations.iter()) {
                        let ended = when(run, "completedAt").or_else(|| when(run, "finishedAt"));
                        let Some(at) = ended.or_else(|| when(run, "lastRunAt")) else {
                            continue;
                        };
                        let status = match field(run, "status").to_ascii_lowercase().as_str() {
                            "failed" | "error" => "failed",
                            "completed" | "succeeded" | "ok" => "success",
                            _ => "unknown",
                        };
                        let key = crate::trace::fingerprint((&id, at));
                        if seen.insert(key.clone()) && runs.len() < 256 {
                            runs.push(json!({"at":at,"key":key,"state":status,"role":role}))
                        }
                    }
                }
            }
        }
    }
    Some(
        json!({"roles":roles,"groups":groups,"automationCount":if automations.is_empty(){None}else{Some(installed)},"runs":runs}),
    )
}
#[no_mangle]
pub extern "C" fn grok_profile(mount: usize, end: usize, total: usize) -> usize {
    let r = bytes_mut(|bytes| {
        let b = bytes.get_mut(..total)?;
        let value = if mount <= end && end <= total {
            project(&b[..mount], &b[mount..end], &b[end..])
        } else {
            None
        };
        b.fill(0);
        value
    });
    write_result(&json!(r))
}

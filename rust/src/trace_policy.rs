//! Key material never crosses the Wasm boundary. Policy consumes public
//! principal ids, client labels and the result of native credential checks.
use crate::trace::*;
use serde_json::json;
use std::collections::BTreeSet;
const HANDS: [&str; 4] = ["codex", "claude-code", "cursor", "gemini-cli"];
const BRAINS: [&str; 3] = ["grok", "chatgpt", "claude"];
fn allowed_name(s: &str) -> bool {
    !s.trim().is_empty()
        && s.chars().count() <= 52
        && s.chars()
            .all(|c| c.is_alphanumeric() || " ._()-".contains(c))
        && !secret(s)
        && s.bytes().take_while(|c| c.is_ascii_hexdigit()).count() < 30
}
fn client_valid(c: &V) -> bool {
    let id = s(c, "id");
    id.strip_prefix("client-")
        .is_some_and(|k| k.len() == 36 && k.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-'))
        && allowed_name(s(c, "name"))
        && (HANDS.contains(&s(c, "host")) || BRAINS.contains(&s(c, "host")))
        && matches!(s(c, "kind"), "mcp" | "local")
}
fn grant(a: &V) -> V {
    let action = s(a, "action");
    let id = s(a, "id");
    let on = a["on"] == true;
    let mut hands = a["hands"] == true;
    let mut revoked = rows(&a["revoked"])
        .iter()
        .filter_map(V::as_str)
        .filter(|k| HANDS.contains(k))
        .collect::<BTreeSet<_>>();
    let mut clients = rows(&a["clients"])
        .iter()
        .filter(|c| client_valid(c))
        .cloned()
        .collect::<Vec<_>>();
    let mut active = rows(&a["enabled"])
        .iter()
        .filter_map(V::as_str)
        .filter(|v| {
            (hands && HANDS.contains(v) && !revoked.contains(v))
                || BRAINS.contains(v)
                || clients.iter().any(|c| c["id"] == *v)
        })
        .collect::<BTreeSet<_>>();
    let mut detach = vec![];
    let mut reset = vec![];
    match action {
        "read" => {}
        "issue" => {
            let mut c = a["entry"].clone();
            let name = s(&c, "name").trim().to_string();
            c["name"] = json!(name);
            if !client_valid(&c)
                || c["id"] != id
                || clients.iter().any(|p| {
                    p["id"] == id
                        || active.contains(s(p, "id"))
                            && s(p, "name").to_lowercase() == name.to_lowercase()
                })
            {
                return V::Null;
            }
            clients.push(c);
            active.insert(id);
        }
        "revoke" => {
            if active.remove(id) {
                if HANDS.contains(&id) {
                    revoked.insert(id);
                    detach.push(id)
                }
                reset.push(id)
            }
        }
        "hand" => {
            if !hands || !HANDS.contains(&id) {
                return V::Null;
            }
            if on {
                active.insert(id);
                revoked.remove(id);
            } else {
                active.remove(id);
                revoked.insert(id);
                detach.push(id)
            }
            reset.push(id);
        }
        "hands" => {
            hands = on;
            for host in HANDS {
                if on && !revoked.contains(host) {
                    active.insert(host);
                } else {
                    active.remove(host);
                    if !on {
                        detach.push(host);
                        reset.push(host)
                    }
                }
            }
        }
        "brain" => {
            if !BRAINS.contains(&id) {
                return V::Null;
            }
            if on {
                active.insert(id);
            } else {
                active.remove(id);
            }
            reset.push(id);
        }
        _ => return V::Null,
    }
    json!({"hands":hands,"enabled":active,"clients":clients,"revoked":revoked,"detach":detach,"reset":reset,
        "reconcile":matches!(action,"hands"|"hand")&&on})
}
fn route(a: &V) -> V {
    let route = s(a, "route");
    let media = s(a, "media");
    let check = route == "/check-in" && (a["audit"] == true || a["check"] == true);
    let telemetry =
        a["audit"] == true && matches!(route, "/v1/logs" | "/v1/metrics" | "/v1/traces");
    let reserved = telemetry || a["audit"] == true && matches!(route, "/audit/rest" | "/audit/mcp");
    let target = if check || reserved || route == "/event" {
        "/event"
    } else {
        ""
    };
    let kind = if telemetry && media == "application/x-protobuf" {
        "application/json"
    } else {
        media
    };
    let base = crate::events::plan("route", &json!([a["method"], target, a["origin"], kind]))
        .unwrap_or_default();
    let status = if base[0] == 200 && check && media != "application/json" {
        415
    } else {
        base[0].as_i64().unwrap_or(400)
    };
    let audit = a["method"] == "POST"
        && matches!(route, "/event" | "/check-in" | "/audit/mcp" | "/audit/rest");
    json!({"checkIn":check,"reserved":reserved,"telemetry":telemetry,"auditFailure":audit,"code":status,"jsonl":base[2],
        "limit":if telemetry{2*1024*1024}else{base[1].as_i64().unwrap_or(0)}})
}
fn link(a: &V) -> V {
    let host = s(a, "id");
    if !HANDS.contains(&host) || a["allowed"] != true || a["status"] == "searching" {
        return json!("skip");
    }
    if a["detected"] != true || a["enabled"] != true {
        return json!(if a["hooked"] == true {
            "detach"
        } else {
            "skip"
        });
    }
    json!(if a["hooked"] == true || a["configured"] == true {
        "skip"
    } else {
        "install"
    })
}
fn binding(a: &V) -> V {
    let id = s(a, "id");
    if a["allowed"] != true {
        return json!({"actor":"unknown"});
    }
    if let Some(client) = rows(&a["clients"]).iter().find(|c| c["id"] == id) {
        return json!({"actor":client["host"],"principal":id,"caller":client["name"],"kind":client["kind"]});
    }
    json!({"actor":id,"principal":id,"caller":id})
}
fn protocol(route: &str) -> &'static str {
    match route {
        "/audit/rest" => "rest",
        "/audit/mcp" => "mcp",
        _ => "report",
    }
}
fn vault_path(raw: &str) -> Option<String> {
    let Some(text) = raw.strip_prefix("/vault/") else {
        return Some(raw.to_string());
    };
    let mut bytes = text.bytes();
    let mut result = Vec::new();
    while let Some(c) = bytes.next() {
        if c != b'%' {
            result.push(c);
            continue;
        }
        let a = (bytes.next()? as char).to_digit(16)?;
        let b = (bytes.next()? as char).to_digit(16)?;
        result.push((16 * a + b) as u8);
    }
    String::from_utf8(result).ok()
}
fn intake(a: &V) -> V {
    let route = s(a, "route");
    let id = s(a, "id");
    let data = &a["data"];
    let owner = binding(a);
    if a["allowed"] != true || HANDS.contains(&id) && a["hands"] != true {
        return json!({"mode":"deny"});
    }
    if route.starts_with("/v1/") {
        let mode = if !matches!(id, "claude-code" | "gemini-cli")
            || a["hooked"] != true
            || a["hookOnly"] == true
        {
            "deny"
        } else if route == "/v1/logs" {
            "otel"
        } else {
            "discard"
        };
        return json!({"mode":mode,"binding":owner});
    }
    if route == "/event"
        && HANDS.contains(&id)
        && a["hooked"] == true
        && data.is_array()
        && rows(data).iter().all(|r| r["via"] == "hook")
    {
        return json!({"mode":if rows(data).len()>256{"invalid"}else{"hook"},"binding":owner});
    }
    let mut items = if data.is_array() {
        rows(data).to_vec()
    } else {
        vec![data.clone()]
    };
    if !(1..=128).contains(&items.len()) {
        return json!({"mode":"invalid"});
    }
    let via = protocol(route);
    for r in &mut items {
        if !r.is_object() || r["is_test"] == true || r["is_local_edit"] == true {
            return json!({"mode":"invalid"});
        }
        for k in [
            "client",
            "issuer",
            "principal",
            "caller",
            "actor_id",
            "delegator",
            "credential",
            "host",
            "brain",
            "bot_id",
            "who",
            "parent_host",
        ] {
            r.as_object_mut().unwrap().remove(k);
        }
        r["actor"] = owner["actor"].clone();
        if owner["kind"] == "mcp" {
            r["channel"] = owner["caller"].clone();
            r["protocol"] = json!("mcp");
            r["server"] = owner["caller"].clone()
        }
        if owner["kind"] == "local" {
            r["agent"] = owner["caller"].clone();
            r["client_id"] = owner["caller"].clone()
        }
        if via != "report" {
            r["protocol"] = json!(via)
        }
        if via == "rest" && r["path"].is_string() {
            let Some(path) = vault_path(s(r, "path")) else {
                return json!({"mode":"invalid"});
            };
            r["path"] = json!(path)
        }
    }
    json!({"mode":if route=="/check-in"{"checkin"}else{"declarations"},"binding":owner,"via":via,"items":items})
}
pub(crate) fn plan(op: &str, a: &V) -> Option<V> {
    Some(match op {
        "trace-grant" => grant(a),
        "trace-route" => route(a),
        "trace-authorize" => intake(a),
        "trace-link" => link(a),
        "trace-denied" => {
            json!({"binding":binding(a),"event":{"op":"access","status":if matches!(num(a,"code"),401|403){"refused"}else{"failed"},
            "reason":format!("http-{}",num(a,"code")),"protocol":protocol(s(a,"route"))}})
        }
        _ => return None,
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn per_host_revocation_survives_bulk_toggle() {
        let state = grant(&json!({"action":"hands","on":true,"revoked":["cursor"]}));
        assert!(rows(&state["enabled"]).iter().all(|v| v != "cursor"));
        assert_eq!(rows(&state["enabled"]).len(), 3);
        assert!(grant(&json!({"action":"hand","id":"codex","on":true,"hands":false})).is_null());
    }
}

//! Settings migration and presentation policy. The host keeps credentials,
//! full configuration, native validators/controls and translation resources.
use serde_json::{json, Value};
const LANG: &[&str] = &["zh", "en", "ja", "ko", "de", "fr", "es", "pt"];
const PHYSICS: &[&str] = &[
    "lineSizeMultiplier",
    "nodeSizeMultiplier",
    "centerStrength",
    "repelStrength",
    "linkStrength",
    "linkDistance",
];

fn lang(pref: &str, locale: &str, legacy: bool) -> &'static str {
    if let Some(&known) = LANG.iter().find(|&&l| l == pref) {
        return known;
    }
    if !legacy || pref == "auto" {
        let raw = locale.to_ascii_lowercase();
        if let Some(&l) = LANG.iter().find(|&&s| raw.starts_with(s)) {
            return l;
        }
    }
    if legacy {
        "zh"
    } else {
        "en"
    }
}
pub(crate) fn plan(op: &str, a: &Value) -> Option<Value> {
    match op {
        "locale" => Some(json!(lang(
            a[0].as_str().unwrap_or(""),
            a[1].as_str().unwrap_or(""),
            a[2].as_bool()?
        ))),
        // Compare only the projected loopback receipt. Never pass a token,
        // vault path or the full diagnostics response across the bridge.
        "host-match" => {
            let r = &a["receipt"];
            let id = a["instanceId"].as_str()?;
            let port = a["port"].as_u64()?;
            let probe = &a["probeId"];
            Some(json!(
                a["status"] == 200
                    && r["ok"] == true
                    && r["plugin"] == "bigbboy-agent-pulse-ui"
                    && r["version"] == a["version"]
                    && !id.is_empty()
                    && r["instanceId"] == id
                    && (1..=65535).contains(&port)
                    && r["port"] == port
                    && r["authEnabled"] == a["authEnabled"]
                    && r["probeId"] == *probe
                    && (probe.is_null() || r["selfCheck"] == true)
            ))
        }
        "graph-keys" => Some(json!(PHYSICS)),
        "migrate" => {
            let mut keep = Vec::new();
            if let Some(list) = a[0].as_array() {
                for (i, id) in list.iter().enumerate() {
                    if !id.is_null() && id.as_str() != Some("local-edit") {
                        keep.push(i)
                    }
                }
            }
            Some(
                json!({"keep":keep,"save":a[0].as_array().is_some_and(|v|v.len()!=keep.len()),
                "paths":!a[1].as_bool()?,"heat":!a[2].as_bool()?}),
            )
        }
        "health-agents" => {
            let preset = a[0].as_str()?;
            let mut enabled = serde_json::Map::new();
            for id in a[1].as_array()?.iter().filter_map(Value::as_str) {
                enabled.insert(
                    id.into(),
                    json!(
                        preset == "full" || id == "codex" || preset == "standard" && id == "claude"
                    ),
                );
            }
            Some(
                json!({"localAgentEnabled":enabled,"synergyPostEditInspect":true,
                "synergyConflictAlert":preset!="minimal","synergyDispatch":preset!="minimal"}),
            )
        }
        _ => None,
    }
}

#[no_mangle]
pub extern "C" fn setting_value(kind: u32, n: f64, min: f64, max: f64) -> bool {
    let bounds = match kind {
        1 => (10., 95.),
        2 => (500., 50000.),
        3 => (7., 365.),
        4 => (15., 3600.),
        5 => (1., 3650.),
        6 => (1., 600.),
        7 => (1., 1440.),
        8 => (2., 50.),
        9 => (1., 100.),
        10 => (1024., 65535.),
        _ => (min, max),
    };
    n.is_finite() && n >= bounds.0 && n <= bounds.1
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fallbacks() {
        for &l in LANG {
            assert_eq!(lang(l, "de", false), l);
        }
        assert_eq!(lang("auto", "pt-BR", true), "pt");
        assert_eq!(lang("", "ko", true), "zh");
        assert_eq!(lang("", "ko", false), "ko");
        assert_eq!(lang("auto", "invalid", false), "en");
    }
}

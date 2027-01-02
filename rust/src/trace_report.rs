//! Daily view and opt-in export share one projection and the same redaction.
use crate::trace::*;
use serde_json::json;
use std::collections::{BTreeMap, HashSet};
use std::fmt::Write;

pub(crate) fn packet(summary: &V, list: &[&V], day: i64) -> V {
    let mut recent=list.iter().filter(|r|num(r,"at")>=day&&r["path"].is_string()&&!r["joined"].is_string()).rev().take(240).map(|r|{
        json!({"at":r["at"],"path":r["path"],"op":r["op"],"actor":r["actor"],"state":r["state"],"evidence":r["evidence"],"applied":r["applied"]})
    }).collect::<Vec<_>>();
    recent.reverse();
    let mut alerts = rows(&summary["alerts"])
        .iter()
        .rev()
        .filter(|v| num(v, "at") >= day)
        .collect::<Vec<_>>();
    alerts.reverse();
    json!({"activity":summary["daily"],"reported":summary["report"]["reported"],"top":summary["report"]["top"],"timeline":recent,"alerts":alerts})
}
fn safe(input: &str) -> String {
    input
        .chars()
        .take(140)
        .map(|ch| {
            if "<>[]`*_#|\r\n".contains(ch) {
                ' '
            } else {
                ch
            }
        })
        .collect()
}
fn word<'a>(a: &'a V, id: &'a str) -> &'a str {
    a["labels"][id].as_str().unwrap_or(id)
}
fn name(a: &V, id: &str) -> String {
    safe(a["names"][id].as_str().unwrap_or(id))
}
pub(crate) fn make(a: &V) -> V {
    let t = |k: &str| word(a, k).to_owned();
    let d = &a["packet"];
    let hidden = rows(&a["protected"])
        .iter()
        .filter_map(V::as_str)
        .collect::<HashSet<_>>();
    let mut md = format!(
        "# BigBBoy · {} · {}\n\n{}\n\n{}\n\n",
        t("daily"),
        s(a, "date"),
        t("dayScope"),
        t("unverified")
    );
    for (key, field, is_claim) in [
        ("activity", "activity", false),
        ("declaredCounts", "reported", true),
    ] {
        let Some(data) = d[field].as_object() else {
            continue;
        };
        if data.is_empty() && is_claim {
            continue;
        }
        let headings = [
            "actor",
            "read",
            "search",
            "write",
            "repeated",
            "misses",
            "unknownResults",
        ]
        .map(t)
        .join(" | ");
        let _ = writeln!(
            md,
            "## {}\n\n| {headings} |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
            t(key)
        );
        for (id, counts) in data {
            let values = [
                "reads",
                "searches",
                "writes",
                "repeated",
                "misses",
                "unknownResults",
            ]
            .map(|key| num(counts, key).to_string());
            let _ = writeln!(md, "| {} | {} |", name(a, id), values.join(" | "));
        }
        if data.is_empty() {
            let _ = writeln!(md, "| {} | — | — | — | — | — | — |", t("noData"));
        }
        for (i, entry) in rows(&d["top"])
            .iter()
            .filter(|v| v["declared"] == is_claim && !hidden.contains(s(v, "path")))
            .take(20)
            .enumerate()
        {
            if i == 0 {
                let _ = writeln!(md, "\n### {}\n", t("topNotes"));
            }
            let _ = writeln!(
                md,
                "- {} · {} × {}",
                safe(s(entry, "path")),
                name(a, s(entry, "actor")),
                num(entry, "n")
            );
        }
        md.push('\n');
    }
    let _ = writeln!(md, "## {}\n", t("alerts"));
    if rows(&d["alerts"]).is_empty() {
        let _ = writeln!(md, "{}", t("noData"));
    }
    let mut groups = BTreeMap::<&str, Vec<(i64, String)>>::new();
    for (i, alert) in rows(&d["alerts"]).iter().enumerate() {
        let path = s(alert, "path");
        let path = if path.trim().is_empty() {
            String::new()
        } else if hidden.contains(path) {
            t("missing")
        } else {
            safe(path)
        };
        let line = [
            s(&a["alerts"][i], "time").to_owned(),
            safe(s(&a["alerts"][i], "description")),
            path,
        ];
        let fields = line
            .iter()
            .map(|v| v.trim().trim_end_matches('·').trim_end())
            .filter(|v| !v.is_empty())
            .collect::<Vec<_>>();
        groups
            .entry(s(alert, "kind"))
            .or_default()
            .push((num(alert, "at"), fields.join(" · ")));
    }
    let mut by_time = groups.into_iter().collect::<Vec<_>>();
    by_time.sort_by_key(|(_, events)| std::cmp::Reverse(events.last().map(|e| e.0)));
    let escape = |v: &str| {
        v.replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
    };
    for (kind, events) in by_time {
        let _ = writeln!(
            md,
            "<details><summary>{} × {}</summary><ul>",
            escape(&t(kind)),
            events.len()
        );
        for (_, entry) in events.iter().rev() {
            let _ = writeln!(md, "<li>{}</li>", escape(entry));
        }
        let _ = writeln!(md, "</ul></details>\n");
    }
    let _ = writeln!(md, "\n## {}\n", t("timeline"));
    for (i, e) in rows(&d["timeline"]).iter().enumerate() {
        let path = s(e, "path");
        if hidden.contains(path) {
            continue;
        }
        let _ = writeln!(
            md,
            "- {} · {} · {} · {} · {}",
            s(&a["events"][i], "time"),
            name(a, s(e, "actor")),
            s(&a["events"][i], "description"),
            safe(path),
            t(s(e, "evidence"))
        );
    }
    json!(md.trim_end())
}

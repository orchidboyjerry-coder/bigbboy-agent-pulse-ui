//! Desktop tools use different names for the same lifecycle. Only invocation
//! identifiers and structured completion facts survive projection.
use crate::trace::*;
use crate::trace_files::{attach, relative};
use serde_json::json;
fn yes(v: &V, keys: &[&str]) -> bool {
    keys.iter().any(|k| v[*k] == true)
}
fn first_val<'a>(x: &'a V, keys: &[&str]) -> &'a V {
    keys.iter()
        .map(|k| &x[*k])
        .find(|v| !v.is_null())
        .unwrap_or(&V::Null)
}
fn lower(t: &str) -> String {
    t.to_ascii_lowercase().replace(['-', '_', '/', '.'], "")
}
fn scoped(c: &V, x: &V) -> V {
    let mut c = c.clone();
    for (k, keys) in [
        (
            "call",
            &[
                "call_id",
                "tool_call_id",
                "callId",
                "tool_use_id",
                "item_id",
                "id",
            ][..],
        ),
        ("turn", &["turn_id", "turnId", "generation_id", "prompt_id"]),
        (
            "parent",
            &[
                "parent_thread_id",
                "parent_session_id",
                "parent_agent_id",
                "parent_tool_use_id",
                "parentId",
            ],
        ),
        (
            "child",
            &[
                "agent_thread_id",
                "child_thread_id",
                "subagent_id",
                "agent_id",
            ],
        ),
        (
            "agent",
            &[
                "agent_nickname",
                "agent_name",
                "agent_type",
                "agent_role",
                "agent_id",
            ],
        ),
        (
            "parentSession",
            &[
                "parent_thread_id",
                "parent_session_id",
                "parentSessionId",
                "parentThreadId",
            ],
        ),
        ("parentTurn", &["parent_turn_id", "parentTurnId"]),
        ("model", &["model", "model_id", "modelId"]),
        (
            "trigger",
            &[
                "trigger_source",
                "turn_source",
                "trigger",
                "invocation_source",
            ],
        ),
    ] {
        safeput(&mut c, k, first(x, keys))
    }
    if let Some(w) = x["cwd"].as_str() {
        c["cwd"] = json!(w)
    }
    c
}
fn enrich(r: &mut V, x: &V) {
    for (k, fields) in [
        ("model", &["model", "model_name", "modelId", "model_id"][..]),
        ("tier", &["serviceTier", "service_tier"]),
        (
            "policy",
            &[
                "approval_policy",
                "approvalPolicy",
                "permission_mode",
                "permissionMode",
            ],
        ),
        (
            "reviewer",
            &[
                "approvals_reviewer",
                "approval_reviewer",
                "reviewer",
                "approver",
            ],
        ),
        ("effort", &["reasoning_effort", "effort", "reasoningEffort"]),
        (
            "plugin",
            &[
                "pluginId",
                "plugin_id",
                "plugin_name",
                "plugin",
                "server",
                "server_name",
            ],
        ),
        ("goal", &["goal_status", "goalState"]),
        ("protocol", &["protocol", "channel"]),
        ("trigger", &["trigger_source", "trigger", "turn_source"]),
        ("handoff", &["handoff_id", "handoffId"]),
        ("delegator", &["delegator", "delegated_by"]),
        ("origin", &["originator", "client_name"]),
        ("currency", &["currency"]),
        ("skill", &["skill_name", "skillName"]),
    ] {
        safeput(r, k, first(x, fields))
    }
    for (k, fields) in [
        ("duration", &["duration_ms", "durationMs", "elapsed_ms"][..]),
        ("cost", &["cost_usd", "costUSD", "total_cost_usd"]),
        ("tokens", &["total_tokens", "totalTokens"]),
        (
            "window",
            &["model_context_window", "context_window", "contextWindow"],
        ),
        (
            "context",
            &[
                "effective_context_tokens",
                "context_tokens",
                "contextTokens",
            ],
        ),
        ("added", &["added_lines", "lines_added", "linesAdded"]),
        (
            "removed",
            &["removed_lines", "lines_removed", "linesRemoved"],
        ),
        (
            "count",
            &[
                "matches_count",
                "result_count",
                "numResults",
                "numMatches",
                "total_matches",
            ],
        ),
        ("elapsed", &["turn_elapsed_ms", "turn_duration_ms"]),
    ] {
        put_num(r, k, first_val(x, fields))
    }
    if r.get("cost").is_some() {
        r["currency"] = json!("USD")
    }
    if x["duration"].is_number() {
        put_num(r, "duration", &x["duration"])
    }
    if let Some(secs) = x["duration"]["secs"].as_u64() {
        r["duration"] = json!(secs
            .saturating_mul(1000)
            .saturating_add(x["duration"]["nanos"].as_u64().unwrap_or(0) / 1000000));
    }
    if let Some(v) = first_val(x, &["readOnlyHint", "read_only_hint"]).as_bool() {
        r["readOnlyHint"] = json!(v)
    }
    if yes(
        x,
        &[
            "background",
            "run_in_background",
            "is_background",
            "isBackground",
        ],
    ) {
        r["background"] = json!(true)
    }
}
fn operation(tool: &str) -> &'static str {
    let t = tool.rsplit("__").next().unwrap_or(tool);
    match lower(t).as_str() {
        "read" | "readfile" | "readnotebook" | "readtextfile" | "getfilecontents" | "getnote"
        | "readnote" | "readmanyfiles" | "getvaultfile" | "openfile" | "cat" => "read",
        "viewimage" | "openimage" | "imageview" | "readimagefile" => "image",
        "search" | "grep" | "glob" | "findfiles" | "filesearch" | "searchnotes"
        | "searchfilecontent" | "searchfiles" | "ripgrep" | "searchvault" | "codebasesearch"
        | "grepsearch" => "search",
        "write" | "writefile" | "writetofile" | "writenote" | "applypatch" | "savefile"
        | "putfile" => "write",
        "edit" | "editfile" | "editnote" | "updatenote" | "multiedit" | "strreplace"
        | "replace" | "replaceinfile" | "appendnote" | "patchnote" | "notebookedit"
        | "replacetext" | "afterfileedit" => "modify",
        "newfile" | "createnote" | "createfile" | "add" => "create",
        "deletefile" | "removefile" | "deletenote" | "delete" => "delete",
        "renamefile" | "renamenote" | "movefile" | "movenote" | "move" | "rename" => "move",
        "copyfile" | "copynote" | "copy" => "copy",
        "websearch" | "webfetch" | "googlewebsearch" | "searchweb" => "web",
        "shell"
        | "runshellcommand"
        | "bash"
        | "runterminalcmd"
        | "execcommand"
        | "powershell"
        | "shellcommand"
        | "commandexecution"
        | "aftershellexecution"
        | "beforeshellexecution"
        | "executecommand" => "command",
        "askuserquestion" | "requestuserinput" | "requestuserinputasync" | "askuser" => "input",
        "skill" | "useskill" | "invokeskill" | "activateskill" => "skill",
        "spawnagent" | "subagent" | "task" | "agent" | "subagentactivity" | "subagentstart"
        | "subagentstop" => "child",
        "sendmessage" | "followuptask" | "handoff" | "delegate" => "handoff",
        "updategoal" | "getgoal" | "creategoal" => "goal",
        "loadplugin" | "pluginloaded" => "plugin",
        _ if tool.starts_with("mcp__") => "mcp",
        _ => "tool",
    }
}
fn path(x: &V) -> &str {
    first(
        x,
        &[
            "file_path",
            "filePath",
            "path",
            "target_file",
            "absolute_path",
            "filepath",
            "note_path",
            "note",
            "uri",
            "filename",
            "file",
            "source_path",
        ],
    )
}
fn destination(x: &V) -> &str {
    first(
        x,
        &[
            "destination",
            "dest",
            "new_path",
            "newPath",
            "to_path",
            "target_path",
            "move_path",
            "movePath",
            "to",
        ],
    )
}
fn put_target(r: &mut V, c: &V, input: &V, local: bool) -> bool {
    let p = path(input);
    let end = destination(input);
    let src = first(
        input,
        &["old_path", "oldPath", "from", "source", "from_path"],
    );
    if matches!(s(r, "op"), "copy" | "move" | "rename") {
        return attach(
            r,
            c,
            if end.is_empty() { p } else { end },
            if !src.is_empty() { src } else { p },
            local,
        ) && !s(r, "previous").is_empty()
            && r["path"] != r["previous"];
    }
    if p.is_empty() && end.is_empty() {
        return false;
    }
    attach(r, c, if !p.is_empty() { p } else { end }, "", local)
}
fn diff(r: &mut V, x: &V) {
    if let Some(text) = first_val(x, &["unified_diff", "diff", "unifiedDiff"]).as_str() {
        let mut added = 0;
        let mut removed = 0;
        for line in text.lines() {
            if line.starts_with('+') && !line.starts_with("+++ ") {
                added += 1
            }
            if line.starts_with('-') && !line.starts_with("--- ") {
                removed += 1
            }
        }
        r["added"] = json!(added);
        r["removed"] = json!(removed);
    } else if let Some(t) = x["content"].as_str().filter(|_| x["type"] == "add") {
        r["added"] = json!(t.lines().count());
    }
}
fn patch(c: &V, x: &V, state: &str) -> Vec<V> {
    let mut result = vec![];
    let entries: Vec<_> = match &x["changes"] {
        V::Object(map) => map.iter().map(|(k, v)| (k.as_str(), v)).collect(),
        V::Array(list) => list.iter().map(|v| (path(v), v)).collect(),
        _ => vec![],
    };
    for (p, change) in entries {
        let kind = if change["kind"].is_object() {
            &change["kind"]
        } else {
            change
        };
        let to = destination(kind);
        let op = if !to.is_empty() {
            "move"
        } else {
            match first(kind, &["type", "kind"]) {
                "add" | "create" => "create",
                "delete" | "remove" => "delete",
                "update" | "modify" => "modify",
                _ => continue,
            }
        };
        let mut r = base(c, op, state);
        r["tool"] = json!("apply_patch");
        if !attach(
            &mut r,
            c,
            if to.is_empty() { p } else { to },
            if !to.is_empty() { p } else { "" },
            false,
        ) {
            continue;
        }
        if state == "success" {
            diff(&mut r, change);
            if op == "create" && !r["added"].is_null() {
                r["removed"] = json!(0)
            }
            if op == "delete" {
                if let Some(old) = change["content"].as_str() {
                    r["removed"] = json!(old.lines().count())
                }
                if !r["removed"].is_null() {
                    r["added"] = json!(0)
                }
            }
            if op == "move" && change["diff"].as_str() == Some("") {
                r["added"] = json!(0);
                r["removed"] = json!(0)
            }
            r["applied"] = json!(true)
        }
        enrich(&mut r, x);
        result.push(r)
    }
    result
}
fn words(line: &str) -> Vec<String> {
    // Only simple one-command argv. Expansion, redirections, pipelines, flags
    // with embedded scripts and ambiguous quoting produce no path claim.
    if line.len() > 8192
        || line.contains([
            ';', '|', '&', '\n', '\r', '>', '<', '$', '`', '(', ')', '*', '?',
        ])
    {
        return vec![];
    }
    let mut out = Vec::new();
    let mut word = String::new();
    let mut q = None;
    for ch in line.chars() {
        if let Some(stop) = q {
            if ch == stop {
                q = None
            } else {
                word.push(ch)
            }
        } else if ch == '"' || ch == '\'' {
            q = Some(ch)
        } else if ch.is_whitespace() {
            if !word.is_empty() {
                out.push(std::mem::take(&mut word))
            }
        } else {
            word.push(ch)
        }
    }
    if q.is_some() {
        return vec![];
    }
    if !word.is_empty() {
        out.push(word)
    }
    out
}
fn basename(p: &str) -> String {
    p.rsplit(['/', '\\'])
        .next()
        .unwrap_or("")
        .to_ascii_lowercase()
}
fn skill_file(path: &str) -> Option<String> {
    let parts = path.replace('\\', "/");
    let mut parts = parts.trim_end_matches('/').rsplit('/');
    if !parts.next()?.eq_ignore_ascii_case("SKILL.md") {
        return None;
    }
    Some(parts.next().filter(|n| token(n))?.to_string())
}
// Extract only explicit names. Never return the user's text. Ignore code,
// shell variables and environment variable syntax.
pub(crate) fn references(text: &str) -> V {
    let mut names = std::collections::BTreeSet::new();
    let mut fence = false;
    for line in text.lines().take(4096) {
        let line = line.trim_start();
        if line.starts_with("~~~") || line.starts_with("```") {
            fence = !fence;
            continue;
        }
        if fence {
            continue;
        }
        for (index, part) in line.split('`').enumerate() {
            if index % 2 != 0 {
                continue;
            }
            for (i, _) in part.match_indices('$') {
                if !part[..i].ends_with(|c: char| c.is_whitespace() || "[(,".contains(c)) && i != 0
                {
                    continue;
                }
                let rest = &part[i + 1..];
                let name = rest
                    .split(|c: char| !c.is_ascii_alphanumeric() && c != '-' && c != '_')
                    .next()
                    .unwrap_or("");
                if name.len() <= 64
                    && name.starts_with(|c: char| c.is_ascii_lowercase())
                    && token(name)
                    && !rest[name.len()..].starts_with([':', '/', '=', '(', '.'])
                    && names.len() < 32
                {
                    names.insert(name);
                }
            }
        }
    }
    json!(names)
}
fn command(c: &V, x: &V, state: &str) -> Vec<V> {
    let args = rows(&x["command"]);
    let raw = if args.is_empty() {
        first(x, &["command", "cmd"])
    } else {
        args.last().and_then(V::as_str).unwrap_or("")
    };
    let mut original = base(c, "command", state);
    original["tool"] = json!("shell");
    enrich(&mut original, x);
    let stdout = first(x, &["aggregated_output", "stdout"]);
    let mut hits: Vec<V> = vec![];
    let args: Vec<String> = if args.len() >= 2
        && !matches!(
            basename(args[0].as_str().unwrap_or("")).trim_end_matches(".exe"),
            "powershell" | "pwsh" | "bash" | "sh" | "cmd" | "zsh" | "fish"
        ) {
        args.iter()
            .filter_map(|a| a.as_str().map(String::from))
            .collect()
    } else {
        words(raw)
    };
    let verb = args.first().map(|v| basename(v)).unwrap_or_default();
    let verb = verb.trim_end_matches(".exe");
    let simple = match verb {
        "get-content" | "cat" | "type" | "head" | "tail" => Some("read"),
        "rg" | "grep" | "select-string" | "findstr" => Some("search"),
        "move-item" | "mv" | "rename-item" => Some("move"),
        "copy-item" | "cp" => Some("copy"),
        "remove-item" | "rm" | "del" | "unlink" => Some("delete"),
        "set-content" | "add-content" | "out-file" | "touch" => Some("write"),
        "new-item" => Some("create"),
        _ => None,
    };
    let opts: Vec<_> = args
        .iter()
        .skip(1)
        .map(|a| a.to_ascii_lowercase())
        .collect();
    if let Some(op) = simple {
        let mut v = original.clone();
        v["op"] = json!(op);
        let named = |keys: &[&str]| {
            opts.iter()
                .position(|q| keys.contains(&q.as_str()))
                .and_then(|i| args.get(i + 2))
        };
        let read = matches!(op, "read" | "search");
        let arg = named(&["-literalpath", "-path", "-filepath"]).or_else(|| {
            if op == "search" {
                if args.len() == 3 && !args[1].starts_with('-') {
                    args.get(2)
                } else {
                    None
                }
            } else if args.len() > 1 && !args[1].starts_with('-') {
                args.get(1)
            } else {
                None
            }
        });
        if !opts.iter().any(|a| {
            matches!(
                a.as_str(),
                "-whatif" | "-confirm" | "-n" | "--dry-run" | "--help" | "-help"
            )
        }) {
            if let Some(src) = arg {
                let dest = if op == "move" || op == "copy" {
                    named(&["-destination", "-newname"])
                        .or_else(|| args.get(2).filter(|v| !v.starts_with('-')))
                } else {
                    None
                };
                let mut dst = dest.cloned().unwrap_or_default();
                if verb == "rename-item" && !dst.is_empty() && !dst.contains(['/', '\\']) {
                    if let Some((dir, _)) = src.rsplit_once(['\\', '/']) {
                        dst = format!("{dir}/{dst}")
                    }
                }
                let both = op == "move" || op == "copy";
                if (!both || !dst.is_empty())
                    && attach(
                        &mut v,
                        c,
                        if both { &dst } else { src },
                        if both { src } else { "" },
                        false,
                    )
                {
                    if matches!(verb, "rg" | "grep") && x["exit_code"] == 1 {
                        v["state"] = json!("success");
                        v["miss"] = json!(true)
                    }
                    if !read {
                        // A shell exit is a command result, never a file receipt.
                        v["evidence"] = json!("inferred");
                        v["indirect"] = json!(true);
                        v["strict"] = json!(true);
                    }
                    hits.push(v)
                }
            }
        }
    }
    if hits.is_empty() {
        for step in rows(first_val(x, &["parsed_cmd", "parsed_command"])) {
            let op = match s(step, "type") {
                "read" => "read",
                "search" => "search",
                _ => continue,
            };
            let mut v = original.clone();
            v["op"] = json!(op);
            if attach(&mut v, c, path(step), "", false)
                && !hits.iter().any(|z| z["path"] == v["path"])
            {
                if simple.is_none() || raw.contains([';', '|', '&', '>', '<']) {
                    v["evidence"] = json!("inferred");
                    v["indirect"] = json!(true)
                }
                hits.push(v)
            }
        }
    }
    // Accept structured output only from a successful invocation of a writer,
    // never from arbitrary output, file listings, shell text or a pasted receipt.
    let cmd = raw.to_ascii_lowercase();
    let intake = (cmd.contains("-inputpath")
        && cmd.contains(".ps1")
        && !cmd.contains("convertto-json")
        && !cmd.contains("write-output")
        && !cmd.contains("get-content"))
        || (cmd.contains("--pulse-receipt") && !cmd.contains("echo "));
    if state == "success" && intake {
        for line in stdout
            .lines()
            .take(128)
            .filter(|l| l.len() <= 4096 && l.trim().starts_with('{'))
        {
            let Ok(a) = serde_json::from_str::<V>(line) else {
                continue;
            };
            if !((!s(&a, "record_id").is_empty() && !s(&a, "project_id").is_empty())
                || (!s(c, "call").is_empty() && a["call_id"] == c["call"]))
            {
                continue;
            }
            let op = match s(&a, "result") {
                "CREATED" => "create",
                "UPDATED" => "modify",
                "DELETED" => "delete",
                "MOVED" => "move",
                "COPIED" => "copy",
                "READ" => "read",
                _ => continue,
            };
            let mut v = original.clone();
            v["op"] = json!(op);
            v["tool"] = json!("receipt");
            if put_target(&mut v, c, &a, false) {
                v["evidence"] = json!("correlated");
                hits.push(v)
            }
        }
    }
    if state == "success" && simple == Some("read") {
        for name in args.iter().skip(1).filter_map(|a| skill_file(a)).take(16) {
            let mut meta = original.clone();
            meta["op"] = json!("skill");
            meta["skill"] = json!(name);
            meta["phase"] = json!("accessed");
            hits.push(meta)
        }
    }
    if hits.is_empty() {
        vec![original]
    } else {
        hits
    }
}

fn structured_tool(c: &V, x: &V, tool: &str, input: &V, state: &str, mcp: bool) -> Vec<V> {
    let name = tool.rsplit("__").next().unwrap_or(tool);
    let op = if (matches!(s(x, "server"), "skills" | "skill")
        || tool.starts_with("mcp__skills__")
        || tool.starts_with("skills__"))
        && matches!(name, "read" | "load" | "use" | "invoke")
    {
        "skill"
    } else {
        operation(tool)
    };
    let mut r = base(c, op, state);
    safeput(&mut r, "server", first(x, &["server", "server_name"]));
    safeput(&mut r, "tool", name);
    enrich(&mut r, x);
    if mcp || tool.starts_with("mcp__") {
        r["protocol"] = json!("mcp");
        if let Some(server) = tool
            .strip_prefix("mcp__")
            .and_then(|t| t.split_once("__").map(|p| p.0))
        {
            safeput(&mut r, "plugin", server);
            safeput(&mut r, "server", server)
        }
    }
    let res = first_val(
        x,
        &["result", "tool_response", "tool_output", "toolUseResult"],
    );
    let result = if res["Ok"].is_object() {
        &res["Ok"]
    } else {
        res
    };
    if result["isError"] == true
        || result["is_error"] == true
        || !res["Err"].is_null()
        || !result["error"].is_null()
        || result["success"] == false
        || first_val(result, &["exitCode", "exit_code"])
            .as_i64()
            .is_some_and(|code| code != 0)
    {
        r["state"] = json!("failed")
    }
    if op == "read" && state == "success" {
        if let Some(skill) = skill_file(path(input)) {
            r["op"] = json!("skill");
            r["skill"] = json!(skill);
            r["phase"] = json!("accessed");
            return vec![r];
        }
    }
    if op == "command" {
        let mut v = json!({"command":first(input,&["command","cmd"]),"exit_code":first_val(result,&["exit_code","exitCode"])});
        if input["run_in_background"] == true || x["background"] == true {
            v["background"] = json!(true)
        }
        if v["background"] == true && v["exit_code"].is_null() && r["state"] == "success" {
            r["state"] = json!("running")
        }
        let mut out = command(c, &v, s(&r, "state"));
        for row in &mut out {
            enrich(row, x);
            if mcp {
                row["protocol"] = json!("mcp");
                row["plugin"] = r["plugin"].clone()
            }
        }
        return out;
    }
    if op == "skill" {
        safeput(
            &mut r,
            "skill",
            first(input, &["skill", "name", "skill_name"]),
        );
        safeput(&mut r, "skill", s(input, "package"));
        if let Some(t) = first(input, &["skill", "name", "skill_name"])
            .rsplit(':')
            .next()
        {
            safeput(&mut r, "skill", t)
        }
        r["phase"] = json!(if matches!(name, "load" | "read") {
            "loaded"
        } else {
            "called"
        })
    }
    if op == "plugin" {
        safeput(&mut r, "plugin", first(input, &["name", "plugin"]));
        r["phase"] = json!("loaded")
    }
    if op == "handoff" {
        safeput(
            &mut r,
            "child",
            first(input, &["target", "agent_id", "receiver_thread_id"]),
        )
    }
    if op == "goal" {
        safeput(&mut r, "goal", first(input, &["status", "goal_status"]))
    }
    if let Some(p) = first_val(input, &["paths", "files", "file_paths"])
        .as_array()
        .filter(|_| meaningful(op))
    {
        return p
            .iter()
            .take(256)
            .filter_map(|p| {
                let mut v = r.clone();
                let file = p.as_str().unwrap_or_else(|| path(p));
                if !attach(&mut v, c, file, "", false) {
                    return None;
                }
                Some(v)
            })
            .collect();
    }
    if meaningful(op) {
        let has_path = !path(input).is_empty() || !destination(input).is_empty();
        let local = mcp
            && (s(&r, "plugin").to_ascii_lowercase().contains("obsidian") || c["local"] == true);
        if has_path && !put_target(&mut r, c, input, local) {
            return vec![];
        }
        if !has_path && op != "search" {
            r["op"] = json!(if mcp { "mcp" } else { "tool" })
        }
        if !has_path && op == "search" && !local && relative(c, "_scope", false).is_none() {
            r["op"] = json!("tool")
        }
        if op == "search" && r["state"] == "success" {
            let n = first_val(
                result,
                &[
                    "matches_count",
                    "result_count",
                    "numResults",
                    "numMatches",
                    "total_matches",
                    "numFiles",
                ],
            );
            put_num(&mut r, "count", n);
            if n == &json!(0)
                || r["count"] == 0
                || result
                    .get("matches")
                    .and_then(V::as_array)
                    .is_some_and(Vec::is_empty)
            {
                r["miss"] = json!(true)
            }
        }
        let typ = first(result, &["type", "operation"]);
        if op == "write" && matches!(typ, "create" | "created" | "update" | "updated") {
            r["op"] = json!(if typ.starts_with("create") {
                "create"
            } else {
                "modify"
            })
        }
    }
    vec![r]
}
fn usage(c: &V, x: &V) -> Vec<V> {
    let info = if x["info"].is_object() { &x["info"] } else { x };
    let mut r = base(c, "usage", "success");
    enrich(&mut r, info);
    enrich(&mut r, x);
    let request = first(
        x,
        &[
            "response_id",
            "request_id",
            "responseId",
            "requestId",
            "message_id",
        ],
    );
    let is_request = info["usage"].is_object() && !info["total_token_usage"].is_object()
        || x["metric"] == "request";
    if is_request {
        r["metric"] = json!("request");
        safeput(&mut r, "request", request);
    } else {
        r["metric"] = json!("snapshot")
    }
    let total = if is_request && info["usage"].is_object() {
        &info["usage"]
    } else {
        first_val(
            info,
            &[
                "thread_token_usage",
                "total_token_usage",
                "totalTokenUsage",
                "usage",
            ],
        )
    };
    let last = first_val(info, &["last_token_usage", "lastTokenUsage"]);
    put_num(
        &mut r,
        "tokens",
        first_val(total, &["total_tokens", "totalTokens", "total"]),
    );
    put_num(
        &mut r,
        "context",
        first_val(last, &["total_tokens", "totalTokens"]),
    );
    for (k, field) in [
        ("input", "input_tokens"),
        ("outputTokens", "output_tokens"),
        ("cached", "cached_input_tokens"),
    ] {
        put_num(&mut r, k, &total[field])
    }
    for (k, fields) in [
        (
            "input",
            &["input_tokens", "inputTokens", "input", "promptTokenCount"][..],
        ),
        (
            "outputTokens",
            &[
                "output_tokens",
                "outputTokens",
                "output",
                "candidatesTokenCount",
            ],
        ),
        (
            "tokens",
            &["total_tokens", "totalTokens", "totalTokenCount", "total"],
        ),
    ] {
        put_num(&mut r, k, first_val(total, fields));
    }
    if !request.is_empty() && is_request && r["request"].is_null() {
        r["request"] = json!(fingerprint(request));
    }
    if let (Some(used), Some(window)) = (r["context"].as_f64(), r["window"].as_f64()) {
        if window > 0. {
            r["load"] = json!((used * 10000. / window).round() / 100.)
        }
    }
    let mut out = vec![];
    if [
        "tokens",
        "window",
        "context",
        "cost",
        "model",
        "input",
        "outputTokens",
    ]
    .iter()
    .any(|k| !r[*k].is_null())
    {
        out.push(r)
    }
    let limits = first_val(x, &["rate_limits", "rateLimits", "limits"]);
    for (name, pool) in [
        ("primary", &limits["primary"]),
        ("secondary", &limits["secondary"]),
        ("limit", x),
    ] {
        let used = first_val(
            pool,
            &["used_percent", "usedPercent", "percent_used", "used"],
        );
        let reset = first_val(pool, &["resets_at", "resetsAt", "reset_at", "reset"]);
        if used.is_null()
            && reset.is_null()
            && pool["remaining"].is_null()
            && pool["limit_reached"] != true
        {
            continue;
        }
        let mut v = base(c, "quota", "success");
        v["quota"] = json!(name);
        if let Some(u) = used.as_f64().filter(|u| (0.0..=100.0).contains(u)) {
            put_num(&mut v, "used", used);
            put_num(
                &mut v,
                "remainingPercent",
                &json!(((100.0 - u) * 10000.0).round() / 10000.0),
            );
        }
        put_num(
            &mut v,
            "windowMinutes",
            first_val(pool, &["window_minutes", "windowMinutes"]),
        );
        put_num(&mut v, "remaining", &pool["remaining"]);
        let mut when = reset.as_i64().unwrap_or(0);
        if when > 0 && when < 10_000_000_000 {
            when *= 1000
        }
        if when > 0 {
            v["reset"] = json!(when)
        }
        if pool["limit_reached"] == true
            || pool["remaining"] == 0
            || used.as_f64().unwrap_or(-1.) >= 100.
        {
            v["limited"] = json!(true)
        }
        v["request"] = json!(format!("{}-{}", name, num(c, "at")));
        out.push(v)
    }
    out
}
fn lifecycle(c: &V, x: &V, kind: &str) -> Vec<V> {
    let (op, state) = match kind {
        "paused" | "turnpaused" | "taskpaused" | "sessionpaused" | "suspended" => {
            ("turn", "paused")
        }
        "ratelimitexceeded" | "usagelimitreached" | "quotaexceeded" | "outofquota" => {
            ("turn", "limited")
        }
        "turnresumed" | "taskresumed" | "resumed" | "sessionresumed" | "taskstarted"
        | "turnstarted" | "beforeagent" | "sessionstart" | "userpromptsubmit" => {
            ("turn", "running")
        }
        "taskcomplete" | "taskcompleted" | "turncompleted" | "turncomplete" | "turnended"
        | "afteragent" | "sessionend" | "stop" => ("turn", result(x, "success")),
        "turnaborted" | "turninterrupted" | "interrupt" | "cancelled" | "canceled" => {
            ("turn", "interrupted")
        }
        "turnfailed" | "taskfailed" => ("turn", "failed"),
        "permissionrequest"
        | "approvalrequest"
        | "execapprovalrequest"
        | "applypatchapprovalrequest"
        | "requestpermissions"
        | "approvalrequired" => ("approval", "waiting"),
        "approval" | "approvalresponse" | "permissionresult" => (
            "approval",
            match first(x, &["decision", "behavior"]) {
                "deny" | "denied" | "decline" | "reject" => "refused",
                "accept" | "allow" | "approved" => "success",
                _ => result(x, "unknown"),
            },
        ),
        "requestuserinput" | "question" | "askuserquestion" => ("input", "waiting"),
        "userinputresponse" | "userinputreceived" => ("input", "success"),
        "goal" | "goalupdated" | "goalevent" | "goalstarted" | "goalcompleted"
        | "goalstatuschanged" | "goalprogress" | "goalstatechanged" | "threadgoalupdated"
        | "goalstatusupdate" | "threadgoalstatus" => ("goal", result(x, "success")),
        "websearch" | "websearchend" | "websearchbegin" => (
            "web",
            result(
                x,
                if kind.ends_with("begin") {
                    "running"
                } else {
                    "success"
                },
            ),
        ),
        "precompress" | "contextcompacted" | "compact" | "postcompact" | "compaction"
        | "compacted" | "contextcompaction" | "precompact" => (
            "compact",
            if kind == "precompact" {
                "running"
            } else {
                "success"
            },
        ),
        "subagentactivity"
        | "subagentstart"
        | "subagentstop"
        | "collabagentspawnend"
        | "collabagentinteractionbegin"
        | "collabagentinteractionend"
        | "collabagenttoolcall" => (
            "child",
            result(
                x,
                if kind.ends_with("start") || kind.ends_with("begin") {
                    "running"
                } else {
                    "success"
                },
            ),
        ),
        "error" | "streamerror" | "toolerror" => ("error", "failed"),
        "retry" | "streamretry" | "retrying" => ("retry", "running"),
        "skillreference" | "skillaccessed" | "skillactivated" | "skillcalled" | "skillloaded"
        | "skillinvoked" | "skillused" => ("skill", "success"),
        "pluginloaded" | "pluginused" | "plugininvoked" => ("plugin", "success"),
        "turncontext"
        | "sessionmeta"
        | "threadsettingsapplied"
        | "modelchanged"
        | "configurationupdate" => ("model", "success"),
        "tokenusage" | "tokenusagerecord" | "tokencount" | "ratelimits" | "ratelimitupdated"
        | "ratelimit" | "usage" | "quota" => return usage(c, x),
        "handoff" | "interagentcommunicationmetadata" | "agenthandoff" => {
            ("handoff", result(x, "success"))
        }
        _ => return vec![],
    };
    let mut r = base(c, op, state);
    enrich(&mut r, x);
    if kind == "threadsettingsapplied" {
        enrich(&mut r, &x["thread_settings"])
    }
    safeput(
        &mut r,
        "parentTurn",
        s(&x["turn_attribution"], "parent_turn_id"),
    );
    safeput(&mut r, "trigger", s(&x["turn_attribution"], "turn_trigger"));
    if r["state"] == "limited"
        || matches!(
            first(x, &["code", "error_code", "reason"]),
            "usage_limit_reached" | "quota_exceeded" | "rate_limit_exceeded"
        )
    {
        r["limited"] = json!(true);
        r["state"] = json!("limited")
    }
    safeput(
        &mut r,
        "parent",
        s(&x["turn_attribution"], "parent_turn_id"),
    );
    if op == "child" {
        match s(x, "kind") {
            "started" | "spawned" => r["state"] = json!("running"),
            "completed" | "stopped" => r["state"] = json!("success"),
            "interacted" => {
                r["op"] = json!("handoff");
                r["state"] = json!("success");
            }
            _ => {}
        }
    }
    if op == "turn" {
        r.as_object_mut().unwrap().remove("call");
    }
    if op == "model" {
        if let Some(parent) = x
            .pointer("/source/subagent/thread_spawn/parent_thread_id")
            .and_then(V::as_str)
        {
            safeput(&mut r, "parent", parent);
            safeput(&mut r, "parentSession", parent);
            let spawn = &x["source"]["subagent"]["thread_spawn"];
            safeput(
                &mut r,
                "agent",
                first(spawn, &["agent_nickname", "agent_role", "agent_id"]),
            );
            safeput(&mut r, "parentTurn", s(spawn, "parent_turn_id"));
        }
        if [
            "model", "policy", "tier", "effort", "reviewer", "origin", "parent", "window",
            "trigger",
        ]
        .iter()
        .all(|k| r[*k].is_null())
        {
            return vec![];
        }
    }
    if op == "child" || op == "handoff" {
        safeput(
            &mut r,
            "child",
            first(
                x,
                &[
                    "agent_thread_id",
                    "agentThreadId",
                    "new_thread_id",
                    "receiverThreadId",
                    "receiver_thread_id",
                    "target_thread_id",
                    "child_thread_id",
                    "subagent_id",
                    "agent_id",
                ],
            ),
        );
        safeput(
            &mut r,
            "parent",
            first(
                x,
                &["sender_thread_id", "parent_thread_id", "parent_session_id"],
            ),
        );
        safeput(&mut r, "tool", first(x, &["tool", "kind"]));
        safeput(
            &mut r,
            "agent",
            first(
                x,
                &[
                    "agent_nickname",
                    "agentNickname",
                    "agent_name",
                    "agent_role",
                ],
            ),
        );
        if r["op"] == "handoff" {
            safeput(
                &mut r,
                "executor",
                first(x, &["executor", "to", "target_host"]),
            );
            safeput(
                &mut r,
                "handoff",
                first(x, &["handoff", "handoff_id", "transfer_id"]),
            );
        }
    }
    if op == "goal" {
        safeput(
            &mut r,
            "goal",
            first(x, &["goal_status", "status", "state"]),
        );
        safeput(&mut r, "goal", s(&x["goal"], "status"))
    }
    if op == "skill" || op == "plugin" {
        safeput(
            &mut r,
            op,
            first(x, &["skill_name", "skillName", "name", "id"]),
        );
        r["phase"] = json!(if kind == "skillreference" {
            "reference"
        } else if kind == "skillaccessed" {
            "accessed"
        } else if kind.ends_with("loaded") {
            "loaded"
        } else {
            "called"
        })
    }
    vec![r]
}
pub(crate) fn codex(c: &V, p: &V) -> Vec<V> {
    let mut rows = codex_row(c, p);
    let a = num(p, "started_at_ms");
    let b = num(p, "completed_at_ms");
    if a > 0 && b >= a && (num(c, "at") - b).abs() < 120000 {
        for e in &mut rows {
            e["began"] = json!(a);
            e["at"] = json!(b);
            e["duration"] = json!(b - a)
        }
    }
    rows
}
fn codex_row(c: &V, p: &V) -> Vec<V> {
    let k = lower(s(p, "type"));
    if k == "worldstate" {
        let mut out = vec![];
        for proc in rows(&p["state"]["command_sessions"]["sessions"])
            .iter()
            .take(96)
        {
            let id = proc["session_id"]
                .as_i64()
                .map(|v| v.to_string())
                .unwrap_or_else(|| s(proc, "session_id").to_owned());
            if !token(&id) {
                continue;
            }
            let state = match lower(s(proc, "status")).as_str() {
                "running" | "active" => "running",
                "exited" | "completed" => result(proc, "success"),
                "killed" | "stopped" | "terminated" => "interrupted",
                "failed" => "failed",
                _ => continue,
            };
            let mut r = base(c, "command", state);
            r["request"] = json!(format!("proc-{id}"));
            r["background"] = json!(true);
            r["tool"] = json!("shell");
            out.push(r)
        }
        return out;
    }
    let nested = matches!(k.as_str(), "itemcompleted" | "itemstarted" | "itemupdated");
    let x = if nested { &p["item"] } else { p };
    let mut ctx = scoped(c, x);
    if nested && !s(p, "turn_id").is_empty() {
        safeput(&mut ctx, "turn", s(p, "turn_id"))
    }
    let mut typ = lower(s(x, "type"));
    if k == "tokenusagerecord" && typ.is_empty() {
        typ = k.clone()
    }
    if typ == "extension" {
        typ = lower(first(x, &["kind", "name", "extension_type"]));
        if typ.contains("websearch")
            || matches!(
                s(&x["action"], "type"),
                "search" | "open_page" | "find_in_page" | "find"
            )
        {
            typ = "websearch".into()
        }
    }
    let fallback = if k == "itemstarted" || k == "itemupdated" || typ.ends_with("begin") {
        "running"
    } else if k == "itemcompleted" {
        "success"
    } else {
        "unknown"
    };
    let status = result(x, fallback);
    if matches!(
        typ.as_str(),
        "backgroundcommand"
            | "backgroundterminalinteraction"
            | "commandexecution"
            | "execcommandbegin"
            | "execcommandend"
    ) {
        let mut v = x.clone();
        if typ.starts_with("background")
            || (x["process_id"].is_number() && x["exit_code"].is_null() && status == "running")
        {
            v["background"] = json!(true);
        }
        if !x["process_id"].is_null() {
            let p = if let Some(n) = x["process_id"].as_i64() {
                n.to_string()
            } else {
                s(x, "process_id").to_owned()
            };
            if token(&p) {
                ctx["request"] = json!(format!("proc-{p}"))
            }
        }
        let mut records = command(&ctx, &v, status);
        for r in &mut records {
            safeput(r, "request", s(&ctx, "request"))
        }
        return records;
    }
    match typ.as_str() {
        "taskstatus" | "turnstatus" | "agentstatus" | "sessionstatus" | "taskstatuschanged" => {
            let state = result(x, "unknown");
            let op = match first(x, &["status", "state"]) {
                "waiting_for_approval" | "pending_approval" => "approval",
                "waiting_for_input"
                | "waiting_reply"
                | "waiting_for_user"
                | "waiting_for_user_input" => "input",
                _ => "turn",
            };
            let mut r = base(&ctx, op, state);
            if state == "limited" {
                r["limited"] = json!(true)
            }
            vec![r]
        }
        "filechange" | "patchapplyend" | "patchapplybegin" => patch(&ctx, x, status),
        "mcptoolcall" | "mcptoolcallbegin" | "mcptoolcallend" | "dynamictoolcall" => {
            let raw = first_val(x, &["arguments", "args", "input"]);
            let input = raw.as_str().and_then(|t| serde_json::from_str::<V>(t).ok());
            let fallback = if status == "unknown"
                && (!x["result"]["Ok"].is_null() || x["result"]["isError"] == false)
            {
                "success"
            } else {
                status
            };
            structured_tool(
                &ctx,
                x,
                first(x, &["tool", "tool_name", "name"]),
                input.as_ref().unwrap_or(raw),
                fallback,
                true,
            )
        }
        "imageview" | "viewimagetoolcall" | "viewimage" => {
            structured_tool(&ctx, x, "view_image", x, status, false)
        }
        "functioncall" | "customtoolcall" => {
            let name = s(x, "name");
            if matches!(name, "exec" | "wait" | "write_stdin" | "js" | "apply_patch") {
                return vec![];
            }
            let raw = first_val(x, &["arguments", "input"]);
            let data = raw.as_str().and_then(|v| serde_json::from_str::<V>(v).ok());
            let state = if operation(name) == "input" {
                "waiting"
            } else {
                "intent"
            };
            structured_tool(
                &ctx,
                x,
                name,
                data.as_ref().unwrap_or(raw),
                state,
                name.starts_with("mcp__"),
            )
        }
        "functioncalloutput" | "customtoolcalloutput" => {
            // A returned output closes a matching pending invocation. Never infer
            // a successful write from text in an arbitrary function result.
            let mut r = base(&ctx, "returned", result(x, "unknown"));
            if x["status"] == "completed" {
                r["state"] = json!("unknown")
            }
            vec![r]
        }
        _ => lifecycle(&ctx, x, &typ),
    }
}

// Tool adapters receive one structured invocation/result pair, not a chat transcript.
pub(crate) fn tool_events(c: &V, x: &V) -> Vec<V> {
    let event = lower(first(x, &["hook_event_name", "event", "type"]));
    let mut ctx = scoped(c, x);
    safeput(
        &mut ctx,
        "session",
        first(
            x,
            &["session_id", "conversation_id", "sessionId", "thread_id"],
        ),
    );
    let mut tool = first(x, &["tool_name", "toolName", "name"]);
    let raw = first_val(x, &["tool_input", "args", "arguments", "input"]);
    let parsed = raw
        .as_str()
        .filter(|v| v.len() <= 65536)
        .and_then(|v| serde_json::from_str::<V>(v).ok());
    let mut input = parsed.as_ref().unwrap_or(raw);
    let fallback = match event.as_str() {
        "pretooluse" | "beforetool" | "tooluse" | "toolcall" => "running",
        "posttooluse" | "aftertool" | "toolresult" | "tool" => "success",
        "posttoolusefailure" | "toolerror" => "failed",
        "beforefileedit" | "beforetabfileedit" => {
            tool = "edit";
            input = x;
            "intent"
        }
        "beforereadfile" => {
            tool = "read";
            input = x;
            "intent"
        }
        "afterfileedit" | "aftertabfileedit" => {
            tool = "edit";
            input = x;
            "success"
        }
        "aftershellexecution" | "beforeshellexecution" => {
            tool = "shell";
            input = x;
            if event.starts_with("before") {
                "running"
            } else {
                "unknown"
            }
        }
        "taskstatus" | "turnstatus" | "agentstatus" | "sessionstatus" | "taskstatuschanged" => {
            return codex_row(&ctx, x)
        }
        _ => return lifecycle(&ctx, x, &event),
    };
    if tool.is_empty() {
        return vec![];
    }
    let decoded = x["tool_output"]
        .as_str()
        .filter(|v| v.len() <= 32768)
        .and_then(|t| serde_json::from_str::<V>(t).ok());
    let normalized = decoded.map(|d| {
        let mut data = x.clone();
        data["tool_output"] = d;
        data
    });
    let x = normalized.as_ref().unwrap_or(x);
    let status = if matches!(fallback, "running" | "intent") {
        fallback
    } else {
        result(x, fallback)
    };
    if matches!(tool, "apply_patch" | "ApplyPatch") {
        let cmd = first(input, &["command", "patch"]);
        let mut changes = serde_json::Map::new();
        let mut prior = "";
        for line in cmd.lines() {
            for (prefix, kind) in [
                ("*** Update File: ", "update"),
                ("*** Add File: ", "add"),
                ("*** Delete File: ", "delete"),
            ] {
                if let Some(p) = line.strip_prefix(prefix) {
                    prior = p.trim();
                    changes.insert(prior.into(), json!({"type":kind}));
                }
            }
            if let Some(dst) = line.strip_prefix("*** Move to: ") {
                if let Some(item) = changes.get_mut(prior) {
                    item["move_path"] = json!(dst.trim())
                }
            }
        }
        if !changes.is_empty() {
            let mut v = patch(&ctx, &json!({"changes":changes}), status);
            for e in &mut v {
                e.as_object_mut().unwrap().remove("applied");
            }
            return v;
        }
    }
    let mut events = structured_tool(&ctx, x, tool, input, status, tool.starts_with("mcp__"));
    if event == "afterfileedit" || event == "aftertabfileedit" {
        for r in &mut events {
            if s(r, "state") != "success" {
                continue;
            }
            r["applied"] = json!(true);
            let edits = rows(&x["edits"]);
            if !edits.is_empty() {
                let lines = |a: &str, b: &str| {
                    edits
                        .iter()
                        .map(|e| first(e, &[a, b]).lines().count())
                        .sum::<usize>()
                };
                r["added"] = json!(lines("new_string", "newString"));
                r["removed"] = json!(lines("old_string", "oldString"));
            }
        }
    }
    events
}
pub(crate) fn project_hook(a: &V) -> V {
    // The authenticated hook bridge can forward only structured tool metadata.
    let c = &a[0];
    let x = &a[1];
    V::Array(
        tool_events(c, x)
            .into_iter()
            .map(|mut r| {
                crate::trace_dashboard::failure(&mut r, x);
                finish(r, c)
            })
            .collect(),
    )
}
pub(crate) fn machine(c: &V, x: &V) -> Vec<V> {
    match s(c, "via") {
        "daemon" => {
            if s(x, "event") != "sand.local_exec_daemon.span" || s(x, "tool").is_empty() {
                return vec![];
            }
            let mut r = base(
                c,
                if s(x, "tool") == "shell" {
                    "command"
                } else {
                    "tool"
                },
                result(x, "unknown"),
            );
            safeput(&mut r, "tool", s(x, "tool"));
            safeput(&mut r, "call", first(x, &["requestId", "serverRequestId"]));
            safeput(&mut r, "agent", s(x, "agentId"));
            put_num(&mut r, "duration", &x["durationMs"]);
            // The daemon span identifies a tool run only, never a note or a particular bot.
            vec![r]
        }
        "status" => {
            let mut r = base(c, "activity", "unknown");
            for k in ["cpu", "memory", "connections", "unread"] {
                put_num(&mut r, k, &x[k])
            }
            if x["foreground"].is_boolean() {
                r["foreground"] = x["foreground"].clone()
            }
            r["evidence"] = json!("inferred");
            vec![r]
        }
        "inventory" => {
            let op = s(x, "op");
            if !matches!(
                op,
                "skill" | "plugin" | "automation" | "mcp" | "child" | "activity"
            ) {
                return vec![];
            }
            let mut r = base(c, op, result(x, "unknown"));
            details(&mut r, x);
            vec![r]
        }
        "otel" => {
            let kind = first(x, &["event.name", "event_name", "name"])
                .rsplit('.')
                .next()
                .unwrap_or("");
            let mut context = c.clone();
            safeput(
                &mut context,
                "session",
                first(x, &["session.id", "session_id", "sessionId"]),
            );
            safeput(&mut context, "turn", first(x, &["turn_id", "prompt_id"]));
            safeput(
                &mut context,
                "call",
                first(x, &["tool_call_id", "tool_use_id", "invocation_id"]),
            );
            match kind {
                "skill_activated" | "skill_invoked" | "skill_used" | "skill_loaded" => {
                    lifecycle(&context, x, &lower(kind))
                }
                "file_operation" => {
                    let op = match s(x, "operation") {
                        "create" => "create",
                        "read" => "read",
                        "update" => "modify",
                        _ => return vec![],
                    };
                    let mut r = base(&context, op, result(x, "success"));
                    safeput(&mut r, "tool", s(x, "tool_name"));
                    put_num(&mut r, "lines", &x["lines"]);
                    if !path(x).is_empty() {
                        if !attach(&mut r, &context, path(x), "", false) {
                            return vec![];
                        }
                    } else {
                        // Missing paths can only be joined through an exact tool id, never line counts.
                        r["metric"] = json!(op);
                        r["op"] = json!("fileMetric");
                    }
                    vec![r]
                }
                "tool_call" | "tool_result" | "tool_use" => {
                    let mut r = base(&context, "tool", result(x, "unknown"));
                    safeput(&mut r, "tool", s(x, "tool_name"));
                    enrich(&mut r, x);
                    vec![r]
                }
                "tool_decision" | "tool_use_decision" => {
                    let mut r = base(
                        &context,
                        "approval",
                        match s(x, "decision") {
                            "accept" | "allow" => "success",
                            "reject" | "deny" => "refused",
                            _ => "unknown",
                        },
                    );
                    safeput(&mut r, "reviewer", first(x, &["decision_source", "source"]));
                    vec![r]
                }
                "api_request" | "api_response" | "token_usage" => {
                    let mut r = base(&context, "usage", result(x, "success"));
                    enrich(&mut r, x);
                    put_num(
                        &mut r,
                        "input",
                        first_val(x, &["input_tokens", "input_token_count"]),
                    );
                    put_num(
                        &mut r,
                        "outputTokens",
                        first_val(
                            x,
                            &[
                                "output_tokens",
                                "candidates_token_count",
                                "output_token_count",
                            ],
                        ),
                    );
                    put_num(
                        &mut r,
                        "tokens",
                        first_val(x, &["total_tokens", "total_token_count"]),
                    );
                    safeput(
                        &mut r,
                        "request",
                        first(x, &["request_id", "response_id", "span_id"]),
                    );
                    if r["request"].is_null() && r["call"].is_null() {
                        r["request"] = json!(fingerprint((
                            num(c, "at"),
                            kind,
                            s(&context, "session"),
                            s(&r, "model"),
                            num(&r, "input"),
                            num(&r, "outputTokens"),
                            num(&r, "tokens")
                        )));
                    }
                    r["metric"] = json!("request");
                    vec![r]
                }
                "api_error" | "tool_error" => vec![base(&context, "error", "failed")],
                _ => vec![],
            }
        }
        _ => vec![],
    }
}

// Only consume receipts supplied by an authenticated local integration.
// No request is proxied or executed. An authenticated client is not a model.
pub(crate) fn channel(c: &V, x: &V) -> Vec<V> {
    let id = first_val(x, &["request_id", "requestId", "id", "call_id"]);
    let mut ctx = c.clone();
    if let Some(n) = id.as_u64() {
        ctx["call"] = json!(n.to_string())
    } else if let Some(value) = id.as_str() {
        safeput(&mut ctx, "call", value)
    }
    for (k, f) in [
        ("session", "session_id"),
        ("turn", "turn_id"),
        ("handoff", "handoff"),
    ] {
        safeput(&mut ctx, k, s(x, f))
    }
    let mut events = Vec::new();
    if s(c, "via") == "mcp" && s(x, "method") == "tools/call" {
        let params = &x["params"];
        let name = first(params, &["name", "tool_name"]);
        let has_result = x.get("result").is_some() || x.get("error").is_some();
        let state = result(x, if has_result { "success" } else { "intent" });
        events = structured_tool(&ctx, x, name, &params["arguments"], state, true);
        if matches!(x["error"]["code"].as_i64(), Some(401 | 403)) || x["denied"] == true {
            for e in &mut events {
                e["state"] = json!("refused")
            }
        }
    } else if s(c, "via") == "rest" && !s(x, "method").is_empty() {
        let method = s(x, "method").to_ascii_uppercase();
        let op = match method.as_str() {
            "GET" => "read",
            "POST" if x["operation"] == "search" => "search",
            "POST" if x["operation"] == "create" => "create",
            "POST" | "PUT" | "PATCH" => "modify",
            "DELETE" => "delete",
            "MOVE" => "move",
            "COPY" => "copy",
            _ => return Vec::new(),
        };
        let code = first_val(x, &["status_code", "statusCode", "status"]).as_i64();
        let state = match code {
            Some(401 | 403) => "refused",
            Some(202) => "intent",
            Some(200..=299) => "success",
            Some(400..=599) => "failed",
            _ => "intent",
        };
        let mut r = base(&ctx, op, state);
        enrich(&mut r, x);
        r["protocol"] = json!("rest");
        if op != "search" && !put_target(&mut r, c, x, true) {
            return vec![];
        }
        if op == "search" && state == "success" && r["count"] == 0 {
            r["miss"] = json!(true)
        }
        if code == Some(201) && op == "modify" {
            r["op"] = json!("create")
        }
        events.push(r)
    } else if !s(&ctx, "call").is_empty()
        && (x.get("result").is_some() || x.get("error").is_some())
        && x.get("op").is_none()
        && x.get("action").is_none()
    {
        let state = if matches!(x["error"]["code"].as_i64(), Some(401 | 403)) {
            "refused"
        } else if x["result"]["isError"] == true || !x["error"].is_null() {
            "failed"
        } else {
            "success"
        };
        events.push(base(&ctx, "returned", state))
    } else {
        return crate::trace::declaration(c, x);
    }
    for r in &mut events {
        r["client"] = c["actor"].clone();
        r["evidence"] = json!("declared");
        r["protocol"] = c["via"].clone();
        safeput(r, "handoff", s(x, "handoff"));
        safeput(r, "agent", s(x, "agent"));
    }
    events
}

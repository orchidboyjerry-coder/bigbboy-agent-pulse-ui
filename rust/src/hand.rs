//! Local session activity from whitelisted event metadata. Message content,
//! file names, call arguments and outputs do not enter the kernel.
use serde_json::Value;

pub(crate) fn event(input: &Value) -> Option<Value> {
    let kind = input[0].as_str()?;
    let tool = input[1].as_str()?;
    let status = input[2].as_str()?;
    let stop = input[3].as_str()?;
    let state = if matches!(kind, "error" | "tool_error" | "failure" | "turn_failed")
        || matches!(status, "error" | "failed" | "failure" | "denied")
    {
        "error"
    } else if matches!(kind, "abort" | "cancelled" | "turn_aborted")
        || matches!(status, "cancelled" | "canceled" | "aborted")
    {
        "cancelled"
    } else if matches!(kind, "approval" | "permission_request" | "permissionrequest")
        || matches!(status, "awaiting_approval" | "waiting" | "awaiting_confirmation")
    {
        "waiting"
    } else if matches!(kind, "complete" | "turn_complete" | "task_complete" | "stop")
        || matches!(stop, "end_turn" | "stop" | "stop_sequence")
    {
        "complete"
    } else if kind == "tool" {
        // A request is not a confirmed file operation.
        let ok = matches!(status, "success" | "succeeded" | "completed" | "done" | "ok");
        match tool {
            "bash" | "shell" | "run_shell_command" | "run_terminal_cmd" => "command",
            "read" | "read_file" | "read_many_files" | "view" if ok => "reading",
            "write" | "edit" | "multiedit" | "write_file" | "edit_file" | "replace"
            | "create_file" | "apply_patch" | "str_replace" if ok => "writing",
            _ => "thinking",
        }
    } else {
        match kind {
            "start" | "task_started" | "turn_started" | "user" | "assistant" | "gemini"
            | "reasoning" | "thinking" | "activity" | "progress" | "text" => "thinking",
            _ => "",
        }
    };
    Some(Value::from(state))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn writes_require_structured_success() {
        for (tool, status, expected) in [
            ("write", "", "thinking"),
            ("edit", "executing", "thinking"),
            ("write_file", "success", "writing"),
            ("edit", "failed", "error"),
            ("read_file", "success", "reading"),
            ("read_file", "awaiting_approval", "waiting"),
            ("bash", "success", "command"),
            ("unknown", "success", "thinking"),
        ] {
            assert_eq!(event(&json!(["tool", tool, status, ""])).unwrap(), expected);
        }
        assert_eq!(event(&json!(["assistant", "", "", "end_turn"])).unwrap(), "complete");
    }
}

//! The product catalog is independent of vault identities. Only booleans and public
//! product metadata cross the UI boundary; no command lines or authentication data.
use serde_json::{json, Value};

struct Adapter {
    id: &'static str,
    name: &'static str,
    process: &'static [&'static str],
    packages: &'static [&'static str],
    windows: &'static [&'static str],
    darwin: &'static [&'static str],
    linux: &'static [&'static str],
    session: Option<&'static str>,
}

const ADAPTERS: &[Adapter] = &[
    Adapter {
        id: "chatgpt", name: "ChatGPT", process: &["ChatGPT"],
        packages: &["OpenAI.ChatGPT-Desktop", "OpenAI.ChatGPT"],
        windows: &["local/Programs/ChatGPT/ChatGPT.exe", "local/OpenAI/ChatGPT/ChatGPT.exe", "programs/ChatGPT/ChatGPT.exe"],
        darwin: &["apps/ChatGPT.app/Contents/MacOS/ChatGPT", "home/Applications/ChatGPT.app/Contents/MacOS/ChatGPT"],
        linux: &["usr/bin/chatgpt", "opt/ChatGPT/chatgpt", "home/.local/bin/chatgpt"],
        session: None,
    },
    Adapter {
        id: "claude", name: "Claude", process: &["Claude"],
        packages: &["Anthropic.Claude", "Anthropic.Claude-Desktop", "Claude"],
        windows: &["local/AnthropicClaude/claude.exe", "local/Programs/Claude/Claude.exe", "programs/Claude/Claude.exe"],
        darwin: &["apps/Claude.app/Contents/MacOS/Claude", "home/Applications/Claude.app/Contents/MacOS/Claude"],
        linux: &["usr/bin/claude-desktop", "opt/Claude/claude-desktop", "home/.local/bin/claude-desktop"],
        session: None,
    },
    Adapter {
        id: "grok", name: "Grok", process: &["Grok Bot", "Grok", "Grok Desktop"],
        packages: &["xAI.Grok","xAI.Grok-Desktop"],
        windows: &["local/Programs/Grok Bot/Grok Bot.exe", "programs/Grok Bot/Grok Bot.exe",
            "local/Programs/Grok/Grok.exe", "local/xAI/Grok/Grok.exe", "programs/Grok/Grok.exe"],
        darwin: &["apps/Grok Bot.app/Contents/MacOS/Grok Bot", "home/Applications/Grok Bot.app/Contents/MacOS/Grok Bot",
            "apps/Grok.app/Contents/MacOS/Grok", "home/Applications/Grok.app/Contents/MacOS/Grok"],
        linux: &["opt/Grok Bot/Grok Bot", "usr/bin/grok-bot", "usr/bin/grok-desktop", "opt/Grok/grok", "home/.local/bin/grok-desktop"],
        session: None,
    },
    Adapter {
        id: "codex", name: "Codex", process: &["codex", "codex-app-server", "codex-x86_64", "codex-arm64"],
        packages: &["OpenAI.Codex"],
        windows: &["roaming/npm/codex.cmd", "local/Programs/Codex/Codex.exe", "home/.local/bin/codex.exe"],
        darwin: &["apps/Codex.app/Contents/MacOS/Codex", "home/Applications/Codex.app/Contents/MacOS/Codex", "opt/homebrew/bin/codex", "usr/local/bin/codex"],
        linux: &["usr/bin/codex","usr/local/bin/codex","home/.local/bin/codex", "home/.npm-global/bin/codex"],
        session: Some("codexHome/sessions"),
    },
    Adapter {
        id: "claude-code", name: "Claude Code", process: &["claude", "claude-code"],
        packages: &[],
        windows: &["home/.local/bin/claude.exe", "roaming/npm/claude.cmd", "home/.claude/local/claude.exe"],
        darwin: &["home/.local/bin/claude","home/.claude/local/claude","opt/homebrew/bin/claude","usr/local/bin/claude"],
        linux: &["home/.local/bin/claude","home/.claude/local/claude","usr/local/bin/claude","usr/bin/claude","home/.npm-global/bin/claude"],
        session: Some("claudeHome/projects"),
    },
    Adapter {
        id: "cursor", name: "Cursor", process: &["Cursor", "cursor-agent"],
        packages: &["Anysphere.Cursor"],
        windows: &["local/Programs/cursor/Cursor.exe","programs/Cursor/Cursor.exe", "home/.local/bin/cursor-agent.exe"],
        darwin: &["apps/Cursor.app/Contents/MacOS/Cursor","home/Applications/Cursor.app/Contents/MacOS/Cursor","home/.local/bin/cursor-agent"],
        linux: &["usr/bin/cursor", "opt/Cursor/cursor", "usr/share/cursor/cursor", "home/.local/bin/cursor", "home/.local/bin/cursor-agent", "home/Applications/Cursor.AppImage"],
        session: Some("home/.cursor/projects"),
    },
    Adapter {
        id: "gemini-cli", name: "Gemini CLI", process: &["gemini","gemini-cli"],
        packages: &[],
        windows: &["roaming/npm/gemini.cmd","home/.local/bin/gemini.exe"],
        darwin: &["opt/homebrew/bin/gemini","usr/local/bin/gemini","home/.local/bin/gemini"],
        linux: &["usr/bin/gemini","usr/local/bin/gemini","home/.npm-global/bin/gemini","home/.local/bin/gemini"],
        session: Some("geminiHome/tmp"),
    },
    Adapter {
        id:"windsurf",name:"Windsurf",process:&["Windsurf"],packages:&[],
        windows:&["local/Programs/Windsurf/Windsurf.exe"], darwin:&["apps/Windsurf.app/Contents/MacOS/Windsurf"],
        linux:&["usr/bin/windsurf"],session:Some("home/.codeium/windsurf")
    },
    Adapter {
        id:"aider",name:"Aider",process:&["aider"],packages:&[],
        windows:&["home/.local/bin/aider.exe"],darwin:&["home/.local/bin/aider","opt/homebrew/bin/aider"],
        linux:&["home/.local/bin/aider","usr/bin/aider"], session:Some("home")
    },
    Adapter {
        id:"opencode",name:"OpenCode",process:&["opencode"],packages:&[],
        windows:&["home/.opencode/bin/opencode.exe","roaming/npm/opencode.cmd"],darwin:&["home/.opencode/bin/opencode","opt/homebrew/bin/opencode"],
        linux:&["home/.opencode/bin/opencode","usr/bin/opencode"], session:Some("xdg/opencode")
    },
    Adapter {
        id:"copilot",name:"GitHub Copilot CLI",process:&["copilot-cli"],packages:&[],
        windows:&["roaming/npm/copilot.cmd","home/.local/bin/copilot.exe"],darwin:&["opt/homebrew/bin/copilot"],
        linux:&["home/.local/bin/copilot","usr/local/bin/copilot"], session:Some("home/.copilot/session-state")
    }
];

fn catalog(platform: &str) -> Value {
    Value::Array(ADAPTERS.iter().map(|a| {
        let files=match platform {
            "win32" => a.windows,
            "darwin" => a.darwin,
            "linux" => a.linux,
            _ => &[],
        };
        json!({"id":a.id, "name":a.name, "role": if a.session.is_some() {"hand"} else {"brain"},
            "files":files,"process":a.process,"packages":a.packages,"session":a.session})
    }).collect())
}

// In some Codex MSIX releases the desktop shell is named ChatGPT.exe.
// Package identity wins over that alias. A bare shell name is ambiguous.
fn openai_owner(image: &str, path: &str, product: &str) -> &'static str {
    let image = image.to_ascii_lowercase();
    let image = image.strip_suffix(".exe").unwrap_or(&image);
    if matches!(image, "codex" | "codex-app-server" | "codex-x86_64" | "codex-arm64") {
        return "codex";
    }
    if image != "chatgpt" {
        return "";
    }
    let file = path.replace('\\', "/").to_ascii_lowercase();
    let has_package = |id: &str| file.split('/').any(|part| part.starts_with(id));
    if has_package("openai.codex_") || product.eq_ignore_ascii_case("codex")
        || file.ends_with("/codex/chatgpt.exe") || file.ends_with("/codex/app/chatgpt.exe")
    {
        return "codex";
    }
    if has_package("openai.chatgpt-desktop_") || has_package("openai.chatgpt_") {
        return "chatgpt";
    }
    if !file.contains("/windowsapps/") && (file.ends_with("/chatgpt/chatgpt.exe")
        || file.ends_with("/chatgpt/app/chatgpt.exe") || product.eq_ignore_ascii_case("chatgpt"))
    {
        return "chatgpt";
    }
    ""
}

// Inspect the original icon once. A chromatic mark, even on a white tile,
// must keep its own colours. Fully transparent rasters use the generic icon.
fn icon_tone(pixels: &[u8]) -> u32 {
    let (mut weight, mut light) = (0u64, 0u64);
    for c in pixels.chunks_exact(4).filter(|c| c[3] >= 32) {
        let [r, g, b, a] = [c[0], c[1], c[2], c[3]];
        if r.max(g).max(b) - r.min(g).min(b) > 12 {
            return 0;
        }
        weight += u64::from(a);
        light += u64::from(g) * u64::from(a);
    }
    if weight == 0 { 2 } else { u32::from(light > weight * 165) }
}

#[no_mangle]
pub extern "C" fn host_icon_tone(len: usize) -> u32 {
    crate::bridge::bytes_mut(|v| icon_tone(v.get(..len).unwrap_or_default()))
}

fn status(a: &Value) -> Option<Value> {
    let enabled=a[0].as_bool()?;
    let manual=a[1].as_bool()?;
    let installed=a[2].as_bool()?;
    let running=a[3].as_bool()?;
    let session=a[4].as_bool()?;
    let active=a[5].as_bool()?;
    let pending=a[6].as_bool()?;
    // A user override is authoritative. A coincidentally running process must not
    // turn an empty or invalid folder into a successful manual match.
    let found=enabled && (installed || session || (!manual && running));
    let state=if !enabled { "disabled" }
        else if pending { "searching" }
        else if !found {"missing"}
        else if running || (session && active) {"connected"}
        else {"offline"};
    Some(json!([found,state]))
}

pub(crate) fn plan(op:&str, a:&Value) -> Option<Value> {
    match op {
        "host-list" => Some(catalog(a.as_str()?)),
        "host-facts" => status(a),
        "openai-owner" => Some(json!(openai_owner(a[0].as_str()?, a[1].as_str()?, a[2].as_str().unwrap_or("")))),
        _=>None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn product_definitions_cover_desktop_platforms() {
        for os in ["win32","darwin","linux"] {
            let entries=catalog(os);
            let list=entries.as_array().unwrap();
            for entry in list { assert!(!entry["files"].as_array().unwrap().is_empty()); }
            let ids:std::collections::HashSet<_>=list.iter().map(|e|e["id"].as_str().unwrap()).collect();
            assert_eq!(ids.len(),list.len());
            assert!(ids.contains("codex"));
        }
    }
    #[test]
    fn desktop_shell_follows_its_package_when_both_products_are_installed() {
        let entries = catalog("win32");
        let codex = entries.as_array().unwrap().iter()
            .filter(|row| row["packages"].as_array().unwrap().contains(&json!("OpenAI.Codex")))
            .map(|row| (&row["id"], &row["role"])).collect::<Vec<_>>();
        assert_eq!(codex, [(&json!("codex"), &json!("hand"))]);
        let alias = r"C:\Program Files\WindowsApps\OpenAI.Codex_1_x64__test\app\ChatGPT.exe";
        assert_eq!(openai_owner("ChatGPT", alias, "ChatGPT"), "codex");
        assert_eq!(openai_owner("ChatGPT", &alias.replace("Codex", "ChatGPT-Desktop"), ""), "chatgpt");
        assert_eq!(openai_owner("ChatGPT", &alias.replace("Codex", "CodexPrimaryRuntime"), ""), "");
        assert_eq!(openai_owner("ChatGPT", "", ""), "");
        assert_eq!(openai_owner("ChatGPT", "D:/Programs/ChatGPT/ChatGPT.exe", ""), "chatgpt");
        assert_eq!(openai_owner("codex.exe", "", ""), "codex");
    }

    #[test]
    fn user_override_and_disabled_hosts_have_priority() {
        for (input,expected) in [
            ([true,true,false,true,false,false,false],json!([false,"missing"])),
            ([true,false,false,true,false,false,false],json!([true,"connected"])),
            ([false,false,true,true,true,true,false],json!([false,"disabled"])),
            ([true,false,true,false,false,false,false],json!([true,"offline"])),
            ([true,false,false,false,true,false,true],json!([true,"searching"])),
            ([true,true,false,false,true,true,false],json!([true,"connected"])),
        ] { assert_eq!(status(&json!(input)),Some(expected)); }
    }
}

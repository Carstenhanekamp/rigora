// Opens a project file in an editor (decision 0010). Never with the OS default app: on Windows that
// runs .js files through Windows Script Host.
use std::path::{Component, Path, PathBuf};
use std::process::Command;

// `file` is an index path: relative, `/`-separated, inside `root`. Anything else is refused.
fn resolve(root: &str, file: &str) -> Result<PathBuf, String> {
    let root = Path::new(root).canonicalize().map_err(|e| e.to_string())?;
    let rel = Path::new(file);
    if file.is_empty() || !rel.components().all(|c| matches!(c, Component::Normal(_))) {
        return Err(format!("Not a project path: {file}"));
    }
    let path = root.join(file.split('/').collect::<PathBuf>()).canonicalize().map_err(|e| e.to_string())?;
    if !path.starts_with(&root) || !path.is_file() {
        return Err(format!("Not a file in the project: {file}"));
    }
    Ok(path)
}

// Waits for launchers that hand off and return (open, code); `wait: false` for an editor that stays open (Notepad).
fn run(program: &str, args: &[&std::ffi::OsStr], wait: bool) -> bool {
    let mut cmd = Command::new(program);
    cmd.args(args);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: no console flash for code.cmd
    }
    if wait {
        cmd.status().map(|s| s.success()).unwrap_or(false)
    } else {
        cmd.spawn().is_ok()
    }
}

// An empty `file` is the project folder itself (Open in editor on Overzicht, plan 0037).
fn folder(root: &str) -> Result<PathBuf, String> {
    let path = Path::new(root).canonicalize().map_err(|e| e.to_string())?;
    if !path.is_dir() {
        return Err(format!("Not a folder: {root}"));
    }
    Ok(path)
}

// `vscode://file<path>:<line>` for macOS's `open`: each path segment percent-encoded (spaces, `#`, `%`, `?`,
// non-ASCII as UTF-8 bytes), the `/` between them kept.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn vscode_url(path: &str, line: u32) -> String {
    let mut url = String::from("vscode://file");
    for b in path.bytes() {
        if b.is_ascii_alphanumeric() || b"/-._~".contains(&b) {
            url.push(b as char);
        } else {
            url.push_str(&format!("%{b:02X}"));
        }
    }
    url.push_str(&format!(":{line}"));
    url
}

// `<path>:<line>` for `code -g`.
#[cfg_attr(target_os = "macos", allow(dead_code))]
fn at_line(path: &Path, line: u32) -> std::ffi::OsString {
    let mut arg = path.as_os_str().to_os_string();
    arg.push(format!(":{line}"));
    arg
}

// `line` (1-based, plan 0067) opens the file at that line in VS Code; other editors open the file without it.
#[tauri::command]
pub async fn open_in_editor(root: String, file: String, line: Option<u32>) -> Result<(), String> {
    let is_folder = file.is_empty();
    let path = if is_folder { folder(&root)? } else { resolve(&root, &file)? };
    let line = line.filter(|&l| l > 0 && !is_folder);
    // canonicalize gives `\\?\C:\...` on Windows, which editors do not all accept.
    #[cfg(target_os = "windows")]
    let path = {
        let s = path.to_string_lossy();
        PathBuf::from(match (s.strip_prefix(r"\\?\UNC\"), s.strip_prefix(r"\\?\")) {
            (Some(share), _) => format!(r"\\{share}"),
            (None, Some(local)) => local.to_string(),
            _ => s.to_string(),
        })
    };
    let p = path.as_os_str();
    // A folder has no text-editor fallback: without VS Code it is shown in the file manager. At a line: VS Code's
    // URL handler; when `open` fails (no VS Code), as before without the line.
    #[cfg(target_os = "macos")]
    let opened = line.is_some_and(|l| run("open", &[vscode_url(&path.to_string_lossy(), l).as_ref()], true))
        || run("open", &["-b".as_ref(), "com.microsoft.VSCode".as_ref(), p], true)
        || (!is_folder && run("open", &["-t".as_ref(), p], true));
    // -g is for file:line; a folder is opened as it is.
    #[cfg(target_os = "windows")]
    let opened = if is_folder {
        run("code.cmd", &[p], true)
    } else {
        let target = line.map_or_else(|| p.to_os_string(), |l| at_line(&path, l));
        run("code.cmd", &["-g".as_ref(), target.as_os_str()], true) || run("notepad.exe", &[p], false)
    };
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let opened = if is_folder {
        run("code", &[p], true)
    } else {
        let target = line.map_or_else(|| p.to_os_string(), |l| at_line(&path, l));
        run("code", &["-g".as_ref(), target.as_os_str()], true)
    };
    if opened {
        return Ok(());
    }
    tauri_plugin_opener::reveal_item_in_dir(&path).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::{at_line, folder, resolve, vscode_url};
    use std::path::Path;

    #[test]
    fn refuses_paths_outside_the_project() {
        let root = env!("CARGO_MANIFEST_DIR");
        assert!(resolve(root, "Cargo.toml").is_ok());
        assert!(resolve(root, "src/main.rs").is_ok());
        assert!(resolve(root, "../package.json").is_err());
        assert!(resolve(root, "/etc/hosts").is_err());
        assert!(resolve(root, "").is_err());
        assert!(resolve(root, "src").is_err()); // a folder
    }

    #[test]
    fn opens_only_an_existing_folder_as_the_project() {
        let root = env!("CARGO_MANIFEST_DIR");
        assert!(folder(root).is_ok());
        assert!(folder(&format!("{root}/Cargo.toml")).is_err());
        assert!(folder(&format!("{root}/missing")).is_err());
    }

    #[test]
    fn encodes_each_segment_of_a_vscode_link() {
        assert_eq!(vscode_url("/Users/me/shop/app/page.tsx", 12), "vscode://file/Users/me/shop/app/page.tsx:12");
        assert_eq!(vscode_url("/Users/me/my shop/app/(shop)/[slug]/page.tsx", 3), "vscode://file/Users/me/my%20shop/app/%28shop%29/%5Bslug%5D/page.tsx:3");
        assert_eq!(vscode_url("/a/#1/50%/what?.ts", 1), "vscode://file/a/%231/50%25/what%3F.ts:1");
        assert_eq!(vscode_url("/Users/zoë/café.ts", 7), "vscode://file/Users/zo%C3%AB/caf%C3%A9.ts:7");
    }

    #[test]
    fn adds_the_line_for_code_g() {
        assert_eq!(at_line(Path::new("/p/app/page.tsx"), 9), "/p/app/page.tsx:9");
    }
}

// Opens a web page (a DNS provider's dashboard, a pull request, Payload's admin) in the default browser. Only https,
// or http on localhost with a port (the project's dev server), so a value from a project file can never start a
// program or open a local file.
#[tauri::command]
pub async fn open_url(url: String) -> Result<(), String> {
    if !web_address(&url) {
        return Err(format!("Not a web address: {url}"));
    }
    tauri_plugin_opener::open_url(url, None::<&str>).map_err(|e| e.to_string())
}

// Verder in Claude Code (plan 0049): a new session in Claude's app or a terminal, with the prompt filled in. Claude Code
// sends nothing by itself. Only these two links, so no other program can be started this way.
#[tauri::command]
pub async fn open_claude(url: String) -> Result<(), String> {
    if !claude_link(&url) {
        return Err("Not a Claude Code link".into());
    }
    tauri_plugin_opener::open_url(url, None::<&str>).map_err(|e| e.to_string())
}

fn claude_link(url: &str) -> bool {
    let known = url.starts_with("claude://code/new?") || url.starts_with("claude-cli://open?");
    // The folder and the prompt are percent-encoded, so nothing else belongs in it.
    known && url.chars().all(|c| c.is_ascii_alphanumeric() || "-_.!~*'()%:/?&=".contains(c))
}

fn web_address(url: &str) -> bool {
    if url.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return false;
    }
    if url.starts_with("https://") {
        return true;
    }
    let rest = ["http://localhost:", "http://127.0.0.1:"].iter().find_map(|p| url.strip_prefix(p));
    rest.is_some_and(|r| {
        let port = r.split('/').next().unwrap_or("");
        !port.is_empty() && port.chars().all(|c| c.is_ascii_digit())
    })
}

#[cfg(test)]
mod url_tests {
    use super::{claude_link, web_address};

    #[test]
    fn opens_only_claude_code_links() {
        assert!(claude_link("claude://code/new?folder=%2FUsers%2Fme%2Fa%20b&q=Ga%20verder"));
        assert!(claude_link("claude-cli://open?cwd=C%3A%5Cwerk&q=x"));
        assert!(!claude_link("claude://code/resume?session=x"));
        assert!(!claude_link("https://example.com"));
        assert!(!claude_link("claude-cli://open?q=a b"));
        assert!(!claude_link("claude-cli://open?q=a\"&calc"));
    }

    #[test]
    fn opens_only_web_pages() {
        assert!(web_address("https://example.com/a"));
        assert!(web_address("http://localhost:3000/admin/collections/posts/1"));
        assert!(web_address("http://127.0.0.1:3000"));
        assert!(!web_address("http://localhost:3000@evil.example"));
        assert!(!web_address("http://example.com"));
        assert!(!web_address("file:///etc/hosts"));
        assert!(!web_address("https://a b"));
    }
}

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

fn run(program: &str, args: &[&std::ffi::OsStr]) -> bool {
    Command::new(program).args(args).status().map(|s| s.success()).unwrap_or(false)
}

#[tauri::command]
pub async fn open_in_editor(root: String, file: String) -> Result<(), String> {
    let path = resolve(&root, &file)?;
    // canonicalize gives `\\?\C:\...` on Windows, which editors do not all accept.
    #[cfg(target_os = "windows")]
    let path = PathBuf::from(path.to_string_lossy().strip_prefix(r"\\?\").map(String::from).unwrap_or_else(|| path.to_string_lossy().into_owned()));
    let p = path.as_os_str();
    #[cfg(target_os = "macos")]
    let opened = run("open", &["-b".as_ref(), "com.microsoft.VSCode".as_ref(), p]) || run("open", &["-t".as_ref(), p]);
    #[cfg(target_os = "windows")]
    let opened = run("code.cmd", &["-g".as_ref(), p]) || run("notepad.exe", &[p]);
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let opened = run("code", &["-g".as_ref(), p]);
    if opened {
        return Ok(());
    }
    tauri_plugin_opener::reveal_item_in_dir(&path).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::resolve;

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
}

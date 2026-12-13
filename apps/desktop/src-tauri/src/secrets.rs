// Credentials in the OS keychain (AGENTS.md 6): macOS Keychain, Windows Credential Manager, Secret Service on Linux.
// Same commands as PR #24 (secret.rs), which replaces this file when merged. Every entry sits under the service "rigora", so the UI can only reach Rigora's own entries.
use keyring::{Entry, Error};

const SERVICE: &str = "rigora";

fn entry(name: &str) -> Result<Entry, String> {
    if name.is_empty() || name.len() > 200 || name.chars().any(char::is_control) {
        return Err("Invalid key".into());
    }
    Entry::new(SERVICE, name).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn secret_get(name: String) -> Result<Option<String>, String> {
    match entry(&name)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub async fn secret_set(name: String, value: String) -> Result<(), String> {
    entry(&name)?.set_password(&value).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn secret_delete(name: String) -> Result<(), String> {
    match entry(&name)?.delete_credential() {
        Ok(()) | Err(Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

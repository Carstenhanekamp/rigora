// Secrets in the OS keychain (AGENTS.md section 6, decision 0022): macOS Keychain, Windows Credential Manager,
// Secret Service on Linux. Never in files or the local database.
const SERVICE: &str = "rigora";

fn entry(name: &str) -> Result<keyring::Entry, String> {
    if name.is_empty() || name.len() > 200 || name.chars().any(char::is_control) {
        return Err("Ongeldige naam voor een geheim".into());
    }
    keyring::Entry::new(SERVICE, name).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn secret_get(name: String) -> Result<Option<String>, String> {
    match entry(&name)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub async fn secret_set(name: String, value: String) -> Result<(), String> {
    if value.is_empty() {
        return Err("Leeg geheim".into());
    }
    entry(&name)?.set_password(&value).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn secret_delete(name: String) -> Result<(), String> {
    match entry(&name)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

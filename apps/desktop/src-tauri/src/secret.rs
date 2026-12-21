// Secrets in the OS keychain (AGENTS.md section 6, decision 0022): macOS Keychain, Windows Credential Manager,
// Secret Service on Linux. Never in files or the local database.
const SERVICE: &str = "rigora";

fn entry(name: &str) -> Result<keyring::Entry, String> {
    if name.is_empty() || name.len() > 200 || name.chars().any(char::is_control) {
        return Err("Invalid secret name".into());
    }
    keyring::Entry::new(SERVICE, name).map_err(|e| e.to_string())
}

fn read(e: &keyring::Entry) -> Result<Option<String>, String> {
    match e.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

fn remove(e: &keyring::Entry) -> Result<(), String> {
    match e.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

// macOS asks for the login password per item and per read, and again after every rebuild (new code signature).
// So there all secrets share one item, read once per run: one prompt instead of one per key and per read.
// Not on Windows: Credential Manager caps an item at 2.5 KB and does not prompt anyway.
#[cfg(target_os = "macos")]
mod store {
    use super::{entry, read, remove};
    use std::collections::BTreeMap;
    use std::sync::Mutex;

    pub const VAULT: &str = "vault"; // packages/adapters/src/visitors.ts reads the same item for `rigora mcp`
    type Map = BTreeMap<String, String>;
    static CACHE: Mutex<Option<Map>> = Mutex::new(None);

    // Holds the lock while the keychain prompts, so parallel reads wait for the one prompt instead of each asking.
    fn with<T>(f: impl FnOnce(&mut Map) -> Result<T, String>) -> Result<T, String> {
        let mut cache = CACHE.lock().map_err(|e| e.to_string())?;
        if cache.is_none() {
            *cache = Some(match read(&entry(VAULT)?)? {
                Some(json) => serde_json::from_str(&json).map_err(|e| e.to_string())?,
                None => Map::new(),
            });
        }
        f(cache.as_mut().unwrap())
    }

    // Writes first, then updates the cache, so a failed write leaves both as they were.
    fn commit(map: &mut Map, change: impl FnOnce(&mut Map)) -> Result<(), String> {
        let mut next = map.clone();
        change(&mut next);
        let json = serde_json::to_string(&next).map_err(|e| e.to_string())?;
        entry(VAULT)?.set_password(&json).map_err(|e| e.to_string())?;
        *map = next;
        Ok(())
    }

    pub fn get(name: &str) -> Result<Option<String>, String> {
        with(|map| {
            if let Some(value) = map.get(name) {
                return Ok(Some(value.clone()));
            }
            // An item from before the vault moves in on its first read.
            let old = entry(name)?;
            let Some(value) = read(&old)? else { return Ok(None) };
            commit(map, |m| {
                m.insert(name.into(), value.clone());
            })?;
            let _ = remove(&old); // the vault has it now; a leftover is harmless
            Ok(Some(value))
        })
    }

    pub fn set(name: &str, value: &str) -> Result<(), String> {
        entry(name)?; // validates the name
        with(|map| commit(map, |m| {
            m.insert(name.into(), value.into());
        }))
    }

    pub fn delete(name: &str) -> Result<(), String> {
        remove(&entry(name)?)?;
        with(|map| if map.contains_key(name) { commit(map, |m| { m.remove(name); }) } else { Ok(()) })
    }
}

#[cfg(not(target_os = "macos"))]
mod store {
    use super::{entry, read, remove};

    pub fn get(name: &str) -> Result<Option<String>, String> {
        read(&entry(name)?)
    }

    pub fn set(name: &str, value: &str) -> Result<(), String> {
        entry(name)?.set_password(value).map_err(|e| e.to_string())
    }

    pub fn delete(name: &str) -> Result<(), String> {
        remove(&entry(name)?)
    }
}

#[tauri::command]
pub async fn secret_get(name: String) -> Result<Option<String>, String> {
    store::get(&name)
}

#[tauri::command]
pub async fn secret_set(name: String, value: String) -> Result<(), String> {
    if value.is_empty() {
        return Err("Leeg geheim".into());
    }
    store::set(&name, &value)
}

#[tauri::command]
pub async fn secret_delete(name: String) -> Result<(), String> {
    store::delete(&name)
}

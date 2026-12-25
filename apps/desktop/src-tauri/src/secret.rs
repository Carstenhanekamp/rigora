// Secrets in the OS keychain (AGENTS.md section 6, decision 0022): macOS Keychain, Windows Credential Manager,
// Secret Service on Linux. Never in files or the local database.
const SERVICE: &str = if cfg!(test) { "rigora-test" } else { "rigora" };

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

    fn load() -> Result<Map, String> {
        match read(&entry(VAULT)?)? {
            Some(json) => serde_json::from_str(&json).map_err(|e| e.to_string()),
            None => Ok(Map::new()),
        }
    }

    // Holds the lock while the keychain prompts, so parallel reads wait for the one prompt instead of each asking.
    fn with<T>(f: impl FnOnce(&mut Map) -> Result<T, String>) -> Result<T, String> {
        let mut cache = CACHE.lock().map_err(|e| e.to_string())?;
        if cache.is_none() {
            *cache = Some(load()?);
        }
        f(cache.as_mut().unwrap())
    }

    // Changes a fresh copy, so a key that a second running app saved is kept. The cache follows only after the write.
    // shortcut: two apps saving at the same instant can still lose one key; needs a lock file if that ever happens.
    fn commit(map: &mut Map, change: impl FnOnce(&mut Map)) -> Result<(), String> {
        let mut next = load()?;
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
            // An item from before the vault is copied in on its first read. It stays, because older builds only know that one.
            let Some(old) = read(&entry(name)?)? else { return Ok(None) };
            commit(map, |m| {
                m.entry(name.into()).or_insert(old); // a second app may have saved a newer value
            })?;
            Ok(map.get(name).cloned())
        })
    }

    pub fn set(name: &str, value: &str) -> Result<(), String> {
        entry(name)?; // validates the name
        with(|map| commit(map, |m| {
            m.insert(name.into(), value.into());
        }))
    }

    #[cfg(test)]
    pub fn restart() {
        *CACHE.lock().unwrap() = None;
    }

    pub fn delete(name: &str) -> Result<(), String> {
        remove(&entry(name)?)?;
        with(|map| commit(map, |m| {
            m.remove(name);
        }))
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

// Talks to the real login keychain under its own service name: `cargo test -- --ignored`.
#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;

    struct Clean;
    impl Drop for Clean {
        fn drop(&mut self) {
            for name in ["vault", "old", "new", "other"] {
                let _ = entry(name).and_then(|e| remove(&e));
            }
        }
    }

    #[test]
    #[ignore]
    fn vault_round_trip() {
        let _clean = Clean;
        entry("old").unwrap().set_password("a").unwrap();
        assert_eq!(store::get("missing").unwrap(), None);
        // Parallel first reads of an item from before the vault.
        let reads: Vec<_> = (0..5).map(|_| std::thread::spawn(|| store::get("old").unwrap())).collect();
        for r in reads {
            assert_eq!(r.join().unwrap().as_deref(), Some("a"));
        }
        assert_eq!(read(&entry("old").unwrap()).unwrap().as_deref(), Some("a")); // older builds still find it
        store::set("new", "b-\u{e9}").unwrap();
        store::restart();
        assert_eq!(store::get("old").unwrap().as_deref(), Some("a"));
        assert_eq!(store::get("new").unwrap().as_deref(), Some("b-\u{e9}"));
        store::delete("old").unwrap();
        store::restart();
        assert_eq!(store::get("old").unwrap(), None);
        assert_eq!(read(&entry("old").unwrap()).unwrap(), None);
        // A second copy of the app saves keys while this one has the vault cached.
        entry("old").unwrap().set_password("stale").unwrap();
        entry("vault").unwrap().set_password(r#"{"new":"b","old":"newer","other":"c"}"#).unwrap();
        assert_eq!(store::get("old").unwrap().as_deref(), Some("newer"));
        entry("vault").unwrap().set_password(r#"{"new":"b","other":"c2"}"#).unwrap();
        store::set("new", "d").unwrap();
        store::restart();
        assert_eq!(store::get("other").unwrap().as_deref(), Some("c2"));
        assert_eq!(store::get("new").unwrap().as_deref(), Some("d"));
    }
}

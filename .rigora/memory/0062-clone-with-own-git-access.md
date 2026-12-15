# 0062 Onboarding clones with the user's own Git access

Date: 2026-12-15

## Choice
*Repository clonen* runs `git clone` with whatever access git already has on this computer (SSH key, credential helper, `gh auth`). No prompts: `GIT_TERMINAL_PROMPT=0` and ssh in BatchMode, like the other Git calls. When access is denied the screen says so in one line. For the clone also `GCM_INTERACTIVE=never` and an empty `GIT_ASKPASS`, so Git Credential Manager on Windows cannot open a window; a `core.sshCommand` the user set is kept. The folder name is the last part of the URL and can never be a path (no `\`, `..` or characters Windows refuses).

## Left out of the board for now
- **Deploy key**: generating a key pair is cheap, but git needs the private key as a file for ssh, so keeping it only in the keychain (AGENTS.md section 6) needs an ssh wrapper. Later.
- **Token**: needs a credential helper or askpass script that reads the keychain. Later.
- **GitHub-account via an app**: needs a GitHub app and a sign-in service; not in this repo.
- **Nieuw vanaf recept**: there are no project starters yet (`recipes/` holds package recipes).
- **Naam** and **Klant**: the name comes from `package.json` (or the folder) everywhere in the app; a separate name needs its own storage. *Klant* is the agency edition.
- **Unknown SSH hosts** are not accepted automatically (no `accept-new`): the user connects once in a terminal, so Rigora never writes `known_hosts` on its own.

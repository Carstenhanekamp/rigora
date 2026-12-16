# 0036 Content reaches production and staging Payload over https

Date: 2026-12-15

## Choice
The Content screen (plan 0034) reads and saves records on the dev server, as Blog does, and also on production and staging: the environments in Hosting with an `https://` address, whose origin runs Payload. The board asks for this switch. Blog and all MCP tools stay on localhost (decision 0024). Since decision 0081 Blog has the switch too.

## Guard rails
- Only https, only addresses the user put in Hosting (`.rigora/config.json`), only Payload's REST API, so its own access rules, hooks and validation apply.
- The login of a hosted Payload is kept in the OS keychain per project and origin. When the address in the config changes (for example in a pull request), the old login is never sent to the new address; the user signs in again and sees where.
- Only public names: no IP literals, `localhost` or local-network names, since anyone can commit the address.
- The user confirms a hosted address once per computer (kept in the app's local storage, outside the repo) before Rigora asks for a login there.
- Every call from the screen carries the address its login was given for; when the config now says another address, the sidecar refuses and the screen asks for a new login.
- Before a login is sent, `/api/access` must list every collection of the project.
- Buttons say where a save goes: *Opslaan op productie*.
- Every write is a click on *Opslaan*.

## Options
- Localhost only (as Blog): safe, but the board's *Productie | Staging* switch would have nothing to show, and production content is what the user wants to edit.
- Hosted over https with a login per origin (chosen).
- Direct database access: skips Payload's rules (rejected in 0024 too).

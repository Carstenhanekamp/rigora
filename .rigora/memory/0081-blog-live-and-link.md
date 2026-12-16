# 0081 Blog reaches production too, and Rigora finds the live Payload itself

Date: 2026-12-16

## Choice
Blog gets the same *Lokaal | Productie | Staging* switch as Content, with every guard rail of decision 0036. That replaces "Blog stays on localhost" there; all MCP tools still do.

Without a production address in Hosting, the sidecar asks the project's own domains (Domeinen, https, public names) for their collections, without a login. When one has every collection of the project, Content and Blog offer to connect it. The click saves the address as production in Hosting, and counts as trusting the address on this computer, because the button names it. A redirect is followed once, within the same domain (`example.com` to `www.example.com`).

## Why
- The user asked for it: the posts people read are on the live site, and nobody guessed that Hosting was the place to connect it.
- Claude's buttons on Blog name a post by its id. The same id can be another post on production, so they show only on the dev server.

## How Payload 3 answers
Checked against Payload 3.86's own code:
- A collection a visitor may do nothing with is missing from `/api/access`. So "has every collection" (also the check of decision 0036 before a login) counts a missing one as present when its own address answers 401 or 403 with Payload's errors; an unknown one gives 404.
- For an account with all rights the fields of a collection are only `true`. Whether it has drafts then comes from a query on `_status`: 400 means the field does not exist. Without this, Blog would offer only a live save.

## Options
- Connect without a click: an address from a file in the repo would become a place for a login unseen.
- A form for the address on Content: Hosting already has it.

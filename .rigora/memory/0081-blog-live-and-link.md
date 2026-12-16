# 0081 Blog reaches production too, and Rigora finds the live Payload itself

Date: 2026-12-16

## Choice
Blog gets the same *Lokaal | Productie | Staging* switch as Content, with every guard rail of decision 0036. That replaces "Blog stays on localhost" there; all MCP tools still do.

Without a production address in Hosting, the sidecar asks the project's own domains (Domeinen, https, public names) for `/api/access`, without a login. When one lists every collection of the project, Content and Blog offer to connect it. The click saves the address as production in Hosting, and counts as trusting the address on this computer, because the button names it. A redirect is followed once, within the same domain (`example.com` to `www.example.com`).

## Why
- The user asked for it: the posts people read are on the live site, and nobody guessed that Hosting was the place to connect it.
- Claude's buttons on Blog name a post by its id. The same id can be another post on production, so they show only on the dev server.

## Options
- Connect without a click: an address from a file in the repo would become a place for a login unseen.
- A form for the address on Content: Hosting already has it.

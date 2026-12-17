# MCP en AI-tools

Which `rigora_` tools an AI tool gets in this project, and which AI tools are connected.

## The screen

- **Claude Code, Codex, Cursor**: *Verbonden* with the last tool call, *Verbinden* when the tool is installed but not connected, *Niet gevonden* when it is not installed. Claude Code also shows *Niet ingelogd* with *Inloggen* when its own login is missing (`claude auth status`): *Naar Claude* starts Claude Code and needs it. *Inloggen* runs `claude auth login`, which opens the sign-in in your browser and waits up to 5 minutes.
- **Tools**: every tool with its screen and the size of its answer. The profile switch (*Ontwerpen*, *Bouwen*, *Uitrollen*) picks the default set; a switch per tool changes it for that profile.
- **Contextbudget**: active tools against the advised maximum of 15. More tools make an agent worse, not better.
- **Diensten**: what the MCP tools reach beyond the project's files.
  - GitHub, through the `gh` CLI: *Gekoppeld*, or *Fout* when `gh` is not installed or not signed in.
  - Then each host an environment of the project uses, as on Hosting: *In gebruik*. The environments come from `.rigora/config.json`; `vercel.json`, `.vercel/project.json` or `amplify.yml` only count when no production environment is configured. A homeserver without an address is *Fout*, since Rigora checks it through that address; *Oplossen* opens Hosting. With no host, one row *Geen host* with *Koppelen*, which opens Hosting, where *Nieuw doel* adds one.
  - Rigora keeps no host token, so there is nothing to disconnect here; *Verwijderen* on Hosting removes an environment (decision 0070).
  - Aikido is not listed: its findings come in through its own MCP server and `rigora_security_report` (see Beveiliging).
- **Andere AI-tool**: for a tool without a *Verbinden* button (Claude Desktop, for example). Shows the server entry as JSON to put under `mcpServers` in that tool's MCP settings, with *Kopiëren*.

## Profiles

| Profile | On by default |
|---|---|
| Ontwerpen | project info, structure, components, issues, memory (read and log), database schema, workflow, tasks, blog, content, visitors, packages |
| Bouwen | project info, structure, components, issues, git, memory (read and log), security (list and report), database schema, hosting, workflow, tasks, findability, packages |
| Uitrollen | project info, issues, git, memory, security, hosting, workflow, tasks, domains, findability, visitors |

No profile turns on more than 15 tools (decision 0068). `rigora_blog_draft` and `rigora_content_draft` write drafts in Payload and are off in every profile until you switch them on.

The profile and the switches are stored in `.rigora/config.json` under `mcp`, so the whole team shares them through Git. An AI tool picks up a change the next time it starts the MCP server. `RIGORA_PROFILE=ship rigora mcp` overrides the profile for one client.

Started in a folder that is no app itself, with one Next.js app in a subfolder, the server uses that subfolder, the same as the app does (decision 0078).

## Connecting

Rigora uses each tool's own CLI (decision 0012):

- Claude Code: `claude mcp add --scope local rigora -- <rigora> mcp <project>`, for you and this project only.
- Codex: `codex mcp add rigora -- <rigora> mcp`; Codex starts it in the folder you work in.
- Cursor has no CLI, so Rigora adds one `rigora` entry to `~/.cursor/mcp.json` with `${workspaceFolder}` as the project. A file it cannot read is left alone.

Every tool call is noted in Rigora's cache folder (`mcp-calls.json`), which gives *Laatste aanroep*.

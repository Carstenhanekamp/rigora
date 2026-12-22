# MCP and AI tools

Which `rigora_` tools an AI tool gets in this project, and which AI tools are connected.

## The screen

- **Claude Code, Codex, Cursor**: *Connected* with the last tool call, *Connect* when the tool is installed but not connected, *Not found* when it is not installed. Claude Code also shows *Not signed in* with *Sign in* when its own login is missing (`claude auth status`). When it is connected, the card shows how to find the commands. *Sign in* runs `claude auth login`, which opens the sign-in in your browser and waits up to 5 minutes.
- **Tools**: every tool with its screen and the size of its answer. The profile switch (*Design*, *Build*, *Ship*) picks the default set; a switch per tool changes it for that profile.
- **Context budget**: active tools against the advised maximum of 15. More tools make an agent worse, not better.
- **Services**: what the MCP tools reach beyond the project's files.
  - GitHub, through the `gh` CLI: *Connected*, or *Error* when `gh` is not installed or not signed in.
  - Then each host an environment of the project uses, as on Hosting: *In use*. The environments come from `.rigora/config.json`; `vercel.json`, `.vercel/project.json` or `amplify.yml` only count when no production environment is configured. A homeserver without an address is *Error*, since Rigora checks it through that address; *Fix* opens Hosting. With no host, one row *No host* with *Connect*, which opens Hosting, where *New target* adds one.
  - Rigora keeps no host token, so there is nothing to disconnect here; *Delete* on Hosting removes an environment (decision 0070).
  - Aikido is not listed: its findings come in through its own MCP server and `rigora_security_report` (see Security).
- **Other AI tool**: for a tool without a *Connect* button (Claude Desktop, for example). Shows the server entry as JSON to put under `mcpServers` in that tool's MCP settings, with *Copy*.

## Profiles

| Profile | On by default |
|---|---|
| Design | project info, structure, components, issues, memory (read and log), database schema, workflow, tasks, blog, content, visitors, packages |
| Build | project info, structure, components, issues, git, memory (read and log), security (list and report), database schema, workflow, tasks, check, findability, packages |
| Ship | project info, issues, git, memory, security, hosting, workflow, tasks, check, domains, findability, visitors |

No profile turns on more than 15 tools (decision 0068). `rigora_blog_draft` and `rigora_content_draft` write drafts in Payload and are off in every profile until you switch them on.

The profile and the switches are stored in `.rigora/config.json` under `mcp`, so the whole team shares them through Git. An AI tool picks up a change the next time it starts the MCP server. `RIGORA_PROFILE=ship rigora mcp` overrides the profile for one client.

Started in a folder that is no app itself, with one Next.js app in a subfolder, the server uses that subfolder, the same as the app does (decision 0078).

## Slash commands

In Claude Code, type `/rigora` in a connected project to see them all (plan 0071). Each command looks first and tells you what it found. What you type after it is what your agent does with it, for example `/mcp__rigora__fix the missing sitemap`. The menu shows a command as `/rigora:fix`; choose it with Tab and Claude Code fills in the full name, which is also what you type by hand.

| Command | What it does | Tools that must be on |
|---|---|---|
| `/mcp__rigora__issues` | What Rigora found in this project, worst first | `rigora_list_issues` |
| `/mcp__rigora__fix` | Fix what you type after it, or the worst issue, checked by Rigora | `rigora_list_issues`, `rigora_task`, `rigora_check` |
| `/mcp__rigora__feature` | A plan first, then build what you type after it | `rigora_task`, `rigora_check` |
| `/mcp__rigora__check` | Rigora's checks on the last commit of this branch | `rigora_check` |
| `/mcp__rigora__tasks` | What is running and what waits for you | `rigora_task` |
| `/mcp__rigora__structure` | How the app is put together, or one page of it | `rigora_project_info`, `rigora_get_structure` |
| `/mcp__rigora__components` | What can be reused and which ones are copies | `rigora_list_components` |
| `/mcp__rigora__database` | The tables and how they connect | `rigora_get_db_schema` |
| `/mcp__rigora__git` | Branches, pull requests and failing builds | `rigora_git` |
| `/mcp__rigora__memory` | Look up a decision, or record what you type after it | `rigora_read_memory`, `rigora_log_decision` |
| `/mcp__rigora__security` | Leaked keys, vulnerable packages and unsafe code | `rigora_list_security_issues` |
| `/mcp__rigora__security-review` | Let your agent look for security problems itself | `rigora_report_security_findings` |
| `/mcp__rigora__findability` | How well search engines and AI find the site | `rigora_findability` |
| `/mcp__rigora__domains` | DNS, certificates, expiry dates and email records | `rigora_check_domains` |
| `/mcp__rigora__hosting` | Get an environment ready to deploy, step by step | `rigora_hosting` |
| `/mcp__rigora__packages` | What the quick installer can add, such as a sitemap | `rigora_packages` |
| `/mcp__rigora__visitors` | How many people come and what they look at | `rigora_visitors` |
| `/mcp__rigora__blog` | Write a draft about what you type after it, or improve a post | `rigora_blog` |
| `/mcp__rigora__content` | Find empty or weak content in the CMS and fill it in | `rigora_content` |
| `/mcp__rigora__workflow` | Which step each feature is in and what it still needs | `rigora_workflow` |
| `/mcp__rigora__workflow-setup` | Add the steps Design, Build, Check, Test and Ship to the project | nothing |

- A command whose tool is off in the active profile says which one to turn on above, under *Tools*. On *Build* that goes for `domains`, `hosting`, `visitors`, `blog` and `content`.
- `blog` and `content` save drafts only when `rigora_blog_draft` and `rigora_content_draft` are on; else you get the text in the chat.
- `workflow-setup` gives your agent the template that fits the project (see [Workflows](workflows.md#template)), with the project's own scripts as checks. It asks before it writes, and leaves steps that are already there as they are.
- Changes to the code follow the same way of working: a task, an own branch, `rigora_check`, a draft pull request. No command merges, deploys, publishes or changes DNS.

They are MCP prompts, so other AI tools that show MCP prompts can offer them too. You can also ask in your own words: the agent then picks the `rigora_` tools itself. Rigora is connected per project, so start the AI tool in the project's folder, and start a new session after connecting or updating Rigora.

## Connecting

Rigora uses each tool's own CLI (decision 0012):

- Claude Code: `claude mcp add --scope local rigora -- <rigora> mcp <project>`, for you and this project only.
- Codex: `codex mcp add rigora -- <rigora> mcp`; Codex starts it in the folder you work in.
- Cursor has no CLI, so Rigora adds one `rigora` entry to `~/.cursor/mcp.json` with `${workspaceFolder}` as the project. A file it cannot read is left alone.

Every tool call is noted in Rigora's cache folder (`mcp-calls.json`), which gives *Last call*.

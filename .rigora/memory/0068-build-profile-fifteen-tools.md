# 0068 No profile turns on more than 15 tools

The Bouwen profile had grown to 19 tools on by default, above the advised 10 to 15 (AGENTS.md section 7, project document 7.4). More tools make an agent pick worse.

Decision: Bouwen keeps the tools for changing code (structure, components, issues, git, memory, security, database schema, hosting, workflow, tasks, findability, packages) and drops Bezoekers, Domeinen, Blog and Content, which belong to Ontwerpen (content and visitors) and Uitrollen (domains, visitors). Every tool can still be switched on per profile on the MCP screen. A test keeps every profile at or under `ADVISED_MAX`.

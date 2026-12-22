// Version of the Rigora API described by this package.
export const version = "0.0.0";

export type Framework = "nextjs" | "unknown";

// A local project folder, as returned by the sidecar's `project.open`.
export interface Project {
  name: string;
  path: string;
  framework: Framework;
  payload: boolean;
  fileCount: number;
}

// A Next.js app in a subfolder of the folder that was opened (plan 0054). folder: relative to that folder.
export interface AppFolder {
  path: string;
  folder: string;
  name: string;
  payload: boolean;
}

// Project index (plan 0002). Paths are relative to the project and use `/`.
export interface Component {
  name: string;
  file: string;
  exported: boolean;
  props: string[];
  propTypes: string[]; // "variant?: 'primary' | 'link'", or just the name when the type is not in the file
  variants: string[]; // literal values of a `variant` prop
  shape: string; // intrinsic JSX tags in source order, "button>span"
  root?: string; // outermost intrinsic tag
  text?: string; // first literal text in the JSX
  async?: boolean; // an async (server) component: never previewed
  rootClass?: string; // literal className of the outermost element, to wrap previews in a page's classes
}

export interface Route {
  path: string;
  kind: "page" | "layout" | "api";
  file: string;
  methods?: string[];
}

export interface Field {
  name: string;
  type: string;
  label?: string; // Payload's label for the field, as a string in the collection file
  relationTo?: string[]; // relationship, upload, or a Prisma model
  options?: string[]; // select, radio, or a Prisma enum
  required?: boolean;
  unique?: boolean;
  list?: boolean; // hasMany, or a Prisma list
  readOnly?: boolean; // Payload admin.readOnly
  hidden?: boolean; // Payload hidden or admin.hidden
  fields?: Field[]; // a Payload group, array or named tab: its own fields
  filled?: boolean; // Payload may leave it empty: it fills it (defaultValue, hooks) or skips it (admin.condition)
  min?: number; // number
  max?: number;
  minLength?: number; // text, textarea
  maxLength?: number;
  minRows?: number; // array, blocks, or a relationship/upload with hasMany
  maxRows?: number;
  blocks?: BlockType[]; // a blocks field: the block types the index could read (plan 0061)
  blockRefs?: string[]; // block constants imported from another file, until the index finds them
}

// One block type of a Payload blocks field: a row's blockType is its slug.
export interface BlockType {
  slug: string;
  label?: string; // labels.singular, else label
  fields?: Field[];
}

export interface Collection {
  slug: string;
  file: string;
  fields: Field[];
  global?: boolean; // a Payload global (GlobalConfig), not a collection
  auth?: boolean; // a Payload auth collection (users and the like)
  drafts?: boolean; // versions.drafts is on: a save can be a draft (plan 0059)
}

export interface IndexedFile {
  path: string;
  imports: string[]; // import specifiers, also of re-exports (`export { X } from "./X"`, `export * from "./X"`)
  exports: string[];
  components: Component[];
  collections: Collection[];
  fetches: string[]; // "/api/..." URLs passed to fetch; a template part is the segment `*` (`/api/products/*`)
  collectionRefs: string[]; // `collection: "slug"` and `findGlobal({ slug })` (Payload local API)
  client: boolean; // starts with "use client"
  named: Record<string, string[]>; // per import specifier the names it takes: "default", "*" for a namespace or `export *`
  byExport: Record<string, ExportData>; // per exported function, when it has data or uses imports
  uses: Record<string, PreviewProps>; // per JSX tag name, the first use with only literal props (plan 0018)
  blockTypes?: Record<string, BlockType>; // `const Hero: Block = { … }` per variable name (plan 0061)
  // Plan 0067 (data paths). Optional so files from older callers still type; parseFile always fills the first three.
  where?: Record<string, number>; // first line of `import:<spec>`, `fetch:<METHOD> <url>` and `collection:<slug>`, also per export as `<export> fetch:…`
  requests?: FetchCall[]; // fetch calls whose URL could be read
  gaps?: { kind: "fetch-url"; line: number; detail: string }[]; // fetch calls whose URL could not be read
  server?: boolean; // starts with "use server": every export is a server action
  actions?: string[]; // exported functions with an inline "use server"
  reexports?: { from: string; name: string; as: string }[]; // `export { name as as } from "from"`; name and as "*" for `export *`
}

export interface FetchCall {
  url: string; // as written, a template part as the segment `*`; `${origin}/api/x` is `/api/x`
  method: string; // from `{ method: "POST" }`, else GET
  line: number;
}

// What one exported function reaches, following the declarations of its own file.
export interface ExportData {
  fetches: string[];
  collectionRefs: string[];
  requests?: string[]; // `<METHOD> <url>` of its fetch calls, also outside /api
  gaps?: number[]; // lines of its fetch calls whose URL could not be read
  imports?: Record<string, string[]>; // per import specifier the imported names it uses
}

// Data paths (plan 0067): how data reaches a page, hop by hop.
export interface PathHop {
  kind: "layout" | "import" | "helper" | "fetch" | "action" | "collection";
  to: string; // the file a layout, import, helper or action hop arrives at; the API route path of a fetch; the collection slug
  name: string; // component, function or layout name; API route path or `Payload REST: <slug>`; collection slug
  file: string; // where the hop is written (a layout hop: the layout file)
  line: number;
  side: "server" | "client"; // where the code the hop arrives at runs
  method?: string; // fetch hops
  crosses?: true; // a fetch or action hop made from the browser to the server
  inBrowser?: true; // a client-side hop into Payload: runs in the browser, not a crossing
}

export interface DataPath {
  route: string; // page (or API route) path the path starts at
  target: string; // collection slug or API route path
  hops: PathHop[];
}

// What the index sees on a page's files but cannot follow.
export interface PathGap {
  kind: "fetch-url" | "deep-helper" | "deep-component";
  file: string;
  line: number;
  detail: string; // the URL as read, the helper or the component
}

// An edge between two nodes of the Structure graph, folded over hidden hops.
export interface PathEdge {
  from: string;
  to: string;
  crosses: boolean;
}

// The map of a whole app (plan 0067, part B): pages grouped into sections by their first static URL segment.
// Edges use the node keys `sec:<label>`, `api:<path>` and `col:<slug>`.
export interface MapSection {
  key: string; // `sec:<label>`
  label: string; // `/products`; the home page and pages without a static segment: `/`
  pages: string[]; // route paths
  // This section's own lines: section → API route (the first a page fetches), section → collection (reached without
  // an API route), and API route → API route and API route → collection for the handlers its pages call, within each
  // page's 8 hops. Merged over its pages; crosses when any crosses.
  edges: PathEdge[];
  // Every API route and collection at the end of those lines, sorted; without the key prefix.
  reaches: { apis: string[]; collections: string[] };
}

export interface StructureMap {
  sections: MapSection[];
  apis: string[];
  collections: string[];
  // Every section's edges (crosses when any crosses), plus the free lines.
  edges: PathEdge[];
  // Free lines, owned by no section: one group per handler no page calls, `from` its API route. Lighting walks each
  // group on its own, as it walks each section.
  free: { from: string; edges: PathEdge[] }[];
}

// Structure of a project (plan 0003). Components are referred to by `${file}#${name}`.
export interface StructureRoute extends Route {
  client: boolean;
  layouts: string[]; // layout files that wrap a page, outermost first
  components: string[]; // components imported directly by the page and its layouts
  apis: string[]; // API route paths fetched by the page, its layouts and their components
  collections: string[]; // collection slugs those reach, directly or through the API routes (for API routes: by the route file and its imports)
}

export interface StructureComponent extends Component {
  client: boolean;
  usedIn: string[]; // page route paths
  apis: string[];
  collections: string[];
}

export interface Structure {
  routes: StructureRoute[];
  components: StructureComponent[];
  collections: Collection[];
}

export interface IndexSummary {
  files: number;
  routes: number;
  pages?: number; // of the routes, pages and API routes (the rest are layouts)
  api?: number;
  components: number;
  collections: number;
  indexedAt: number; // ms since epoch
  changedAt?: number; // the newest change of a file in the index, ms since epoch; none without files
}

// Sent by the sidecar as `index.changed` and returned by `index.status`.
export type IndexStatus =
  | { state: "indexing" }
  | { state: "ready"; summary: IndexSummary }
  | { state: "error"; message: string };

export interface SimilarComponent {
  key: string; // file#name
  reason: "props" | "shape" | "name";
}

export interface ComponentInfo extends Component {
  screen: boolean; // default export of a page file
  usedIn: string[]; // page routes that reach it through any chain of imports
  similar: SimilarComponent[];
  duplicate: boolean; // looks like a component that is used more: probably a copy
  example: { props: PreviewProps; from: "usage" | "type" }; // props for the live preview (plan 0018)
}

// Live component preview (plan 0018). `children` is text; other values are literal props, or [] for an array prop.
export type PreviewProps = Record<string, string | number | boolean | never[]>;
// Why a component has no live preview: a screen or async component (never tried), a build or render failure.
// "pending": a render started and never reported back, so it may have frozen the app; it waits for a click next time.
export type PreviewStatus = { ok: true } | { ok: false; code: "screen" | "async" | "private" | "build" | "render" | "timeout" | "pending"; detail?: string };

export type Ci = "passed" | "failed" | "running";

// The latest failed CI run of a branch, cut to the lines around the error.
export interface CiLog {
  url: string;
  workflow: string;
  job?: string;
  lines: string[]; // empty when the run failed without a failed step (cancelled, timed out)
}
export type Who = "you" | "claude" | "other";

export interface GitCommit {
  hash: string;
  parents: string[];
  subject: string;
  body: string;
  author: string;
  who: Who;
  date: number; // ms
  lane: string; // branch it is drawn on
}

export interface PullRequest {
  number: number;
  title: string;
  url: string;
  draft: boolean;
  base: string;
  ci?: Ci;
  ready: boolean; // checks green and mergeable
}

// A merged pull request, for a branch whose commits were squashed: Git alone cannot see that it was merged.
export interface MergedPull {
  number: number;
  title: string;
  url: string;
  at: number; // ms
}

export interface GitBranch {
  name: string;
  head: string;
  subject: string;
  author: string;
  who: Who;
  date: number;
  current: boolean;
  ahead: number; // commits not on the default branch
  behind: number;
  remote?: "only" | "newer"; // the row shows origin's copy: no local branch, or the local one is behind it
  pr?: PullRequest;
  merged?: MergedPull; // its newest commit was merged through this pull request
  ci?: Ci;
  preview?: string; // address of its newest preview deployment (GitHub deployments)
}

export interface GitOverview {
  remote?: string; // "github.com/owner/repo"
  defaultBranch: string;
  protected?: boolean;
  branches: GitBranch[]; // default first, then staging, then most recent
  commits: GitCommit[]; // last 14 days, newest first
  before?: number; // commits in the same number of days before those, for Overzicht's change
  github: { state: "ok" } | { state: "off"; reason: string };
}

// The three places a change goes through (plan 0068): the user's folder, the default branch on GitHub, and the live site.
export interface GitPlaces {
  base: string; // the default branch
  folder: { branch?: string; head: string; behind: number };
  main?: { head: string; subject: string; date: number; pull?: number };
  production?: { sha: string; state: Deployment["state"]; at: number; url?: string; current: boolean }; // current: main's newest commit is live
}

// What Rigora can check in a project, and whether it did (plan 0068). An empty list of issues says nothing without this.
export type CheckId = "code" | "osv" | "ci" | "gitleaks" | "semgrep" | "pages" | "domains" | "review";
export interface CheckRow {
  id: CheckId;
  state: "ran" | "part" | "failed" | "never";
  issues: number; // open ones from this check
  at?: number; // ms
  note?: string; // why it failed, did not run or read only a part
  missing?: boolean; // the scanner is not installed
}

export interface GitFile {
  path: string;
  added: number; // -1 for binary files
  removed: number;
}

export type IssueArea = "structure" | "components" | "database" | "git" | "domains" | "security" | "findability" | "memory";

export interface Issue {
  key: string; // source + rule + place, stable across scans
  source: "index" | "git" | "domain" | "scanner" | "findability" | "memory" | "payload";
  severity: "error" | "warning";
  title: string;
  place: { file?: string; line?: number; branch?: string; url?: string };
  area: IssueArea; // the screen it belongs to
  at?: number; // ms, when known
  ignored?: boolean;
  reason?: string; // why it is ignored, when the user or Rigora said so ("key replaced")
  ignoredAt?: number; // ms
  package?: { name: string; version: string; fix?: string }; // a known leak: the version it needs at least
  leaks?: Issue[]; // one package with its leaks (plan 0050), or one leaked key with the commits it is in (plan 0068), as one row; key is the row's own
  fix?: string; // what to change, in Rigora's own words (plan 0063); goes into the prompt and the MCP answer
  detail?: string; // what the scanner or audit said about it
  records?: DnsRecord[]; // DNS records the user can add; Rigora never does
}

// Plan 0051: something that runs now. id: the RPC method, or "scan:" and the scanner; page: where the user follows it.
export interface Activity {
  id: string;
  label: string;
  page: string;
  since: number; // ms
}

// Plan 0029: a task sent to Claude Code or Codex with "Naar Claude"; the client reports progress through rigora_task.
// check: Rigora runs the project's checks on the branch; draft: something is open, the user is next (plan 0048).
// plan: Claude wrote a plan and waits for the user (plan 0068).
export type ClaudeTaskState = "queue" | "run" | "plan" | "check" | "draft" | "pr" | "done" | "failed" | "stopped";
// What GitHub says about a task's pull request, for the merge window.
export interface PullState {
  number: number;
  url: string;
  base: string;
  state: "OPEN" | "MERGED" | "CLOSED";
  same: boolean; // its newest commit is the one Rigora checked
  draft: boolean;
  conflict: boolean;
  unsure?: boolean; // GitHub is still working out whether it conflicts
  ci?: Ci; // none: this repository has no checks on GitHub
}
export interface TaskPlan {
  change: string[]; // what will change
  same: string[]; // what stays the same
  files: string[];
  you: string[]; // what the user must do
  choices: { question: string; options: string[] }[]; // at most three; the first option is Claude's advice
}
export interface TaskCheck {
  name: string; // the script, e.g. "typecheck", or "second review"
  ok: boolean;
  before?: boolean; // it failed before the task too, so it does not hold the PR back
  place?: string; // file:line
}
// Whether the problem a task was sent for is still found on its branch. later: only visible after it is live, or not at all.
export interface TaskProblem {
  key: string; // Issue.key
  state: "gone" | "open" | "later";
}
export interface ClaudeTask {
  id: string; // "t" + base36, short enough to type
  title: string;
  prompt: string; // what the client gets from rigora_task
  issues: string[]; // Issue.key of the issues it handles
  state: ClaudeTaskState;
  own?: boolean; // Rigora started this run, so Rigora checks it and the client cannot change its branch
  client?: string; // the MCP client that reported, e.g. "claude-code"
  steps?: string[];
  done?: number; // steps finished
  branch?: string;
  pr?: string; // URL or "#17"
  note?: string; // why it failed, what is open, or the check that runs now
  checks?: TaskCheck[]; // what Rigora ran itself
  deploy?: string[]; // what a person must do before this goes live
  merged?: string; // the merge commit of its pull request (plan 0050)
  behind?: string; // the branch it was merged into, while the user's folder does not have that merge yet
  mergedAt?: number; // ms
  mergedBy?: string; // GitHub login
  commit?: string; // the commit Rigora checked; only this one is merged (decision 0099)
  fresh?: number; // commits on the pull request that came after that check
  changed?: string[]; // what changed, in Claude's words
  problems?: TaskProblem[]; // Rigora's own detection, run again on the branch, and after the merge on what was merged
  mainAt?: number; // ms, when that was done after the merge
  planFirst?: boolean; // write a plan and wait (decision 0103)
  plan?: TaskPlan;
  ask?: string; // a change the user asked for on the finished work; the next run goes on in the same pull request
  before?: string; // why the run before this one failed
  created: number; // ms
  updated: number; // ms
}

export type McpProfile = "design" | "build" | "ship";
export type McpClientId = "claude" | "codex" | "cursor";

export interface McpClient {
  id: McpClientId;
  name: string;
  state: "connected" | "off" | "missing"; // missing: the client is not installed
  lastCall?: number; // last tool call from this client, ms
  signedIn?: boolean; // Claude Code only: its own login, needed when Naar Claude starts it
}

export interface McpTool {
  name: string;
  module: string;
  answer: string;
  active: boolean;
}

// Diensten on the MCP screen (plan 0046): GitHub through gh, the hosts the project's environments use.
export interface McpService {
  id: "github" | HostTarget | "none"; // none: no host in use, or the config cannot be read
  name: string;
  state: "ok" | "off" | "error";
  reason?: string; // error only, a few words
}

export interface McpOverview {
  profile: McpProfile;
  tools: McpTool[];
  advisedMax: number;
  clients: McpClient[];
  services: McpService[]; // what the MCP tools reach beyond the project's files
  config: string; // the launch config as JSON, for "Kopieer MCP-config"
}

export type MemoryKind = "agents" | "decision" | "plan" | "inbox";

export interface MemoryItem {
  id: string; // the path in the project ("AGENTS.md", ".rigora/memory/0001-x.md"), or "inbox:<file>"
  kind: MemoryKind;
  title: string;
  path: string; // as shown: relative to the project, or ~ for the inbox
  load: "always" | "request";
  size: number; // bytes
  date: number; // last change, ms
  status?: string; // plans and decisions, from the frontmatter
  step?: string; // plans: design, build, check, test, ship
  branch?: string; // plans
}

export interface Memory {
  items: MemoryItem[];
  budget: number; // bytes that every AI session loads: AGENTS.md and the always items
  advised: number; // bytes
}

// Database (3.2): the data model from Payload and Prisma, read only.
// A row level security policy of a Supabase table, as the migrations leave it (plan 0072).
export interface Policy {
  name: string;
  command: "all" | "select" | "insert" | "update" | "delete";
  roles: string[]; // "public" is everyone
  restrictive?: boolean;
  using?: string; // the conditions as written, on one line
  check?: string;
  file: string; // the migration that made or last changed it
}

export interface DataTable {
  name: string;
  kind: "collection" | "global" | "model" | "table";
  source: "payload" | "prisma" | "supabase";
  file: string;
  fields: Field[];
  auth?: boolean; // a Payload auth collection: its rows are accounts, so no sample rows
  policies?: Policy[]; // Supabase only
  rls?: boolean; // Supabase only: row level security on or off; absent when a `do` block or an event trigger sets it, which Rigora cannot read
}

export interface FieldChange {
  field: string;
  change: "only-here" | "only-there" | "type";
  access?: true; // `field` is a policy, or row level security itself; the same text here and there means only its condition differs
  here?: string; // type here
  there?: string; // type on the other branch
}

export interface DataModel {
  tables: DataTable[];
  compare?: {
    ref: string;
    changes: Record<string, FieldChange[]>; // by table name
    onlyHere: string[]; // tables
    onlyThere: DataTable[];
  };
}

// Domeinen (4.6): only checking, never changing DNS.
export type CheckState = "ok" | "warning" | "error" | "none"; // none: not applicable (no mail on the domain, a subdomain)

export interface DnsRecord {
  type: string;
  name: string; // relative to the registrable domain, "@" for the domain itself
  value: string;
}

export interface DomainCheck {
  name: string;
  apex: string; // the registrable domain
  dns: { state: CheckState; type?: "A" | "AAAA" | "CNAME"; values: string[]; target?: string; error?: string };
  ssl: { state: CheckState; expires?: number; issuer?: string; error?: string };
  registration: { state: CheckState; expires?: number; registrar?: string; error?: string };
  mail: { state: CheckState; spf?: boolean; dkim?: boolean; dmarc?: boolean; error?: string };
  provider?: { name: string; url?: string }; // where the DNS records live
  fixes: { title: string; record: DnsRecord }[];
  checkedAt: number;
}

export interface DomainsOverview {
  names: string[]; // from .rigora/config.json, in order
  checks: DomainCheck[]; // last result per name, may be missing or older than names
  checkedAt?: number;
}

// Werkwijzen (4.3, 2.7): running features, their step and its checklist.
export type StepId = "design" | "build" | "check" | "test" | "ship";
export type CheckItemState = "ok" | "error" | "running" | "none"; // none: not run yet, or up to you

export interface CheckItem {
  id: string; // "script:lint", "ci", "plan", …
  label: string;
  state: CheckItemState;
  detail?: string; // file:line, a count, "door jou"
  output?: string; // last lines of a failing script
}

export interface Feature {
  plan: string; // .rigora/plans/0012-x.md
  title: string;
  branch?: string;
  step: StepId;
  steps: { id: StepId; state: "done" | "current" | "todo"; note?: string }[];
  checks: CheckItem[]; // of the current step
  checkedOut: boolean; // the branch is the one in the working tree, so local checks can run
}

export interface WorkflowOverview {
  features: Feature[];
  skills: { name: string; path: string; description: string; off?: true }[];
  agents: "synced" | "outdated" | "missing"; // the workflow block in AGENTS.md
  ci: { state: "synced" | "differs" | "missing" | "foreign"; path: string; yaml?: string }; // path: in the repository; foreign: not made by Rigora; no yaml without check scripts
}

// Werkwijze bewerken (4.3): one step is one skill folder, parsed into fields.
export type FailRule = "fix" | "block" | "warn";
export interface WorkflowStep {
  folder: string; // .claude/skills/<folder>/SKILL.md, also the frontmatter name
  name: string; // the # title
  when: string; // frontmatter description
  on: boolean;
  rules: string[];
  checks: string[]; // ids from the catalog
  fail?: FailRule;
  tries?: number; // 1 to 3, with "fix"
  approve: boolean;
  keep: { meta: string[]; checks: string[]; extra: string }; // text the editor does not know, written back as it was
  source?: string; // the file as read; saving refuses when the file changed since
}
export interface WorkflowEditData {
  steps: WorkflowStep[];
  catalog: { id: string; label: string; command: string }[];
}

// Beveiliging (6.1): findings of local scanners and AI audits.
export type Severity = "critical" | "high" | "medium" | "low";
export type SecuritySource = "semgrep" | "gitleaks" | "osv" | "security-review" | "cloudflare-audit" | "aikido";

export interface Finding {
  key: string; // source + rule + place, stable across runs
  source: SecuritySource;
  rule: string;
  title: string;
  severity: Severity;
  file?: string;
  line?: number;
  commit?: string; // gitleaks: where the secret was committed
  package?: string; // osv: name@version
  detail?: string;
  fix?: string; // what to change, for example "update to 0.33.5"
}

// A branch compared with its base (plan 0070, step 6): what the scanners find only on it, and what it no longer has.
export interface BranchScan {
  branch: string;
  base: string;
  commit: string;
  ranAt: number;
  added: Finding[];
  fixed: Finding[];
  same: number;
  errors: { source: SecuritySource; error: string }[];
}

export interface SourceRun {
  source: SecuritySource;
  ranAt?: number;
  error?: string;
  findings: Finding[];
  resolved: Finding[]; // in the run before this one, not in this one
}

export interface SecurityOverview {
  runs: SourceRun[]; // last run per source that ever ran or reported
  installed: Record<"semgrep" | "gitleaks" | "osv", boolean>;
  ignored?: string[]; // issue keys (`scanner:` + finding key) ignored as false positives
}

// Hosting (4.5): where each environment runs, its last deploy, and whether the project is ready for it.
export type EnvKind = "production" | "staging" | "preview";
export type HostTarget = "vercel" | "amplify" | "vps" | "homeserver" | "other";

export interface EnvironmentConfig {
  kind: EnvKind;
  target: HostTarget;
  branch?: string;
  url?: string;
}

export interface Deployment {
  environment: string; // GitHub's name, "Production", "Preview", "staging"
  state: "success" | "failure" | "error" | "pending" | "queued" | "in_progress" | "inactive" | "none";
  sha: string;
  at: number; // ms
  url?: string;
  logUrl?: string;
  log: { at: number; state: string; text: string }[]; // last state changes, newest last
}

export interface ReadyItem {
  id: "build" | "node" | "env" | "health" | "tunnel";
  label: string;
  state: "ok" | "error" | "none";
  detail: string;
}

export interface HostingEnv extends EnvironmentConfig {
  configured: boolean; // from .rigora/config.json, else found
  deployment?: Deployment;
  previews?: number; // preview: deploys (distinct commits) in the last 7 days
  ready: ReadyItem[];
}

// Verhuizen (plan 0016): a guided checklist in .rigora/config.json under hosting.move. Rigora never moves data or DNS itself.
export type MoveStepId = "ready" | "parallel" | "data" | "dns" | "old";
export interface HostingMove {
  from: HostTarget;
  to: { target: HostTarget; url: string };
  started: number; // ms
  done: MoveStepId[]; // steps the user marked klaar
}
export interface MoveStep {
  id: MoveStepId;
  label: string;
  state: "open" | "klaar"; // bezig comes from the step's Claude task
}
export interface DnsRow {
  name: string;
  type: "A" | "AAAA" | "CNAME" | "ALIAS"; // ALIAS: an apex pointing to a host name (ALIAS, ANAME or flattened CNAME)
  now: string[]; // what the name points to now (CNAME first, else A and AAAA)
  needed: string[];
  stale?: string[]; // records to remove or change, e.g. "AAAA 2001:db8::1"
  ok: boolean;
  error?: string;
}

export interface HostingOverview {
  environments: HostingEnv[];
  github: { state: "ok" } | { state: "off"; reason: string };
  move?: HostingMove & { steps: MoveStep[]; ready: ReadyItem[] }; // ready: the readiness check on the new target
}

// Blog (plan 0023): posts of the project's own Payload, read and written through its running dev server.
export interface BlogMapping {
  title: string; // field names in the posts collection
  slug?: string;
  excerpt?: string;
  body: string; // the richText field (Lexical)
  seo?: string; // group with title and description (the SEO plugin's `meta`)
  date?: string;
  extras?: BlogExtra[]; // category, tags, author and featured image, when the collection has them (plan 0042)
}

// A post field beyond the text: found by the index by name and type; never a read-only or hidden one.
export interface BlogExtra {
  name: string;
  role: "category" | "tags" | "author" | "image";
  type: "relationship" | "select" | "text" | "upload";
  relationTo?: string; // relationship and upload: the one collection it points to
  many: boolean; // hasMany
  options?: string[]; // select
}
export type BlogRef = string | number; // a Payload id, as Payload gives it
export type BlogExtraValue = BlogRef | BlogRef[] | string[] | null;
export interface BlogChoice {
  value: BlogRef;
  label: string;
}
// The featured image's media doc. alt undefined: the media collection has no editable alt field.
export interface BlogMedia {
  id: BlogRef;
  filename?: string;
  width?: number;
  height?: number;
  alt?: string;
  updatedAt?: string;
  thumb?: string; // data: URL, only from the same Payload
  filesize?: number; // bytes
}

export interface BlogPost {
  id: string;
  title: string;
  slug?: string;
  status?: "draft" | "published"; // only when the collection has drafts
  date?: string;
  updatedAt: string;
}

export interface BlogFields {
  title: string;
  slug?: string;
  excerpt?: string;
  description?: string; // meta description
  body: string; // Markdown; nodes it cannot show are kept as `<!-- type n -->` lines
  extra?: Record<string, BlogExtraValue>; // values of the mapping's extras, by field name
}

export interface BlogCheck {
  group: "seo" | "geo";
  state: "ok" | "warn" | "bad";
  text: string;
}

export interface BlogPostDetail extends BlogPost {
  fields: BlogFields;
  checks: BlogCheck[];
}

export type Blog =
  | { state: "none" } // no posts collection in the index
  | { state: "offline"; url: string; collection: string } // no dev server answers
  | { state: "login"; url: string; collection: string; message?: string } // Payload wants a login, or the stored one failed
  | { state: "ready"; url: string; collection: string; file: string; mapping: BlogMapping; signedIn: boolean; drafts: boolean; posts: BlogPost[] };

// Content (plan 0034): the records of the project's own Payload, on the dev server or a hosted environment.
export type ContentTarget = "local" | "production" | "staging";

export interface ContentCollection {
  slug: string;
  file: string;
  label: string; // labels.plural, else the slug
  singular: string; // labels.singular, else the label
  title: string; // the field shown as a record's name (admin.useAsTitle, else the first text field), or "id"
  columns: Field[]; // up to three more simple fields for the table
  fields: Field[]; // every field from the index
  count?: number; // undefined: Payload did not answer (no read access)
  global?: boolean; // a Payload global: one document, no list (plan 0059)
  drafts?: boolean; // versions.drafts in the file: saves can be drafts
  auth?: boolean; // its records are accounts: never deleted from Rigora
}

export type Content =
  | { state: "none" } // no Payload collections in the index
  | { state: "offline"; url: string }
  | { state: "login"; url: string; message?: string }
  | { state: "ready"; url: string; signedIn: boolean; collections: ContentCollection[] };

export type ContentDoc = Record<string, unknown> & { id: string | number; updatedAt?: string; _status?: string };

// One saved version of a record or global (plan 0060), newest first.
export interface ContentVersion {
  id: string;
  updatedAt: string;
  status?: "draft" | "published";
  latest?: boolean; // the version the record has now
  autosave?: boolean;
}

export interface ContentPage {
  docs: ContentDoc[];
  total: number;
  page: number;
  pages: number;
  drafts?: boolean; // the collection has drafts: rows carry _status (plan 0059)
}

// Media library (plan 0062): a record or global that refers to a photo.
export interface MediaUse {
  collection: string; // a collection's or global's slug
  id?: BlogRef; // none for a global
  title: string;
}
export interface MediaFile extends BlogMedia {
  large: boolean; // over 1 MB or wider than 3000 px
}
// A page of one upload collection, newest first. The usage comes separately (MediaUsage), so the grid shows first.
export interface MediaPage {
  collections: string[]; // the upload collections of the project
  collection: string;
  alt: boolean; // the collection has an editable alt field
  docs: MediaFile[];
  total: number;
  page: number;
  pages: number;
}
// Where files are used. complete: false when Rigora did not read every record (too many, or one it may not read),
// so "not used" is not certain.
export interface MediaUsage {
  uses: Record<string, MediaUse[]>; // per asked file id: the first 50
  complete: boolean;
  checked: number; // records and globals read
}

// A template for a new post (plan 0024): built in, or `.rigora/templates/blog/<name>.md` in the project.
export interface BlogTemplate {
  name: string; // file name without .md; a project template overrides a built-in with the same name
  label: string;
  title: string;
  excerpt?: string;
  description?: string;
  slug: string; // pattern with {title} and {date}
  body: string; // Markdown
  source: "built-in" | "project";
}

// Vindbaarheid (5.1, 5.2, plan 0020): rules over the live site's pages and public files.
export type FindGroup = "seo" | "tech" | "ai"; // Zoekmachines, Techniek, AI-antwoorden
export type FindCategory = "index" | "sitemap" | "canonical" | "redirect" | "robots" | "speed" | "schema" | "links" | "img" | "meta" | "mobile" | "https" | "content";

export interface FindRule {
  id: string; // "title-long"; the same id on every page, so problems group
  group: FindGroup;
  category: FindCategory;
  state: "ok" | "warning" | "error";
  text: string; // "Titel 72 tekens"
}

export interface FindPage {
  path: string; // "/blog/hello"
  state: "ok" | "noindex" | "redirect" | "error"; // only ok pages get scores
  status: number;
  to?: string; // where a redirect ends: a path, or a full URL on another host
  title?: string;
  description?: string;
  schema: string[]; // JSON-LD @types
  rules: FindRule[];
  seo?: number;
  geo?: number;
  source?: { kind: "code" | "cms"; file: string; collection?: string };
  keyword?: string; // focus keyword the user set in Rigora (.rigora/config.json)
}

export interface FindIssue {
  rule: string;
  category: FindCategory;
  severity: "error" | "warning";
  title: string; // "Meta-description ontbreekt"
  paths: string[]; // pages it hits; empty for the site as a whole
  file?: string; // the file to change, when all pages share one
  cms?: string; // the Payload collection, when the content comes from there
  screenOnly?: boolean; // a content heuristic: shown on the screen, not on the Issues page
}

export interface FindBot {
  name: string; // "OAI-SearchBot"
  org: string;
  kind: "search" | "user" | "training";
  allowed: boolean;
}

export interface FindSpeed {
  source: "field" | "lab"; // field: real visitors (CrUX); lab: one Lighthouse run
  lcp?: number; // ms
  inp?: number; // ms, field only
  cls?: number;
}

export interface FindabilityReport {
  site: string; // "https://example.com"
  checkedAt: number;
  pages: FindPage[];
  issues: FindIssue[]; // errors first, then by pages hit
  passed: { category: FindCategory; text: string }[]; // site checks that are in order
  robots: { found: boolean; sitemaps: string[] };
  sitemap: { found: boolean; urls: number };
  llms: { found: boolean; linked: number }; // linked: crawled pages llms.txt links to
  bots: FindBot[];
  speed?: FindSpeed | { error: string };
  total?: number; // pages found, when there are more than were read
  health?: number; // mean SEO score of the indexable pages
  geo?: number;
}

export interface FindabilityOverview {
  site?: string; // the site shown; undefined: no site set, no production address and no domain
  sites: string[]; // the saved list (plan 0025), else the automatic choice alone
  custom: boolean; // the user saved a list in .rigora/config.json
  report?: FindabilityReport; // last crawl of site
  questions?: string[]; // test questions of site (decision 0031)
  aitest?: AiTestRun; // the last test of site's questions
}

// AI test questions (decision 0031): the site's questions asked to AI models with the user's own keys, on a click.
export type AiProvider = "openai" | "gemini" | "perplexity" | "anthropic";
export interface AiAnswer {
  provider: AiProvider;
  mentioned?: boolean; // the answer names the site's host or brand
  cited?: boolean; // a source on the site's host
  others?: string[]; // other cited domains, most cited first, at most 5
  text?: string; // the answer, cut
  error?: string; // this cell failed; the others went on
}
export interface AiTestRun {
  site: string;
  checkedAt: number;
  providers: AiProvider[]; // the providers that had a key
  results: { question: string; answers: AiAnswer[] }[];
}

// Bing Webmaster Tools with the user's own API key (decision 0030): the last 28 days. No AI citations: Bing's API has none.
export interface BingRow {
  value: string; // a query or a page URL
  clicks: number;
  impressions: number;
  position?: number; // impression-weighted average; undefined when Bing gave none
}
export type BingStats =
  | { state: "ok"; site: string; clicks: number; impressions: number; queries: BingRow[]; pages: BingRow[] }
  | { state: "unverified"; site: string }; // not in the key's account, or not verified there

// Visitors (5.3): numbers from the user's own Rybbit; the API key stays in the OS keychain (decision 0022).
export interface VisitorsConfig {
  url: string; // the Rybbit instance, https://app.rybbit.io or self-hosted
  site: string; // Rybbit site ID
}

export interface AnalyticsScript {
  provider: "rybbit" | "plausible" | "umami" | "google" | "vercel" | "posthog" | "fathom" | "matomo";
  file: string; // where it was found, relative
  url?: string; // Rybbit: the instance the script loads from
  site?: string; // Rybbit: data-site-id
}

export interface VisitorCount {
  value: string; // a path or a referrer
  count: number;
}

export interface VisitorStats {
  days: number;
  visitors: number;
  pageviews: number;
  sessions: number;
  bounceRate: number; // percent
  duration: number; // average session, seconds
  perDay: { day: string; visitors: number; pageviews: number }[]; // YYYY-MM-DD, oldest first
  pages: VisitorCount[];
  sources: VisitorCount[];
}

export interface VisitorsOverview {
  config?: VisitorsConfig;
  scripts: AnalyticsScript[];
  stats?: VisitorStats; // only when a key was given
  error?: string; // Rybbit refused or could not be reached
}

// Pakketten (plan 0022): recipes from recipes/, what the project has and what installing one changes.
export type RecipeChange =
  | { kind: "create"; path: string; text: string }
  | { kind: "keep"; path: string } // exists already, left alone
  | { kind: "append"; path: string; lines: string[] }
  | { kind: "script"; name: string; command: string }
  | { kind: "install"; command: string[] }
  | { kind: "exec"; command: string[] } // a tool from the installed packages, after the install (Playwright's browser)
  | { kind: "manual"; text: string };

export interface RecipeStatus {
  id: string;
  name: string;
  category: string;
  installed: boolean;
  found?: string; // what showed it is installed: a package, file or route
  env: string[];
  changes: RecipeChange[]; // empty when installed
  key: string; // of the changes; install refuses another key
  file?: string; // a recipe of the project itself: .rigora/recipes/<id>.json
  detail: RecipeDetail; // the whole recipe, for Bekijk recept
}

export interface RecipeDetail {
  steps: string[]; // what it does, in words
  files: { path: string; text: string }[];
  append: { path: string; lines: string[] }[]; // including env names in .env.example
  packages: string[]; // "name" or "name (dev)"
  commands: string[]; // scripts and tool steps
  manual: string[];
}

export interface PackagesOverview {
  packageManager: "pnpm" | "yarn" | "bun" | "npm";
  recipes: RecipeStatus[];
  refused: { file: string; reason: string }[]; // project recipes that are not listed
}

export interface InstallStep {
  label: string;
  state: "done" | "skipped" | "error" | "manual";
  detail: string;
  retry?: boolean; // an exec step that failed; packages.retry runs it again
}

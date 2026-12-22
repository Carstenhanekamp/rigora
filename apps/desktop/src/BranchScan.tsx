import type { BranchScan, Finding, GitOverview } from "@rigora/protocol";
import { Badge, Button, ErrorLine, PanelSkeleton } from "@rigora/ui";
import { useEffect, useState } from "react";
import { ago } from "./Git.tsx";
import { card, mono, sub } from "./parts.tsx";
import { call } from "./sidecar.ts";

// Scans on any branch (plan 0070, step 6), on Issues and Security: pick a branch, Rigora scans a clean copy of it and of its base.
const select = "h-(--size-input) max-w-56 rounded-(--radius-sm) border border-line bg-bg px-2 text-fg outline-none focus:ring-2 focus:ring-accent-4";
const placeOf = (f: Finding) => [f.file && (f.line ? `${f.file}:${f.line}` : f.file), f.package].filter(Boolean).join(" · ");

export function BranchScanCard() {
  const [git, setGit] = useState<GitOverview | null>();
  const [branch, setBranch] = useState("");
  const [scan, setScan] = useState<BranchScan | null>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  useEffect(() => void call<GitOverview | null>("git.get").then(setGit, () => setGit(null)), []);
  useEffect(() => {
    setScan(undefined);
    setFailed(undefined);
    if (branch) call<BranchScan | null>("branch.scanned", { branch }).then(setScan, () => setScan(null));
  }, [branch]);
  const names = git?.branches.map((b) => b.name).filter((n) => n !== git.defaultBranch) ?? [];
  if (!names.length) return null; // only the base branch: its findings are on this page
  const run = async () => {
    setBusy(true);
    setFailed(undefined);
    await call<BranchScan>("branch.scan", { branch }).then(setScan, (e: Error) => setFailed(e.message));
    setBusy(false);
  };
  const head = git!.branches.find((b) => b.name === branch)?.head;
  const rows = scan ? [...scan.added.map((f) => ({ f, added: true })), ...scan.fixed.map((f) => ({ f, added: false }))] : [];
  return (
    <section aria-label="Branch" className={`shrink-0 overflow-hidden ${card}`}>
      <div className="flex flex-wrap items-center gap-2.5 px-4 py-2.5">
        <h2 className="m-0 text-(length:--text-ui) font-semibold">Branch</h2>
        <select aria-label="Branch" value={branch} onChange={(e) => setBranch(e.target.value)} className={`${select} ${mono}`}>
          <option value="">Choose a branch</option>
          {names.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        {scan && (
          <span className={sub}>
            {scan.added.length} new · {scan.fixed.length} fixed · compared with <span className={mono}>{scan.base}</span> · {ago(scan.ranAt)}
            {head && !scan.commit.startsWith(head) && " · newer commits"}
          </span>
        )}
        {branch && (
          <Button className="ml-auto" isDisabled={busy} onPress={() => void run()}>
            {busy ? "Scanning…" : scan ? "Scan again" : "Scan branch"}
          </Button>
        )}
      </div>
      {failed && <ErrorLine className="px-4 pb-3">{failed}</ErrorLine>}
      {busy && !scan && (
        <div className="px-4 pb-3">
          <PanelSkeleton rows={2} slow="Scanning a copy of the branch and of its base…" />
        </div>
      )}
      {scan?.errors.map((e) => (
        <ErrorLine key={e.source} className="px-4 pb-2">
          {e.source}: {e.error}
        </ErrorLine>
      ))}
      {scan && !rows.length && !scan.errors.length && <div className={`px-4 pb-3 ${sub}`}>Nothing new and nothing fixed on this branch.</div>}
      {rows.length > 0 && (
        <ul className="m-0 list-none border-t border-line p-0">
          {rows.map(({ f, added }) => (
            <li key={`${added}-${f.key}`} className="flex items-center gap-3 border-b border-line px-4 py-2 last:border-0">
              <span className="min-w-0 flex-1">
                <span className="block break-words">{f.title}</span>
                {placeOf(f) && <span className={`block truncate ${sub} ${mono}`}>{placeOf(f)}</span>}
              </span>
              <span className={sub}>{f.severity}</span>
              <Badge tone={added ? "error" : "live"}>{added ? "New on this branch" : "Fixed on this branch"}</Badge>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

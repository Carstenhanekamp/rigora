# 0075 Scans that run by themselves: leaks after a lockfile change, everything after a merge

Until now a scan only ran on a click. The list of leaks then stayed wrong after an update or a pull, and Claude got leaks that were already fixed.

Decision: after the user has scanned once, Rigora runs OSV-Scanner again when a lockfile is newer than the last scan. Only OSV-Scanner: it takes seconds, while Semgrep takes minutes. The other scanners run by themselves at one moment: when the merge of a task's pull request has reached the user's folder, because its issues would otherwise stay open after they were solved. OSV-Scanner sends package names and versions to osv.dev, the same as the scan on a click, and no code. Someone who never scanned sends nothing.

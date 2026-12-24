Code review of a committed stage, in this worktree, before it is pushed to the shared trunk.

Candidate: the commit at HEAD (`git show --stat HEAD`, `git show HEAD`), base HEAD~1. Every changed path is in that stat. Start with src/web/text-size-commands.ts, src/web/reader/useReadingPosition.ts, src/web/CommandBar.tsx, tests/text-size-commands.test.tsx, tests/reading-position-holds-across-a-reflow.test.tsx; that does not limit scope.
The plan, with what your plan review said and what was done: docs/plans/261224c-text-size-commands-in-the-command-bar.md. Review its conclusions too, and the help page and doc wording against the code.

First, your own independent attack. Run at least one test file yourself: `npx vitest run tests/reading-position-holds-across-a-reflow.test.tsx tests/text-size-commands.test.tsx`. Do not run the whole suite. No network or Postgres in your sandbox.

Fix what you find inside this stage's scope, narrowly and with a failing test first. Report anything wider and leave it. Do not commit, push, or run any git command that changes history or the index. Do not touch .env.local or infra/. Do not write a quotation attributed to Greg.

Severity by consequence: P0 data loss, security, wrong charging, service unusable; P1 user-visible wrong behaviour or a contract violated; P2 design or maintainability risk; P3 prose. Refuse only on an established P0 or P1. Give each finding an ID, file and line, and whether you fixed it. List the files you changed.

Only then, my own doubts, worth less than yours:
1. The re-anchor now returns to a noted paragraph on every layout change (rotation, opening or closing a band, breadcrumb bar), not only a text size step. Is there an ordinary path where the note is stale and this is worse than the section start was? The sentence I would least like to be wrong about: "used only under the ?at= it was made for, with no glide in flight, and while its row is drawn".
2. A paragraph taller than the window: its top comes to the reading line, so a reader deep in it moves up to its start.

Last line: VERDICT: approve | rework | reject.

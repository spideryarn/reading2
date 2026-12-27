# Review: `npm run typecheck` also refuses import loops

Repo: this worktree (TypeScript, ESM, tsx). Plan: `docs/plans/261227c-typecheck-refuses-import-loops.md`.

## The candidate

Committed: the newest commit on this branch whose message starts "typecheck refuses import loops".
`git show --stat HEAD` lists every path; `git show HEAD` is the diff. Start with
`scripts/typecheck.ts`, `scripts/check.ts` and `tests/typecheck-refuses-import-loops.test.ts`.

## What it is meant to do

`npm run typecheck` runs `npm run cycles` beside the compiler. A loop fails the command and names the
files. Neither result hides the other, and a loop check that did not run is a failure, not a pass.
`npm run check` no longer scans separately. The deploy gate (`scripts/deploy.ts`, last 20 lines),
readiness (`tools/readiness/readiness-parse.ts`), `scripts/deploy-evidence.ts` and
`scripts/typecheck-committed.ts` must behave as before. Out of scope: `tools/fleet`, `tools/overseer`,
`infra/hetzner`, `gjd-remote`, and `AGENTS.md`.

Already run: the new test red (6 of 6) before the change and green after. A real loop
(`read-article.ts` importing `extract.ts`) made both `typecheck` and `typecheck:committed` exit 1 and
name all three files; it is removed. `parseTypecheck` on that output gave 5 projects, 0 errors, footer
present.

## What you may do

You may edit this worktree. Fix what is inside this change, each finding red first with a test where
one makes sense; report anything wider instead of fixing it. Do not commit. List every file you
changed. Your sandbox stops the tsx CLI and has no network: use `node --import tsx <script>` and
`npx vitest run tests/<one>.test.ts`. Check the changed doc sentences against the code too, and never
write words as Greg's that are not quoted from him in the repo.

Give each finding an ID, a severity (P0 data loss/security/service down, P1 wrong behaviour or
contract violated, P2 design risk, P3 prose), established or reasoned, what shows it, and the fix.
Refuse only on an established P0 or P1. End with a verdict. Be brief.

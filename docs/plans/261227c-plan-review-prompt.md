# Review a small plan: `npm run typecheck` also refuses import loops

Repo: this directory (TypeScript, ESM, run with tsx). Read
`docs/plans/261227c-typecheck-refuses-import-loops.md`, then the callers it names:
`scripts/typecheck.ts`, `scripts/typecheck-committed.ts`, `scripts/check.ts`, `scripts/deploy.ts`
(the `typecheck` gate), `scripts/deploy-evidence.ts`, `tools/readiness/readiness-parse.ts`
(`parseTypecheck`). The untracked `tests/typecheck-refuses-import-loops.test.ts` is the drafted test.

Greg has already decided that typecheck refuses loops. Review whether this plan does it correctly and
is as small as it can be. Is each statement in "Who calls typecheck" accurate? Can a loop, or a loop
check that never ran, still pass? Can either result hide the other? Did it miss a caller?

Give each finding an ID (F1…), a severity (P0 data loss/security/service down, P1 wrong behaviour or
contract violated, P2 design risk, P3 prose), established or reasoned, what shows it, and the smallest
fix. Refuse only on an established P0 or P1. End with a verdict. Be brief. The tree is read-only: do
not change any file.

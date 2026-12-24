Review commit dd62f48b221e210f3ee09c98c33ba393a8d263f1 in this worktree (`git show dd62f48b221e210f3ee09c98c33ba393a8d263f1`; its file list is the scope).
The plan is `docs/plans/261223c-readiness-check-takes-half-a-quiet-box.md`. Read the postmortem and
`docs/project/readiness.md` as a reviewer of their claims, not only of the code.

You may fix what you find inside this change, narrowly and test-first. Report, do not fix, anything
wider. Do not commit. Run `npx vitest run --project unit tests/readiness-check-workers.test.ts
tests/readiness-loop.test.ts` yourself. Do NOT run the full suite: a production deploy is running.

First your own attack. Then my suspicions, worth less: (1) the variable reaching
`scripts/readiness-run.ts` → `scripts/check.ts` → vitest intact, and nothing else in `npm run check`
misreading it; (2) `nominalWorkers()` in the loop still describing 2 to the memory precheck while the
check asks for 8; (3) the load being read before `git fetch` and preparation, so it can be some
minutes old at launch.

Severity: P0 wrong or harmful, P1 must fix before landing, P2 worth fixing, P3 note. Give each
finding an ID and evidence, say what you changed, and end with READY or NOT READY.

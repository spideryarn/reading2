Review the plan `docs/plans/261223c-readiness-check-takes-half-a-quiet-box.md` in this worktree
(base 92e2480d; everything for this job is uncommitted). Read-only: change nothing.

Untracked: that plan, this prompt, `tests/readiness-check-workers.test.ts`. A draft of the code is in
`scripts/readiness-loop.ts`, `tools/fleet/readiness-loop.ts`, `vitest-admission.ts`,
`docs/project/readiness.md`: read it only to judge whether the plan is right; it gets its own review.

First, your own attack: is the diagnosis supported by the evidence stated, is this the right and
smallest change, what does it break? Useful reading: `docs/project/testing.md` (worker cap, "While a
deploy runs"), `docs/plans/261010j-deploy-test-run-claims-the-box.md`, `vitest.config.ts`.

Then my suspicions, worth less: (1) is anything stated as established that is only inferred;
(2) the threshold `load1 + wanted <= cores`, taken after the loop's own npm ci/build; (3) a deploy
that starts mid-check.

Severity: P0 wrong or harmful, P1 must fix before building, P2 worth fixing, P3 note. Give every
finding an ID, the evidence, and what would settle it. End with READY or NOT READY (only P0/P1 block).

SQL changed. Narrow fixes are complete; no commit made.

- **F4 — P1, fixed:** `md5(answer)` did not prove the complete row was archived. Sources, passages, owner or other metadata could change unnoticed. The [guard now fingerprints every column in UTC](/var/tmp/spideryarn-worktrees/thread-digdeeper-contract/drizzle/20261228002808_thread_contract.sql:118). Two independent offline calculations matched the four archive fingerprints.
- **F5 — P1 contract defect, fixed:** `CASCADE` can remove additional triggers, views or defaults. The [preflight now refuses unexpected dependencies](/var/tmp/spideryarn-worktrees/thread-digdeeper-contract/drizzle/20261228002808_thread_contract.sql:61). No extra production dependent was established.
- **F6 — P3, fixed:** corrected the plan’s attribution of the one-release decision and qualified its health-check claim: cached health can remain green until refresh.
- **F7 — P2, wider; reported only:** [deploy.ts](/var/tmp/spideryarn-worktrees/thread-digdeeper-contract/scripts/deploy.ts:2234) incorrectly promises that the old build serves happily because the migration was additive.

On the five statements:

1. Originally too strong because of F4. Thread preservation, mirror-removal ordering and transactional refusal are sound.
2. The table-lock set covers the inspected schema; F5’s new refusal addresses unexpected cascade dependencies.
3. False originally; now explicitly checked.
4. Supported: no remaining dropped-object consumer found, and the compatibility readings remain.
5. The functional deploy-window account matches a1a5ed9be, with the corrected health-cache qualification. The accepted F1 decision remains intact.

No defect found in the two-sided twin check.

Selected unit suites, typechecking, lint and whitespace checks passed. The test selector was sandbox-blocked. Added database regressions were **not run here**; rehearse the revised SQL, including the real archive fingerprints, before deployment.

ship with fixes
Three findings, all fixed and uncommitted:

- **F1 · P2:** Test-only find writer remained. Removed `save` and its encoder; retained reads and moved test setup to raw stored columns.
- **F2 · P3:** Docs incorrectly said transfers preserve investigations. Corrected them: transfers delete the old owner’s private state.
- **F3 · P3:** Docs implied all cited-work lookup had gone. Narrowed that claim to quick checks.

No P0/P1 regression found. Stored-data paths remain intact, hashes are byte-compatible, and no migration is needed. Old-tab refusal and legacy-state checks pass.

**Validation:** 19 focused suites, **650 tests passed**; typecheck, lint, doc links and both builds passed. The full unit run was interrupted after four unrelated readiness failures, reproduced separately. Postgres checks remain yours.

The [full audit and deleted-test comparison](/var/tmp/spideryarn-worktrees/finish-renames-dig/docs/plans/261227e-part-2-independent-review.md) records the evidence.

**LAND AFTER FIXES**
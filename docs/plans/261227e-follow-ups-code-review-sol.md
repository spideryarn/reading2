No P0/P1 findings or one-sided CSS/dataset renames found.

- **F1 · P2 — Old implementations remained alongside the renamed copies.** Already fixed by `dbad46445`, which deletes all five old files. Land that commit with this one.
- **F2 · P3 — Reception sometimes incorrectly replaced Claims or both views.** Fixed comments and test titles, including [Claims-only availability](/var/tmp/spideryarn-worktrees/finish-renames/tests/shared-inventory.test.ts:558), claim quotations, ordering and shared controls.
- **F3 · P3 — Some replacements made dated history inaccurate.** Fixed historical names and dates, and restored the [recorded review diff](/var/tmp/spideryarn-worktrees/finish-renames/docs/plans/261001m-mode-info-code-review.diff). Greg’s quotations were unchanged.
- **F4 · P3 — Current list descriptions still said Outline.** Fixed remaining live references in tests and viewport diagnostics; retained historical and ordinary-English uses.

Fixes are uncommitted. Typecheck passed. Focused runs passed **869 assertions**; one additional assertion was blocked by the sandbox rejecting its Git subprocess. The broad unit run was interrupted; Postgres suites were left to you.

**LAND AFTER FIXES**
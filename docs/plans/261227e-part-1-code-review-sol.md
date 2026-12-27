- **F1 · P1 · open:** After the expand, old code can reject a concurrent mode’s paid result. If Tweets publishes before Glossary, Glossary’s publication comparison excludes `tweets` but still compares the new `thread` twin. Deploy the prerequisite bridge patch **before the migration**.
- **F2 · P2 · fixed:** Resuming a plain-words eval could buy Thread again despite an existing `tweets.json`. Regression seen red, then green.
- **F3 · P3 · fixed:** Corrected stale renderer and freshness-stamp comments.
- **F4 · P2 · wider limitation:** Individual data-only INSERT restores conflict with mirroring enabled. This is outside the documented restore workflow; details are in the report.

Prompt bytes, `tweets/8`, input fingerprints and sampled work keys match the historical implementation. No additional merge, CSS or wire-name mismatch found.

Focused tests and typecheck passed. The full unit run was stopped after unrelated worktree tests failed with `spawnSync git EPERM`. Postgres cases were added but remain unrun.

Please run these `tests/*.test.ts` suites:

```text
thread-expand-migration
sources-contract-migration
thread-old-names
pg-session-sharing-rebase
store-pg-session
store-carry-forward
reset-and-regenerate
article-transfer
article-delete-pg
store-article-thread-stale
public-visibility-pg
store-export-covers-tables
```

[Full review and evidence](261227e-part-1-independent-review.md). Nothing committed.

**DO NOT LAND**
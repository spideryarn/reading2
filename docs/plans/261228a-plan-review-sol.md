One established P1 blocks the plan as written. No files changed.

- **F1 — P1, established: a gift claim can permanently miss its starter-article transfer.** [Plan:84](/var/tmp/spideryarn-worktrees/thread-digdeeper-contract/docs/plans/261228a-drop-the-old-thread-column-and-the-old-dig-deeper-table.md:84) says the affected operations error, change nothing, and work on retry. In **a1a5ed9be**, `transferStarterOnClaim` calls `countsOn` (`src/store/pg-article-transfer.ts:502`), which queries `citation_investigations`. Once that table is dropped, the transfer throws. But `claimStarter` rolls back only its savepoint (`src/store/pg-vouchers.ts:358`); the outer transaction commits `claimed_by`. Subsequent requests select only unclaimed vouchers (`:204`), so reloading after deployment never retries the transfer. The recipient’s starter stays with its creator until manual intervention.

  **Smallest fix:** deploy the code removing table consumers first, then drop the table in a second deployment, within the same job. Add this eligible-starter claim to the compatibility rehearsal. Keeping one deployment requires another concrete mitigation for this path.

- **F2 — P2, reasoned: make the remote setting explicitly negative.** [Plan:64](/var/tmp/spideryarn-worktrees/thread-digdeeper-contract/docs/plans/261228a-drop-the-old-thread-column-and-the-old-dig-deeper-table.md:64) specifies setting `yes` locally and not setting it remotely. A session can inherit a custom setting; leaving it untouched does not establish that it is absent. I found no evidence that production currently inherits `yes`, so this is not an established data-loss finding.

  **Smallest fix:** in the awaited pool `onConnect`, explicitly set the marker to `yes` for local targets and `no` otherwise. Use a NULL-safe refusal such as `current_setting('spideryarn.local_database', true) IS DISTINCT FROM 'yes'`. Test a remote-classified connection starting with an inherited `yes`.

- **F3 — P3: record the remaining minor references.** [Plan:95](/var/tmp/spideryarn-worktrees/thread-digdeeper-contract/docs/plans/261228a-drop-the-old-thread-column-and-the-old-dig-deeper-table.md:95) should explicitly cover the export README and file-description entries (`src/store/export-bundle.ts:687`, `:907`) and the comment saying the rows still exist (`src/web/InvestigatePanel.tsx:2`). The historical filename mapping in `evals/stored-result.ts:17` stays.

On the four requested statements:

1. **The specified destructive ordering is sound.** Locks precede checks; the step-run mirror is removed before deletion; `thread` remains. Following the Sources subtransaction retry pattern releases partially acquired locks. The unbuilt SQL still needs verification.
2. **The intended unset/misspelt behavior fails closed**, provided the SQL handles NULL correctly and the setting reaches the migration connection. F2 makes the remote guarantee explicit.
3. **False because of F1.** I found no additional revision query naming `tweets`: whole-row reads exclude it, first-draft inserts name three columns, and carried inserts exclude the mirror policy. `/your-words` downloads also fail through `readArticleRows`, within the broader export failure.
4. **The runtime removal inventory is substantially complete**, with F3’s additions.

I found no established defect in locking `auth.users`, or a production code path creating the harmless missing-twin state suspected. The two connections are intentional: setting only the advisory-lock connection would be insufficient; awaited `onConnect` covers both.

do not build
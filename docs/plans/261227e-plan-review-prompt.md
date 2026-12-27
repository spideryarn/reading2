# Plan review: finish three renames

Read-only. The candidate is `docs/plans/261227e-finish-three-renames-thread-dig-deeper-bibliography-tool.md` (uncommitted, in this tree; base 9075d2c39). Read it, then the code
it describes. Precedents: `docs/plans/261009w-peer-review-becomes-sources-all-the-way-down.md` § The database,
`drizzle/20261010030345_bibliography_expand.sql`, `drizzle/20261227093244_sources_contract.sql`. The rename
rule: `docs/reusable/rename-or-move.md`. House rules: `AGENTS.md`.

Do an independent pass first. Production runs commit 86c7fb677 and migrations run before the new build
is live, so for some minutes (longer if a build fails) old code runs on the new schema.

Report findings with stable IDs (F1, F2 …), severity P0 data loss / broadly unusable, P1 user-visible wrong
behaviour or a broken contract, P2 design risk, P3 prose. Refuse only on an established P0 or P1. For each:
file:line evidence and the smallest fix.

My own suspicions, worth less:
- Is the claim accurate that nothing but the removed press uses `runCitationLookup`, `citation-influence`,
  `citation-paper-passages` and `investigate-quote-guard`? What else would the removal strand or break?
- Is there any reader, stored or in SQL, of the `tweets` column or of the `tweets` key inside it that the
  trigger's key rename would get wrong (functions, views, search, export, transfer, fixtures, provenance)?
- Is renaming the inner key `tweets` → `posts` worth its trigger, against keeping it with a comment?
- Is a stored or hashed value missed anywhere in the "kept on purpose" list?

End with a verdict: BUILD, BUILD WITH CHANGES, or DO NOT BUILD.

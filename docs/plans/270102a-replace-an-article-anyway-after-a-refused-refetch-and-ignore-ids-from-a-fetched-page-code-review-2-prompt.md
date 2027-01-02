# Second review round: read-only

Change no file. Candidate: 5034c203f (base: origin/dev, `git diff origin/dev...HEAD`). Round one: `docs/plans/270102a-replace-an-article-anyway-after-a-refused-refetch-and-ignore-ids-from-a-fetched-page-code-review-findings.md`. How each finding was settled is the last section of `docs/plans/270102a-replace-an-article-anyway-after-a-refused-refetch-and-ignore-ids-from-a-fetched-page.md`.

1. Are the fixes for F1, F2 and F3 right and complete in this snapshot, and did removing your F4 fix leave anything half-removed?
2. F5 was left. Try to show a concrete sequence in which a server on origin/dev, claiming a job with `replacing`, does anything worse than an ordinary re-fetch with every existing check on: lost data, unchecked text published, wrong charging. If you cannot, say so.
3. F4 was left because it needs a stored stage-2 document carrying our ids AND a textless block with child markup; the read-only production trial found five such documents and none of their blocks minted. Is there an ordinary article for which freshness is worse than on origin/dev?
4. A fresh pass over the whole diff for anything round one missed, above all a route to the override that is not the owner's press.

Severity: P0 data loss, exploitable security, wrong charging, service unusable; P1 user-visible wrong behaviour or a broken contract; P2 maintainability; P3 prose. Refuse only on an established P0 or P1 (direct evidence, no inferred step). IDs, file and line, smallest fix. End with one line: ship / do not ship.

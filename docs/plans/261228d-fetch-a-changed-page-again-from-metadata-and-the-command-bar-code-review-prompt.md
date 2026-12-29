# Code review: fetch a changed page again, from Metadata and the command bar

Leave history, production and `.env.local` alone: never deploy, push, or run any version-control
command that throws work away. You are in the worktree that holds the work. The plan is
`docs/plans/261228d-fetch-a-changed-page-again-from-metadata-and-the-command-bar.md`; your plan review
is beside it (`-plan-review-sol.md`). The change is the commit that adds `src/web/RefetchArticle.tsx`,
against its parent.

**First write your findings to
`docs/plans/261228d-fetch-a-changed-page-again-from-metadata-and-the-command-bar-code-review-findings.md`,
before you edit anything.** Then fix what you find inside this stage, leaving the edits uncommitted;
report anything wider rather than building it. Do not change `assertIdsCarried` or how a page's own
`spya-` ids are read: both are defences, for Greg to decide.

Check in particular:

1. `slugForRetry` and `slugForUrlKey(key, prefer)`: can the preference break "one address, one
   article", cross owners, or adopt something unpublished? Is any other caller of the lookup changed?
2. `useStepJob`: `wholeImport` omits `steps`; `writesStep(job, "fetch")` ignores resets; `startsOver`.
   Do jobs from the shelf, a first import or an upload light this row up wrongly, or say false things?
3. `RefetchArticle.tsx`: double presses, a stale confirm, Retry through the confirm, the finished line
   after a failure or a cancel, focus, and whether every sentence in the confirm is true of the code
   (comments, titles, sharing, modes, "stays as it is", "can't switch back").
4. The command bar: gating by owner and web address, and the aliases moved from *Start again*.
5. The tests: would each go red if its claim broke? Is anything asserted only by a mock?
6. The docs and help page: true, and in the right place.

Run the suites you touch and `npm run typecheck`. End with a verdict line: `VERDICT: land`,
`VERDICT: land with the fixes made`, or `VERDICT: do not land`, then findings ranked P0 to P3 with
file and line, what you changed, and what you did not check.

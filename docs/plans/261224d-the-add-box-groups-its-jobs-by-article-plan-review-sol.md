No established P0 or P1. I found four design risks in the plan.

- **F1 — P2, reasoned: the collapsed summary needs its own clock.**  
  **Input:** a running structure step whose polled record stays unchanged for 31 seconds, with its group shut. `jobEngine` suppresses identical snapshots; the one-second clock currently belongs to `JobCard`. Once that card is unmounted, the proposed summary could freeze between the shelf’s minute ticks. See [jobEngine.ts](/var/tmp/spideryarn-worktrees/fbcxn87p-homepage-work-list/src/web/jobEngine.ts:678) and [JobCard](/var/tmp/spideryarn-worktrees/fbcxn87p-homepage-work-list/src/web/AddArticle.tsx:636).  
  **Smallest change:** explicitly require a summary-level `useNow(1000)` while work is active, plus a rendered test advancing time without changing the queue.

- **F2 — P2, established limitation: archived titles are not necessarily available.**  
  **Input:** reopen Home with Archived and Public off, no search, and an earlier mode job belonging to an archived uploaded article. `shelf.archived` starts as `null`; that visit does not request it. A mode job without its own title, URL or upload metadata therefore still gets the slug. “The titles it already holds (live and archived shelf)” overstates what is available. See [Library.tsx](/var/tmp/spideryarn-worktrees/fbcxn87p-homepage-work-list/src/web/Library.tsx:322).  
  **Smallest change:** say “active titles and any archived titles already loaded,” and explicitly accept this fallback. If archived identification is required, request the archive when otherwise unnamed groups need it.

- **F3 — P2, reasoned: specify exceptional outcomes in the summary.**  
  **Input:** a job finishes with `stopCameTooLate: true`. `displayJob` returns `kept`, with an explanation, but the proposed vocabulary only names `Done` for this ending. A shut group could show ordinary completion and disappear eight seconds later without explaining what happened to Stop. Slow-step warnings are likewise unspecified. See [job-state.ts](/var/tmp/spideryarn-worktrees/fbcxn87p-homepage-work-list/src/job-state.ts:681).  
  **Smallest change:** define compact treatments for `kept` and `slow`; test them with groups shut. Calling `displayJob` alone does not ensure its distinctions reach the reader.

- **F4 — P2, reasoned: removing the source line could lose upload provenance.**  
  **Input:** `draft.pdf` has acquired an article title. The group uses that title; grouped cards remove `SourceLine`; the expanded group promises an “address,” which this upload lacks. Its filename could disappear even after expansion.  
  **Smallest change:** explicitly preserve `job.url ?? job.upload?.filename` at group level, retaining the existing URL safety check and unlinked filenames.

A simpler first version would add named, collapsible groups and leave the existing cards intact inside them. That meets Greg’s request while avoiding `inGroup`, source-line relocation, and changes to standalone cards.

Grouping by slug fits the existing owner-scoped queue. Keeping detailed failure sentences behind disclosure is a reasonable design choice with the failure count visible. A native disclosure button is also appropriate; keyboard operation and `aria-expanded` should be acceptance checks.

Read-only review completed. `tests/job-state.test.ts`: **22 passed**. No network or Postgres used.

ready
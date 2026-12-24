# Code review: cluster O1 of the eighth sweep

Candidate: commit `570ca12c0` (`git show 570ca12c0`). Plan: `docs/plans/261224h-eighth-codebase-sweep-umbrella.md` § O1 and § What the review changed. Background: `docs/postmortems/261027b-authorisation-by-a-parent-lookup-expires-before-a-child-row-read-or-write.md`.

You may write. Fix what is inside this cluster, narrowly; report anything wider and do not fix it. Another review is editing `src/maths-import.ts`, `src/front-matter-authors.ts` and `src/jats.ts` now: touch only files in this commit, and do not commit. Your sandbox has no Postgres: name any test you want run and what you expect, and I will run it.

Conditions it had to meet: small and mechanical, one shared place, no new lock order, saves no slower, and a test that goes red on the transfer race.

Look for: a transaction that is not at read committed, where Postgres would raise instead of re-checking; a caller that now takes a different lock order, or holds the lock over slow work it did before; an error path that used the article id outside the transaction; a caller that runs without the request's owner, or as another reader ("view as"); a changed status or message that the browser reads (Skim's 404 text changed); a race test that would pass on the old code or on a lookup inside the transaction followed by a lock by id; and any other locked write to a reader's rows that was missed.

Severity P0 to P3, an ID per finding, evidence for each. End with: ship / ship with fixes / do not ship. Under 700 words.

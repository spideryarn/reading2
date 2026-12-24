# Code review: cluster S1 of the eighth sweep

Candidate: commit `8c11e3b4f` (`git show 8c11e3b4f`). Plan: `docs/plans/261224h-eighth-codebase-sweep-umbrella.md` § S1 and § What the review changed; the original findings are in `docs/investigations/261224h-eighth-sweep-server-sol.md`.

You may write. Fix what is inside this cluster, narrowly, with a test seen red first; report anything wider and do not fix it. Other builders are editing this tree now: touch only files in that commit, leave every other change alone, and do not commit. Tests that need Postgres cannot run in your sandbox; I ran them and they pass (`freshness-deciders-agree`, `citation-blurbs-pg`).

Attack each of the six. In particular: is there any path on which a stored dossier or note written before today now reads as out of date or is hidden? Is the year the queue, Metadata and the GET compare always computed the same way as the one recorded, including at the turn of a year (`pieceFacts` takes `now`)? Can `forced` reach a step that a person did not ask to redo, through the force cascade, a resumed job or an import? Does the new Situate failure put article text or model prose in a log or in front of a reader? Was the existing test that changed asserting a requirement rather than the defect?

My decisions, not the user's: an all-rejected read fails after its paid calls, so a retry pays again; stored notes from abnormal finishes stay shown.

Severity P0 to P3, an ID per finding, evidence for each. End with: ship / ship with fixes / do not ship. Under 900 words.

---
reports: spya-bnembp
ending: shipped
comment: Two sites sent bot checks; the digest was fixed 31 Oct; the arc likely had the wrong sentence count. New runs explain those checks or ask again. Old cards are not cleared here; Dismiss or a future matching success can remove them.
---
# What the failures on the shelf were

`spya-bnembp` (#750, problem), from Greg (admin; `feedback-reporter.ts` exit 0 on the production
row, read again 2026-12-24 before this note). Filed 2026-11-24 10:20 UTC from the homepage, build
d381de87. The screenshot is the same file as `spya-cxn87p`'s. Addenda: none.

> What are all these failures? What went wrong? Investigate and fix

He had four failed jobs on his list that he had not dismissed. That he meant those four is inferred:
the screenshot shows none.

- **OpenReview PDF** (26 Oct) and **a poem at fleursdumal.org** (31 Oct): each site answered with a
  bot check, and we said "not enough on the page". Both still do it. The card now says it is a bot
  check and offers Upload or the extension. We do not get past the check.
- **Sources digest** (31 Oct): a plan too short to use. Fixed that day,
  [261031_1302](261031_1302-sources-digest-planner-wrote-one-lead.md).
- **Arc** (20 Nov): very likely the model wrote one sentence too many for the article's parts, which
  happened again in 1 of 12 reruns. The step now asks once more before failing, and says what
  happened. The arc was written nine hours later, and the card stayed; a failure now leaves the list
  when the same work later succeeds.

Nothing in production was changed, so the four old cards were not cleared. They can leave through
Dismiss, Retry, retention, or a future success of the same work. The list's layout is `spya-cxn87p`'s.

Plan: [261224a](../plans/261224a-failed-jobs-on-the-shelf-what-each-was-and-three-fixes.md).
Postmortems: [261224b](../postmortems/261224b-refused-is-not-refused-for-the-right-reason.md),
[261224c](../postmortems/261224c-one-unlucky-answer-was-the-end-of-the-job.md),
[261224d](../postmortems/261224d-a-failure-nothing-ever-takes-back.md).

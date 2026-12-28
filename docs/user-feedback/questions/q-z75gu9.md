---
id: q-z75gu9
report: none
status: answered
acted: spya-kvug3d
asked: 2026-12-27
title: May the old Dig deeper answers and the old thread column be deleted?
refs: session finish-renames · docs/plans/261227e-finish-three-renames-thread-dig-deeper-bibliography-tool.md · q-vs5rct
---
Finishing the renames leaves two old things in the live database that nothing on screen uses. Deleting them can't be undone, so I need your yes. Answer like "1A 2A".

1. Bibliography once had a "Dig deeper" button, which researched one cited work and stored what it found. The button is gone, but four answers are still stored. All four are yours, on three articles, and none is shown anywhere today. What should happen to them?
  A. Save them to a file for you, check the file against the database, then delete them and their table. You could still read them in the file, but not in the app.
  B. Keep them where they are. This costs almost nothing to store, but we go on carrying a table and some code for a feature that no longer exists.
  Recommendation: A.

2. The posts in Summary's Thread are about to be stored under the name "thread" instead of "tweets". For safety, the next release keeps every thread under both names. Once that release is live and working, may the old "tweets" copy be deleted?
  A. Yes, once a check shows that both copies match. If any differ, the deletion stops and changes nothing.
  B. Keep both copies. Every thread stays stored twice, and the old name stays in the code.
  Recommendation: A. You agreed to the same step for Sources, and it went through today.

Details

1: you asked on 27 December to finish the three half-done renames, which included removing what was left of Bibliography's Dig deeper. The unused code has been removed. The stored answers were left alone because they are a reader's data, even though that reader is you.

2: the release goes live a few minutes after its database change, so for that short time the old version of the app has to work with the new database. Keeping both names makes that safe. After that the old copy has no use.

Greg, 2026-12-28 (`spya-kvug3d`):

> 1A
>
> 2A

Both go ahead in one job (qi-k24phqrh): the four answers are saved to a file and checked against the database, then they and their table are deleted, and the old "tweets" copies with them. The thread rename has been live since 27 December, 21:19 UTC.

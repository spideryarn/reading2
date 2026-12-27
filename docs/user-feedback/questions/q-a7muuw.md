---
id: q-a7muuw
report: none
status: answered
acted: spya-gpyezs
asked: 2026-12-24
title: Two leftovers from the code sweep: finish the Sources rename, and check import loops on every typecheck?
refs: qi-3y24sb9z · qi-mzfxw3q2 · docs/plans/261224h-eighth-codebase-sweep-umbrella.md · docs/plans/261011ae-sources-rename-contract.md · docs/postmortems/261024m-import-cycles-closed-by-a-new-caller.md
---
Two leftovers from the code sweep you asked for need a yes or a no. Answer like "1A 2A".

1. In October, Citations became Bibliography and Debate became Reception. For safety the database kept a second copy of three columns under the old names. Shall I finish the job and delete the old copies?
  A. Yes. The old columns, old web addresses and the code that keeps both copies equal all go. It changes the production database and cannot be undone except from a backup. The change checks first that both copies match, and stops without changing anything if they do not.
  B. Leave both. Nothing breaks. Every article goes on carrying its bibliography, reception and claims twice, and every change to them has two names to remember.
  Recommendation: A.

2. Should the check that every session runs before it finishes also refuse import loops (file A needs file B, which needs file A)?
  A. Yes. Each run takes about eight seconds longer, and a loop is caught by the session that made it.
  B. No. Loops are still caught later, by the full check, after they have reached everyone else.
  Recommendation: A.

Details

1. The new names have been live since 10 October, with about seventy deploys since. The last step was written on 11 October and never finished: the session doing it stopped, and its work sits unsaved in one folder on the box. I have not touched that folder. If you say A, the change is written again against today's database, rehearsed on a copy, reviewed by GPT Sol, and it goes out with a normal deploy. The only person who could notice is somebody with a tab open since before 10 October, who would have to reload.

2. Import loops make code load in an unpredictable order. In October two sessions each added one on the same day, both reported their checks as passing, and nobody was told until the full check failed. A note written then recommended A and left it to you, because it changes what a shared check does.

Greg, 2026-12-27 (`spya-gpyezs`):

> 1A
>
> 2A

Both go ahead: the old Sources columns are removed by a freshly written, rehearsed and reviewed migration, and import loops join the check every session runs. Each has its own session.

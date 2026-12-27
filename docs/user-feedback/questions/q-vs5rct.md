---
id: q-vs5rct
report: none
status: answered
acted: spya-vr37uc
asked: 2026-12-24
title: Three leftover old names: rename tweets to thread, Bibliography's investigate, and a chat tool?
refs: session tidy-renames-sweep · docs/plans/261027g-partial-renames-swept-and-the-rename-policy.md (follow-ups F1, F2, F4) · docs/plans/261003l-fewer-top-level-modes-tweets-become-summary-s-thread.md · docs/plans/261009k-ask-in-chat-replaces-dig-deeper-and-a-chat-goes-back-to-its-item.md (D5)
---
Three names still say the old thing under the screen. Each needs a database or stored-name change, so each is yours to call. Answer like "1A 2B 3A".

1. The Thread view. On screen it is Summary's Thread; underneath, the step, the database column, the address /api/tweets and the files are still called tweets.
  A. Rename it all to thread, as its own planned piece of work, the way Skim and Sources were renamed. Costs one plan and a migration; a tab open across the deploy reloads once.
  B. Keep tweets underneath (now marked as deliberate in the code). Free, but the two names stay.
  Recommendation: A.

2. Bibliography's old Dig deeper. Its button went on 2026-10-09 (Ask in chat replaced it), but the server half and its table are still there, under the name investigate. Since 2026-10-20 Investigate is also a different, live Sources tab, so the name now means two things.
  A. Remove the old server half and its table (keeping, or exporting, the stored answers first). One name left. Costs: old answers are no longer shown, if anyone still sees them.
  B. Keep it, and rename it dig-deeper all the way down, table included.
  C. Leave both as they are.
  Recommendation: A, if nothing reads those answers any more; otherwise B.

3. Two small ones. The chat tool that lists the Bibliography is still called article_citations, and dictation still listens for the retired words "gist column" and "granularity zoom".
  A. Rename the tool to article_bibliography, keeping the old name as an alias so old conversations still read, and drop the two dictation words.
  B. Leave both.
  Recommendation: A.

Details

You asked on 2026-10-27 whether renames had only been partly applied. A sweep found the code mostly renamed and the comments and docs behind. Those are fixed on dev. These three are what is left that touches stored data or addresses, which is why they come to you rather than just being done.

1: plan 261003l, on 2026-10-03, deliberately kept the tweets name underneath. That was three days before your rule that "a rename on screen is a rename all the way down" (2026-10-06).

2: decision D5 in plan 261009k left "remove or reuse the old Dig deeper server half" open for you. Settling it decides whether the rename is worth doing at all.

3: renaming a chat tool changes a name stored inside past conversations, hence the alias.

Three smaller follow-ups need no decision and are listed in plan 261027g for an agent to pick up: renaming the Outline file names to Structure's list face, the remaining lowercase "a debate" in test prose, and a fresh Help screenshot of the glossary card.

Greg, 2026-12-27 (`spya-vr37uc`):

> If these are renames that we have already agreed to and have already more or less enacted, then yes, we would want to clean up/finish things off so that there aren't vestigial confusing things that need renaming.

Read as the recommendation on all three (1A, 2A if nothing shows the old answers any more and otherwise 2B, 3A). Stored answers are exported before any table goes. Starts after the Sources columns are done, because both change the database.

---
id: q-gfxrj3
report: none
status: answered
acted: spya-curfxg
asked: 2026-12-24
title: May the rename rule say a rename is finished only when a grep for the old word comes back clean?
refs: session tidy-renames-sweep · docs/plans/261027g-partial-renames-swept-and-the-rename-policy.md · docs/reusable/rename-or-move.md
---
May I add one paragraph to the rename rule (rename-or-move.md) saying a rename is finished only when a search for the old word comes back clean, and that a name kept on purpose says so where it lives?

A. Add the paragraph below, as written. Costs: about 60 more words in a rule doc agents read when renaming; each rename takes one extra search at the end. Gives: prose stops lagging behind code, and the next sweep stops re-finding deliberate leftovers.
B. Add only its first half (run the search last, read every hit), without the "say so where it lives" part. Shorter, but kept names stay indistinguishable from missed ones.
C. Leave the rule as it is. Nothing to read, but the same drift comes back.

Recommendation: A.

The text, at the end of the section "A rename on screen is a rename all the way down":

Before:
  ...A grep should find one name, not two.

After:
  ...A grep should find one name, not two.

  It is finished when that grep comes back clean, so run it last. Grep for the old word as prose writes it, capitalised (the Debate, Citations mode), as well as the identifier stems, across code, tests, scripts and live docs, and read every hit. Each one left must be dated history, the ordinary English word, or a deliberate leftover (an alias for old links, a kept prompt tag, a name a column still holds). A deliberate leftover says so where it lives, in a comment naming the plan. An unmarked leftover cannot be told from a missed one, so the next agent copies it.

Details

You asked on 2026-10-27 whether any renames were only partly applied, because a name changed on screen but not elsewhere confuses future agents. You then said it was perhaps less about a monthly sweep and more about a rename policy.

What the one-off sweep found: every rename since August carried the code and the database all the way down (names in the code, files, addresses, database columns, stored values). What lagged was the product word in comments and docs. For example the code renamed DebatePanel, but the comment above it still said "the Debate's rows". After the Sources rename, several hundred comment and doc lines still called Reception and Claims "Debate". Those are fixed now and on dev.

Why the current rule let it through: it already says "a grep should find one name, not two", but nothing says when a rename is finished. Renames ended when the code compiled and the tests passed, and prose can never fail a test. Separately, names kept on purpose (Tweets.tsx keeps its name because the database column is still tweets) were recorded in the plan, not beside the name, so a reader could not tell a kept name from a missed one, and copied the old word into new comments.

The rule doc is one you approve wording for, so nothing has been applied.

Greg, 2026-12-27 (`spya-curfxg`):

> Yes, it broadly makes sense that a rename should come back clean from a grep. That said, there may be reasons why it's not completely clean. So you may choose to leave the planning docs alone as historical records. You may have a document that captures the rename somewhere so that we have a record of the fact that the rename happened, etc., etc. But I mean, you know, the grep should be clean in terms of actual usage of the old name, if that makes sense. Update the sort of wording or process accordingly as you see fit.

The paragraph is in rename-or-move.md, reworded to his answer: clean means no actual use of the old name, and dated records keep it.

# 261227d — A "New here?" line in place of the guide opening itself, and "?" asks inside Chat

Owned by [plans.md](../project/plans.md). Two answers of Greg's, both about how Chat opens in the
reading view. They follow
[261224b](261224b-first-open-guide-modes-as-buttons-and-a-tour.md).

> B And actually that idea of just the small line at the top for people who are new might even be
> better (and less confusing/intrusive) on the desktop/larger screens as well.
>
> — Greg, 2026-12-27 (`spya-z0yatm`), on [q-twxy86](../user-feedback/questions/q-twxy86.md)

> A
>
> — Greg, 2026-12-27 (`spya-y2udxx`), on [q-v24m4h](../user-feedback/questions/q-v24m4h.md): ask it
> inside Chat, as a new conversation; the one on screen stays in Chat's list

## Stage 1. The line

Every first open shows the article alone, at every width. A new reader also gets one line under the
title, where the reading view's other notices go: **"New here? See what you can do with this article"**, and a cross. The words are the button:
they open the guide through the door the command bar uses (`openTheGuide`).

**Who is new.** The owner of the article, who has opened none of their *other* articles.

- Today's rule asks *has this reader opened this article anywhere?* (no key in this browser, no
  place on the server), because the guide was a default for each article. "New here?" is about the
  person, so the same question is asked of their other articles.
- The server answers it, on the owner's article read, beside `readingPlace`: `firstArticle`, true
  when no other article they own has `opens > 0` (`articles.opens`, which the reading view's own
  record-open keeps and a transfer resets). One `exists`, no migration, the same on every device.
- So a reader with a shelf never sees it, and nor does a new reader on their second article. On
  their first it is there on every open, a reload included, until it is pressed or crossed.
- **Owner only.** The guide is a paid conversation about your own article, so a signed-out reader, a
  private link and somebody else's public article get what they get today: the article. A
  signed-in visitor used to be sent to `?mode=chat&guide=1` too, which drew only the sentence about
  what a visitor cannot do; they now get the article.
- Not in a tab viewing as another reader.

**Where the dismissal is kept.** `localStorage`, keyed by reader (`spya.newHereDone.<reader>`,
`storageReader`), where first-open memory is. A press retires it as a cross does: it has done its
job. A storage that refuses keeps it for the life of the page. On a second device it can return
once, and only while they are still on their first article.

**What goes.** `firstOpenSearch`, `firstOpenHref`, `claimFirstOpen`, `GUIDE_FIRST_OPEN` and
`first-open-purpose.ts`: nothing puts a default on an address any more. `useLastView` keeps the
restore, the server's place, and the empty key that means *opened*.

**A consequence, for Greg.** The add page's *Why are you reading this?* was asked by the guide on a
wide screen and by a small dialog on a phone. With no guide on screen the dialog is the only one
left to ask, so it asks at every width, as on a phone today: only when the add page opened the
article by itself, its box was never touched, and there is no reason stored.

**With the small-screen banner.** On a phone both could show. One at a time: a visit that began with
the line does not draw the banner.

## Stage 2. "?" and the chat button, with Chat or Learn open

Both set `chatDraft`, which the floating window reads, and that window is off in Chat and Learn. The
draft then waits, and a "?" sends itself when the window next draws. `askPassageInChat` already
routes a comment's question and a citation's check the other way in those modes; these two never did.

- **"?"**: a conversation about the paragraph is reopened in Chat (`openThreadInChat`, which
  switches Learn to Chat). Otherwise the question goes over as a sent handoff, a new conversation,
  with its anchor and `help: true`, which the handoff learns to carry.
- **The chat button**: the same reopen. Otherwise a new conversation in Chat with the paragraph's
  heading in the box, waiting for the reader's question. Its anchor waits beside the words
  (`ChatDrafts.anchor`), as an origin does, and goes with the first Send. A second press reopens
  that unsent one.
- **Nothing is remembered.** Neither sets `chatDraft` in those modes.
- **A second press while the first is being answered must not buy a second.** Chat does not tell the
  summaries about a conversation until an answer settles. So a passage's anchor is kept in the
  drafts exactly as an origin is: from the press until the summary list has the conversation, moved
  with a corrected id, dropped with the words, and set aside when the server refuses the question.
  Both buttons look there after the summaries.

## Options passed over

- **The line on every article's first open until crossed**: today's rule exactly, but it greets a
  reader with a hundred articles as new.
- **A column for the dismissal**: truly once across devices, for a migration and a write path. The
  gap is one extra cross.
- **Dropping the reason dialog on wide screens**: quieter, but new articles would then have no
  reason unless the reader finds the box, and modes are written from it. Greg's to decide.
- **B for "?"** (leave Chat for the floating window): Greg chose A.

## After the plan review

[GPT Sol's review](261227d-plan-review-sol.md): build with changes.

- **F1, F3, F4 taken.** The first draft put a sent question straight into the summaries. That missed
  a question typed and sent from the box, and a row there reads as "the server has it". The anchor
  now has an origin's life instead, one mechanism rather than two (Stage 2, last bullet). An address
  naming a pending chat the band has lost begins it again under its id.
- **F2 taken.** No Live while an anchor is pending.
- **F5 taken, smaller.** A preloaded or offline copy can carry an old `firstArticle: true`. An
  offline copy counts as "not known", and any read that says *false* retires the line in that
  browser, so an old *true* cannot bring it back.

## Done looks like

Tests red first for each stage, typecheck, the suites, Sol on the plan and the code, a browser check
at 390, 820 and 1440 in light and dark, and the docs and Help pages that said a new article opens on
the guide.

## After the browser check

- The line was built as the small-screen banner's box, and lined up with nothing: 48rem wide over a
  narrower column on a desktop, against the screen's edge on a phone. It is now a plain line inside
  the masthead's own column (`Masthead`'s `children`), so it starts where the title does.
- The postmortem ([261227b](../postmortems/261227b-a-press-in-chat-was-kept-and-sent-later.md)) found
  one more way a press waited and was sent: "?" while Chat's panel shows its crash message, then *Try
  Chat again*. The retry now drops it.

## After the code review

GPT Sol, *ship with the fixes I made* ([its answer](261227d-code-review-sol.md)). F1, fixed: with an
older chat about a selection in the paragraph, the chat button reopened that one rather than the
question just asked ([261227a](../postmortems/261227a-stored-and-pending-conversation-candidates-must-share-one-ranking.md)).
F2, left: a citation check adds its row to the list before the server has it, and the list is what
clears what is waiting. It is older than this plan.

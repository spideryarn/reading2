# Stored and pending conversation candidates must share one ranking

Found in the review of [261227d](../plans/261227d-new-here-line-and-question-mark-asks-in-chat.md),
before approval to ship. No reader impact was established. With an existing chat about selected
words, pressing a paragraph's **?** began a whole-paragraph question. Pressing its chat button
while that answer was arriving opened the older selection chat instead.

## The cause: storage precedence replaced conversation specificity

Commit `1baf7ed85` added pending passage conversations to `Reader.chatAboutBlock` as a fallback:
`threadFor(chatSummaries, blockId)?.id ?? drafts.threadAbout(...)`. But
[`threadFor`](../../src/web/useChatAnchors.ts) ranks a whole-paragraph conversation above a
selection conversation. It can rank only the stored summaries passed to it. Converting its result
to an id before considering pending conversations made the source of the candidate outrank what
the conversation was about.

The existing tests exercised stored conversations and pending conversations separately. Neither
contained the competing selection chat. Both branches therefore passed while their composition
violated the existing rule. A read-only root-cause review confirmed the introducing commit and
the ranking mismatch.

The added interaction test in
[`question-press-answer-does-not-loop.test.tsx`](../../tests/question-press-answer-does-not-loop.test.tsx)
failed first with `Received: "spya-select"` where the pending whole-paragraph id was expected.
It passes with the fix: stored whole paragraph, then pending whole paragraph, then stored selection.
The pending lookup still admits only submitted conversations outside Chat and Learn.

## What would catch this class, ranked by effort against value

1. **Test competing candidates from both sources together.** Added the real-app interaction above;
   it observes the selected conversation and checks that the button sends no extra question.
2. **Preserve the fields needed to compare candidates until selection is complete.** The narrow
   fix keeps the stored summary long enough to inspect its anchor. This is also the appropriate
   long-term fix while there are only these two sources.
3. **Always prefer pending conversations:** rejected, because it would change the ordering between
   two whole-paragraph candidates too.
4. **Build a unified conversation index:** rejected as unnecessary complexity. The existing
   specificity rule and a small explicit comparison cover this defect.

Owned by [postmortems.md](../project/postmortems.md).

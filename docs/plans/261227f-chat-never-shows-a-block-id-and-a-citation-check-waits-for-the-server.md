# 261227f — Chat never shows a block id, and a citation check waits for the server

Owned by [plans.md](../project/plans.md). Two small bugs left over from
[261227d](261227d-new-here-line-and-question-mark-asks-in-chat.md), sent by the Overseer.

## 1. "About block epw4h3" is on the reader's screen

A question asked from a paragraph opens with `About block epw4h3 ("opening words…"):`
(`askAboutBlock`, src/chat-question.ts). The reader sees it in the question, the conversation's
title, Chat's list, the question's editor and the floating chat; that chat's own heading also said
*Ask about epw4h3* before anything was sent.

**The words sent and stored do not change.** The route rebuilds a citation check's question and
refuses any other, and tabs opened before a deploy go on sending the old one. One function,
`questionAsShown`, turns that opening into **"About this passage"** wherever it is drawn. It reads
stored words too, so older conversations are mended with no data rewritten.

- *This passage* is the app's phrase already (*Ask a follow-up question about this passage*), and is
  true of a selection and of a whole paragraph. The opening words, where there are any, still follow.
- **By the text, not by the conversation's anchor**: a conversation begun in this tab does not carry
  its anchor until a reload. The match is the machine's exact opening: a six-character id, then `:`
  or ` ("`.
- **The one box filled for the reader to finish** (the gutter's chat button, with Chat open) is
  filled with the shown words, because the box is both what is seen and what is sent. The model is
  told the block by the conversation's anchor, on every turn (`anchorSection`, src/converse.ts). A
  rewritten question goes the same way.
- **Not changed**: the Markdown copy and `your-words.md`, which keep ids on purpose as provenance
  (src/chat-markdown.ts), and the id chips inside an answer.

Passed over: changing the words sent, which leaves every stored conversation as it is and breaks a
citation check from an open tab.

## 2. F2: a citation check's row counts as saved before it is

**Real.** `handoffThread` puts the check's row in the summary list at the press, and the clean-up in
Reader.tsx read being in that list as being stored. So the work and the paragraph it was waiting to
store were forgotten at once. What a reader could meet:

- A check refused before it was stored (a dropped connection, a limit), with Chat open: the next
  question typed there was stored as a chat about no passage, with no way back.
- A server that stores the chat under another id: the first row was never renamed, so the paragraph
  counted one chat twice.

The fix: `useChatAnchors` already knows which ids an answer from the server has named. It now says so
(`isStored`), and the clean-up asks that.

**One consequence handled**: the route takes a citation check's identity only with the check's own
question. Now that the identity outlives a refusal, a different question typed there would be
refused. So only the press sends it; what is typed afterwards keeps the paragraph alone.

## Done looks like

A test red first for each, typecheck, the affected suites, GPT Sol's code review, a browser check of
a new and an old conversation.

## After the code review

[GPT Sol](261227f-code-review-sol.md) made one change, **not taken**. It retired an item's chat when
the connection was lost before the server answered, so that a later question stored under a
corrected id would not be counted twice. But a lost connection is not a refusal: the server may have
the question and be answering it, and with the change a second press on the citation asked, and paid,
again. A test showed that, and now holds the rule. What is left is a double count needing a lost
connection and a corrected id (about one in a million) together, until a reload.

The browser check passed at 1440 and 390, on a new conversation and on ones stored before. It noticed
that a conversation's one-line gist, which a model writes from the stored words, can itself say
"Paragraph e68t9h". That is the gist prompt's, and not changed here.

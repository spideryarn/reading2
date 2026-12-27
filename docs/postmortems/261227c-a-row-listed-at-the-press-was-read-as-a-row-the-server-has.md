# A row listed at the press was read as a row the server has

Found by GPT Sol reviewing [261227d](../plans/261227d-new-here-line-and-question-mark-asks-in-chat.md)
(its F2) and fixed in [261227f](../plans/261227f-chat-never-shows-a-block-id-and-a-citation-check-waits-for-the-server.md).
Nobody reported it. With Chat open, a citation's *Does it say that?* that was refused before it was
stored forgot its work and its paragraph, so the next question typed there was stored as a chat about
neither.

## The cause: one list, two meanings

`Reader` keeps what a new conversation is about until the server has it, and forgets it when the
conversation's id turns up in the summary list. That was true for every kind of handoff that waits to
be told by the server. A citation check does not wait: its card draws from the same list, so
`handoffThread` adds the row at the press (`chatAnchors.add`, commit `f33f44e8a`). The list then held rows of both kinds,
nothing on a row said which, and the clean-up read them all as stored. `useChatAnchors` did know,
in `confirmed`, and kept it to itself.

So each half was right alone. The class is **an optimistic row read as an acknowledgement**: a list
that starts as "what the server said" gains "what we expect it to say", and its older readers are not
asked again. The same file has a relative,
[261005q](261005q-a-refetch-cannot-tell-never-had-from-no-longer-has.md), where the missing fact was
the same one.

## What would catch it, by effort against value

1. **Make the list's owner answer the question.** Done: `isStored`, with a note on it saying that
   being in `summaries` does not mean stored.
2. **Test the refusal of every handoff that adds its own row.** Done for this one, in
   `tests/glossary-and-bibliography-ask-in-chat.test.tsx`, with the server renaming the chat as a
   second case; both were red first. The item buttons had the refusal test. The citation check, the
   one with a different path, did not.
3. **Put `stored` on each summary**, so a reader cannot overlook it. Stronger, and passed over: one
   caller needs it, and every place that makes a summary would have to say.

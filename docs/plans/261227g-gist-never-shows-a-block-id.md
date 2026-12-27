# 261227g — A chat's one-line summary never shows a block id

Owned by [plans.md](../project/plans.md). The bug left over from
[261227f](261227f-chat-never-shows-a-block-id-and-a-citation-check-waits-for-the-server.md), sent by
the Overseer.

A small model writes one line on what each chat covered (the gist, `src/chat-gist.ts`). It reads
the stored words, which name the paragraph as `About block e68t9h`, and sometimes copies the id:
*"Paragraph e68t9h: whether AI consciousness matters…"*. In the local database, 2 of 60 gists do.
The reader sees the line on the mark of the item a chat was started from, under a question in
Sources › Investigate, and under a comment that started a chat.

## The fix

One function, `idsInWords` beside `questionAsShown` (`src/chat-question.ts`), used twice:

1. **On what the gist's model reads** (`gistInput`), so a paragraph is named in words.
2. **On the line when it is shown**, for lines already saved. In one place, the server's
   `summarise`, which every screen's gist comes through. Nothing stored changes, and the model's own
   index and the export keep the line as written.

**A prompt rule was tried first and did not work.** The Overseer asked for one: *never write the
code; say what the paragraph is about*. On the six local chats that start from a paragraph, twenty
runs each, the old prompt leaked in 10 of 120 lines and the new in 9. So the prompt is unchanged.
With the ids taken out of the input: 0 of 120, against 11 of 120 in the old arm run beside it. On 24
local chats, two runs an arm, the lines read as specific as before and are as long (29 words).

**Which six characters are an id is asked of the conversation, not guessed.** *future*, *answer*,
*number* and *system* all fit the id's shape, and are in the local gists. The gist model sees only
the conversation, so an id it copied is in there too: after `spya-`, or in `About block …`. Only
those, and the chat's own anchor, are hidden. A complete id written with its `spya-` is always ours.

**The words**: *block e68t9h* becomes *this passage*, the phrase 261227f chose, or *passage* after
*the* or *Gwern's*. An id-only citation in brackets goes; links keep their destinations.

Passed over: a pattern alone (breaks real words); looking the ids up in the article (a load for
every fetch, and it misses a block a re-extraction dropped).

## Done looks like

Tests red first, typecheck, the affected suites, old and new input on the same real chats, and GPT
Sol's code review.

## After the code review

[GPT Sol](261227g-code-review-sol.md) found five faults and fixed them, all taken: a slow match on
long runs of spaces, an id learnt from part of a longer name, damaged links, "Our this passage", and
an id after a `#`. Measured again on the final code: 0 of 120, against 13 of 120.

**Left as it is**: a real id that happens to spell a word (`spya-future`), cited in a chat whose line
also uses that word, would turn the word into "this passage". Few ids spell a word, so it is not
worth a rule.

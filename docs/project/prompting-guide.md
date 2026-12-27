# Prompting guide — the words a prompt puts in front of a reader

Up: [architecture.md](architecture.md)

Every prompt in this app that writes words for a reader carries **one shared plain-words rule**.
This is what the rule is, how it trades plain words against the paper's own wording, where it
lives, and how to measure a prompt change before calling it an improvement. Part of
[architecture.md](architecture.md); the prompts themselves are listed in
[ai-gateway.md](ai-gateway.md) and each mode's own doc, and a new mode's checklist is
[mode.md](mode.md).

## The rule, in Greg's words

> we want to make this plainer/simpler language rule common across *all* prompts that generate
> text of any kind. And ideally also in a way that it will apply to all future prompts … P.S. I do
> think this is a subtle goal, because a) on the one hand we really want to use simple language;
> b) on the other, we'd like to stay true to the wording of the paper. I think perhaps (a) is more
> important (especially for summaries, explanations), though perhaps (b) plays more of a rule in
> headings? Not sure. Use your judgment.
>
> — Greg, 2026-09-28

It began with two reader reports on the same complaint, three weeks apart:

> use slightly plainer/simpler/easier-to-understand language, while still trying to stay close to
> the language of the text
>
> — Greg, 2026-09-03

> we want the summaries to really use simpler language, because half the problem is we may not know
> what the jargon means, and the glossary as well especially should explain in simpler language.
>
> — Greg, 2026-09-26

**The first version failed in a way worth knowing.** It said *keep the article's own words for the
things it names, and ordinary words for everything else*. Every term of art is a thing the article
names, so the rule exempted exactly the jargon. The fix: **a name is a handhold, not an
explanation**. Keep the author's term, because the reader will meet it again in the prose, but make
the sentence understandable to someone who does not already know it. And, in the same breath,
**plainer means equally specific**. The product augments reading
([product-vision.md](product-vision.md)), so a plainer sentence that has lost a number, a direction or a hedge is
worse, not plainer.

## The trade-off, by kind of text

| what the prompt writes | which wins | so |
|---|---|---|
| **explains** — an answer, a summary, a definition, a reason, feedback, a caption | plain words | say what it means here, in everyday words, first; keep the article's term and explain it where it first appears; never explain one hard word with another |
| **asks** — a question put to the reader | plain words | the article's term as the topic; the rest in ordinary words; never explain the term inside the question or give the answer away |
| **names** — a label, heading or title the model writes | the author's wording | the author's key term with ordinary words around it: a landmark the reader matches to the text, never a pile of field nouns |
| **copies** — a quotation, a name, an author's heading | the author's wording, exactly | untouched |
| **speaks** — words heard, not read | plain words | short sentences, the meaning before the name, no brackets, no notation read aloud |

The reader is **a curious reader who has not studied this field**, unless the prompt or the
reader's own profile says otherwise. The referee prompts name their reader as a peer reviewer in the
field, and a reader whose profile claims the background gets it assumed
([reader-profile.md](reader-profile.md)).

**Why plain wins in explanation.** An explanation is what the reader reads instead of the prose, for
a moment. Blind reads found the plain version better in 67–70 of about 90 pairs, with fidelity no
worse ([the plan](../plans/260926a-plainer-summaries-and-glossary.md)). What the paper's wording is
for, meeting the term again in the text, survives through the handhold.

**Why the author wins in a label.** A label has no room to explain, and its job is to be recognised
against the page. At the coarse zoom levels a column of labels is a summary in its own right, so
"the author's term" is not licence for jargon either.

## Where it lives, and how a prompt uses it

`plainWords(...kinds)` in [`src/plain-words.ts`](../../src/plain-words.ts). It returns a
`PLAIN WORDS` section: a short core in every call, plus one paragraph for each kind of text the
prompt writes (`"explain"`, `"ask"`, `"landmark"`, `"spoken"`). Interpolate it as its own section,
near the end, the way `PROFILE_RULES` in `src/profile.ts` is:

```ts
const SYSTEM = `…the prompt's own sections…

${plainWords("explain", "landmark")}

${PROFILE_RULES}`;
```

- **Name every kind the prompt writes.** The sketch prompt writes claims and node labels, so it asks
  for `"explain"` and `"landmark"`. A prompt with its own measured, field-specific rules (the
  summary and glossary prompts) takes the core alone, `plainWords()`, and keeps its own detail.
- **The prompt's own rules win where they are more specific.** The core says so. A field's length,
  shape, which source may support it, which field a fact belongs in, and anything to be copied
  exactly are all the prompt's business. Do not delete a field rule to make room for this one.
- **Delete the prompt's old plain-words bullet** when it gains the section, so it gives one rule, not
  two.
- **Watch for the rule fighting one already there.** Chat and Learn may bring in what they
  found on the web, so neither may be told to use "no term the piece did not use"; that clause was
  written once and cut for exactly this reason.
- **Block ids and numbers are not words for a reader either, and that rule lives with the ids.**
  `BLOCK_ID_NOTE` in [`src/article-prompt.ts`](../../src/article-prompt.ts) is printed in every
  `articleWithIds` article, so a prompt shown ids is told not to write "block 39" or "block
  spya-…" in prose, and a prompt shown none is not. The structure step's prompts, which number their
  own blocks, do not say it yet: no leak has been seen there, and the note's wording does not fit
  their numbered lines, so `toc/10` passed it by (`src/article-prompt.ts` says why).
  Why it is not in the core above:
  [260928c](../plans/260928c-block-refs-shown-to-readers.md).
- **Summarising the whole piece? Leave its paperwork out.** `paperwork(kind)` in
  [`src/paperwork.ts`](../../src/paperwork.ts) is a second shared section, beside `plainWords`: the
  title block, the authors' list, affiliations, acknowledgements, funding, disclosures and the
  reference list are paperwork when they only identify the piece or record how it was produced,
  published or sourced, and content when the piece uses them. `"summary"` leaves it out;
  `"structure"` keeps the node a table of contents must have and labels it, and labels a node that
  is only the front abstract the same way; `"pick"` chooses no question, quote, idea, term or date
  from it; `"part"` keeps Arc's one sentence for a paperwork part, about the argument and never the
  paperwork (a label broke Arc's sentence count).
  Every prompt handed the whole article carries it, or is in `PAPERWORK_EXEMPT` in the same file
  with its reason — Bibliography, the referee prompts, and the modes that answer the reader, who may
  ask who funded it. `tests/paperwork-coverage.test.ts` holds that, the way the plain-words test
  does. The evidence is
  [261001p](../plans/261001p-summaries-skip-the-paperwork-and-lead-with-the-takeaway.md),
  [261003c](../plans/261003c-summary-and-structure-skip-the-front-matter.md) and
  [261003d](../plans/261003d-paperwork-in-every-whole-piece-mode.md).
- **No words for a reader, no rule.** A prompt whose output is a verdict, a URL, ids or a verbatim
  transcription is listed in `PLAIN_WORDS_EXEMPT` in the same file, with its reason. A transcriber
  told to prefer common words is a transcriber invited to tidy.

**It is the default, and a test holds it.** `tests/plain-words-coverage.test.ts` finds every file
that calls a model and fails unless the file uses `plainWords(` or is exempt with a reason. It
finds the call by the wire function that makes it, and it lists by hand the prompt files whose call
is made elsewhere. Its header says what it cannot see. Name a new prompt `…_SYSTEM`, like every
other prompt here, so people and tools can find it.

**Changing the shared text changes every prompt that uses it.** So bump the version stamp of every
stamped prompt it reaches, and measure first.

## The wider world, labelled: `widerWorld`

> I do want to distinguish between what is in the article versus what's in the pre-training
> versus what's in the web search. But I don't want to restrict it into black and white away to
> what's in the article.
>
> — Greg, 2026-10-18 (`spya-h5mteu`)

`widerWorld({ search, origins?, placement })` in [`src/wider-world.ts`](../../src/wider-world.ts)
is a third shared section. It goes in the prompts that answer or mark the reader and otherwise
keep to the article: Chat, Recall and Quiz marking (and Tutorial, until it was folded into
Recall on 2026-10-20). It tells the model to speak up
unasked when a checkable fact in the piece is wrong, or when a consensus or a live dispute bears
on a central claim, and at no other time. The three sources stay apart in the sentence: what the
article says carries its block id, the model's own memory is said to be memory, and a search is
linked. The outside view is never used against a reader who read the piece right. Where the note
goes is each prompt's own `placement`, because Recall must still end on its nudge and Quiz may
not open with a verdict. `tests/wider-world.test.ts` pins each variant and where it sits.

**Not for the prompts that represent the piece**: Summary, Glossary's `senseHere`, FAQ, the thread.
Outside knowledge filed under the article's label is the regression § Measuring warns about.
Explore has its own, wider `THE WIDER WORLD`, since placing the piece is that mode's job. The
evidence is [261018c](../investigations/261018c-modes-say-when-the-piece-is-wrong.md).

## What every conversation is for: `CHAT_PRINCIPLES`

> Do we have a system prompt (for Chats) (or something equivalent that all Chats share)? … We want
> it to be concise. And probably framed in terms of broad principles, rather than a detailed list
> of rules.
>
> — Greg, 2026-10-19 (`spya-u3yw2a`)

`CHAT_PRINCIPLES` in [`src/chat-principles.ts`](../../src/chat-principles.ts) is a fourth shared
section, for conversations only: Chat, Learn's Recall, Explore and the guide. Five principles —
leave the reader sharper, not more dependent, and sooner; candid, not agreeable (recheck under push-back, then
hold or revise, saying why); make it clear how you know each thing; do not assume they have read
it, or know a person or work you bring in (introduce it where you name it); plain, pitched to them,
and point at the part of Spideryarn that would serve them better. It
sits **near the top**, after each prompt's opening description and before its first named rule
section, framed as the spirit behind the rules below, so a prompt's own, more specific rules still
win. Its broad intent deliberately overlaps the detailed sections above, but it does not copy their
mechanics: each line leaves the how to `CLAIM_ORIGINS`, `widerWorld`, `plainWords` and
`PROFILE_RULES`. `tests/chat-principles.test.ts` holds which kinds carry it (Referee's
find-reviewers is exempt, with its reason) and keeps it short; the word budget is the test's. Live's spoken prompts do
not carry it yet. The plan and the measurement:
[261020d](../plans/261020d-principles-every-chat-shares.md) and
[261020a](../investigations/261020a-chat-principles-measured.md). The clause on what the model
brings in, and why its wording is concrete (the abstract one showed no clear change):
[261024a](../investigations/261024a-chats-give-the-background-measured.md). The sentence on
choosing the clearest example rather than one from the reader's job needed an echo beside the
profile to work (`withExampleReminder` in `src/converse.ts`, conversations only):
[261024e](../investigations/261024e-chat-examples-not-the-reader-s-field-measured.md).

## What the model writes back

The prompt is half the contract; the other half is the code that reads the answer. These traps
have each cost a paid call or shown a reader something wrong, and each is written up where it
happened. The shared parse seam is [`src/parse-json.ts`](../../src/parse-json.ts) §
`parseJsonAnswer`.

- **Every compatible call that expects response JSON back sends a strict schema; every exception is
  named.** A model writing JSON cannot take
  back a token, so when it decides something it wrote is wrong it patches it in place — as code
  (`"spya-zhzzzz".replace("zhzzzz","jcpyd5")`), a stray value, or a repeated field — and the strict
  parser fails the whole step. On a completed, non-refusal answer, a schema makes those shapes
  impossible to write. Use the shared
  adapter and validator in [`src/messages-structured-output.ts`](../../src/messages-structured-output.ts)
  (`withMessagesJsonSchema` on the Messages wire, the chat adapter beside it), never a hand-written
  `output_config` or `response_format`. Six rules come with it:
  - **The schema states every part of the live answer shape that the provider's subset can
    express.** Do not add an answer variant merely because the parser accepts it: a parser may stay
    more tolerant for old stored answers without widening what the live decoder may produce. Limits
    the schema language cannot state, and semantic checks such as resolving an id, stay in code.
    Adding a schema changes no semantic instruction, though answer-format wording may need to stop
    asking for a code fence or another shape the schema does not emit.
  - **No `enum` of the article's block ids on an id field**, ever (`assertNoBlockIdEnums`): it would
    force a mistyped prefix to finish as *some* real id, a wrong id let through silently. Ids are
    still resolved against the article after the parse, exactly as before — a schema makes the
    syntax right, not the id.
  - **Where the prompt numbers its blocks, ask for the number, not the id.** A schema cannot make a
    copied id right, and nor can a regex `pattern` on it. Structure copied `[582] spya-xcf0dz` as
    `spya-582xcf0dz`. Held to the id's pattern, it wrote a real neighbour's id instead: a silent
    wrong boundary in 10 of 20 answers. Asked for the integer, it was right 20 of 20, and cheaper.
    [261020aa](../plans/261020aa-structure-answers-the-block-number-not-its-id.md). Most stages render
    ids without numbers, so for them this is a measured change of its own.
  - **No recursion**: Anthropic refuses a self-referencing `$ref`. Unroll to the depth the prompt
    asks for (Structure's three levels).
  - **The chat adapter validates OpenAI's stricter subset too**: its root is an object and every
    declared object property is required. Represent an optional value as a required nullable field,
    or as fully required object variants under `anyOf`.
  - **The schema is part of the cache key**: an article stage's row in `ARTICLE_OUTPUT_FORMAT`
    (src/pipeline.ts) names the same constant, and `tests/article-cache-output-format.test.ts`
    checks the request agrees.
  - **At `low` effort, check the call still thinks.** Under a schema, adaptive thinking can drop to
    nothing; Structure did on some articles and still passed its quality panel, but that was
    measured, not assumed.

  Where a call does not fit yet (streaming partial JSON to the reader, web search on the same
  call, tool arguments) the reason is in
  [261001s § Stage 3a](../plans/261001s-structure-answer-writes-code-to-correct-an-id.md).
  [261002b](../postmortems/261002b-an-unconstrained-json-answer-fails-the-step.md).
- **Every floor the code enforces on a model's list is stated in the prompt.** A ceiling such as
  "up to 16" gives no lower bound. If the code refuses fewer than N, ask for a range whose bottom is
  at least N, built from the constants, with a test that reads it back. If the code accepts any
  number, say "fewer is fine" as `faq.ts` and `ideas.ts` do. The Sources digest asked for "up to 16
  leads", got one, and refused it, on its first run in production.
  [261031b](../postmortems/261031b-a-validator-floor-the-prompt-never-states.md).
- **The JSON is somewhere in the answer, not the whole of it.** Models wrap their JSON in prose or a
  fence despite being told not to. The shared parser now *extracts but refuses to choose*: exactly
  one candidate document, or it throws. Taking "the first JSON in the response" would accept
  `{"events":[]}` from a preamble as a real empty answer — making a parser more permissive moves the
  failure from rejecting a good answer to accepting the wrong one, quietly.
  [260903f](../postmortems/260903f-the-model-wrapped-its-json-and-eleven-stages-assumed-it-was-the-whole-answer.md).
- **"Omit this field when…" produces the comma anyway.** The model writes the separator, then obeys
  the instruction not to write the field, and the JSON is invalid (5 of 20 calls in one
  measurement). `dropTrailingCommas` now mends that one shape after a strict parse fails; the other
  way out is a field that is always present and nullable.
  [260906b](../postmortems/260906b-asking-a-model-to-omit-a-field-makes-it-emit-the-comma-anyway.md).
- **A model's claim used as a join key gives a confident wrong join.** Figures were paired to
  captions on the page number the transcriber *said*, and two swapped silently. The fix makes the
  measured side corroborate the claim (`captionPrintedOn` in
  [`src/pdf-figures.ts`](../../src/pdf-figures.ts)) before the join is trusted.
  [260924a](../postmortems/260924a-a-figure-paired-on-the-transcripts-page-claim.md).
- **One bad item and a broken draw are different failures.** The labels step threw on one malformed
  pair and lost the batch with no retry, though the caller already had a graded answer. The fix
  re-asks for what is missing, forgives a bounded gap, classes each fault as either "this item is
  missing" or "this draw is broken", and names the terminal error with a `code` so Sentry can tell
  them apart.
  [260924a](../postmortems/260924a-a-malformed-label-pair-kills-the-step-without-a-retry.md).

## Measuring a prompt change

Reading a few outputs and finding them better is not evidence: the same prompt, run twice, reads
differently. This is the method that worked, in `evals/plain-words/`:

1. **Call production's own function** (`wholeDocumentRequest`, `generateGlossary`, `explainStream`,
   `converse`, …), not a copy of the prompt, on a few real local articles of the difficulty the
   change is for. Record a hash of the prompt source with each run.
2. **Run the old prompt twice.** The second run is the control, and it tells you how much two
   samples of one prompt disagree.
3. **Separate the arms in time, not in code.** Run `before` on the commit before the change and
   `after` on the commit with it. Never overwrite an arm.
4. **Pair like with like** (the same node, term, question or case), **shuffle the sides** with a
   tested coin, and keep the key in its own file. **Check the key is balanced before judging.** A
   broken coin once put the new arm on the same side 94 times in 95: a float LCG, in
   [260926a](../plans/260926a-plainer-summaries-and-glossary.md). The tested one is `blindCoin` in
   [`evals/plain-words/run.ts`](../../evals/plain-words/run.ts); count which side each arm landed on
   in the key, because a judge with a side preference will look like a prompt effect.
5. **A blind judge, in a fresh subagent that reads only the pairs file**, answers two questions per
   pair: which one would a reader from outside the field understand more easily, and did either one
   lose, bend or blur a claim? Plainness without the fidelity question rewards vagueness.
6. **Compare with the control.** The old prompt against itself split 55–46; the new against the old,
   70–13. A result inside the control's spread is not an effect. A one-bullet change to chat
   produced 13–5 and then 9–9, and was not one.
7. **Use cheap screens, but only as screens.** Hard-word counts, words per line and over-limit
   lists catch regressions. A falling hard-word share can also mean a vaguer sentence, and an
   explanation adds common words around the same hard ones.
8. **Read the outputs anyway.** Two regressions the numbers could not see were found by reading:
   outside knowledge filed under the article's own label, and people dropped from a glossary.

Keep each paid run to a few dollars. What an article costs to arrive, tree included, is in
[ai-gateway.md § What an article costs to arrive](ai-gateway.md#what-an-article-costs).

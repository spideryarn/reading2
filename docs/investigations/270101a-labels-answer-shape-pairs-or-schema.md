# Labels: pairs in prose, or objects under a schema

Up: [Investigations](../project/investigations.md). For
[plan 270101b](../plans/270101b-labels-answer-in-a-strict-schema.md). 2027-01-01.

**Answer: use the schema.** It removed the fault that ended the labels step twice in production, and
the labels measured no worse. It costs about 12% more a call. The run also turned up a silent fault
the schema does not touch: labels sliding several paragraphs out of place.

## What was run

`evals/labels-answer-shape/run.ts`, over production's own batches (`planBatches`) of twelve articles in
the local database, one call per batch and arm. The same prompt but for its last paragraph, the
same model (Sonnet 5.5), effort `low`, through OpenRouter.

- **pairs**: `labels/3`, `[[1, "…"], …]` asked for in prose.
- **schema**: `labels/4`, `[{"n": 1, "label": "…"}, …]` under a strict JSON schema.

One of the twelve is `arxiv.org/abs/2608.25512`, the paper of the 1 January failure, fetched afresh
from arXiv. It was drawn six times an arm because it was known to fail; the others once. Production
was only read (the two jobs' status and spend rows), and nothing was run on the reader's article.
The run cost $13.

## Results

| 169 answers an arm | pairs | schema |
|---|---|---|
| every number written as a string, `["1", "…"]` | 3 | 0 |
| a number past the end of the batch | 1 | 1 |
| some labels missing (not counting the three above) | 3 | 3 |
| label words found in the label's own paragraph | 66% | 67% |
| mean label length, words (the prompt asks for 6 to 20) | 14.9 | 16.3 |
| thinking tokens | 0 | 0 |
| longest answer against the token estimate | 78% | 99% |
| cost, time per call | $0.036, 11.9 s | $0.041, 13.8 s |

- **All three malformed answers were on the failing paper** (3 of its 102 pairs answers), and two
  were the same batch: 2 of its 6 draws. So the fault goes with the batch, and a second
  draw is a weak remedy.
- In each of the three, every number in the answer was a string: one early choice, kept to the end.
- The production failures had the same outline in the spend ledger: normal length, a normal finish,
  no thinking. December's second attempt is known to have had this fault, from a line of its message
  that leaked into Sentry ([postmortem](../postmortems/270101c-the-last-stage-without-a-schema-lost-its-format-twice.md)).
  For January it fits but is not proved.

## The drift

One pairs answer, on a batch of `greatwork`, had 19% of its label words in the right paragraphs,
against 79% for the same batch in the other arm. The model had skipped stray `[10]`-style note
markers without skipping their numbers, so its labels slid from one paragraph out to eight, and the
last eight numbers were missing. `detectShift`, which looks one paragraph either side, passed it.

Share of labels that match their own paragraph at least as well as any within *w* either side, over
538 batches with enough evidence to judge (these answers, plus the labels already stored on 23 local
articles, among them books, maths papers and a long web story):

| *w* | the drifted batch | lowest of the other 537 | median |
|---|---|---|---|
| 1 (the old window) | 0.50 | 0.58 | 0.98 |
| 3 | 0.28 | 0.47 | 0.95 |
| 8 | 0.17 | 0.44 | 0.94 |
| 12 | 0.17 | 0.44 | 0.94 |

At 8 the old ceiling of 0.30 falls in the gap. The low end is nearly all one paper of
near-identical equations (`l250-pdlt`).

**With the rule as built**, which also needs the labels to point at many different paragraphs,
`replay.ts` put all 338 saved answers and the 331 stored batches through production's parser and
check. Five answers were unusable anyway; one was flagged, the drifted one: 8 of 48 labels on their
own paragraph, the other 40 on 40 different ones. Filling its eight gaps with the other arm's labels,
as a stand-in for a good re-ask, still left it flagged, at 14 of 54. The old check passed it, so it
would have been published.

## What this does not say

- Nobody read the labels side by side. The measures are mechanical.
- No malformed answer in 169 is not proof of none; the schema's guarantee is the provider's.
- One drifted batch is one example. A slide that starts late in a batch leaves most labels right
  and is still not caught.

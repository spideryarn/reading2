# Labels answer in a strict schema

Overseer queue item `qi-tddgf258`, 2027-01-01. Authorised under Greg's standing yes to fixing clear
bugs (`spya-mk2ntf`, 2A). Evidence:
[270101a](../investigations/270101a-labels-answer-shape-pairs-or-schema.md). Root cause:
[postmortem 270101c](../postmortems/270101c-the-last-stage-without-a-schema-lost-its-format-twice.md).
It continues [260924e](260924e-a-malformed-label-pair-kills-the-step-without-a-retry.md).

## What happened

SPIDERYARN-READING2-QR, `LabelsFailed`, `code=malformed-pair+malformed-pair`: 2026-12-08 (job
`spya-e22cdh`) and 2027-01-01 (job `spya-swxjdn`, `arxiv-2608-25512-spya-usr5pv`). One batch broke
the `[number, label]` format on the first draw and again on its one re-draw, so the step ended.

**Which fault it was is known for half of December and not for January.** Sentry withholds the
message, and the production job row keeps only the reader's sentence. But December's message leaked
its last line into a stack frame (the leak
[270101a](../postmortems/270101a-a-multi-line-message-travels-in-the-stack.md) fixed), and that line
is the one for paragraph numbers that are not integers. So December's second attempt had that fault.
Its first attempt, and both of January's, are unknown. What the production spend ledger does say (read only): every
call in both jobs ended normally, with answers of ordinary length and no thinking tokens. So nothing
was truncated, and the re-draw's doubled headroom could not have helped.

**It was reproduced on the same paper**, fetched afresh from arXiv into the local database. As pairs,
3 of 102 answers were malformed, all the same way: every paragraph number in the answer written as a
string, `["1", "…"]`. Two of the three were the same batch, which failed in 2 of its 6 draws.
So a batch that fails once is much likelier than average to fail again, and a second draw of the
same request is a weak remedy.

## The change

### Stage 1: the format is enforced, not asked for

- The labels request goes through `withMessagesJsonSchema`, like the other article stages. The
  answer becomes `{"labels": [{"n": 1, "label": "…"}, …]}`: the provider's schema subset cannot say
  "a pair of an integer and a string", and an object can. A strict schema makes `not-a-pair`,
  `not-an-integer`, `not-a-list` and unparseable text impossible on a completed answer.
- `readPairs` reads that shape and **keeps every check**. A schema cannot say "each number once" or
  "only these numbers", and decoding is the provider's promise, not ours.
- The re-ask (`renderShortfall`) uses the same shape.
- `LABELS_PROMPT_VERSION` becomes `labels/4`, as Ideas and Quotes bumped theirs on adopting a
  schema. Labels already on a shelf stay as they are; the step is simply not current if something
  runs it again.
- The expected answer size stays at 55 tokens a label. The longest schema answer measured was 99%
  of that estimate, and every call has at least 16,000 tokens of headroom above it. Raising it would
  move which sections `planBatches` cuts into windows, for nothing.
- The labels row comes off `EXCEPTIONS` in tests/structured-output-census.test.ts.

Measured over the same 169 batches-and-draws, both arms:

| | pairs (`labels/3`) | schema (`labels/4`) |
|---|---|---|
| broken format | 3 | 0 |
| a number nobody asked for | 1 | 1 |
| some labels missing (bar the string-number answers) | 3 | 3 |
| label words found in its own paragraph | 66% | 67% |
| mean label length, words | 14.9 | 16.3 |
| cost per call | $0.036 | $0.041 |
| time per call | 11.9 s | 13.8 s |

### Stage 2: Sentry is told which fault, and how many

`malformed-pair` covers three faults. `LabelsFailed.code` says which and how many:
`malformed-pair(not-an-integer:58)+malformed-pair(twice:1)`. The names are ours and the
numbers are our own counts, so no label and no article text can get in. It stays inside `code`,
which Sentry already receives, so src/monitoring-scrub.ts is untouched.

### Stage 3: a drift of more than one paragraph is caught

Found while measuring, and worse than the crash because nothing was red. On one batch of
`greatwork` (pairs arm) the model wrote no label for eight stray `[10]`-style note markers but did
not skip their numbers. Its labels slid from one paragraph out to eight paragraphs out, and the last
eight numbers were missing. `detectShift` compares a label only with the paragraph either side of
its own, so it saw half the labels matching nothing better and passed the batch. In production the
last eight would have been asked for. With the other arm's labels standing in for a correct
re-ask, the old check would have published the whole set.

- `detectShift` gains a second rule beside the existing one, and it can only refuse: **five labels in
  a row** that each describe a later (or each an earlier) paragraph than their own, up to eight away.
  A label counts only if that paragraph matches it at least twice as well as its own does, and only
  if that paragraph's own label is not already a match for it. So five means five labels that count:
  a slide of exactly five usually passes, because its last label lands on a paragraph already
  labelled well.
- The number `detectShift` returns stays the count within one paragraph, so `acceptGap` accepts
  nothing it refuses today (Sol, F1).
- A re-ask that rewrites the whole section is shift-checked whole, before the one label asked for is
  taken out of it (Sol, F2).
- A short answer is shift-checked **before** the re-ask. A displaced partial set is re-drawn whole
  instead of being topped up with good labels that dilute the evidence.

**This rule replaced a first version during code review.** The first refused a batch when 30% or
fewer of its labels matched their own paragraph. Sol's code review (C3) showed that a slide starting
late in a batch passes that, as it always has. Looking for runs in the saved labels then found two
such slides already stored in the local database as good: the last eight labels of `spider-silk`, and
about thirty notes of one `greatwork` copy. The run rule catches all three real slides and nothing
else. Sol's own patch for C1 (compare the two draws, about 45 lines) was dropped as not worth its
cost: it helps only when two draws repeat the same mistake.

## Passed over

- **Read `"1"` as 1.** The smallest fix for the one fault we reproduced. It mends one shape of an
  unenforced format and leaves the rest, and January's may have been a different one.
- **A third ask.** At 2 in 6 per draw for a bad batch, it still fails about 1 time in 27, costs
  another 12 seconds, and leaves the cause alone.
- **Split the batch.** More machinery, sibling labels written apart, and no evidence that size is
  the cause.
- **Treat only the broken entries as missing, and re-ask for those.** When all 58 numbers are
  strings there is nothing left to keep, so it is a re-draw by another name. And a format fault says
  nothing about a paragraph, which is why 260924e kept it away from `acceptGap`.
- **An `enum` of the paragraph numbers in the schema.** It would stop out-of-range numbers, by
  forcing the model onto some other real paragraph: a wrong label that looks right.
- **A schema with one required property per paragraph** (`"1"`, `"2"`, …). It would force
  completeness, so an unlabellable paragraph would get an invented label. It is also a new schema,
  and a new grammar to compile, for every batch size.

## Sol's plan review

[The review](270101b-labels-answer-in-a-strict-schema-plan-review-sol.md): build with changes.

- **F1, F2, F3 (P1)**: taken, as above; each has a test built from Sol's own example. F3 is why a
  paragraph matched by its own label does not count: short rows that all borrow a word from one
  heading are not a slide.
- **F4**: taken. The saved answers were replayed through the production parser; the result is in
  the investigation. The real batch is not pinned as a fixture, because the repo is public and the
  text is somebody's essay; the test slides synthetic labels the same way.
- **F5**: the exact tag is tested end to end. Counts stay inside `code`, overruling the suggestion
  to send them separately: that needs a change to src/monitoring-scrub.ts, which is a defence. Each
  count makes its own tag value, which is no cost at two events in a month.
- **F6**: moot. The token estimate does not change.

## Sol's code reviews, and the one objection overruled

[Round one](270101b-labels-answer-in-a-strict-schema-code-review-sol.md) and
[round two](270101b-labels-answer-in-a-strict-schema-code-review-2-sol.md) both ended "do not land".
Round one's C3 led to the run rule. Round two's D1 and D2 were false refusals, which Sol fixed with
tests. D4 (two good labels can hide a slide) is real, and `dev` already had it.

**Sol still objects to D3; overruled, because the second draw is a new answer.** On `dev`, a short
answer that was also one paragraph out ended the step. Now it is re-drawn, and the new answer is
judged by the same check as any other, which a slide of five can pass. Opus arbitrated and agreed.
`dev` passes that same second answer when it arrives as a first one. And going back to the re-ask is
less safe: of 11,910 made-up short slides, a correct re-ask split the run in 1,670 and let the slid
labels through.

## Not fixed here

- **Paragraphs that are nearly the same as each other.** Every label then matches its own
  paragraph well enough, so a slide of any length passes, as it does today.

- A slide of about five labels or fewer, or one wrong label on its own, including one wrong label in a
  re-ask for one paragraph. There is too little there to tell it from a loosely worded label.
- **Labels already published with a slide in them.** The check runs when labels are written. Whether
  production holds any is not known; finding out is a read, and re-labelling them is Greg's call.

A number nobody asked for still ends the step if it happens twice (1 in 169 in each arm, once each).
Sentry's code will name it if it does.

## Done

Red tests first for each stage. The labels suites, census, typecheck and lint passed before code
review. Resolve Sentry QR after the Overseer's next deploy.

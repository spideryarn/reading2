**Stage 3 can admit a shifted set that today’s code refuses.** I’d build the schema and diagnostics, then revise the shift checks before shipping them. The review was read-only. I traced the counterexamples through the code without running tests.

### F1 · P1 · Established — Wider evidence can loosen `acceptGap`

`detectShift` returns the number of labels with a positive match. `acceptGap` uses that number to decide whether it can publish a batch with a missing label. The plan leaves the return value unspecified. Returning the eight-paragraph count opens a new acceptance path. [detectShift](/var/tmp/spideryarn-worktrees/labels-malformed-twice/src/labels.ts:1755) · [acceptGap](/var/tmp/spideryarn-worktrees/labels-malformed-twice/src/labels.ts:2479)

Take 20 paragraphs with distinct vocabulary. Labels 1–11 match their own paragraphs. Labels 12–19 each describe the paragraph **two places earlier**. Label 20 is missing, and the re-ask returns an empty list.

| Check | Current | With wider evidence returned |
|---|---:|---:|
| Labels with a positive match | 11 | 19 |
| Own matches | 11 | 11 |
| Result | Refuse below 12 votes | Accept at 58% own matches |

One missing label fits both the batch budget and the 95% article floor. Eight wrong labels would reach the reader.

**Fix:** Preserve the original ±1 evidence count for `acceptGap`. Make the wider check an additional veto only. Add this exact two-short-answer regression test. The drift script already uses the ±1 count to select eligible batches. [Drift analysis](/var/tmp/spideryarn-worktrees/labels-malformed-twice/evals/labels-answer-shape/.drift.ts:21)

### F2 · P1 · Established — A re-ask can discard direct evidence of a shift

When a re-ask returns the entire batch, `parseShortfall` keeps only the requested ordinals. If the first draw has 19 correct labels and misses paragraph 7, a second draw shifted by one paragraph can supply paragraph 8’s label for 7. The merged set then has 19 correct votes and one wrong vote. Both checks pass, even though checking the second answer intact would catch the displacement. This is an existing hole that the proposed pre-check leaves open. [parseShortfall](/var/tmp/spideryarn-worktrees/labels-malformed-twice/src/labels.ts:1464) · [repairShortfall](/var/tmp/spideryarn-worktrees/labels-malformed-twice/src/labels.ts:2257)

**Fix:** Check the in-range entries of the re-ask together before selecting the requested subset. Keep the merged check on both repair paths. Test a shifted full rewrite that supplies the missing ordinal, and a correct full rewrite that preserves the first draw’s labels.

### F3 · P1 · Established — The wider rule can reject a correct batch and lose a successful repair

Consider a heading `Revenue` followed by 12 short rows such as `UK 42`, `US 37`, with accurate labels such as “UK revenue rose to 42 this quarter” where the row and its context support that reading. The tokenizer drops two-character country codes and numbers. With a single heading, only eight rows can see it, so use **two groups of six rows**, each introduced by `Revenue`. All 12 row labels match a heading better than their own row. The two copied headings vote for themselves. That gives **2/14 = 14%**, enough to reject an entirely correct batch twice. The current rule sees only the rows immediately beside the headings and abstains. [Tokenization](/var/tmp/spideryarn-worktrees/labels-malformed-twice/src/labels.ts:1691) · [Heading substitution](/var/tmp/spideryarn-worktrees/labels-malformed-twice/src/labels.ts:1646)

The same construction answers the pre-check question. Add eight ordinary paragraphs with distinct, correctly matched labels and omit those eight on the first draw. Today the re-ask can complete the batch. The proposed pre-check rejects the first 14 and spends the remaining attempt on a full redraw. Even the wider check on the completed set would pass at **10/22 = 45%**.

**Fix:** Require positive evidence of movement across distinct source paragraphs. A single shared heading should carry little weight. Test repeated headings, short rows, code and verse, plus the successful repair above. Keep the existing directional rule intact. The 44% minimum gives no protection against this construction. [Proposed rule](/var/tmp/spideryarn-worktrees/labels-malformed-twice/docs/plans/270101b-labels-answer-in-a-strict-schema.md:72)

### F4 · P2 · Established — The 17% result measures a different set of labels

The drift script scores raw model labels, including headings, and maps string ordinals through JavaScript subtraction. Production substitutes authored headings and rejects string ordinals. The script also scores the short answer before repair. The plan’s claim that the repaired `greatwork` batch would have been published is therefore unverified. [Drift script](/var/tmp/spideryarn-worktrees/labels-malformed-twice/evals/labels-answer-shape/.drift.ts:15) · [Production parser](/var/tmp/spideryarn-worktrees/labels-malformed-twice/src/labels.ts:1538)

**Fix:** Replay the saved answers through the production parser, including `shortfall.partial`. Report the actual vote counts before and after a simulated correct repair, clearly identifying the simulation. Pin the `greatwork` case in a regression test. The investigation already acknowledges that late shifts can escape a batch-wide threshold. [Investigation](/var/tmp/spideryarn-worktrees/labels-malformed-twice/docs/investigations/270101a-labels-answer-shape-pairs-or-schema.md)

### F5 · P2 · Reasoned — Counts make the diagnostic harder to query

I found no production matcher for the old `LabelsFailed.code` string. The monitoring path sends `code` as a tag and builds the exception from the name, withheld message and stack. There’s no local evidence that counts change issue grouping. They do create a separate tag value for every count combination. Further, `runBatch` reconstructs `BatchIncomplete`, so any new count field can disappear there. [Monitoring](/var/tmp/spideryarn-worktrees/labels-malformed-twice/src/monitoring.ts:218) · [Error reconstruction](/var/tmp/spideryarn-worktrees/labels-malformed-twice/src/labels.ts:2184)

**Fix:** Keep the two fault names stable in `code` and send bounded, numeric counts separately through the scrubber. If keeping one tag, test the exact combined value through `generateLabels` and `sanitise`, including a mixed fault and an article-text sentinel.

### F6 · P3 · Established — The budget change moves a batching boundary

At 65 tokens per label, the largest retryable batch falls from **1,741 to 1,473** blocks. The planner already handles this by cutting oversized sections. Update the hard-coded boundary in the comment and the 55-token assertion in the shortfall suite. [Batch budget](/var/tmp/spideryarn-worktrees/labels-malformed-twice/src/labels.ts:924) · [Shortfall test](/var/tmp/spideryarn-worktrees/labels-malformed-twice/tests/labels-shortfall.test.ts:205)

The `labels/4` bump correctly separates old checkpoints and freshness stamps. Published labels and checkpoints store block-ID maps, so the wire change needs no migration. Labels use their own outline prefix and sit outside `ARTICLE_OUTPUT_FORMAT`. I found no other production reader of the tuple format. [Fingerprint](/var/tmp/spideryarn-worktrees/labels-malformed-twice/src/labels.ts:1212) · [Freshness](/var/tmp/spideryarn-worktrees/labels-malformed-twice/src/store/pg.ts:3608) · [Cache formats](/var/tmp/spideryarn-worktrees/labels-malformed-twice/src/pipeline.ts:467)

VERDICT: build with changes
**Do not land.** The alignment check still accepts shifted labels. I fixed two retry regressions and the eval’s handling of malformed answers, but the stated invariant remains unmet.

### Findings

- **C1 · P1 · Established · Fixed narrowly.** The parent refused a batch with 16 shifted labels. The candidate redrew it, corrected eight and published the other eight in the same wrong places. The redraw now refuses two consecutive labels that still point uniquely to the same two distinct wrong paragraphs, with no match at home. The regression test failed on the candidate and passed on both the parent and the fix. [Retry test](/var/tmp/spideryarn-worktrees/labels-malformed-twice/tests/labels-shortfall.test.ts:798)
- **C2 · P1 · Established · Fixed.** A correct re-ask failed because twelve rows borrowed “Revenue” from identical boilerplate. Nearest-match tie-breaking counted twelve destinations. The wider check now counts identical passage text once. The original one-paragraph check is unchanged. [Boilerplate test](/var/tmp/spideryarn-worktrees/labels-malformed-twice/tests/labels-shortfall.test.ts:807)
- **C3 · P1 · Established · Open.** With 20 distinct paragraphs, the first 12 labels matched their own text and the last eight described paragraphs two places earlier. `parseLabels` and `detectShift` accepted all 20. A re-ask for paragraph 7 also accepted paragraph 8’s label, and the merged check passed. The batch-wide thresholds allow both cases. Changing the acceptance rule for local shifts and isolated repairs is wider than this stage. [Alignment checks](/var/tmp/spideryarn-worktrees/labels-malformed-twice/src/labels.ts:1828)
- **C4 · P2 · Established · Fixed.** The eval crashed on a null entry, accepted extra fields and old tuples in the schema arm, and read fields in insertion order. Replay also converted tuples in both arms. The eval now checks the arm’s shape and replay converts only the pairs arm. [Eval](/var/tmp/spideryarn-worktrees/labels-malformed-twice/evals/labels-answer-shape/run.ts) · [Replay](/var/tmp/spideryarn-worktrees/labels-malformed-twice/evals/labels-answer-shape/replay.ts)
- **C5 · P3 · Established · Fixed.** The prose treated a simulated repair as a known production outcome and overstated what the schema and alignment checks establish. I corrected those claims and marked the measured replay as predating the boilerplate fix. [Investigation](/var/tmp/spideryarn-worktrees/labels-malformed-twice/docs/investigations/270101a-labels-answer-shape-pairs-or-schema.md) · [Postmortem](/var/tmp/spideryarn-worktrees/labels-malformed-twice/docs/postmortems/270101c-the-last-stage-without-a-schema-lost-its-format-twice.md)

### Plan review

| Finding | Status |
|---|---|
| F1 | Closed. `acceptGap` still gets only the original ±1 evidence count. |
| F2 | Closed for the full rewrite. A one-label re-ask still escapes detection under C3. |
| F3 | Closed for the reported rows and identical boilerplate. |
| F4 | Partly closed. The investigation reports production-parser counts and a simulated repair. The real batch remains unpinned, and I couldn’t verify the revised rule against it without Postgres. |
| F5 | Closed for count propagation and scrubbing. The tag still varies by count. I found no path for article or model prose into `code` through the labels stage. |
| F6 | Closed. The estimate stays at 55 tokens per label, so the batching boundary stays put. |

The requested suites and schema census passed **177 tests**. Typecheck and `git diff --check` passed. Biome reported four complexity advisories. I used no network or Postgres and made no commit.

VERDICT: do not land
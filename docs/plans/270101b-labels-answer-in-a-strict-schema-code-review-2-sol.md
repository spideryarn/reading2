**Do not land.** The new retry path can publish five consecutive labels that both draws put on the same wrong paragraphs. I fixed two false refusals. The remaining decision is how much weight to give agreement between draws.

I ran the real `generateLabels` with scripted answers on e337a546 and the local `origin/dev` version, using each version's wire format. No model, network or Postgres. The following examples use one 20-paragraph section.

## Findings

- **D1 · P1 · Established · Fixed.** Five headings, each followed by a short row like “UK 41”, then ten ordinary paragraphs. The first draw omitted the headings. Each row named its own heading. The pre-check treated all five headings as vacant, ordered destinations and asked for the whole section again. The five heading labels on the second draw then failed as a short answer. The wider check now treats a heading as matched even if omitted. It adds no vote to the gap budget. [Regression](../../tests/labels-shortfall.test.ts#L923)
- **D2 · P1 · Established · Fixed.** Five terms had good labels on the first draw. The re-ask supplied only their five missing figure references, each naming its term. Judging the re-ask alone made the terms look unlabelled. A gap-only answer now gets checked with the first draw. When the model supplies extra labels, the intact answer still gets checked before discarding them. Both D1 and D2 passed on `origin/dev`, failed on the candidate and pass with the fixes. [Regression](../../tests/labels-shortfall.test.ts#L947)
- **D3 · P1 · Established · Open.** Give each paragraph one unique word in “The [word] migrates north every winter.” Use those sentences verbatim as labels. First draw gives 1–19 the text of 2–20 and omits 20. Second draw gives all 20, correcting everything except 11–15, which still describe 12–16. With the same two answers, `origin/dev` re-asks for 20, merges and refuses with `short+shifted`. The candidate redraws, accepts and publishes all five repeated errors. Label 16 is home, so the fifth vote resets the run. The old validator also accepts the second answer in isolation. The regression is in the retry path. This exceeds the agreed limits. The earlier cross-draw check would have caught it. Restoring one or changing how occupied destinations count is a wider decision. [Retry](../../src/labels.ts#L2883) · [Run](../../src/labels.ts#L1925)
- **D4 · P1 · Established · Open, inherited on a single draw.** With 1–15 correct and 16–20 describing 14–18, two occupied destinations leave only three votes. Eight wrong labels at 13–20 describing 11–18 are caught. Add paragraph 15's unique word to paragraph 17 and that same eight-label slide passes. The tie at 17 makes it home and breaks the run at 19 as well. A separate test with 10–14 and 16–19 each one ahead and 15 correct also passes. That last case has two runs of four, within the agreed per-run limit. All three passed on `origin/dev` too. [Run](../../src/labels.ts#L1907)
- **D5 · P3 · Established · Open.** The plan and postmortem give five as the boundary. The code counts five qualifying votes, skipping headings and zero matches, requiring increasing destinations and rejecting consecutive identical destination text. An occupied destination can cost the last vote even on a perfect lexical match. The plan's claim that the earlier C1 patch became unnecessary is contradicted by D3. I corrected the local comments and the one-place diagnostic that said every label came back even on a short answer. The broader claims are new. [Plan](270101b-labels-answer-in-a-strict-schema.md#L78) · [Postmortem](../postmortems/270101c-the-last-stage-without-a-schema-lost-its-format-twice.md#L136)

## Round one

| Finding | Status |
|---|---|
| C1 | Open. The original eight repeated errors are refused. D3 leaves five. |
| C2 | Closed for the reported identical boilerplate. |
| C3 | Closed for the original eight-label tail. Open for five and for overlap in D4. A single wrong repair remains an agreed limit. |
| C4 | Closed. Direct probes covered null, extra fields, schema tuples, reversed keys and pairs-only conversion. |
| C5 | Closed for the original claims. D5 concerns the replacement rule. |

Both requested suites passed, 165 tests. Typecheck passed via `node --import tsx scripts/typecheck.ts` after the sandbox blocked the tsx CLI's socket. `git diff HEAD --check` passed. I did not rerun the saved-answer measurements or commit.

VERDICT: do not land

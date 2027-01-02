Second and last code review round. You may edit: fix what you find inside this stage, narrowly and
red-first; report, do not fix, anything wider. Do not commit. No network or Postgres from your
sandbox. Do not overwrite the first review file.

Candidate: the newest non-merge commit on this branch ("Labels: refuse a run of labels that slid…").
`git log --no-merges -1`, then `git show <sha>`. The commit before it is what you reviewed in round
one: docs/plans/270101b-labels-answer-in-a-strict-schema-code-review-sol.md.

What changed since: your C3 was taken. The batch-wide share rule and your recurring-slide patch for
C1 are both replaced by one rule, `assertNoSlide` in src/labels.ts: five labels in a row that each
describe a later (or each an earlier) paragraph, where that paragraph is not already matched by its
own label. Two real late slides turned up already stored in the local database, which is what settled
it. Measured through the real functions: of 338 saved answers it flags the 1 known drift; of 330
stored batches over 21 articles (books, papers, glossaries of notes, tables) it flags the 2 real
slides and nothing else. Your C2 and C4 fixes and tests are kept; your C5 prose is merged in.

The invariant: nothing that was refused before this whole piece of work (origin/dev) may now be
accepted, and labels that slid must not be accepted where the evidence can show it. Accepted limits,
written in the plan: a run shorter than five, and one wrong label alone.

Attack it independently first: false refusals of ordinary articles (they cost a reader the labels),
false acceptances, the docs' claims against the code. Then my own doubts, worth less: runs broken by
one good label in the middle of a slide; the `home` rule hiding a real slide where the wrong labels
happen to overlap; whether C1 and C3 are truly closed.

Run: npx vitest run tests/labels-shortfall.test.ts tests/labels-batching.test.ts

Say for C1–C5 whether each is closed. Severity: P0 data loss/security/charging/unusable; P1
user-visible wrong behaviour or contract violated; P2 design risk; P3 prose. IDs D1…, established or
reasoned, fixed or not, and for anything open whether origin/dev already had it. Refuse only on an
established P0/P1 that this work introduces or worsens. End with "VERDICT: land" / "VERDICT: land
with the fixes made" / "VERDICT: do not land".

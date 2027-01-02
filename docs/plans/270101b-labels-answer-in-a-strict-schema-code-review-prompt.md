Code review. You may edit: fix what you find inside this stage, narrowly and red-first; report, do
not fix, anything wider. Do not commit. No network or Postgres from your sandbox.

Candidate: the newest non-merge commit on this branch, titled "Labels answer in a strict schema…"
(`git log --no-merges -1`, then `git show <sha>`; `git show --stat <sha>` is the full list of paths).
Start with src/labels.ts, then tests/labels-shortfall.test.ts, tests/labels-batching.test.ts,
tests/helpers/labels-wire.ts, evals/labels-answer-shape/. Read the plan
(docs/plans/270101b-labels-answer-in-a-strict-schema.md), the investigation and the postmortem it
links as a reviewer of their conclusions, not only of the code: the prose must match the code.
Your own plan review is docs/plans/270101b-labels-answer-in-a-strict-schema-plan-review-sol.md; say
for each of F1–F6 whether it is closed.

The invariant: labels shifted onto the wrong paragraphs must never be accepted, and nothing that
was refused before may now be accepted.

Run yourself: npx vitest run tests/labels-shortfall.test.ts tests/labels-batching.test.ts
Already run by the author: those and seven related suites green; five mutations each caught; a real
run of generateLabels over the article that failed in production (877 of 877 labels, 17 calls) and
one that drifts (328 of 328, 9 calls).

Make your own independent attack first. Then my suspicions, worth less: assertNotSlid on articles of
mostly repeated or boilerplate paragraphs; the tie-breaking by nearest paragraph; a refusal in
parseShortfall that ends a step which used to succeed correctly; whether `code` can ever carry
anything that is not ours.

Severity: P0 data loss/security/charging/unusable; P1 user-visible wrong behaviour or contract
violated; P2 design risk; P3 prose. Each finding: ID (C1…), established or reasoned, and whether you
fixed it. Refuse only on an established P0/P1. End with "VERDICT: land" / "VERDICT: land with the
fixes made" / "VERDICT: do not land".

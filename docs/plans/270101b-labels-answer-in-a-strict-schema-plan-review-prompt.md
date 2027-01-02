You are reviewing a plan before it is built. Read-only: change no file.

Candidate: docs/plans/270101b-labels-answer-in-a-strict-schema.md (untracked, live in this tree).
The code it changes: src/labels.ts (readPairs, parseLabels, parseShortfall, renderShortfall,
detectShift, runBatch, repairShortfall, acceptGap, LabelsFailed, generateLabels).
Supporting: src/messages-structured-output.ts, src/monitoring-scrub.ts, tests/labels-shortfall.test.ts,
tests/labels-batching.test.ts, tests/structured-output-census.test.ts,
docs/project/prompting-guide.md § What the model writes back,
docs/postmortems/260924a-a-malformed-label-pair-kills-the-step-without-a-retry.md,
docs/postmortems/261002b-an-unconstrained-json-answer-fails-the-step.md.
The eval that produced the numbers: evals/labels-answer-shape/run.ts (untracked), and the drift
analysis evals/labels-answer-shape/.drift.ts (untracked, scratch). Base: origin/dev bf5b8a1fa.

The invariant that matters most: a list of labels shifted onto the wrong paragraphs must never be
accepted, and nothing in this plan may loosen that.

First make your own independent attack on the plan: what is wrong, unsafe, over-built, missing, or
would break another consumer (the version bump, checkpoints, stored articles, other readers of the
wire shape or of `code`).

Then, my own suspicions, worth less of your time:
- whether the second detectShift rule can refuse a good batch (verse, tables, repeated rows,
  short paragraphs, code) and so turn a working article into a failed one. Is 30% at a window of 8
  sound, given the next lowest was 44%?
- whether checking a short answer before the re-ask can lose a case that succeeds today;
- whether `code` with counts in it hurts Sentry grouping or any code that matches on it.

Severity: P0 data loss/security/charging/unusable; P1 user-visible wrong behaviour or a contract
violated; P2 design risk with no wrong behaviour today; P3 prose. Give each finding an ID (F1, F2…),
say whether it is established (direct evidence) or reasoned, and the fix you would make. Refuse only
on an established P0 or P1. End with a line "VERDICT: build" / "VERDICT: build with changes" /
"VERDICT: do not build".

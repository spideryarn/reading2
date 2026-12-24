- **F1 — nit:** [plan:43](/var/tmp/spideryarn-worktrees/feedback-754-margin-quiz-reference-answer/docs/plans/261224g-a-reference-answer-in-the-margin-s-quiz-box.md:43) specifies desktop and phone browser checks, but phone widths hide the margin ([layout.ts:603](/var/tmp/spideryarn-worktrees/feedback-754-margin-quiz-reference-answer/src/web/layout.ts:603)). Add a check with the margin visible at its 200px minimum, including coarse-pointer mode, wrapped disclosure text, evidence chips, and notes below the expanded answer.

No blockers or should-fix findings. The proposed reset in `show()` covers switching and reopening questions; the existing batch-keyed `Answerable` remount covers replacement batches. `ReferenceAnswer` conditionally mounts its contents and has no marking or dictation side effects. The plan includes the documentation statements that need updating. Placement inside the box is a reasonable implementation choice.

Ran `npx vitest run tests/marginalia-quiz-answer.test.tsx`: **29 passed; the three new tests failed because the disclosure is absent**, confirming they cannot pass without the feature. No files edited.

**Verdict: ready.**
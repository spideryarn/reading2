Review built code and fix what is inside this stage. Repo: this worktree. Candidate: commit 9e031cb455ce26847cea64e4dee81d7d95d2f712 (parent 26338754ea07777969acf6dee5b78d1baa041a85); see it with `git show 9e031cb455ce26847cea64e4dee81d7d95d2f712`, changed paths with `git show --stat 9e031cb455ce26847cea64e4dee81d7d95d2f712`. Plan: docs/plans/261223b-paint-again-while-dictating-stops-the-microphone-and-repaints.md (reviewed READY; its F1 was taken by narrowing the claim).

Start with src/web/useDictationField.ts, src/web/IllustratedView.tsx, src/web/DictationStrip.tsx, tests/illustrated-paint-again-dictation.test.tsx. That does not limit scope.

Settled by the owner: Paint again pressed while dictating stops the microphone, waits for the words, repaints with them; a double press on Stop does nothing there; if the words do not come through, nothing is repainted. A repaint costs real money. The author's decisions, not the owner's: the empty state's first-paint buttons stay disabled while dictating; doneKey is the slug; the wording "Nothing was painted."

First an independent pass: any path that starts a paid repaint without the words, twice, or unasked; a press lost in silence; any other box whose double press or Stop changed; tests that would pass on broken code (try mutating the guards and see which tests go red, then put them back). Then check the docs changed match the code.

You may run: npx vitest run tests/illustrated-paint-again-dictation.test.tsx tests/dictation-finish-then-done.test.tsx (one or two files at a time; the box is busy). Anything needing Postgres or a network you cannot run. The author's runs: those two, illustrated-view, the submit ratchet, all tests/dictation-*, doc-links and typecheck all pass.

Fix narrowly, red-first, only what is inside this stage; report, do not fix, anything wider. Do not commit. Do not attribute any decision to Greg that is not already quoted.

Severity: P0 data loss / security / incorrect charging; P1 user-visible wrong behaviour or a contract violated; P2 design risk with no wrong behaviour today; P3 prose. Refuse only on an established P0 or P1. Each finding: ID, severity, established or reasoned, file:line, fixed or reported. End with READY or NOT READY.

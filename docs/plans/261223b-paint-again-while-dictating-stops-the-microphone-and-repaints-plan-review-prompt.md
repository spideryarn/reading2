Review a plan before it is built. Do not change any file. Repo: this worktree, base commit 26338754e.

Candidate: docs/plans/261223b-paint-again-while-dictating-stops-the-microphone-and-repaints.md (untracked, read it whole).
Start with: src/web/useDictationField.ts, src/web/IllustratedView.tsx (useSteerNote, SteerBox, PaintAgain, Empty), src/web/useIllustrated.ts (regenerate), src/web/rewrite-hold.ts, src/web/DictationStrip.tsx, docs/project/dictation.md (§ A double press on Stop, § Send while dictating). That list does not limit scope.

The product decision is settled by the owner: pressing Paint again while dictating stops, waits, repaints; a double press on Stop does nothing there; if the words do not come through, nothing is repainted. A repaint costs real money. Leaving the empty state's first-paint buttons alone is the author's decision, not the owner's.

First do an independent pass: find any path by which this plan would start a paid repaint nobody asked for, start two, start one without the words, or lose the press in silence. Also anything simpler. Read each path in the code, do not infer.

Severity: P0 data loss / security / incorrect charging; P1 user-visible wrong behaviour or a contract violated; P2 design risk with no wrong behaviour today; P3 prose. Refuse only on an established P0 or P1 (direct evidence, no unresolved inference). Give each finding an ID (F1, F2...), severity, established or reasoned, file:line, and a proposed fix. End with a verdict: READY or NOT READY.

The author's own suspicions, worth less than the above: a painting that arrives from another tab between the press and the words; a quick second click on Paint again as the words land; whether doneKey should be more than the slug.

Review a plan before it is built. Read-only: do not change any file.

The plan: docs/plans/261224c-text-size-commands-in-the-command-bar.md (untracked, in this worktree). Nothing is built yet.
Start with these; they do not limit scope: src/web/appearance-commands.ts, src/web/reading-comfort.ts, src/web/ReadingComfortSettings.tsx, src/web/CommandBar.tsx (search `appearanceRows`, `applyOutcome`), src/web/command-match.ts, src/web/reader/useReadingPosition.ts, src/web/reader/Reader.tsx (`layoutKey`), src/web/scroll.ts, src/web/position.ts, tests/reading-position-holds-across-a-reflow.test.tsx, tests/command-pick-catalogue.test.ts.

First, your own independent attack on the plan: is it the right and simplest shape, what would break, which claims about the existing code are false, what is missing?

Severity by consequence: P0 data loss, security, wrong charging, service unusable; P1 user-visible wrong behaviour or a contract violated; P2 design or maintainability risk; P3 prose. Refuse only on an established P0 or P1 (direct evidence: a source path or a run, not inference). Give each finding an ID, a file and line, and the smallest fix.

Only then, my own doubts, worth less than what you find yourself:
1. The re-anchor to a paragraph also changes rotation and opening a band. Can the noted paragraph be stale (scrolled since, article re-extracted, folded, `?at=` changed by a jump or Back)? Can repeated steps drift?
2. Staying open after a step, where Appearance closes.
3. Leaving out a size below Default, when he asked for "increase/decrease".

Last line: VERDICT: approve | rework | reject.

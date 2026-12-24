The two commands backed by the existing setting are the right, simplest shape. I found no established P0 or P1. The main risks are underspecified integration and re-anchor rules.

My independent findings:

- **F1 — P2, reasoned: specify the live subscription and test repeated Enter.** [Plan:65](/var/tmp/spideryarn-worktrees/text-size-command/docs/plans/261224c-text-size-commands-in-the-command-bar.md:65). `CommandBar` memoises its commands; currently its setting dependency is `appearance`. Merely spreading size rows could leave their closures and markers holding the previous size. Helper-level stepping tests would miss that. **Smallest fix:** explicitly consume `useComfort(TEXT_SIZE)` and include it in the command memo dependencies. Add one mounted-bar test: select Smaller, press Enter twice, and verify two transitions, updated markers, unchanged selection/query, and an open dialog.

- **F2 — P3, established: `?at=` does not always name a section start.** [Plan:44](/var/tmp/spideryarn-worktrees/text-size-command/docs/plans/261224c-text-size-commands-in-the-command-bar.md:44). [position.ts:316](/var/tmp/spideryarn-worktrees/text-size-command/src/web/position.ts:316) deliberately preserves paragraph values supplied by jumps and restored reading positions. **Smallest fix:** say “usually the section start while scrolling.” Preserve the existing finer destinations.

On your doubts:

- **F3 — P2, reasoned: matching `?at=` is insufficient as the paragraph cache’s validity rule.** [Plan:46](/var/tmp/spideryarn-worktrees/text-size-command/docs/plans/261224c-text-size-commands-in-the-command-bar.md:46). The plan leaves invalidation unspecified. `notePlace` updates only during settled measurements; folding schedules another measurement, and the block list can change. Crucially, [scroll.ts:1206](/var/tmp/spideryarn-worktrees/text-size-command/src/web/scroll.ts:1206) reveals folded content when scrolling to it, while a missing row produces no movement. A stale cached paragraph could therefore reopen a fold or prevent the intended fallback.

  **Smallest fix:** keep the note local to this hook; retain `realignArrival()` priority and the existing changed-address guard; validate membership and current visibility before using the paragraph, otherwise fall back to `at`. Specify invalidation on deliberate position changes. Add cases for folding, removal, Back/jumps, queued position writes, and repeated grow/shrink steps. I found no established ordinary-step drift; repeated-step coverage should prove that property.

- **Staying open is reasonable.** [CommandBar.tsx:2620](/var/tmp/spideryarn-worktrees/text-size-command/src/web/CommandBar.tsx:2620) already supports synchronous `stay` outcomes without clearing the draft or selection. No new outcome type or special closing logic is needed.

- **Leaving out a below-Default size is a defensible scope choice.** “Increase/decrease” does not establish an unbounded range. Make the lower-end response explicit—“That is the smallest size”—and document that Smaller stops at Default. The desktop-browser rationale alone would be weak for iPad home-screen users, but reusing the existing range is sufficient justification.

Source review only; I changed no files.

VERDICT: approve
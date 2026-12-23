No established P0 or P1 found.

**F1 — P2, reasoned: the cross-tab refusal needs a precise boundary.**  
[Plan:20](/var/tmp/spideryarn-worktrees/paint-again-while-dictating/docs/plans/261223b-paint-again-while-dictating-stops-the-microphone-and-repaints.md:20) promises refusal while a painting is “not yet read.” However, [useStepJob.ts:528](/var/tmp/spideryarn-worktrees/paint-again-while-dictating/src/web/useStepJob.ts:528) exposes only active jobs, and [rewrite-hold.ts:279](/var/tmp/spideryarn-worktrees/paint-again-while-dictating/src/web/rewrite-hold.ts:279) creates a hold only when this tab invokes regeneration. After another tab’s job finishes, its completion GET can remain pending while all three proposed busy flags are false.

That gap is established; an **unasked charge is not**—the local Paint again press still explicitly requested a repaint with its words. Proposed fix: specify whether this interval must refuse. If yes, track external completion through its fresh read; otherwise narrow the plan’s claim. Test both a pending completion GET and a replacement arriving before transcription.

The other traced paths support the approach:

- Failed or empty transcription cannot satisfy `delivered`; the wish is consumed, so later Try again cannot repaint automatically.
- A quick second Paint again press is fenced synchronously by the existing rewrite hold, including before React disables the button.
- Slug-only `doneKey` does not itself establish wrong behaviour. Adding painting identity would introduce cancellation that needs an explicit, visible outcome.
- Reusing `submit` and `onDone` is the simplest existing route. Keeping first-paint buttons unchanged remains the author’s scope choice.

No files changed.

**Verdict: READY**
# An unchanged address does not mean an unchanged position

Code review caught this in commit `211b56f32fee7a387faddeb15556a32955369894`, before the
candidate was pushed. No production incident was observed. The text-size stage added a cached
paragraph to the reading view's re-anchor; a layout change could use it to undo a return chip.

Up: [Postmortems](../project/postmortems.md). Stage:
[261224c](../plans/261224c-text-size-commands-in-the-command-bar.md).

## The class: a cache key that misses an action within the same value

The cache was keyed by `?at=`, with guards for an active glide and hidden or removed content.
But `beginReturn` deliberately scrolls even when its target equals the address's current block.
That move is instant, so it leaves no active glide. Before the scroll spy's next animation frame,
the cached paragraph still passes every guard while describing the position before the return.

The regression reads paragraph 17 under `?at=` paragraph 12, returns to paragraph 12, and reflows
before another measurement. The return reaches 1200px in the original layout. The re-anchor then
incorrectly restores paragraph 17 at 680px instead of paragraph 12 at 480px.

## Why the checks agreed

The original two requested files passed all 61 tests. The new jump case changed the address;
the glide case left a glide active. Neither exercised a deliberate instant move that preserved
the cache key. The plan review had asked for invalidation on deliberate position changes, but
the implemented guards and examples did not cover this counterexample.

## The fix and the countermeasures

`useReadingPosition.returnToOrigin` now discards the paragraph note whenever `beginReturn`
returns a value. An absent return leaves the note alone. Until the spy measures the new position,
a reflow uses the returned address. This is the narrow fix and the appropriate lasting fix for
this path; no new state or timing threshold is needed. `jumpTo` does the same since the review: under
`prefers-reduced-motion` a jump is instant as well, and a test for it failed in the same way.

Ranked by cost and value:

1. **Test an action that leaves the cache key unchanged.** Added to
   `tests/reading-position-holds-across-a-reflow.test.tsx`; observed failing before the fix and
   passing afterwards. This distinguishes unchanged identity from unchanged state.
2. **Trace deliberate movers alongside cache readers.** Cheap source review would have exposed
   the unconditional instant return beside the cache's address-only validity check.
3. **A global navigation generation counter.** Rejected for this stage: it would coordinate
   several owners to solve a defect whose existing return handler can invalidate the note itself.

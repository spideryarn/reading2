# An implicit loading state hides an incomplete interface

Up: [postmortems.md](../project/postmortems.md)

Review of [261224b](../plans/261224b-first-open-guide-modes-as-buttons-and-a-tour.md) found the guide
tour silently omitted its answers while their chunk loaded. Failure had a Help link but no local
retry or announced status. Reproduced during review on 2026-12-24; no production-reader occurrence
was established. Introduced by `e3ccfd3ea`.

## The class: a missing asynchronous state looks like the finished interface

`GuideTour` represented the import with separate `Answers = null` and `failed = false` states.
Their initial combination meant loading, but rendering treated it as ordinary absence. The modes
and Help link appeared complete while every promised question was missing. A rejection changed a
sentence, leaving retry discoverable only by closing and reopening the tour. This also missed the
explicit loading/retry request in [the plan review](../plans/261224b-plan-review-sol.md).

The original tests awaited successful answers or terminal failure. Neither held the import pending
and inspected what the reader received then; the failure test checked only retained modes and a
Help link. Both could pass with this part of the interface missing.

## The fix and the evidence

`src/web/GuideTour.tsx` now represents `loading`, `failed` and `ready` explicitly. Loading and failure
have `role="status"`; failure offers a local Try again button. Retrying starts another import while
the modes and conversation remain available. The existing effect cleanup still prevents a late
result updating an unmounted tour.

The new tests in `tests/guide-modes.test.tsx` were observed failing before the fix: the delayed-load
and failure states had no status element, and failure had no retry button. They now exercise a
deferred import and a failed import followed by a successful retry. This is the long-term fix for
this component, rather than a new loading framework.

## What would have caught the class, ranked by ease against value

1. **Hold each asynchronous boundary pending in one test.** Added here; cheap, and checks whether
   the partial interface explains its own incompleteness.
2. **Model loading, failure and success as one state.** Added here; makes the renderer address the
   actual transitions and prevents contradictory combinations of independent flags.
3. **Test only with a slow browser connection.** Rejected as the primary guard: valuable for visual
   review, but slower and less reliable than a deferred promise for this specific omission.

I would inspect the interface before resolving the promise, as well as after it. Awaiting a finished
state skips exactly the interval in which the reader needs an explanation and a recovery path.

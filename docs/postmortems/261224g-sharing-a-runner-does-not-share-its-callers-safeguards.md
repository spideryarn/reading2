# Sharing a runner does not share its caller's safeguards

Up: [postmortems.md](../project/postmortems.md)

Review of [261224b](../plans/261224b-first-open-guide-modes-as-buttons-and-a-tour.md) found the guide's
new mode buttons called the chip runner without the existing chip caller's error and pending-press
handling. Introduced by `e3ccfd3ea`; reproduced in tests on 2026-12-24. The real mode runner is
currently synchronous, so no production occurrence of duplicate asynchronous work is claimed.

## The class: execution is shared, but its caller's safety protocol is not

`GuideModes.tsx` reused `chipFor` and `runProposal`, correctly preserving availability checks and
the existing execution path. Its comment called the press a chip's press. But `CommandChip.tsx`
owns additional behavior outside those helpers: catching throws and rejected promises, reporting
failure, and refusing a second press while the first is pending. Reusing the executor did not
inherit those guarantees.

The original mode-card tests returned an immediate successful outcome or an ordinary refusal.
They could verify the runner arguments while missing both exceptional outcomes and overlapping
presses. New red-first regressions in `tests/guide-modes.test.tsx` observed a thrown runner error
reaching `window`, and two clicks in one frame invoking a deferred runner twice with its rejection
unhandled.

## The fix that is right for this stage

`ModeCard` now catches throws and rejections, reports a retryable failure, announces pending work,
and uses a ref latch to reject overlapping presses before React renders the disabled state. The
latch releases in `finally`. Availability is still checked at the press, and successful mode
navigation follows the same runner. The tests exercise failure, retry and same-frame overlap.

## What would have caught the class, ranked by ease against value

1. **Test each new caller against exceptional and delayed runner outcomes.** Added here; costs
   two focused tests and checks the caller's responsibilities rather than only shared arguments.
2. **Read the existing caller around the shared helper.** Cheap during reuse: the surrounding
   error, status and concurrency behavior explains which guarantees the helper does not own.
3. **Extract a universal command-button hook.** Rejected for this stage: the two presentations
   have different success/status behavior, and a shared abstraction would widen a small fix before
   its useful boundary is established.

I would compare the whole existing press protocol before describing a new control as the same
press. Shared execution proves where work goes, not how the interface handles its lifetime.

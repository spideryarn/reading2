# Sources: a tool's crumb takes a second line when it does not fit

Up: [plans.md](../project/plans.md). Area: [sources.md](../project/sources.md).

**The bug.** At 390px, in Sources on Claims or Reception with the Digest chip showing, the
crumb's *Where it sits* was cut to *Where i*, with the (i) drawn on top of it and the tool's name
gone (*Check a claim* on Claims, *Pages about it* on Reception). Found by the Overseer on 2026-12-24.

**The cause.** On 2026-10-26 the crumb was made to give way to the chips: the chips stopped
shrinking and the tool's name truncated. The crumb's way back does not shrink either, so that only
worked while about 100px were left over. Four days later the Digest chip took them. The test held one
width and the chips of a reader without the switch, so it stayed green. It also accepted a
truncated name, which at 1280px was already most of the word.

**What the crumb is for.** It is the only thing on screen that names the tool: the chip row lights
*Where it sits* for all of them. And its way back is a plain move, where pressing the chip also arms
that view's work. So it stays at every width.

**The fix.** The head wraps, so the crumb takes a second line when it does not fit beside the chips.
Its way back stays whole; the tool's name keeps its ellipsis fallback if even that line is too short
([`reception.css`](../../src/web/styles/reception.css) § the crumb). This is
[narrow-windows.md](../project/narrow-windows.md)'s rule for a row.

**Passed over:** hiding the crumb on a phone (simpler, but then nothing says which tool you are in),
and dropping only its way back there (the name alone still does not fit beside four chips).

**What it costs:** one more line of head in a tool, wherever the crumb does not fit.

**Review, 2026-12-24.** The Chrome test now covers all four tools and both experiments, the
experimental switch in both states, fine and coarse pointers, bands down to 288px and a wide
head that needs no wrap. It loads the UI font and checks actual overlap in both dimensions.
The parent-layout control restores the old gap and margin as well as preventing wrapping; it
asserts escape from the head's content area, rather than calling horizontal reach an overlap.
Chrome cannot start in the review sandbox, so the expanded test was run outside it.

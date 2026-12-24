# Sources: a tool's crumb takes a second line when it does not fit

Up: [plans.md](../project/plans.md). Area: [sources.md](../project/sources.md).

**The bug.** At 390px, in Sources on Claims or Reception with the Digest chip showing, the
*Where it sits › Claims* crumb was cut to *Where i*, with the (i) drawn on top of it and the tool's name
gone. Found by the Overseer on 2026-12-24.

**The cause.** On 2026-10-26 the crumb was made to give way to the chips: the chips stopped
shrinking and the tool's name truncated. The crumb's way back does not shrink either, so that only
worked while about 100px were left over. Four days later the Digest chip took them. The test held one
width and the chips of a reader without the switch, so it stayed green. It also accepted a
truncated name, which at 1280px was already most of the word.

**What the crumb is for.** It is the only thing on screen that names the tool: the chip row lights
*Where it sits* for all of them. And its way back is a plain move, where pressing the chip also arms
that view's work. So it stays at every width.

**The fix.** The head wraps, so the crumb takes a second line, whole, when it does not fit
([`reception.css`](../../src/web/styles/reception.css) § the crumb). This is
[narrow-windows.md](../project/narrow-windows.md)'s rule for a row.

**Passed over:** hiding the crumb on a phone (simpler, but then nothing says which tool you are in),
and dropping only its way back there (the name alone still does not fit beside four chips).

**What it costs:** one more line of head in a tool, wherever the crumb does not fit.

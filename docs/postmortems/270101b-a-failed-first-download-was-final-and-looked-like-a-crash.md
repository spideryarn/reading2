# A failed first download was final, and looked like a crash

**What happened.** From 9 September 2026 to 1 January 2027, 2T and 2V in Sentry collected 68 events,
nearly all from `boot.tsx`. The events suggest the app's script or stylesheet failed to arrive. The reader
was told *"That's a fault here"* and left with no button. Sentry showed a bare `TypeError` and a bare
`Error`, so the two looked like bugs nobody could place. Who the readers were is not known; the places
suggest mostly crawlers.

**Root cause.** Since b8745a07e, `import("./main.js").catch(…)` treated every rejection as the app failing to
*evaluate*, the case the file was written for. The same promise rejects when the *download* fails.
Nothing tried again, and because messages are withheld on purpose, the one thing that told them apart
was dropped with the message.

**The class: one catch for two failures with opposite remedies.** One wants another try, the other
must not have one. The pages loaded later had met this already (LazyPage.tsx, stale-shell.ts). The
first load, which every visit depends on, was the one place left without it.

**The fix.** `src/web/boot-failure.ts` recognises the browsers' and Vite's download messages and gives
an empty page one guarded reload. It checks the tab again before reloading. The report carries the
kind even when the message is withheld. `boot.tsx` awaits the import inside `try` because Vite can
put a chained callback inside its preload wrapper, beyond the reach of a failed stylesheet.

**What would have caught it.** Asking, when a message is withheld, what closed word should go in its
place. And looking: the first event is from September, and nothing watched for it
([sentry-error-monitoring.md § The two gaps](../project/sentry-error-monitoring.md#the-two-gaps-one-closed-one-open)).

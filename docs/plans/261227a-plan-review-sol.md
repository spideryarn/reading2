Read-only review; no files changed. I found one P0 and six P1s.

1. **R1 — P0: a broken `box-health` script is unseen.** [Plan:106](/var/tmp/spideryarn-worktrees/quiet-background-checks/docs/plans/261227a-quiet-background-checks-scripts-check-models-act.md:106) watches its timer, but an active timer survives a script that crashes on every run. `box-health` deliberately excludes itself from its watched services ([box-health.ts:88](/var/tmp/spideryarn-worktrees/quiet-background-checks/scripts/box-health.ts:88)). The watchdog can keep writing fresh heartbeats while the checker responsible for detecting its failures has stopped working.

   **Smallest fix:** have needs check a `box-health` completion heartbeat as well as the timer. Refresh it after a completed check, including one reporting an alarm, but never after a crash. This requires no unit changes.

2. **R2 — P1: dead queue claims permanently hide addenda and replies.** [Plan:52](/var/tmp/spideryarn-worktrees/quiet-background-checks/docs/plans/261227a-quiet-background-checks-scripts-check-models-act.md:52) recovers orphaned **reports**; rows 53 and 55 do not extend that recovery to addenda or replies. Consider a report already covered by a note: its addendum is queued, its worker dies before recording the addendum, and the queue source survives. It is neither uncovered nor ready to dispatch, and no orphan predicate catches it. The same applies to a queued answer whose worker dies before writing `acted:`.

   The existing queue filter counts settled entries as coverage ([feedback-list.ts:109](/var/tmp/spideryarn-worktrees/quiet-background-checks/tools/overseer/feedback-list.ts:109)). An isolated fixture confirmed that a queued addendum dispatched to a vanished session renders as `0 reports, 0 addenda`.

   **Smallest fix:** apply rows 52–53 to all three work types. An addendum’s completion evidence is its `addenda:` record; a reply’s is its `acted:` record. A queue source alone cannot establish completion.

3. **R3 — P1: a combined notification can silently omit needs.** [Plan:72](/var/tmp/spideryarn-worktrees/quiet-background-checks/docs/plans/261227a-quiet-background-checks-scripts-check-models-act.md:72) puts every due need into one message, using a notifier that silently truncates at 1,500 characters ([box-notify.ts:79](/var/tmp/spideryarn-worktrees/quiet-background-checks/scripts/box-notify.ts:79)). If the batch is then marked said, omitted actions acquire a delivery record despite never reaching the Overseer. Daily reminders can truncate the same tail again.

   An isolated probe with 24 short action descriptions produced 1,871 characters; the delivered text contained only 20 identifiers and omitted the final action.

   **Smallest fix:** save the complete batch durably and send a short message containing its count and path, with an instruction to read it. Associate delivery with that exact saved batch.

4. **R4 — P1: successful sweep execution suppresses unfinished work for 24 hours.** [Plan:59](/var/tmp/spideryarn-worktrees/quiet-background-checks/docs/plans/261227a-quiet-background-checks-scripts-check-models-act.md:59) treats “saw the work and succeeded” as sufficient to delay another attempt. The current success receipt establishes only that the feedback list was read ([feedback-sweep-once.sh:34](/var/tmp/spideryarn-worktrees/quiet-background-checks/scripts/overseer-tools/feedback-sweep-once.sh:34)).

   Ordinary example: an authorised item is ready, the sweep holds dispatch because load is high, and finishes normally. Six hours later capacity is available, but the unchanged work list suppresses dispatch for another 18 hours.

   **Smallest fix:** delete the blanket 24-hour suppression. Reconsider unresolved work on the next sweep; suppress only work with a valid ongoing claim or recorded disposition.

5. **R5 — P1: notification recency weakens the reply backstop.** [Plan:55](/var/tmp/spideryarn-worktrees/quiet-background-checks/docs/plans/261227a-quiet-background-checks-scripts-check-models-act.md:55) exempts a reply because the Overseer was told, without evidence it was taken. The transcript check at line 109 establishes only that a model turn occurred, not that this reply was handled.

   For example, notification at 00:10 can suppress sweeps at both 06:00 and 12:00, leaving the first backstop at 18:00. An unrelated model turn prevents the stuck alarm.

   **Smallest fix:** remove the 12-hour notification exception. Suppress the sweep only once a durable, valid queue claim or `acted:` record exists.

6. **R6 — P1: retaining a release’s said mark across closed gates can strand it.** [Plan:89](/var/tmp/spideryarn-worktrees/quiet-background-checks/docs/plans/261227a-quiet-background-checks-scripts-check-models-act.md:89) prevents flapping, but also prevents reconsideration. A release notification arrives while capacity is available; by the time the Overseer acts, load has risen, so it holds. When capacity returns, the waiting session still has its said mark and receives no further nudge for a day. The current hourly pacer would reconsider it.

   **Smallest fix:** while the session remains waiting, retry an unfulfilled release at the former hourly cadence when gates permit. Observing the release ends the retry.

7. **R7 — P1: sweep debriefs become permanent daily wake-ups.** [Plan:84](/var/tmp/spideryarn-worktrees/quiet-background-checks/docs/plans/261227a-quiet-background-checks-scripts-check-models-act.md:84) remains true for as long as a debrief file exists. Combined with line 72’s daily reminders, even a fully handled sweep keeps waking Claude on subsequent quiet days. There is no consumed condition.

   **Smallest fix:** make `sweep:<run>` an event delivered once. Any unresolved action found in its debrief should have its own continuing need.

8. **R8 — P2: forty minutes idle produces overlapping “close” and “stuck” classifications.** [Plan:76](/var/tmp/spideryarn-worktrees/quiet-background-checks/docs/plans/261227a-quiet-background-checks-scripts-check-models-act.md:76) can classify an agent waiting for a decision as both. The existing runbook explicitly records that idle does not establish completion ([overseer.md:806](/var/tmp/spideryarn-worktrees/quiet-background-checks/docs/project/overseer.md:806)).

   **Smallest fix:** use one “review this session” need for unexplained inactivity. Reserve “close” for evidence of completion, retaining the debrief, pushed-work, and worktree checks. Forty minutes is reasonable for triage, not proof of finishing.

Verdict: **revise before building — one P0 and six P1s.**
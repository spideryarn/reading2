# The Overseer's standing scheduled jobs: there are none

**Do not create any.** Until 2026-12-27 the Overseer session kept three Claude scheduled jobs
(`CronCreate`): an hourly queue pacer, a six-hourly check, and a renewal that recreated all three
before they expired. They cost about $17 on a day with nothing to do. A script does the looking now
and messages the session only when there is something to act on:
[overseer.md § What a needs message asks for](../../docs/project/overseer.md#what-a-needs-message-asks-for);
the reasons are in
[plan 261227a](../../docs/plans/261227a-quiet-background-checks-scripts-check-models-act.md).

If `CronList` in the Overseer session shows a job whose prompt starts "Queue pacer", "Overseer
6-hourly check" or "Overseer renewal", it is one of the old ones: `CronDelete` it.

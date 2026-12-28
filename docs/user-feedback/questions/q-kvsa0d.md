---
id: q-kvsa0d
report: none
status: answered
acted: spya-ktz66c
asked: 2026-12-27
title: How agents should run the tests when they finish
refs: session cycles-in-typecheck · docs/plans/261227c-typecheck-refuses-import-loops.md · docs/project/readiness.md
---
May I change the rule in AGENTS.md that tells every agent to run the whole test suite each time it finishes a change?

The rule now says to run "npm test and npm run typecheck", and that both "take seconds". Today the full suite took up to two hours, because several agents were running it at once on the server.

  A. Change it to: "Run npm run test:which -- --run and npm run typecheck when you finish a change. At the end of the whole job, once it's pushed, ask for one full run with npm run readiness:request." The first command runs only the tests a change can affect. The full suite then runs once for a batch of jobs, not once per agent. Costs: a problem that the smaller run misses is found after the work is pushed to dev, though still before a deploy.
  B. Keep the rule, and only correct "take seconds". Every agent still runs everything before it pushes, so the server stays busy for hours whenever several jobs finish together.
  Recommendation: A.

Details

AGENTS.md is read by every agent, and its wording is yours to approve, so this hasn't been changed. Anywhere else that gives agents the same instruction would be brought into line with your answer.

Both commands in option A already exist. Readiness is the check that a commit has passed every test; since 26 December it runs when somebody asks, and a deploy needs a recent pass. So under A nothing reaches readers without a full run.

What prompted this: on 27 December four agents had full suites running side by side, some for well over an hour. One saw a test time out only because the server was so busy, which costs time to tell apart from a real fault.

Pick B if you would rather have every fault caught before the work is pushed, and don't mind jobs taking longer.

Greg, 2026-12-28 (`spya-ktz66c`):

> A

AGENTS.md now has the wording in A, and the other docs that gave the same instruction match it.

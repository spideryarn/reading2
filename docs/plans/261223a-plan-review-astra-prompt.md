# Plan review: extract the Overseer, fleet dashboard and gjd-remote into their own repo

Read-only review. Do not edit files, do not contact the Hetzner box, do not run gjd-remote.

Read docs/plans/261223a-pull-the-overseer-fleet-dashboard-and-gjd-remote-into-their-own-repo.md, then
check it against the code: tools/fleet/, tools/overseer/, scripts/gjd-remote*, scripts/overseer*,
infra/hetzner/, vitest.config.ts, vitest-admission.ts, admission-journal.ts, package.json.
Background: docs/project/fleet-and-overseer-overview.md, docs/project/overseer.md,
docs/project/hetzner-remote-server-box.md.

Greg decided: a separate, private GitHub repo, holding one Overseer for several apps. Decisions D1-D7
and the stage order are the drafting agent's, not Greg's: attack them freely.

Please answer:
1. Couplings the plan misses, above all ones its method could not see. It counted static relative
   imports, so look for scripts spawned by path, files read at runtime, npm script names, hooks,
   env files, and shared dependencies. Give file:line.
2. Is the seam in the right place? Especially D5 (admission/readiness) and the worktree scripts, and
   whether "copy" is right for each item or leaves two halves of one lock or one format.
3. Is the stage order safe for a live box? Name the step likeliest to go wrong silently, and what
   check would catch it. Is going back really just repointing the units (D6)?
4. What is over-built or could be dropped? Is there a materially simpler route to the same end?
5. D1: fresh import or filtered history?

Rank findings P1/P2/P3, with file:line evidence and a concrete change to the plan for each. Say which
you verified in code and which are inference. End with a verdict: go, go with changes, or rethink.

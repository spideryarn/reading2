---
id: q-cvhtrs
report: none
status: answered
asked: 2026-12-24
title: May the readiness agent switch to a second worktree? It is stuck on that prompt
refs: session fix-readiness-slow · docs/project/readiness.md · docs/project/worktrees.md
---
An agent called fix-readiness-slow is stopped at a yes/no prompt that only you may answer. Will you press Yes in its window? Tag: readiness-prompt.

A. Yes. In a terminal, run: gjd-remote resume fix-readiness-slow, then press 1 (Yes). The agent carries on and lands its work itself. Cost: a minute of your time. It gives the agent nothing new: agents already work in folders like this one.
B. No. Press 2 (No). The agent will probably find another way, or wait until its first folder is free. Slower, nothing lost.

Recommendation: A.

Details

What the agent is for: our regular full test run on the server has not finished since 17 November, because the server became slower and the run is cut off after two hours. The agent found that out and has a change that gives the run more of the server's processors.

What it is stuck on: one of the slow tests (tests/table-selectors-are-scoped.test.ts) goes over its time limit in most runs. The agent has rewritten it, and says it now takes half a second instead of 28 with the same results. It wants to land that from a second worktree, which is a separate copy of the code, because a timing run is reading its first copy. Claude Code asks a person before switching to a folder outside .claude/worktrees/, and I do not answer prompts for you.

What waits meanwhile: the faster test, the change to the regular test run, and the restart that puts it into use. Deploys do not wait for this.

What would decide it: nothing much. The folder is /var/tmp/spideryarn-worktrees/table-selectors-linear, made by the agent tonight, next to the other agents' folders.

Closed 2026-12-24 by the Overseer, without a written reply from Greg: the prompt is gone from the
agent's window and the agent says it no longer needs an answer. The faster test landed another way
(a96bd7617), and the change to the test run is being carried to dev by the Overseer-repo move.

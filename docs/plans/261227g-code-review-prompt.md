You are the code reviewer and fixer for a small finished bug fix in this git worktree. The candidate is the last commit: `git show HEAD`. Nothing else is uncommitted.

Read first: docs/plans/261227g-gist-never-shows-a-block-id.md, AGENTS.md, docs/project/block-ids.md § The format.

Start with `idsInWords` in src/chat-question.ts and its two callers, `gistInput` in src/chat-gist.ts and `summarise` in src/routes.ts. That does not limit scope.

1. Independent pass first. Look for: a block id a reader can still see in a gist; a real word, link or name damaged; English made wrong; a screen that draws a gist by another way; slow regular expressions on long conversations (`gistInput` calls it once per message); an import the browser or server should not have; a comment or doc that is false; anything more complicated than it needs to be.
2. Fix what is inside this change, narrowly, each with a test that fails first. Report, do not fix, anything wider. Do not touch tools/fleet, tools/overseer, gjd-remote or infra/hetzner. Do not commit.
3. No network and no Postgres in your sandbox. `npx vitest run tests/chat-gist.test.ts tests/answer-opening.test.ts tests/chat-handoff.test.ts` runs.

Severity: P0 data loss, security, wrong charging. P1 user-visible wrong behaviour. P2 design risk. P3 prose. Give each finding an ID, evidence with file:line, and whether you fixed it. Keep it short: this is a small fix.

End with: verdict (ship / ship with the fixes you made / do not ship), files changed, and what you ran.

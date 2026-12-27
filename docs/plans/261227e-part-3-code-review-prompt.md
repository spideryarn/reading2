# Code review: `article_citations` → `article_bibliography`

Commit 83aaba8e4 (`git show 83aaba8e4`; changed paths: `git show --name-only 83aaba8e4`). Plan:
`docs/plans/261227e-finish-three-renames-thread-dig-deeper-bibliography-tool.md` § Part 3.

Independent pass first: does every place the old name can still arrive (stored `chat_messages.tools`, an open
voice session, exports, evals that run today, anything matching tool names in SQL or on the client) read it as the
new one, and does anything still use the old name that should not? Fix what is inside this commit's scope,
red test first; report anything wider. Do not commit, and run no git command that discards work.
IDs F1…; severity P0 data loss / unusable, P1 user-visible wrong, P2 design risk, P3 prose. You have no network,
so Postgres suites are mine to run (all green: chat-live-ticket-route, chat-spoken-route, chat-citations-tool, live,
guide-*, explore-kind, read-cited-work, vocabulary, client-imports, doc-links, typecheck).

My own suspicion, worth less: renaming the tool changes the cached prompt prefix once. Any snapshot or
hash that should have moved and did not?

End with LAND, LAND AFTER FIXES or DO NOT LAND.

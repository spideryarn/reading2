# Code review: tweets → thread, and its expand migration

Commit ee0ab8075 (`git show ee0ab8075`; paths: `git show --name-only --no-renames ee0ab8075`), since merged with dev as a5971b97d.
Plan: `docs/plans/261227e-finish-three-renames-thread-dig-deeper-bibliography-tool.md` § Part 1.
The precedent is `drizzle/20261010030345_bibliography_expand.sql`; the rules are docs/project/database.md.

Independent pass first. In order:
1. `drizzle/20261227124947_thread_expand.sql`. For minutes, and longer if the build fails, the code before this commit runs
   on this schema. Follow every write each version makes (publish, draft copy, step begin/finish/abandon, reset, transfer,
   import, account deletion) through the triggers. It may run in one transaction after 20261227093244_sources_contract.sql,
   which drops functions and triggers of the same names. Locks, row counts callers check, restore from a dump.
2. Stored or sent words read back: queued jobs, dismissals, saved shelves, offline copies, public payloads, old addresses,
   exports made before this, MCP, feedback payloads, `ai_calls` names. Which old value now reads as "no thread", or throws?
3. `tweets/8`, input hashes, the prompt bytes and `workKeyFor` must be identical, or every thread goes stale or is bought twice.
4. A string renamed on one side only: CSS, routes, SSE, JSON keys, test ids, evals that run today.
5. The merge a5971b97d. Comments and docs now false.

Known and accepted: a tab open across the deploy 404s in Thread until reloaded; an offline thread copy is lost until reopened.

Fix what is inside this commit's scope, red test first where behaviour is wrong; report anything wider. Don't
commit, don't run a git command that discards work, don't add a postmortem. You have no network, so Postgres suites
are mine: name the ones you want. IDs F1…; P0 data loss / unusable, P1 user-visible wrong, P2 design risk, P3 prose.

End with LAND, LAND AFTER FIXES or DO NOT LAND.

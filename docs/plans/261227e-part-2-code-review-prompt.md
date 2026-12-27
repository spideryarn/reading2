# Code review: Bibliography's old Dig deeper removed

Commit 3ae2f451f (`git show 3ae2f451f`; paths: `git show --name-only --no-renames 3ae2f451f`), since merged with dev. Plan:
`docs/plans/261227e-finish-three-renames-thread-dig-deeper-bibliography-tool.md` § Part 2. About 14,000 lines go.

Independent pass first. In order:
1. Anything removed that something live still needs: the web note (`citation-web-note`), kept quick checks
   (`citation_finds`), chat's `read_cited_work`, upload's source guess, Glossary and Comments *Dig deeper*
   (`src/dig-deeper.ts`), Bibliography's influence bar, order and threshold, the public payload.
2. Stored data. `citation_investigations` must keep its schema, exports, bundle, transfer, account deletion and admin
   count. `lookupContextHash` must be byte-identical, or kept quick checks vanish. No migration may be needed.
3. Deploy: a tab opened before it calls `POST …/investigate` or holds `investigation` in state. Nothing should crash.
4. Dead code left behind (exports only tests call), or live tests deleted along with the dead ones: compare each
   deleted test file's cases against what still exists.
5. Comments and docs now false.

Fix what is inside this commit's scope, red test first where behaviour is wrong; report anything wider. Don't
commit, don't run a git command that discards work, don't add a postmortem. You have no network, so Postgres suites
are mine. IDs F1…; P0 data loss / unusable, P1 user-visible wrong, P2 design risk, P3 prose.

End with LAND, LAND AFTER FIXES or DO NOT LAND.

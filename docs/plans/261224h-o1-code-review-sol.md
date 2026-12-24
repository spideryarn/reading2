- **O1-F1 — P2, fixed: ownership expires before the error fallback’s read.** After rollback, `begin` passes its saved article id to [`citeCheckHolder`]( /var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/src/store/pg-chat.ts:445), which could return the recipient’s replacement thread id without checking ownership. Added an owner-filtered article join and a regression. This is a defensive-path risk: ordinary compliant chat writers prevent the unique-index violation needed to reach it.

- **O1-F2 — P1, established, wider and unchanged: another locked write remains vulnerable.** [`pg-lookups.ts:addTerm`](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/src/store/pg-lookups.ts:108) checks ownership inside the transaction, then locks solely by id. If transfer commits during that wait, it proceeds to read recipient state or insert the former owner’s answer. This predates O1 and is outside the permitted files. Corrected the transfer comment and existing postmortem so they do not imply that every remaining vulnerable write is unlocked.

All 16 shared-helper callers explicitly use read committed. Lock order and protected work remain unchanged; the twelve migrated callers save one query each. Request ownership survives the transaction callback, and “view as” rejects these write routes.

Skim retains status 404, but its text changes from “No such article.” to `No article artefacts for "<slug>".` The browser displays that sentence; it does not branch on its wording. Left unchanged.

Verification: 32 selected unit/client tests passed, typechecking passed through `node --import tsx scripts/typecheck.ts`, and lint and whitespace checks passed. Postgres execution remains unverified.

Please run:

```sh
npx vitest run tests/article-transfer.test.ts tests/chat-origin-route.test.ts tests/skim-briefs-pg.test.ts tests/store-slug-guard.test.ts tests/owner-isolation.test.ts tests/store-transaction-isolation.test.ts
```

Expected: all pass. The new fallback regression should fail without the owner join. The twelve transfer races should fail with either the old lookup-before-transaction implementation or lookup-inside-transaction followed by locking by id.

Changed only `pg-chat.ts`, `pg-article-transfer.ts`, `tests/article-transfer.test.ts`, and the existing postmortem. Nothing committed.

**ship with fixes**
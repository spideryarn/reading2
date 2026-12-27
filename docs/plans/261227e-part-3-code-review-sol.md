**F1 — P2, fixed:** `runTool` and `describeCall` rejected the retired name; direct callers such as the live spike bypass HTTP normalization. Both now resolve aliases. Three regression tests failed before the fix and pass afterward.

No other compatibility gaps found in stored messages, voice routes, exports, runnable evals, SQL, or client consumers. The prompt-prefix change is expected; no snapshot/hash update was missed.

Validation: 380 focused tests, 18 doc-link tests, TypeScript checks, and import-cycle checks passed. Lint reports one existing advisory. Postgres suites left to you.

Changed: [dispatcher](/var/tmp/spideryarn-worktrees/finish-renames/src/chat-tools.ts), [alias documentation](/var/tmp/spideryarn-worktrees/finish-renames/src/retired-tools.ts), [tests](/var/tmp/spideryarn-worktrees/finish-renames/tests/chat-citations-tool.test.ts), and [postmortem](/var/tmp/spideryarn-worktrees/finish-renames/docs/postmortems/261227b-aliases-at-one-caller-leave-shared-consumers-incompatible.md). Nothing committed.

**LAND AFTER FIXES**
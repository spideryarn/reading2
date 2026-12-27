Regression failed before the fix; all 55 tests in the touched suite now pass. Lint reports two pre-existing errors. Changes remain uncommitted.

- **F1 — P1 — [controller.ts:316](/var/tmp/spideryarn-worktrees/chat-passage-label-and-cite-pending/src/web/chat/controller.ts:316) — Fixed:** A citation check disconnected before acknowledgement retained a phantom row. A later question receiving a corrected id doubled the passage’s chat count and could reopen the nonexistent chat.

Verdict: HEAD needs the included fix; no further in-scope findings.
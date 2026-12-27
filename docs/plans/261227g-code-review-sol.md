- **F1 · P1 · Fixed:** whitespace matching took 4.15 seconds for 40,000 spaces; now roughly 1 ms. ID discovery also ran once per message. [chat-question.ts:134](/var/tmp/spideryarn-worktrees/gist-hides-block-ids/src/chat-question.ts:134), [chat-gist.ts:110](/var/tmp/spideryarn-worktrees/gist-hides-block-ids/src/chat-gist.ts:110).
- **F2 · P1 · Fixed:** `spya-numbered` incorrectly taught the helper that ordinary “number” was an ID. Added token boundaries. [chat-question.ts:96](/var/tmp/spideryarn-worktrees/gist-hides-block-ids/src/chat-question.ts:96).
- **F3 · P1 · Fixed:** URLs and Markdown links were damaged. Destinations now survive; ID labels become words. Corrected the blanket “never sees an ID” documentation claim. [chat-question.ts:129](/var/tmp/spideryarn-worktrees/gist-hides-block-ids/src/chat-question.ts:129).
- **F4 · P1 · Fixed:** “Our block …” became “Our this passage …”; existing determiners are preserved. [chat-question.ts:146](/var/tmp/spideryarn-worktrees/gist-hides-block-ids/src/chat-question.ts:146).
- **F5 · P1 · Fixed:** standalone `#spya-e68t9h` remained visible. [chat-question.ts:127](/var/tmp/spideryarn-worktrees/gist-hides-block-ids/src/chat-question.ts:127).
- **F6 · P2 · Open design risk:** a genuine ID such as `spya-future` makes ordinary “future” ambiguous. Resolving that needs a broader policy for word-shaped IDs. [chat-question.ts:127](/var/tmp/spideryarn-worktrees/gist-hides-block-ids/src/chat-question.ts:127).

**Verdict: ship with the fixes you made.**

**Files changed:** `src/chat-question.ts`, `src/chat-gist.ts`, `tests/chat-gist.test.ts`, `docs/project/chat-tools.md`, and the plan.

**Ran:** requested three Vitest suites—**126 passed**, with regressions seen failing first; typecheck via `node --import tsx scripts/typecheck.ts`—passed (`npm run typecheck` hit sandbox IPC restrictions); scoped Biome lint and `git diff --check`—passed. No commit made.
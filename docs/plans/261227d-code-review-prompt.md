You are the code reviewer and fixer for a finished change in this git worktree.

## The candidate

Commits `1baf7ed85` ("?" and the chat button) and `5fddab920` (the "New here?" line), and anything after them on this branch that the log says belongs to plan 261227d. Paths: `git diff --name-only 1baf7ed85^ HEAD`. Diff: `git diff 1baf7ed85^ HEAD`.

Read first: docs/plans/261227d-new-here-line-and-question-mark-asks-in-chat.md (its § After the plan review says what was taken from docs/plans/261227d-plan-review-sol.md), AGENTS.md, docs/project/url-state.md § An article never opened before, docs/project/chat-from-a-mode.md. The owner's decisions are in docs/user-feedback/questions/q-twxy86.md and q-v24m4h.md: do not re-open them.

Start with src/web/reader/Reader.tsx (chatAboutBlock, helpAboutBlock, askPassageInChat, handToChat, the effect that clears origins and anchors), src/web/chat-draft.ts, src/web/modes/conversation/ConversationModes.tsx, src/web/chat/controller.ts (onGone), src/web/last-view.ts, src/web/NewHereLine.tsx, src/web/new-here.ts, src/web/PurposePrompt.tsx, src/web/article/access.ts, src/routes.ts (GET /api/article/:slug), src/store/pg-shelf.ts. That does not limit scope.

## What to do

1. Independent pass first. Look for: a press that spends twice, spends later, or does nothing; a reader's words lost or sent to the wrong conversation; a reader shown the wrong thing; a comment or doc that is now false; something more complicated than it needs to be.
2. Fix what is inside this change, narrowly, each with a test that fails first. Report, do not fix, anything wider. Do not touch tools/fleet, tools/overseer, gjd-remote or infra/hetzner. Do not commit. Do not attribute any words to Greg that are not already quoted from him.
3. Your sandbox has no network and no Postgres. Vitest files that need neither do run: `npx vitest run <file>`. The author's results are at the end of this file.

## Severity

P0 data loss, exploitable security, incorrect charging, service unusable. P1 user-visible wrong behaviour or a contract violated. P2 design or maintenance risk. P3 prose. Refuse only on an established P0 or P1 (direct evidence, no unresolved inference). Give each finding an ID, its evidence with file:line, and whether you fixed it.

## The author's own suspicions, worth less than your own pass

- After a first question is refused, pressing the chat button reopens the refused conversation (`threadAbout(…, "any")`), while "?" starts another. Is there a state where neither works?
- The new effect that begins a pending conversation named by the address, beside the arrival rule: StrictMode, a deleted conversation, a corrected id, a failed list load.
- `clearAnchor` runs for ids in `chatSummaries`, and a cite-check adds an optimistic row there.
- Removing the add page's exemption from waiting for the server's place, in `useLastView`.
- The PurposePrompt no longer checks for a late answer from an earlier arrival.

End with: verdict (ship / ship with the fixes you made / do not ship), the files you changed, and what you ran.

## The author's results

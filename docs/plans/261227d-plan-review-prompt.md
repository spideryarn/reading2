You are reviewing a plan before it is built. Do not change any file.

The plan: docs/plans/261227d-new-here-line-and-question-mark-asks-in-chat.md. Base: this worktree's HEAD.
Read it, then AGENTS.md, docs/user-feedback/questions/q-twxy86.md and q-v24m4h.md (the owner's decisions; do not re-open them), docs/project/url-state.md § An article never opened here, docs/project/chat-from-a-mode.md.

Start with: src/web/last-view.ts, src/web/first-open-purpose.ts, src/web/PurposePrompt.tsx, src/web/article/access.ts, src/web/article/ArticlePage.tsx, src/store/pg-reading-time.ts, src/routes.ts (GET /api/article/:slug), src/store/pg-shelf.ts § recordOpen, src/web/reader/Reader.tsx (askPassageInChat, handToChat, handoffThread, overlay, startChatAboutBlock, chatAboutBlock, helpAboutBlock, openThreadInChat), src/web/modes/conversation/ConversationModes.tsx (handoff effect, sendTo, pendingOrigin, arrival rule), src/web/chat-draft.ts. That list does not limit scope.

Independent pass first: what in this plan is wrong, would lose a reader's data, spend money twice or silently do nothing, or is more complicated than it needs to be? Check its claims about the code. Is there a simpler design?

Then, my own suspicions, worth less:
- deleting first-open-purpose.ts: is any guard in it (a previous reader's late answer) still needed?
- the anchor kept beside a waiting draft: Live, a corrected id, a refused first send, a mode change.
- adding a handed "?" to chatAnchors while other code treats those as confirmed.
- the server's `firstArticle` with archived, imported, transferred and preloaded or offline-copied reads.

Severity: P0 loses data, money or security; P1 a reader hits it; P2 worth fixing; P3 note. Give each finding an ID (F1...), evidence with file:line, and the smallest fix. End with a verdict: build / build with changes / do not build.

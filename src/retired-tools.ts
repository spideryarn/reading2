/**
 * **A chat tool's old name, read as its new one.**
 *
 * A tool's name is stored inside a conversation (`ToolRun.name`, the
 * `chat_messages.tools` column), and a live voice session keeps the tool list
 * it was opened with. `ToolIcon` (src/web/ChatPanel.tsx), the two live routes
 * in src/routes.ts, and the shared dispatcher and label (`runTool` and
 * `describeCall` in src/chat-tools.ts) read old names through here. Stored
 * rows are not rewritten.
 *
 * `article_citations` was the tool's name until 2026-12-27, two months after
 * the list it reads became the Bibliography
 * (docs/plans/261227e-finish-three-renames-thread-dig-deeper-bibliography-tool.md).
 *
 * Imports nothing, so the client may have it (tests/client-imports.test.ts).
 */
export const RETIRED_TOOLS: Readonly<Record<string, string>> = {
  article_citations: "article_bibliography",
};

/** A retired tool name's successor, or the name as it came. */
export function currentToolName(name: string): string {
  return Object.hasOwn(RETIRED_TOOLS, name) ? (RETIRED_TOOLS[name] ?? name) : name;
}

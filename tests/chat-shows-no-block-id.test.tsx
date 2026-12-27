// @vitest-environment jsdom
/**
 * **A question asked from a paragraph never shows the reader the block's id**,
 * in a conversation stored before plan 261227f as much as in a new one: the
 * stored words are read, not rewritten. The real `ChatPanel`, handed props
 * directly as tests/chat-thread-about.test.tsx does.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { askAboutBlock } from "../src/chat-question.js";
import { titleFrom } from "../src/chat-title.js";
import type { ChatThread } from "../src/types.js";
import { forgetChatDrafts } from "../src/web/chat-draft.js";

vi.mock("../src/web/lib/api.js", async () => {
  const real = await vi.importActual<typeof import("../src/web/lib/api.js")>("../src/web/lib/api.js");
  return { ...real, apiFetch: () => Promise.resolve(new Response("{}", { headers: { "content-type": "application/json" } })) };
});

const { ChatPanel } = await import("../src/web/ChatPanel.js");

const AT = "2026-12-20T07:32:00.000Z";
const ASKED = askAboutBlock({ blockId: "spya-epw4h3", quote: "The bat has a way of perceiving that is not ours", question: "Help me understand." });
/** The question is also the last thing said, so the row's second line draws it too. */
const THREAD: ChatThread = {
  id: "spya-jx9tut",
  kind: "chat",
  title: titleFrom(ASKED),
  createdAt: AT,
  updatedAt: AT,
  anchor: { blockId: "spya-epw4h3" },
  messages: [
    { id: "spya-q00001", role: "user", text: ASKED, createdAt: AT, status: "done" },
    { id: "spya-a00001", role: "assistant", text: "", createdAt: AT, status: "error", error: "It failed." },
  ],
};

let host: HTMLDivElement;
let root: Root;
const onEdit = vi.fn();
const nothing = () => {};

function paint(threadId: string | null) {
  act(() => {
    root.render(
      createElement(ChatPanel, {
        slug: "a-piece",
        kind: "chat" as const,
        loaded: true,
        loadFailed: false,
        listed: [THREAD],
        threads: [THREAD],
        guide: { thread: null, onOpen: nothing },
        threadId,
        from: null,
        onFrom: nothing,
        onOpenLearn: nothing,
        onThread: nothing,
        onSend: nothing,
        onNew: nothing,
        onSendNew: nothing,
        onDiscard: nothing,
        onRename: nothing,
        onDelete: nothing,
        canStartOver: false,
        onRetry: nothing,
        onEdit,
        onDeleteFrom: undefined,
        onStop: nothing,
        onJump: nothing,
        recovering: new Set<string>(),
        blocks: new Map<string, string>(),
        focusNonce: 0,
        error: null,
      }),
    );
  });
}

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  forgetChatDrafts();
  onEdit.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const press = (label: string) => {
  const button = host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  if (!button) throw new Error(`no ${label}`);
  act(() => button.click());
};

it("in Chat's list: the row, its last line and its card", () => {
  paint(null);
  const row = host.querySelector(".chat-thread");
  expect(row?.querySelector(".chat-thread-title")?.textContent).toMatch(/^About this passage \("The bat/);
  expect(row?.querySelector(".chat-thread-last")?.textContent).toMatch(/^About this passage \("The bat/);
  expect(host.innerHTML).not.toContain("epw4h3");
  press("Rename this conversation");
  expect(host.querySelector<HTMLInputElement>("input")?.value).toMatch(/^About this passage/);
});

it("in the open conversation: its heading, the question, and the question's editor", () => {
  paint(THREAD.id);
  expect(host.querySelector(".chat-head-title")?.textContent).toMatch(/^About this passage/);
  expect(host.querySelector(".chat-turn.you")?.textContent).toMatch(/^About this passage/);
  expect(host.innerHTML).not.toContain("epw4h3");
  press("Rewrite this question");
  const box = host.querySelector<HTMLTextAreaElement>(".chat-edit-box");
  expect(box?.value).toMatch(/^About this passage/);
  /* Shown in other words is not rewritten: asking it unchanged must not throw the answer away. */
  act(() => {
    box?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  expect(host.querySelector(".chat-edit-box")).toBeNull();
  expect(onEdit).not.toHaveBeenCalled();
});

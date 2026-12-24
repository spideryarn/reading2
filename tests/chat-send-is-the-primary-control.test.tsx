// @vitest-environment jsdom
/**
 * **Send is the primary control in the composer's row**, and it is sized from
 * the token rather than from a number of its own.
 *
 * Greg, 2026-09-12, report 3E: *"it sort of should be bigger and maybe have some
 * kind of outline to indicate that it's probably the most important button in
 * that little area."* docs/plans/260912c-send-button-icon-and-primary-style.md.
 *
 * jsdom does not lay anything out, so the two halves are asserted where each one
 * lives: the icon's size on the mounted component, and the geometry and fill in
 * the stylesheet the button is drawn by. The browser screenshots in the plan
 * are what show it looks right; this is what stops it drifting back.
 *
 * Nothing here is about the icon going MISSING on an iPad — that was not
 * reproduced off the device, and the plan says what was ruled out.
 */
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enclosing, readerCssNoComments } from "./helpers/stylesheets.js";

vi.mock("../src/web/useDictationField.js", () => ({
  useDictationField: () => ({
    dictation: { supported: false, armed: false, transcribing: false, toggle: () => {} },
    readOnly: false,
    busy: false,
    toggle: () => {},
  }),
}));
vi.mock("../src/web/DictationStrip.js", () => ({
  DictationButton: () => null,
  DictationStrip: () => null,
}));
/* The real addresses, with only the route faked: the command bar reads several
   of them as it loads, and a hand-written list went stale each time one was added. */
vi.mock("../src/web/router.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/web/router.js")>()),
  useRoute: () => ({ kind: "read", slug: "a-piece", view: "article" }),
  parseRoute: () => ({ kind: "read", slug: "a-piece", view: "article" }),
}));
vi.mock("../src/web/lib/api.js", () => ({
  apiFetch: async () => new Response("{}", { status: 200 }),
  fetchOk: async () => new Response(null, { status: 200 }),
  readJson: async () => ({}),
  failure: async (res: Response) => new Error(await res.text()),
}));

const { Composer } = await import("../src/web/ChatPanel.js");

const css = readerCssNoComments();

/** The declarations of the one rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const found = [...css.matchAll(new RegExp(`^[\\t ]*${escaped}\\s*\\{([^}]*)\\}`, "gm"))];
  expect(found.length, `expected one rule for ${selector}, found ${found.length}`).toBe(1);
  return found[0]?.[1] ?? "";
}

/** Every simple rule that can match `.chat-send`, in cascade order. */
function chatSendSelectors(): string[] {
  const found: string[] = [];
  for (const match of css.matchAll(/(?:^|[{}])\s*([^@{}][^{}]*\.chat-send[^{}]*)\s*\{/g)) {
    const selector = (match[1] ?? "").replace(/\s+/g, " ").trim();
    if (selector) found.push(selector);
  }
  return found;
}

describe("the send button", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("draws its icon at 18px, up from 14", () => {
    act(() => {
      root.render(
        createElement(Composer, {
          slug: "a-piece",
          keepAs: "chat:a-piece:t1",
          onSend: () => {},
          busy: false,
          focusNonce: 0,
          focused: { current: 0 },
          draft: "a question",
          onDraft: () => {},
        }),
      );
    });
    const icon = host.querySelector("button.chat-send svg.lucide-send-horizontal");
    expect(icon, "the send button carries its icon").not.toBeNull();
    expect(icon?.getAttribute("width")).toBe("18");
  });

  it("takes its square from --control-h, owns its padding, and cannot be squeezed", () => {
    const tokens = readFileSync("styles/tokens.css", "utf8");
    expect(tokens).toMatch(/--control-h:\s*2\.25rem/);

    const base = rule(".chat-send");
    expect(base).toMatch(/width:\s*var\(--control-h\)/);
    expect(base).toMatch(/height:\s*var\(--control-h\)/);
    expect(base).toMatch(/padding:\s*0/);
    expect(base).toMatch(/flex:\s*none/);
  });

  /* **Send only, and not Stop.** Stop is an enabled `type="button"` carrying the
     same class, so `.chat-send:not(:disabled)` would have filled it orange too —
     GPT Sol's plan review, P1. */
  it("fills with the primary colour only when Send can be pressed, and never fills Stop", () => {
    const base = rule(".chat-send");
    expect(base).toMatch(/border:\s*1px solid var\(--highlight\)/);
    expect(base).toMatch(/background:\s*transparent/);

    const pressable = rule('.chat-send[type="submit"]:not([aria-disabled="true"])');
    expect(pressable).toMatch(/background:\s*var\(--primary\)/);
    expect(pressable).toMatch(/border-color:\s*var\(--primary\)/);
    expect(pressable).toMatch(/color:\s*var\(--primary-foreground\)/);

    const stop = rule(".chat-send.stop");
    expect(stop).toMatch(/background:\s*transparent/);
    expect(stop).toMatch(/color:\s*var\(--highlight-ink\)/);
  });

  /* The disabled look is said with colour, not `opacity`. Sol's leading iOS
     suspect for the missing icon is a disabled button drawn at opacity < 1; this
     does not prove that was the cause, but the new state has no need of it. */
  it("says 'not yet' with colour rather than opacity", () => {
    const disabled = rule('.chat-send[aria-disabled="true"]');
    expect(disabled).not.toMatch(/opacity/);
    expect(disabled).toMatch(/background:\s*transparent/);
    expect(disabled).toMatch(/color:\s*var\(--ink-faint\)/);

    /* `.cmt-spinner` sets orange on the SVG itself, which otherwise beats the
       grey inherited from the disabled button. */
    expect(rule('.chat-send[aria-disabled="true"] .cmt-spinner')).toMatch(/color:\s*inherit/);
  });

  it("keeps every matching selector inside the reviewed state matrix", () => {
    expect(chatSendSelectors()).toEqual([
      ".chat-send",
      /* `aria-disabled`, not `:disabled`, so Send's card opens when it cannot
         send — tests/the-enter-key-really-sends.test.tsx § the send card. */
      '.chat-send[aria-disabled="true"]',
      '.chat-send[aria-disabled="true"] .cmt-spinner',
      '.chat-send[type="submit"]:not([aria-disabled="true"])',
      '.chat-send[type="submit"]:not([aria-disabled="true"]):hover',
      ".chat-send:focus-visible",
      /* Size only, not state: 40px under a finger (mode-band.css; plan 261021c). */
      ".chat-composer .chat-send, .chat-composer .prof-mic",
      ".learn .chat-send",
      ".chat-send.stop",
      /* Quiz borrows the box for Answer and for Next, neither of them a
         `submit` in a form, so its fill is keyed on a class of its own
         (quiz.css; plan 261003i). The same tokens as Send's, asserted below. */
      '.chat-send.quiz-go:not([aria-disabled="true"])',
      '.chat-send.quiz-go:not([aria-disabled="true"]):hover',
      /* Size only, under a finger: Answer keeps 40px after a mark takes
         `.quiz-go` away (quiz.css; plan 261021g), and the margin's Answer
         likewise (plan 261029i). */
      ".quiz-actions .chat-send, .marg-quiz-actions .chat-send",
    ]);
  });

  it("keeps the coarse-pointer composer rule size-only", () => {
    const found = [
      ...css.matchAll(
        /^[\t ]*\.chat-composer \.chat-send,\s*\.chat-composer \.prof-mic\s*\{([^}]*)\}/gm,
      ),
    ];
    expect(found, "expected one shared coarse-pointer size rule").toHaveLength(1);
    expect(enclosing(css, found[0]?.index ?? 0)).toEqual(["@media (any-pointer: coarse)"]);
    const body = found[0]?.[1] ?? "";
    const properties = [...body.matchAll(/(?:^|;)\s*([\w-]+)\s*:/g)].map((m) => m[1]);
    expect(properties).toEqual(["width", "height"]);
    expect(body).toMatch(/width:\s*max\(40px,\s*var\(--control-h\)\)/);
    expect(body).toMatch(/height:\s*max\(40px,\s*var\(--control-h\)\)/);
  });

  it("fills Quiz's Answer and Next with the tokens Send uses", () => {
    const go = rule('.chat-send.quiz-go:not([aria-disabled="true"])');
    expect(go).toMatch(/background:\s*var\(--primary\)/);
    expect(go).toMatch(/border-color:\s*var\(--primary\)/);
    expect(go).toMatch(/color:\s*var\(--primary-foreground\)/);
  });

  it("keeps Learn's send control on the far right after the stance picker is gone", () => {
    const learn = rule(".learn .chat-send");
    expect(learn).toMatch(/order:\s*4/);
    expect(learn).toMatch(/margin-left:\s*auto/);
  });
});

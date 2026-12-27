// @vitest-environment jsdom
/**
 * **Pressing "?" and watching the answer arrive must not throw React #185.**
 *
 * Greg, 2026-09-12, build d358f773: *"In a question mark comment response.
 * Minified React error #185"* — "Maximum update depth exceeded". He was on an
 * owner's reading view with Summary open in the band and a glossary term
 * selected, pressed the gutter's "?", and the floating chat dialog streamed an
 * answer.
 *
 * Harness copied from tests/public-network-trace.test.tsx: the real `App` at
 * the real address, a stubbed `fetch`, and the three browser APIs jsdom lacks.
 * The chat POST answers with an SSE stream this file controls, so each frame —
 * begin, deltas, done — lands in its own `act` and a loop at any one of them
 * is caught at the frame that caused it.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { enableHistorySync, NuqsAdapter } from "nuqs/adapters/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Article } from "../src/types.js";

const session: { user: { id: string; email: string } | null } = { user: null };

/** Chat's band, made to throw while it draws: ConversationBand calls this first. */
const crash = vi.hoisted(() => ({ on: false }));
vi.mock("../src/web/modes/conversation/ConversationModes.js", async (original) => {
  const real = await original<typeof import("../src/web/modes/conversation/ConversationModes.js")>();
  return {
    ...real,
    ConversationBand: (props: Parameters<typeof real.ConversationBand>[0]) => {
      if (crash.on) throw new Error("the band broke");
      return createElement(real.ConversationBand, props);
    },
  };
});

vi.mock("../src/web/useSession.js", () => ({
  useSession: () => ({ session: null, user: session.user, loading: false, known: true }),
}));

const authListeners: ((event: string, session: unknown) => void)[] = [];

vi.mock("../src/web/lib/supabase.js", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { access_token: "t" } } }),
      refreshSession: async () => ({ data: { session: { access_token: "t" } } }),
      onAuthStateChange: (fn: (event: string, session: unknown) => void) => {
        authListeners.push(fn);
        return { data: { subscription: { unsubscribe() {} } } };
      },
      signOut: async () => ({ error: null }),
    },
  },
  googleSignInAvailable: false,
}));

class NoResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
Object.assign(globalThis, { ResizeObserver: NoResizeObserver });
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  }),
});
Object.defineProperty(window, "scrollTo", { writable: true, value: () => {} });
if (!(globalThis as { CSS?: unknown }).CSS) {
  (globalThis as { CSS?: unknown }).CSS = { escape: (s: string) => s };
}

const SLUG = "a-piece";
const TERM = "spya-term01";

const OWNED: Article = {
  meta: {
    slug: SLUG,
    title: "A piece",
    byline: "Somebody",
    url: "https://example.com/a",
  },
  assets: undefined,
  navLabelStatus: "ready",
  blocks: [
    { id: "spya-aaaaaa", tag: "h1", kind: "heading", level: 1, text: "A piece", words: 2, html: "<h1>A piece</h1>", gistable: false },
    { id: "spya-bbbbbb", tag: "p", kind: "text", text: "The first paragraph of the piece.", words: 6, html: "<p>The first paragraph of the piece.</p>", gistable: true },
    { id: "spya-cccccc", tag: "p", kind: "text", text: "It cites an argument made elsewhere.", words: 6, html: "<p>It cites an argument made elsewhere.</p>", gistable: true },
  ],
  tree: {
    version: "test",
    generator: "test",
    slug: SLUG,
    rootId: "n0",
    nodes: {
      n0: { id: "n0", depth: 0, parent: null, children: ["n1"], range: ["spya-aaaaaa", "spya-cccccc"], title: "A piece", gist: "What the piece says." },
      n1: { id: "n1", depth: 1, parent: "n0", children: [], range: ["spya-bbbbbb", "spya-cccccc"], title: "The argument it makes", gist: "Where the piece gets to." },
    },
  },
  // biome-ignore lint/suspicious/noExplicitAny: fixture, same shape as public-network-trace's
} as any;

const GLOSSARY = {
  status: "ready",
  glossary: {
    entries: [
      {
        id: TERM,
        name: "Integrated information theory",
        kind: "concept",
        aliases: [],
        senseHere: "What the author means by it here.",
        blocks: ["spya-bbbbbb"],
      },
    ],
  },
};

/** The one open chat stream, pushed from the test. */
interface ChatStream {
  frame(event: string, data: unknown): void;
  close(): void;
  threadId: string;
}
/* Cast rather than annotated: the only assignment is inside a stream's
   `start` callback, which control-flow analysis cannot see, so an annotated
   `= null` narrows every later read to `null`. */
let stream = null as ChatStream | null;
const posts: { url: string; body: Record<string, unknown> }[] = [];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/**
 * When set, the chat POST answers with this many deltas **already buffered**:
 * begin, every delta and done are enqueued in `start()`, before the response
 * is handed back, which is what a proxy that batches frames delivers. Each
 * `reader.read()` then resolves as a microtask, so the whole answer is drained
 * in one microtask chain with no macrotask between frames.
 */
let burst: number | null = null;

/**
 * **What the server has**, so the list it is asked for says so. Since
 * 2026-10-05 the reading view asks for the summaries again when an answer
 * stops arriving (useChatAnchors.ts § `refresh`), and a stub that went on
 * answering "no conversations" after taking a POST was a server that had lost
 * the thread: the dialog closed under every case here.
 * docs/postmortems/261005q-a-refetch-cannot-tell-never-had-from-no-longer-has.md
 */
const stored: Record<string, unknown>[] = [];
/** When set, the chat POST is refused with this message and nothing is stored. */
let refuse: string | null = null;
/**
 * When set, the server stores a new conversation under this id whatever the
 * tab guessed, which is what the route does when a message uses the guess
 * (including one minted for this turn; src/chat.ts, `withTurn`).
 */
let storeAs: string | null = null;
const BURST_WORD = "word ";

function chatStream(threadId: string): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      if (burst !== null) {
        const frame = (event: string, data: unknown) =>
          c.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        frame("begin", {
          threadId,
          title: "About the paragraph",
          messageId: "spya-burstr",
          questionId: "spya-burstq",
          attempt: "att-burst",
        });
        for (let i = 0; i < burst; i++) frame("delta", { text: BURST_WORD });
        frame("done", {
          text: BURST_WORD.repeat(burst),
          citations: [],
          searches: 0,
          model: "anthropic/claude-sonnet-5",
        });
        c.close();
        return;
      }
      stream = {
        threadId,
        frame: (event, data) => c.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)),
        close: () => c.close(),
      };
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

function reply(url: string, method: string, init?: RequestInit): Response {
  if (url === `/api/article/${SLUG}`) return json(OWNED);
  if (url === "/api/reader") return json({ experimentalSince: null });
  if (method === "POST" && url.startsWith("/api/chat/")) {
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    posts.push({ url, body });
    const id = storeAs ?? (typeof body.threadId === "string" ? body.threadId : "spya-srvthr");
    if (refuse !== null) return json({ error: refuse }, 503);
    stored.push({
      id,
      title: "About the paragraph",
      createdAt: "2026-10-05T12:00:00.000Z",
      updatedAt: "2026-10-05T12:00:00.000Z",
      kind: "chat",
      turns: 1,
      ...(body.anchor ? { anchor: body.anchor } : {}),
    });
    return chatStream(id);
  }
  if (method === "POST") return new Response(null, { status: 204 });
  if (url.startsWith("/api/comments/")) return json({ comments: [] });
  /* The summaries are what the reading view asks for again. The full list is
     asked for once per mount of the dialog, before anything here is stored. */
  if (url.startsWith("/api/chat/") && url.includes("summary=1")) return json({ threads: stored });
  if (url.startsWith("/api/chat/")) return json({ threads: stored.map((t) => ({ ...t, messages: [] })) });
  if (url.startsWith("/api/glossary/")) return json(GLOSSARY);
  if (url === "/api/jobs") return json({ jobs: [] });
  return json({});
}

const { App } = await import("../src/web/App.js");
const { forgetChatDrafts } = await import("../src/web/chat-draft.js");
const { resetForTests: resetExperimental } = await import("../src/web/experimental-store.js");

let host: HTMLDivElement;
let root: Root;
let errors: string[] = [];
let thrown: unknown[] = [];

enableHistorySync();

beforeEach(() => {
  forgetChatDrafts();
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  session.user = { id: "owner-1", email: "greg@example.com" };
  stream = null;
  burst = null;
  refuse = null;
  storeAs = null;
  stored.length = 0;
  posts.length = 0;
  errors = [];
  thrown = [];
  resetExperimental();
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    Promise.resolve(reply(String(input), init?.method ?? "GET", init)),
  );
  const real = console.error;
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
    void real;
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host, {
    onUncaughtError: (e) => thrown.push(e),
    onCaughtError: (e) => thrown.push(e),
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function settle(turns = 6): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await act(async () => {
      await new Promise((go) => setTimeout(go, 0));
    });
  }
}

async function open(search: string): Promise<void> {
  history.replaceState(null, "", `/read/${SLUG}${search}`);
  await act(async () => {
    root.render(createElement(NuqsAdapter, null, createElement(App, null)));
  });
  await act(async () => {
    for (const fn of [...authListeners]) fn("SIGNED_IN", { user: session.user });
  });
  await settle();
}

/** Everything React said about an update loop, from either channel. */
const loops = () =>
  [...errors, ...thrown.map((e) => String((e as Error)?.message ?? e))].filter((m) =>
    /Maximum update depth|#185|getSnapshot should be cached/i.test(m),
  );

const WORDS = ["Because ", "the ", "example ", "[spya-bbbbbb] ", "is ", "doing ", "the ", "arguing [spya-cccccc]."];

async function press(block: string): Promise<void> {
  const row = host.querySelector(`tr[data-block="${block}"]`) ?? host;
  const help =
    [...row.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Ask the AI for help") ??
    null;
  expect(help, `there must be a '?' to press on ${block}`).toBeTruthy();
  await act(async () => help?.click());
  await settle();
}

type Stream = ChatStream;

async function begin(s: Stream, replyId: string): Promise<void> {
  await act(async () => {
    s.frame("begin", {
      threadId: s.threadId,
      title: "About the paragraph",
      messageId: replyId,
      questionId: `${replyId}q`,
      attempt: `att-${replyId}`,
    });
  });
  await settle(2);
}

async function deltas(s: Stream, words: readonly string[]): Promise<void> {
  for (const word of words) {
    await act(async () => s.frame("delta", { text: word }));
    await settle(1);
  }
}

async function finish(s: Stream): Promise<void> {
  await act(async () => {
    s.frame("done", { text: WORDS.join(""), citations: [], searches: 0, model: "anthropic/claude-sonnet-5" });
    s.close();
  });
  await settle();
}

async function pressAndStream(search: string): Promise<void> {
  await open(search);
  await press("spya-bbbbbb");
  expect(posts, "the press must have sent").toHaveLength(1);
  const s = stream;
  expect(s, "the chat POST must have opened a stream").toBeTruthy();
  if (!s) return;
  /* Two block citations, because `Cited` draws a chip for each and gives it a
     Tooltip only once the answer has landed (ChatPanel.tsx § `live`), so the
     `done` frame is the commit where a floating layer first mounts. */
  await begin(s, "spya-msgrep");
  await deltas(s, WORDS);
  await finish(s);
}

/**
 * **Plain, and said out loud.** These cases exercise the floating dialog.
 * Before plan 261227d a bare first open could instead put the owner on the
 * guide in Chat, where no floating dialog is drawn. An explicit mode keeps
 * these cases independent of arrival restoration and browser storage.
 */
const PLAIN = "?mode=plain";

const GREG =
  `?learn=quiz&gate=0.00&term=${TERM}&diagram=illustrated&rank=prioritised&bar=0.30&citeby=document&mode=summary&at=spya-bbbbbb`;

/* **The control.** Every case below asserts `loops()` is empty, and an empty
   list from a detector that cannot hear React is the silent-success shape.
   So the detector is pointed at a component that really loops, through the
   same root and the same console spy, and must come back non-empty. */
describe("the detector", () => {
  it("hears a real update loop", async () => {
    const { useLayoutEffect, useState } = await import("react");
    function Loops() {
      const [n, setN] = useState(0);
      useLayoutEffect(() => setN(n + 1));
      return createElement("span", null, n);
    }
    /* A layout-effect loop is thrown out of `act` rather than logged, so any
       case below that loops goes red by throwing before its `loops()` line —
       seen on 2026-09-15. Caught here so the control can assert on it. */
    let threw: unknown = null;
    try {
      await act(async () => {
        root.render(createElement(Loops));
      });
    } catch (e) {
      threw = e;
    }
    const heard = [...loops(), String((threw as Error | null)?.message ?? "")].filter((m) =>
      /Maximum update depth/.test(m),
    );
    expect(heard.length, "the detector must hear React's #185").toBeGreaterThan(0);
  });
});

describe("a '?' answer streaming into the floating dialog", () => {
  it("does not loop on a plain reading view", async () => {
    await pressAndStream(PLAIN);
    expect(host.textContent).toContain("doing the arguing");
    expect(loops()).toEqual([]);
  });

  it("does not loop with Greg's address: Summary open, a term selected, learn=quiz", async () => {
    await pressAndStream(GREG);
    expect(host.textContent).toContain("doing the arguing");
    expect(loops()).toEqual([]);
  });

  it("does not loop when a landed citation is hovered and focused", async () => {
    await pressAndStream(GREG);
    /* The chips share one delegated card since 2026-09-28 (BlockLinkCard.tsx),
       opened by a bubbling `pointerover` or a `focusin`, not by a per-chip
       `mouseenter`. */
    const chips = [...host.querySelectorAll<HTMLElement>(".chat-dialog .cite-chips [data-block-link]")];
    expect(chips.length, "the landed answer must draw its citation chips").toBeGreaterThan(0);
    for (const chip of chips) {
      await act(async () => {
        chip.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
        chip.focus();
      });
      await settle(3);
    }
    expect(loops()).toEqual([]);
  });

  /* **The server never had this one.** A refused first question stops
     arriving too, so the list is asked for again, and the answer has no row
     for a conversation the server did not make. The dialog is drawn from that
     row (Reader.tsx § `overlay`), so dropping it took the dialog away along
     with the only words saying why.
     docs/postmortems/261005q-a-refetch-cannot-tell-never-had-from-no-longer-has.md */
  it("keeps the dialog, and its reason, when the first question is refused", async () => {
    refuse = "The model is not answering just now.";
    await open(PLAIN);
    await press("spya-bbbbbb");
    expect(posts, "the press must have sent").toHaveLength(1);
    await settle();
    expect(host.querySelector(".chat-dialog"), "the dialog must still be open").toBeTruthy();
    expect(host.querySelector(".chat-dialog")?.textContent).toContain("The model is not answering just now.");
    expect(loops()).toEqual([]);
  });

  /* **The server stored it under another id.** The tab guesses a new
     conversation's id and the server overrules a guess that is taken. The
     summary the dialog put in the list is under the guess; if it stays there,
     `?thread=` moves to an id the list has no row for, and the list asked for
     again when the answer stops brings the real row to sit beside the guess.
     docs/postmortems/261005q-a-refetch-cannot-tell-never-had-from-no-longer-has.md */
  it("counts one conversation, and keeps its dialog, when the server stores it under another id", async () => {
    storeAs = "spya-srvown";
    await open(PLAIN);
    await press("spya-bbbbbb");
    expect(posts, "the press must have sent").toHaveLength(1);
    expect(posts[0]?.body.threadId, "the tab must have guessed a different id").not.toBe(storeAs);
    const s = stream;
    expect(s, "the chat POST must have opened a stream").toBeTruthy();
    if (!s) return;
    const dialog = host.querySelector(".chat-dialog");
    expect(dialog, "the dialog must be open before the server answers").toBeTruthy();
    const count = () => host.querySelector('tr[data-block="spya-bbbbbb"] .block-chat-n')?.textContent;
    expect(count(), "the control: the paragraph counts the guess").toBe("1");

    await begin(s, "spya-msgrep");
    /* nuqs holds an address write back for about 50ms after the one before it,
       so this waits on a clock and not on a number of turns. */
    const thread = () => new URLSearchParams(location.search).get("thread");
    for (const until = Date.now() + 5_000; thread() !== storeAs && Date.now() < until; ) await settle(1);
    expect(thread(), "the address follows the server").toBe(storeAs);
    expect.soft(host.querySelector(".chat-dialog"), "the same dialog, not closed or remounted").toBe(dialog);
    expect.soft(count()).toBe("1");

    await deltas(s, WORDS);
    await finish(s);
    expect.soft(host.querySelector(".chat-dialog"), "the same dialog after the answer").toBe(dialog);
    expect.soft(host.textContent).toContain("doing the arguing");
    expect(count(), "one conversation is one in the paragraph's count").toBe("1");
    expect(loops()).toEqual([]);
  });

  /* The address is navigation and stops following once the dialog has gone
     (chat/controller.ts § `detach`); the summary is data and must not. GPT
     Sol's plan review, finding 1. */
  it("counts one conversation when the dialog was closed before the server named it", async () => {
    storeAs = "spya-srvown";
    await open(PLAIN);
    await press("spya-bbbbbb");
    const s = stream;
    expect(s, "the chat POST must have opened a stream").toBeTruthy();
    if (!s) return;
    const close = host.querySelector<HTMLButtonElement>('.chat-dialog button[aria-label="Close"]');
    expect(close, "the dialog must have a Close").toBeTruthy();
    await act(async () => close?.click());
    await settle(2);
    expect(host.querySelector(".chat-dialog"), "the control: the dialog is closed").toBeNull();

    await begin(s, "spya-msgrep");
    await deltas(s, WORDS);
    await finish(s);
    expect(host.querySelector(".chat-dialog"), "a closed dialog stays closed").toBeNull();
    expect(
      host.querySelector('tr[data-block="spya-bbbbbb"] .block-chat-n')?.textContent,
      "one conversation is one in the paragraph's count",
    ).toBe("1");
  });

  /* Words typed while the first answer is on its way are kept under the
     conversation's id (chat-draft.ts), so they have to move with it. GPT Sol's
     plan review, finding 3. */
  it("keeps what the reader typed while waiting, when the server stores it under another id", async () => {
    storeAs = "spya-srvown";
    await open(PLAIN);
    await press("spya-bbbbbb");
    const s = stream;
    expect(s, "the chat POST must have opened a stream").toBeTruthy();
    if (!s) return;
    const box = () => host.querySelector<HTMLTextAreaElement>(".chat-dialog textarea");
    const el = box();
    expect(el, "the dialog must have a composer while it waits").toBeTruthy();
    if (!el) return;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(el, "and a follow-up");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(box()?.value, "the control: the composer took the words").toBe("and a follow-up");

    await begin(s, "spya-msgrep");
    expect(box()?.value).toBe("and a follow-up");
  });

  it("does not loop when '?' is pressed again on the same paragraph after it answered", async () => {
    await pressAndStream(GREG);
    /* The reopen path: `helpThreadFor` finds the conversation this block
       already has, and the target flips from a draft to `{ kind: "thread" }`. */
    const help = [...host.querySelectorAll("button")].find(
      (b) => b.getAttribute("aria-label") === "Ask the AI for help",
    );
    if (help) {
      await act(async () => help.click());
      await settle();
    }
    expect(loops()).toEqual([]);
  });

  it("does not loop when a second '?' is pressed on another paragraph mid-answer", async () => {
    await open(GREG);
    await press("spya-bbbbbb");
    const first = stream;
    expect(first).toBeTruthy();
    if (!first) return;
    await begin(first, "spya-msgre1");
    await deltas(first, WORDS.slice(0, 3));
    await press("spya-cccccc");
    const second = stream;
    expect(second, "the second press must have sent").not.toBe(first);
    if (!second || second === first) return;
    await begin(second, "spya-msgre2");
    await deltas(first, WORDS.slice(3));
    await deltas(second, WORDS);
    await finish(first);
    await finish(second);
    expect(loops()).toEqual([]);
  });

  /* **The mechanism, and the case that goes red for it.** The chat store
     notifies `useSyncExternalStore`, which renders synchronously once per
     dispatch, and `drainTurn` dispatches once per frame. With the frames
     already buffered every read resolves as a microtask, so N frames are N
     synchronous commits in one chain — and `Conversation`'s scroll effect
     (ChatPanel.tsx § `setAway(false)` on every `chars` change) leaves an
     update pending after each, so React's nested-update count climbs until
     the ~51st dispatch throws #185 out of `sink.delta`. The turn's catch turns
     that into a failed answer whose text is React's error.

     Not in `act`, and that is the point: `act` drains each frame's work
     before the next, which is exactly why the five cases above stay green. */
  it("does not loop when the whole answer arrives already buffered", async () => {
    const N = 150;
    burst = N;
    await open(GREG);
    const row = host.querySelector('tr[data-block="spya-bbbbbb"]') ?? host;
    const help = [...row.querySelectorAll("button")].find(
      (b) => b.getAttribute("aria-label") === "Ask the AI for help",
    );
    expect(help, "there must be a '?' to press").toBeTruthy();
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
    try {
      help?.click();
      for (let i = 0; i < 40; i++) await new Promise((go) => setTimeout(go, 5));
    } finally {
      (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    }
    expect(posts, "the press must have sent").toHaveLength(1);
    const page = document.body.textContent ?? "";
    expect(page, "React's error text must not be on the page").not.toMatch(/Maximum update depth|#185/);
    expect(host.querySelector(".chat-turn.model.failed"), "no answer may be in an error state").toBeNull();
    const answer = host.querySelector(".chat-dialog .chat-turn.model")?.textContent ?? "";
    expect(answer.replace(/\s+/g, " ").trim()).toContain(BURST_WORD.repeat(N).trim());
    expect(loops()).toEqual([]);
  });
});

/**
 * **"?" and the chat button with Chat or Learn open** (q-v24m4h; plan 261227d).
 *
 * The floating dialog is off in those two modes, and both buttons used to set
 * the draft only that dialog reads. So a press did nothing on screen, and the
 * "?" was then sent, and paid for, when the reader later left for another mode.
 */
describe("pressed while a conversation mode is open", () => {
  const params = () => new URLSearchParams(location.search);
  const band = () => host.querySelector(".mode-band");
  const waitFor = async (ok: () => boolean) => {
    for (const until = Date.now() + 5_000; !ok() && Date.now() < until; ) await settle(1);
    expect(ok()).toBe(true);
  };
  const chatButton = (block: string) => {
    const button = host.querySelector<HTMLButtonElement>(`tr[data-block="${block}"] .block-chat`);
    expect(button, `there must be a chat button on ${block}`).toBeTruthy();
    return button;
  };
  const pressChat = async (block: string) => {
    await act(async () => chatButton(block)?.click());
    await settle();
  };
  const goPlain = async () => {
    const plain = [...document.querySelectorAll<HTMLElement>("nav button, .dock button")].find((b) =>
      /^Plain\b/.test(b.getAttribute("aria-label") ?? b.textContent ?? ""),
    );
    expect(plain, "there must be a Plain button").toBeTruthy();
    await act(async () => plain?.click());
    await waitFor(() => params().get("mode") !== "chat" && params().get("mode") !== "learn");
    await settle();
  };
  const storedChat = (id: string, anchor?: unknown) => ({
    id,
    title: "Before",
    createdAt: "2026-10-04T12:00:00.000Z",
    updatedAt: "2026-10-04T12:00:00.000Z",
    kind: "chat",
    turns: 1,
    ...(anchor ? { anchor } : {}),
  });

  it.each(["chat", "learn"])("in %s, '?' asks in Chat, once, and leaves nothing to send later", async (mode) => {
    stored.push(storedChat("spya-before"));
    await open(mode === "chat" ? "?mode=chat&thread=spya-before" : "?mode=learn");
    await press("spya-bbbbbb");
    await waitFor(() => posts.length > 0);
    expect(posts).toHaveLength(1);
    expect(posts[0]?.body).toMatchObject({ help: true, anchor: { blockId: "spya-bbbbbb" } });
    expect(String(posts[0]?.body.question)).toContain("Help me understand.");
    expect(String(posts[0]?.body.question)).toContain("The first paragraph of the piece.");
    await waitFor(() => params().get("thread") === posts[0]?.body.threadId);
    expect(params().get("mode")).toBe("chat");
    expect(host.querySelector(".chat-dialog"), "not a floating copy").toBeNull();
    expect(band()?.textContent).toContain("Help me understand.");

    await goPlain();
    expect(posts, "leaving Chat sends nothing more").toHaveLength(1);
  });

  /* The way the old press was paid for later: the bar's Plain dropped the
     hidden draft, and the browser's own Back did not. */
  it("'?' then the browser's Back out of Chat sends the one question and no more", async () => {
    await open("?mode=chat");
    await press("spya-bbbbbb");
    await settle(10);
    const asked = posts.length;
    await act(async () => {
      history.replaceState(null, "", `/read/${SLUG}?mode=summary`);
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await settle(30);
    expect(asked, "asked at the press").toBe(1);
    expect(posts, "and not again on the way out").toHaveLength(1);
  });

  it("a second '?' on the paragraph, before the answer is in, reopens the first", async () => {
    await open("?mode=chat");
    await press("spya-bbbbbb");
    await waitFor(() => posts.length > 0);
    await press("spya-bbbbbb");
    await settle();
    expect(posts).toHaveLength(1);
    expect(params().get("thread")).toBe(posts[0]?.body.threadId);
  });

  it("the chat button prefers a pending whole-paragraph question over a stored selection chat", async () => {
    stored.push(storedChat("spya-select", { blockId: "spya-bbbbbb", quote: "first paragraph", start: 4 }));
    await open("?mode=chat");
    await press("spya-bbbbbb");
    await waitFor(() => posts.length === 1 && params().get("thread") === posts[0]?.body.threadId);
    const whole = posts[0]?.body.threadId;
    expect(whole).not.toBe("spya-select");

    await pressChat("spya-bbbbbb");
    await settle(30);
    expect(params().get("thread"), "the paragraph's own chat beats a selection, even before its summary arrives").toBe(whole);
    expect(posts).toHaveLength(1);
  });

  it("a second '?' after the server renamed the conversation reopens it under its own id", async () => {
    storeAs = "spya-srvown";
    await open("?mode=chat");
    await press("spya-bbbbbb");
    await waitFor(() => stream !== null);
    if (stream) await begin(stream, "spya-msgrep");
    await waitFor(() => params().get("thread") === storeAs);
    await press("spya-bbbbbb");
    expect(posts).toHaveLength(1);
    expect(params().get("thread")).toBe(storeAs);
  });

  /* The fallback stands in for the band, and the mode is still Chat, so the
     handoff has nobody to take it. Postmortem 261227b. */
  it("a '?' pressed while Chat's panel has crashed is not sent by trying the panel again", async () => {
    crash.on = true;
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    await open("?mode=chat");
    expect(band()?.textContent, "the control: it did crash").toContain("[mode-render]");
    await press("spya-bbbbbb");
    crash.on = false;
    const again = [...host.querySelectorAll("button")].find((b) => b.textContent === "Try Chat again");
    await act(async () => again?.click());
    await settle();
    said.mockRestore();
    expect(band()?.textContent, "the control: it is back").not.toContain("[mode-render]");
    expect(posts).toHaveLength(0);

    await press("spya-bbbbbb");
    await waitFor(() => posts.length === 1);
  });

  it("a refused '?' can be asked again", async () => {
    refuse = "The model is not answering just now.";
    await open("?mode=chat");
    await press("spya-bbbbbb");
    await waitFor(() => posts.length > 0);
    await settle();
    expect(band()?.textContent).toContain("The model is not answering just now.");
    refuse = null;
    await press("spya-bbbbbb");
    await waitFor(() => posts.length > 1);
    expect(posts).toHaveLength(2);
    expect(posts[1]?.body).toMatchObject({ help: true, anchor: { blockId: "spya-bbbbbb" } });
  });

  it.each(["chat", "learn"])("in %s, a paragraph already asked about is reopened in Chat, and nothing is sent", async (mode) => {
    stored.push(storedChat("spya-asked1", { blockId: "spya-bbbbbb" }));
    await open(`?mode=${mode}`);
    await press("spya-bbbbbb");
    await waitFor(() => params().get("thread") === "spya-asked1" && params().get("mode") === "chat");
    expect(posts).toHaveLength(0);
  });

  it.each(["chat", "learn"])("in %s, the chat button starts a conversation about the paragraph in Chat", async (mode) => {
    await open(`?mode=${mode}`);
    await pressChat("spya-bbbbbb");
    const box = () => band()?.querySelector<HTMLTextAreaElement>("textarea");
    await waitFor(() => (box()?.value ?? "").includes("The first paragraph of the piece."));
    expect(params().get("mode")).toBe("chat");
    expect(posts, "the chat button spends nothing").toHaveLength(0);
    const first = params().get("thread");

    await pressChat("spya-bbbbbb");
    expect(params().get("thread"), "a second press is the same unsent conversation").toBe(first);

    const el = box();
    if (!el) return;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(el, `${el.value}Why?`);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const send = [...(band()?.querySelectorAll("button") ?? [])].find((b) => /^Send/.test(b.getAttribute("aria-label") ?? b.textContent ?? ""));
    expect(send, "Chat must have a Send").toBeTruthy();
    await act(async () => send?.click());
    await waitFor(() => posts.length > 0);
    expect(posts[0]?.body).toMatchObject({ anchor: { blockId: "spya-bbbbbb" }, threadId: first });
    expect(posts[0]?.body.help).toBeUndefined();
    expect(String(posts[0]?.body.question)).toContain("Why?");

    /* Typed and sent, so it is asked: "?" goes back to it, and buys nothing
       (GPT Sol's plan review, F1). */
    await press("spya-bbbbbb");
    expect(posts).toHaveLength(1);
    expect(params().get("thread")).toBe(first);
  });

  it("a chat begun about one paragraph is found again after another, and after leaving Chat", async () => {
    await open("?mode=chat");
    const box = () => band()?.querySelector<HTMLTextAreaElement>("textarea")?.value ?? "";
    await pressChat("spya-bbbbbb");
    await waitFor(() => box().includes("The first paragraph of the piece."));
    const first = params().get("thread");
    await pressChat("spya-cccccc");
    await waitFor(() => params().get("thread") !== first);
    await goPlain();
    /* Learn draws no floating chat either, and its band is another one. */
    await act(async () => {
      history.replaceState(null, "", `/read/${SLUG}?mode=learn`);
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await settle(10);
    await pressChat("spya-bbbbbb");
    await waitFor(() => params().get("mode") === "chat" && box().includes("The first paragraph of the piece."));
    expect(params().get("thread")).toBe(first);
    expect(posts).toHaveLength(0);
  });
});

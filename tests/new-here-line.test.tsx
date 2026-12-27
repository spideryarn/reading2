// @vitest-environment jsdom
/**
 * **"New here? See what you can do with this article"** — Greg, 2026-12-27
 * (spya-z0yatm, q-twxy86); plan 261227d. src/web/NewHereLine.tsx.
 *
 * The reading view is the real one, from `App` down. What is decided here:
 * who sees the line (`firstArticle` on the owner's read), that the article
 * opens alone beside it, and what puts it away for good.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { enableHistorySync, NuqsAdapter } from "nuqs/adapters/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Article } from "../src/types.js";

const ME = "1a1a1a1a-1111-4111-8111-000000000001";
const OTHER = "2b2b2b2b-2222-4222-8222-000000000001";
const session: { user: { id: string; email: string } | null } = { user: null };
let nonce: string | null = null;

vi.mock("../src/web/useSession.js", () => ({
  useSession: () => ({ session: null, user: session.user, loading: false, known: true }),
}));
vi.mock("../src/web/lib/view-as.js", async () => ({
  ...(await vi.importActual<typeof import("../src/web/lib/view-as.js")>("../src/web/lib/view-as.js")),
  viewAsNonce: () => nonce,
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
/** A finger, for the small-screen banner's sake. */
let coarse = false;
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: coarse && query.includes("coarse"),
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
const ARTICLE = {
  meta: { slug: SLUG, title: "A piece", byline: "Somebody", url: "https://example.com/a" },
  navLabelStatus: "ready",
  blocks: [
    { id: "spya-aaaaaa", tag: "h1", kind: "heading", level: 1, text: "A piece", words: 2, html: "<h1>A piece</h1>", gistable: false },
    { id: "spya-bbbbbb", tag: "p", kind: "text", text: "The first paragraph.", words: 3, html: "<p>The first paragraph.</p>", gistable: true },
  ],
  tree: {
    root: "n0",
    nodes: { n0: { id: "n0", depth: 0, parent: null, children: [], range: ["spya-aaaaaa", "spya-bbbbbb"], title: "A piece", gist: "What it says." } },
  },
} as unknown as Article;

/** What the owner's read says beside the article. `undefined` is a server older than the field. */
let firstArticle: boolean | undefined;
/** The owned read is a 404, and the public one answers. */
let somebodyElses = false;
let offline = false;
const writes: string[] = [];

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

function reply(url: string, method: string): Response {
  if (method !== "GET") {
    writes.push(`${method} ${url}`);
    return new Response(null, { status: 204 });
  }
  if (url.startsWith("/api/public/article/")) return json({ ...ARTICLE, comments: [], searches: [], sharedBy: "public" });
  if (url.startsWith("/api/article/")) {
    if (somebodyElses) return json({ error: "no" }, 404);
    return json(
      { ...ARTICLE, readingPlace: null, ...(firstArticle === undefined ? {} : { firstArticle }) },
      200,
      offline ? { "x-spideryarn-offline": "copy" } : {},
    );
  }
  if (url.startsWith("/api/comments/")) return json({ comments: [] });
  if (url.startsWith("/api/chat/")) return json({ threads: [] });
  if (url === "/api/jobs") return json({ jobs: [] });
  return json({});
}

const { App } = await import("../src/web/App.js");
const { useNewHere } = await import("../src/web/NewHereLine.js");
const { forgetNewHere } = await import("../src/web/new-here.js");

let host: HTMLDivElement;
let root: Root;
let held: Map<string, string>;
let blocked = false;
enableHistorySync();

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  session.user = { id: ME, email: "reader@example.com" };
  nonce = null;
  coarse = false;
  blocked = false;
  firstArticle = true;
  somebodyElses = false;
  offline = false;
  writes.length = 0;
  forgetNewHere();
  held = new Map();
  const guard = () => {
    if (blocked) throw new Error("blocked");
  };
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => (guard(), held.get(key) ?? null),
      setItem: (key: string, value: string) => (guard(), void held.set(key, value)),
      removeItem: (key: string) => (guard(), void held.delete(key)),
    },
  });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => reply(String(input), init?.method ?? "GET"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function settle(turns = 8): Promise<void> {
  for (let i = 0; i < turns; i++) await act(async () => void (await new Promise((go) => setTimeout(go, 0))));
}

async function open(search = ""): Promise<void> {
  history.replaceState(null, "", `/read/${SLUG}${search}`);
  await act(async () => root.render(createElement(NuqsAdapter, null, createElement(App, null))));
  await act(async () => {
    for (const fn of [...authListeners]) fn(session.user ? "SIGNED_IN" : "SIGNED_OUT", session.user ? { user: session.user } : null);
  });
  await settle();
  expect(host.textContent, "the article is on screen").toContain("The first paragraph.");
}

/** A reload: everything in the page's memory that a reload clears, but this module's own. */
async function reload(): Promise<void> {
  await act(async () => root.unmount());
  root = createRoot(host);
  await open();
}

const line = () => host.querySelector(".new-here");
const button = (name: RegExp) =>
  [...(line()?.querySelectorAll("button") ?? [])].find((b) => name.test(b.getAttribute("aria-label") ?? b.textContent ?? ""));

describe("the New here? line", () => {
  it("is there on a reader's first article, which opens alone", async () => {
    await open();
    expect(line()?.textContent).toContain("New here? See what you can do with this article");
    expect(location.search, "the guide does not open by itself").toBe("");
    expect(host.querySelector(".mode-band")).toBeNull();
  });

  it("opens the guide when pressed, sends nothing, and does not come back", async () => {
    await open();
    await act(async () => button(/New here/)?.click());
    await settle();
    expect(new URLSearchParams(location.search).get("mode")).toBe("chat");
    expect(host.querySelector(".mode-band")).not.toBeNull();
    expect(writes.filter((w) => w.includes("/api/chat")), "no model call").toEqual([]);
    expect(line()).toBeNull();
    forgetNewHere();
    await reload();
    expect(line()).toBeNull();
  });

  it("goes for good with the cross, and is still there after a reload without it", async () => {
    await open();
    await reload();
    expect(line(), "not put away yet").not.toBeNull();
    await act(async () => button(/Dismiss/)?.click());
    expect(line()).toBeNull();
    expect(location.search).toBe("");
    forgetNewHere();
    await reload();
    expect(line()).toBeNull();
  });

  it("is each reader's own to dismiss", async () => {
    await open();
    await act(async () => button(/Dismiss/)?.click());
    await act(async () => root.unmount());
    root = createRoot(host);
    session.user = { id: OTHER, email: "other@example.com" };
    await open();
    expect(line()).not.toBeNull();
  });

  it("stays away for the visit when the browser's storage is blocked", async () => {
    blocked = true;
    await open();
    await act(async () => button(/Dismiss/)?.click());
    await reload();
    expect(line()).toBeNull();
  });

  it.each([
    ["a reader who has opened another article", false],
    ["a server that does not say", undefined],
  ])("is not shown to %s", async (_who, says) => {
    firstArticle = says;
    await open();
    expect(line()).toBeNull();
    expect(location.search).toBe("");
  });

  it("an old copy of the first article cannot bring it back once another has been opened", async () => {
    firstArticle = false;
    await open();
    firstArticle = true;
    forgetNewHere();
    await reload();
    expect(line()).toBeNull();
  });

  it("is not shown from an offline copy, whose answer may be old", async () => {
    offline = true;
    await open();
    expect(line()).toBeNull();
  });

  it.each([
    ["signed out", null],
    ["signed in", ME],
  ])("is not shown to a visitor who is %s", async (_who, id) => {
    session.user = id ? { id, email: "reader@example.com" } : null;
    somebodyElses = true;
    await open();
    expect(line()).toBeNull();
    expect(location.search).toBe("");
  });

  /* The hook alone: `App` will not draw an article in such a tab until the
     server has said whose account it is. */
  it("is not shown, nor put away, in a tab viewing as another reader", async () => {
    nonce = "n";
    let shown: unknown;
    const Asks = ({ first }: { first: boolean }) => {
      shown = useNewHere(first);
      return null;
    };
    await act(async () => root.render(createElement(Asks, { first: true })));
    expect(shown).toBeNull();
    await act(async () => root.render(createElement(Asks, { first: false })));
    expect([...held.keys()]).toEqual([]);
    nonce = null;
    await act(async () => root.unmount());
    root = createRoot(host);
    await act(async () => root.render(createElement(Asks, { first: true })));
    expect(shown, "the control").not.toBeNull();
  });

  it("takes the small-screen banner's place, so a phone has one notice and not two", async () => {
    coarse = true;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 390 });
    try {
      await open();
      expect(line()).not.toBeNull();
      expect(host.querySelector(".small-screen-hint:not(.new-here)")).toBeNull();
      firstArticle = false;
      await reload();
      expect(host.querySelector(".small-screen-hint:not(.new-here)"), "the control: it would have shown").not.toBeNull();
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 1024 });
      Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 0 });
    }
  });
});

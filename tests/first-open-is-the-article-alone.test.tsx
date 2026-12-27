// @vitest-environment jsdom
/**
 * **A first open is the article, alone**, through the hook that used to put
 * the guide on its address (until 2026-12-27; plan 261227d) — and what
 * `useLastView` still does around it: which visit writes a key, whose it is,
 * and what is put back. tests/last-view.test.ts has the pure functions;
 * tests/new-here-line.test.tsx what a new reader sees instead.
 */
import { act, StrictMode, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const { lastViewKey, legacyLastViewKey, settleSavedPlace, useLastView } = await import("../src/web/last-view.js");
const { navigate, parseRoute } = await import("../src/web/router.js");

/** Two readers who share one browser profile. */
const A = "1a1a1a1a-1111-4111-8111-000000000001";
const B = "2b2b2b2b-2222-4222-8222-000000000001";
const KEY = lastViewKey("x", A);

function Page({ slug, readerId = A }: { slug: string; readerId?: string | null }) {
  const route = parseRoute(location.pathname);
  useLastView(slug, route.kind === "read" ? route.view : "article", readerId);
  /* The owner's article read answering "never opened anywhere", as ArticlePage's
     does before it draws (last-view.ts § The server's place, plan 261029f). */
  useLayoutEffect(() => settleSavedPlace(slug, readerId, null), [slug, readerId]);
  return null;
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  /* This suite's jsdom has no `localStorage` (which is also why the tests that
     boot the whole app never meet the default: an unreadable storage means
     none). A map is enough of one. */
  const held = new Map<string, string>();
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => held.get(key) ?? null,
      setItem: (key: string, value: string) => void held.set(key, value),
      removeItem: (key: string) => void held.delete(key),
    },
  });
  history.replaceState(null, "", "/read/x");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const open = () => act(() => root.render(<Page slug="x" />));

describe("opening an article this browser has no key for", () => {
  it("leaves the address bare, and writes that it has been opened", () => {
    act(() => root.render(<StrictMode><Page slug="x" /></StrictMode>));
    expect(location.pathname + location.search).toBe("/read/x");
    expect(window.localStorage.getItem(KEY)).toBe("");
  });

  it("leaves a link that opens the guide exactly as sent", () => {
    history.replaceState(null, "", "/read/x?mode=chat&guide=1");
    open();
    expect(location.search).toBe("?mode=chat&guide=1");
  });

  it("does not write it for a bare look at metadata", () => {
    history.replaceState(null, "", "/read/x/metadata");
    open();
    expect(window.localStorage.getItem(KEY)).toBeNull();
    navigate("/read/x");
    open();
    expect(location.search).toBe("");
    expect(window.localStorage.getItem(KEY)).toBe("");
  });

  it("records a signed-out visit for nobody", () => {
    act(() => root.render(<Page slug="x" readerId={null} />));
    expect(location.search).toBe("");
    expect(window.localStorage.getItem(lastViewKey("x", null))).toBe("");
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });
});

describe("opening one it has seen", () => {
  it("puts a remembered view back, on metadata too, and not again on a view change", () => {
    window.localStorage.setItem(KEY, "?mode=quotes");
    history.replaceState(null, "", "/read/x/metadata");
    open();
    expect(location.search).toBe("?mode=quotes");
    navigate("/read/x");
    open();
    expect(location.search).toBe("");
  });

  it("a key from before 2026-10-06 is the first signed-in reader's: restored, and then gone", () => {
    window.localStorage.setItem(legacyLastViewKey("x"), "?mode=quotes");
    open();
    expect(location.search).toBe("?mode=quotes");
    expect(window.localStorage.getItem(legacyLastViewKey("x"))).toBeNull();
    expect(window.localStorage.getItem(KEY)).toBe("?mode=quotes");
    act(() => root.unmount());
    root = createRoot(host);
    history.replaceState(null, "", "/read/x");
    act(() => root.render(<Page slug="x" readerId={B} />));
    expect(location.search, "the next reader gets the article, not the first one's view").toBe("");
  });
});

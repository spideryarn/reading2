// @vitest-environment jsdom
/**
 * **Text size, bigger and smaller, as command bar rows, pressed** —
 * docs/plans/261224c-text-size-commands-in-the-command-bar.md, drawn out of the
 * real `Dock` as tests/appearance-commands.test.tsx draws the Appearance rows.
 *
 * Greg, 2026-12-20 (spya-s05wxp): *"A way to increase/decrease the font size in
 * the reader app, accessible from command bar"*.
 *
 * What is easy to miss: the bar memoises its rows, so a second Enter in the
 * same opening must step from the new size and not repeat the first step.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APPEARANCE_NOT_SAVED } from "../src/web/appearance-commands.js";
import { setComfort, TEXT_SIZE } from "../src/web/reading-comfort.js";
import type { DockExperimental } from "../src/web/Dock.js";
import { EXPERIMENTAL_OFF, EXPERIMENTAL_SIGNED_OUT } from "./helpers/experimental-fixtures.js";

vi.mock("../src/web/lib/supabase.js", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { access_token: "t" } } }),
      refreshSession: async () => ({ data: { session: { access_token: "t" } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  },
  googleSignInAvailable: false,
}));
vi.mock("../src/web/useDictationField.js", () => ({
  useDictationField: (opts: { onDone?(): unknown }) => ({
    dictation: { supported: true, armed: false, transcribing: false, toggle: () => {} },
    readOnly: false,
    busy: false,
    toggle: () => {},
    submit: () => opts.onDone?.(),
  }),
}));
vi.mock("../src/web/DictationStrip.js", () => ({
  DictationButton: () => createElement("button", { type: "button", className: "dictation-button" }),
  DictationStrip: () => null,
}));

const { Dock } = await import("../src/web/Dock.js");
const { jobEngine } = await import("../src/web/jobEngine.js");

const SLUG = "a-piece";
const BIGGER = "Bigger text";
const SMALLER = "Smaller text";
const BOTH = [BIGGER, SMALLER];

let host: HTMLDivElement;
let root: Root;
/* This jsdom has no `localStorage` (tests/appearance.test.ts defines its own
   too), so the device is a map, and `refuses` is a private window. */
let stored: Map<string, string>;
let refuses: boolean;

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  history.replaceState(null, "", `/read/${SLUG}?at=spya-k3m9qt`);
  const proto = window.HTMLDialogElement?.prototype;
  if (proto) {
    proto.showModal = function showModal(this: HTMLDialogElement) {
      this.open = true;
    };
    proto.close = function close(this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event("close"));
    };
  }
  stored = new Map();
  refuses = false;
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (refuses) throw new DOMException("blocked", "SecurityError");
        stored.set(key, value);
      },
    },
  });
  /* The module keeps the choice for the life of the page; start each test from
     the default a reader who never chose has. */
  setComfort(TEXT_SIZE, "default");
  stored.clear();
  jobEngine.reset();
  vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/jobs") return Promise.resolve(new Response(JSON.stringify({ jobs: [] })));
    return Promise.resolve(new Response("{}"));
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  jobEngine.reset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setComfort(TEXT_SIZE, "default");
  Reflect.deleteProperty(window, "localStorage");
});

function reading(setting: DockExperimental = EXPERIMENTAL_OFF): void {
  act(() => {
    root.render(
      // biome-ignore lint/suspicious/noExplicitAny: as tests/command-bar.test.tsx § reading
      createElement(Dock as any, { slug: SLUG, view: "article", mode: "plain", onMode: () => {}, experimental: setting }),
    );
  });
}

function metadataPage(): void {
  history.replaceState(null, "", `/read/${SLUG}/metadata?at=spya-k3m9qt`);
  act(() => {
    root.render(
      // biome-ignore lint/suspicious/noExplicitAny: the metadata page's Dock has no onMode, on purpose
      createElement(Dock as any, { slug: SLUG, view: "metadata", experimental: EXPERIMENTAL_OFF }),
    );
  });
}

const dialog = (): HTMLDialogElement => host.querySelector("dialog.cmdbar") as HTMLDialogElement;
const input = (): HTMLInputElement => dialog().querySelector("input.cmdbar-input") as HTMLInputElement;
const rows = (): HTMLElement[] => [...dialog().querySelectorAll<HTMLElement>('[role="option"]')];
const listed = (): string[] => rows().map((r) => r.querySelector(".cmdbar-name")?.textContent ?? "");
const rowNamed = (name: string) => rows().find((r) => r.querySelector(".cmdbar-name")?.textContent === name);
const marker = (name: string): string | null => rowNamed(name)?.querySelector(".cmdbar-marker")?.textContent ?? null;
const status = (): string => dialog().querySelector('[role="status"]')?.textContent ?? "";

function openBar(): void {
  act(() => host.querySelector<HTMLButtonElement>(".dock-commands")?.click());
}

function type(text: string): void {
  const el = input();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function press(key: string): void {
  act(() => {
    input().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise((go) => setTimeout(go, 0));
    });
  }
}

const onPage = (): string | null => document.documentElement.getAttribute(TEXT_SIZE.attribute);
const selected = (): string | undefined =>
  dialog().querySelector('[role="option"][aria-selected="true"] .cmdbar-name')?.textContent ?? undefined;

describe("finding the rows", () => {
  it("leaves them out of the list the bar opens on", () => {
    reading();
    openBar();
    for (const name of BOTH) expect(listed()).not.toContain(name);
  });

  it.each(["text size", "font size", "font", "zoom"])("`%s` lists both, bigger first", (words) => {
    reading();
    openBar();
    type(words);
    expect(listed().slice(0, 2)).toEqual(BOTH);
  });

  it.each([
    ["bigger", BIGGER],
    ["larger font", BIGGER],
    ["increase font size", BIGGER],
    ["zoom in", BIGGER],
    ["smaller", SMALLER],
    ["decrease font size", SMALLER],
    ["zoom out", SMALLER],
  ])("`%s` puts %s first", (words, name) => {
    reading();
    openBar();
    type(words);
    expect(listed()[0]).toBe(name);
  });

  it("offers them signed out and on the Metadata page: the size is the device's", () => {
    reading(EXPERIMENTAL_SIGNED_OUT);
    openBar();
    type("font size");
    expect(listed()).toEqual(expect.arrayContaining(BOTH));
    act(() => dialog().close());
    metadataPage();
    openBar();
    type("font size");
    expect(listed()).toEqual(expect.arrayContaining(BOTH));
  });
});

describe("pressing one", () => {
  it("steps up on each Enter, in one opening, and says so", async () => {
    reading();
    openBar();
    type("bigger");
    expect(marker(BIGGER)).toBe("now Default");
    for (const [size, label] of [["large", "Large"], ["larger", "Larger"], ["largest", "Largest"]] as const) {
      press("Enter");
      await settle();
      expect(stored.get(TEXT_SIZE.key)).toBe(size);
      expect(onPage()).toBe(size);
      expect(status()).toBe(`Text size: ${label}.`);
      expect(marker(BIGGER)).toBe(`now ${label}`);
      expect(dialog().open).toBe(true);
      expect(input().value).toBe("bigger");
    }
    press("Enter");
    await settle();
    expect(stored.get(TEXT_SIZE.key)).toBe("largest");
    expect(status()).toBe("That is the largest size.");
  });

  it("steps back down with the second row, keeping it selected, and stops at Default", async () => {
    setComfort(TEXT_SIZE, "larger");
    reading();
    openBar();
    type("font size");
    press("ArrowDown");
    expect(selected()).toBe(SMALLER);
    press("Enter");
    await settle();
    expect(onPage()).toBe("large");
    expect(selected()).toBe(SMALLER);
    press("Enter");
    await settle();
    expect(stored.get(TEXT_SIZE.key)).toBe("default");
    expect(onPage()).toBeNull();
    press("Enter");
    await settle();
    expect(status()).toBe("That is the smallest size.");
  });

  /* Seen in Chrome, 2026-12-24: a tap focused the row, so Enter after it did
     nothing and typing went nowhere, in a bar that had stayed open. */
  it("leaves the focus in the box when a row is pressed with a pointer", () => {
    reading();
    openBar();
    type("bigger");
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    rowNamed(BIGGER)?.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
  });

  it("still steps when the device refuses to save, and says it will not last", async () => {
    refuses = true;
    reading();
    openBar();
    type("bigger");
    press("Enter");
    await settle();
    expect(onPage()).toBe("large");
    expect(status()).toBe(`Text size: Large. ${APPEARANCE_NOT_SAVED}`);
    press("Enter");
    await settle();
    expect(onPage()).toBe("larger");
  });
});

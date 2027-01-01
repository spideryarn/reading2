/**
 * When the app's first download fails: one reload, then a sentence, and a
 * report that says which of the two kinds of failure it was.
 * docs/plans/270101a-sentry-boot-failures-retry-and-say-what-failed.md
 */
import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import {
  BOOT_RETRIED_KEY,
  type BootDeps,
  bootFailureKind,
  bootStarted,
  handleBootFailure,
} from "../src/web/boot-failure.js";

const SCRIPT = new TypeError(
  "Failed to fetch dynamically imported module: https://www.spideryarn.com/assets/main-abc.js",
);
const CSS = new Error("Unable to preload CSS for /assets/main-abc.css");

function store(initial: Record<string, string> = {}) {
  const held = new Map(Object.entries(initial));
  return {
    held,
    getItem: (k: string) => held.get(k) ?? null,
    setItem: (k: string, v: string) => void held.set(k, v),
    removeItem: (k: string) => void held.delete(k),
  };
}

function deps(over: Partial<BootDeps> = {}) {
  const made = {
    storage: store() as BootDeps["storage"],
    online: true,
    automated: false,
    canReload: () => true,
    reloadSoon: vi.fn<BootDeps["reloadSoon"]>(),
    reload: vi.fn(),
    report: vi.fn(),
    show: vi.fn(),
    ...over,
  };
  return made;
}

describe("bootFailureKind", () => {
  it.each([
    ["Chromium", SCRIPT],
    ["Firefox", new TypeError("error loading dynamically imported module: https://x/assets/main.js")],
    ["Safari", new TypeError("Importing a module script failed.")],
  ])("knows a script that did not arrive in %s", (_browser, err) => {
    expect(bootFailureKind(err)).toBe("script-download");
  });

  it("knows Vite's own stylesheet failure", () => {
    expect(bootFailureKind(CSS)).toBe("css-download");
  });

  it("calls everything else a throw, including values that are not errors", () => {
    expect(bootFailureKind(new TypeError("x is undefined"))).toBe("threw");
    expect(bootFailureKind("Unable to preload CSS for /x")).toBe("threw");
    expect(bootFailureKind(null)).toBe("threw");
    const hostile = new Error("x");
    Object.defineProperty(hostile, "message", {
      get() {
        throw new Error("no");
      },
    });
    expect(bootFailureKind(hostile)).toBe("threw");
  });
});

describe("handleBootFailure", () => {
  it.each([SCRIPT, CSS])("reloads once for a download, without reporting", (err) => {
    const d = deps();
    handleBootFailure(err, d);
    expect(d.reloadSoon).toHaveBeenCalledTimes(1);
    expect(d.report).not.toHaveBeenCalled();
    expect(d.show).not.toHaveBeenCalled();
  });

  it("reports and speaks the second time, and does not reload again", () => {
    const storage = store();
    handleBootFailure(SCRIPT, deps({ storage }));
    const second = deps({ storage, automated: true });
    handleBootFailure(SCRIPT, second);
    expect(second.reloadSoon).not.toHaveBeenCalled();
    expect(second.report).toHaveBeenCalledWith(SCRIPT, {
      kind: "script-download",
      retried: true,
      automated: true,
    });
    expect(second.show).toHaveBeenCalledWith("script-download");
  });

  it("does not leave a view or reload a page that already has content", () => {
    const d = deps({ canReload: () => false });
    handleBootFailure(SCRIPT, d);
    expect(d.reloadSoon).not.toHaveBeenCalled();
    expect(d.show).toHaveBeenCalledWith("script-download");
  });

  it("checks again when the timer fires, before losing anything typed in the meantime", () => {
    let empty = true;
    const reload = vi.fn();
    const reloadSoon = vi.fn<BootDeps["reloadSoon"]>();
    const d = deps({ canReload: () => empty, reload, reloadSoon });
    handleBootFailure(SCRIPT, d);
    empty = false;
    const fire = reloadSoon.mock.calls[0]?.[0];
    if (!fire) throw new Error("no retry scheduled");
    fire();
    expect(reload).not.toHaveBeenCalled();
    expect(d.report).toHaveBeenCalledTimes(1);
    expect(d.show).toHaveBeenCalledTimes(1);
  });

  it("only reloads while the retry marker still exists", () => {
    const storage = store();
    const reloadSoon = vi.fn<BootDeps["reloadSoon"]>();
    const reload = vi.fn();
    const d = deps({ storage, reloadSoon, reload });
    handleBootFailure(SCRIPT, d);
    const fire = reloadSoon.mock.calls[0]?.[0];
    if (!fire) throw new Error("no retry scheduled");
    fire();
    expect(reload).toHaveBeenCalledTimes(1);
    storage.held.clear();
    fire();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not overwrite an unreadable retry marker even if writes work", () => {
    const storage = store({ [BOOT_RETRIED_KEY]: "1" });
    const d = deps({
      storage: {
        ...storage,
        getItem: vi.fn().mockImplementationOnce(() => { throw new Error("blocked"); })
          .mockImplementationOnce(() => { throw new Error("blocked"); })
          .mockImplementation(storage.getItem),
      },
    });
    handleBootFailure(SCRIPT, d);
    expect(d.reloadSoon).not.toHaveBeenCalled();
    expect(d.show).toHaveBeenCalledTimes(1);
  });

  it("never reloads for code that arrived and threw", () => {
    const d = deps();
    const err = new TypeError("x is undefined");
    handleBootFailure(err, d);
    expect(d.reloadSoon).not.toHaveBeenCalled();
    expect(d.report).toHaveBeenCalledWith(err, { kind: "threw", retried: false, automated: false });
    expect(d.show).toHaveBeenCalledWith("threw");
  });

  it.each([
    ["offline", { online: false }],
    ["with no storage", { storage: null }],
    [
      "with storage that keeps nothing",
      { storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } },
    ],
    [
      "with storage that throws",
      {
        storage: {
          getItem: () => {
            throw new Error("blocked");
          },
          setItem: () => {
            throw new Error("blocked");
          },
          removeItem: () => {},
        },
      },
    ],
  ])("does not reload %s, and says so instead", (_when, over) => {
    const d = deps(over);
    handleBootFailure(SCRIPT, d);
    expect(d.reloadSoon).not.toHaveBeenCalled();
    expect(d.report).toHaveBeenCalledTimes(1);
    expect(d.show).toHaveBeenCalledTimes(1);
  });

  it("gives the retry back once the app has started", () => {
    const storage = store();
    handleBootFailure(SCRIPT, deps({ storage }));
    expect(storage.held.has(BOOT_RETRIED_KEY)).toBe(true);
    bootStarted(storage);
    expect(storage.held.has(BOOT_RETRIED_KEY)).toBe(false);
  });
});

it("boot.tsx awaits the app rather than chaining onto the import", () => {
  /* Vite moves a chained `.then` inside its stylesheet wrapper, so a failed
     stylesheet reached neither callback and the page stayed blank. This is a
     check on the text because only a build shows the behaviour. */
  const source = readFileSync(new URL("../src/web/boot.tsx", import.meta.url), "utf8");
  expect(source).toMatch(/^\s*await import\("\.\/main\.js"\);$/m);
  expect(source).not.toMatch(/import\("\.\/main\.js"\)\s*\.then/);
});

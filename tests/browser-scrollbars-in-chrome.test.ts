/**
 * **The reading view lays out for the width the browser gives it**, whether or
 * not there is a scrollbar in the room `html { scrollbar-gutter: stable }`
 * (shell.css) keeps for one.
 *
 * Beside classic scrollbars Chrome keeps that room on a page too short to
 * scroll, or one whose scrolling is locked, but the root's `clientWidth` counts
 * it as page. `pageWidth` (reader/measure.ts) believed `clientWidth`, so it
 * handed a short article 15px it did not have, and Marginalia's right edge was
 * clipped. Playwright's default `--hide-scrollbars` does the same on every page.
 * docs/postmortems/261224j-an-empty-scrollbar-gutter-counted-as-page.md.
 *
 * The real `pageWidth` runs in real Chrome under the real stylesheet; jsdom
 * lays nothing out.
 */
import type { Browser } from "playwright-core";
import { describe, expect, it, vi } from "vitest";

import { chromePath, launchChrome } from "../scripts/browser-sign-in.js";
import { layoutViewportWidth, pageWidth } from "../src/web/reader/measure.js";
import { readerCss } from "./helpers/stylesheets.js";

const chrome = (() => {
  try {
    return chromePath();
  } catch {
    return null;
  }
})();

const PAGES = {
  tall: '<div style="height:3000px"></div>',
  short: '<div style="height:50px"></div>',
  locked: '<style>html { overflow: hidden !important }</style><div style="height:3000px"></div>',
};

/** For each page: `clientWidth`, the width laid out, and what `pageWidth` says. */
async function widths(browser: Browser) {
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
    const out: Record<string, { client: number; laidOut: number; pageWidth: number }> = {};
    for (const [name, body] of Object.entries(PAGES)) {
      await page.setContent(`<!doctype html><style>${readerCss()}</style>${body}`);
      out[name] = await page.evaluate(`(() => {
        ${layoutViewportWidth.toString()}
        ${pageWidth.toString()}
        const root = document.documentElement;
        return { client: root.clientWidth, laidOut: root.getBoundingClientRect().width, pageWidth: pageWidth() };
      })()`);
    }
    return out;
  } finally {
    await browser.close();
  }
}

/* Decision-rule tests, not browser/device evidence. In particular the existing
   jsdom hook tests leave offsetWidth at zero, bypassing the new minimum. */
describe("pageWidth's choice of measurement", () => {
  it.each([
    { name: "empty gutter", inner: 900, client: 900, offset: 885, expected: 885 },
    { name: "root wider than viewport", inner: 900, client: 885, offset: 1200, expected: 885 },
    { name: "zoomed-in portrait", inner: 547, client: 820, offset: 820, expected: 820 },
    { name: "zoomed-in rotation", inner: 787, client: 1180, offset: 1180, expected: 1180 },
    { name: "missing offset box", inner: 900, client: 885, offset: 0, expected: 885 },
    { name: "jsdom fallback", inner: 900, client: 0, offset: 0, expected: 900 },
  ])("$name", ({ inner, client, offset, expected }) => {
    vi.stubGlobal("window", { innerWidth: inner });
    vi.stubGlobal("document", { documentElement: { clientWidth: client, offsetWidth: offset } });
    try {
      expect(pageWidth()).toBe(expected);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe.skipIf(chrome === null)("the width the reading view lays out for, in Chrome", () => {
  it("classic scrollbars: never the empty gutter", { timeout: 60_000 }, async (ctx) => {
    const w = await widths(await launchChrome());
    /* launchChrome respects the system preference. Do not label an overlay
       run as evidence about classic gutters on e.g. a trackpad Mac. */
    const laidOut = w.tall!.laidOut;
    if (laidOut === 900) ctx.skip("System Chrome has overlay scrollbars; no classic gutter exercised");
    expect(laidOut).toBeGreaterThan(0);
    expect(laidOut).toBeLessThan(900);
    expect(w.tall).toEqual({ client: laidOut, laidOut, pageWidth: laidOut });
    /* `client` 900 is the control: if Chrome stops disagreeing with itself here,
       this row no longer proves anything. */
    expect(w.short).toEqual({ client: 900, laidOut, pageWidth: laidOut });
    expect(w.locked).toEqual({ client: 900, laidOut, pageWidth: laidOut });
  });

  it("overlay scrollbars: the whole window", { timeout: 60_000 }, async () => {
    const all = { client: 900, laidOut: 900, pageWidth: 900 };
    expect(await widths(await launchChrome("overlay"))).toEqual({ tall: all, short: all, locked: all });
  });

  it("Playwright's default, --hide-scrollbars: the width laid out", { timeout: 60_000 }, async (ctx) => {
    const { chromium } = await import("playwright-core");
    const w = await widths(
      await chromium.launch({ headless: true, executablePath: chrome ?? "", args: ["--no-sandbox"] }),
    );
    const laidOut = w.tall!.laidOut;
    if (laidOut === 900) ctx.skip("System Chrome reserves no hidden gutter");
    expect(laidOut).toBeGreaterThan(0);
    expect(laidOut).toBeLessThan(900);
    /* A matching width without a client/layout mismatch would pass the old
       implementation too; require the defect's geometry as the control. */
    for (const p of Object.values(w)) expect(p).toEqual({ client: 900, laidOut, pageWidth: laidOut });
  });
});

// @vitest-environment jsdom
/**
 * **A tool's crumb takes a second line when it does not fit, whole, and never
 * squeezes Sources' chips or runs under the (i) — in Chrome.**
 *
 * Two faults, one row. A persona review, 2026-10-26, shot 08: at 1280 the crumb
 * would not shrink and squeezed the chips' bar until *Links 0* was cut off. The
 * fix then was to stop the chips shrinking and truncate the tool's name; but
 * the crumb's way back does not shrink either, so once the Digest chip arrived
 * a 390px phone had about 35px left for it, and *Where it sits* ran under the
 * (i), cut to *Where i*, with the tool's name gone (2026-12-24). Now the head
 * wraps (reception.css § the crumb).
 *
 * Only a browser can see a clip, so this is one Chrome and `setContent` with
 * the token and reader sheets inlined, after
 * tests/masthead-facts-wrap-in-chrome.test.tsx. The head is the real chip row
 * and the real crumb, rendered to markup. Its control puts the one-line
 * head back and asserts the crumb reaches the (i) again, so the measure is
 * shown able to see what it guards. Skipped where there is no Chrome.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { chromePath } from "../scripts/browser-sign-in.js";
import { ToolBack } from "../src/web/WhereItSitsPanel.js";
import { sourcesHead } from "./helpers/sources-head.js";
import { readerCss } from "./helpers/stylesheets.js";

const chrome = (() => {
  try {
    return chromePath();
  } catch {
    return null;
  }
})();

const CSS = `${readFileSync(join(process.cwd(), "styles/tokens.css"), "utf8")}\n${readerCss()}`;

/** The head as it was before the crumb could wrap: one line, whatever the width. */
const ONE_LINE = ".band-head { flex-wrap: nowrap !important; }";

/** 460 is the default band at 1280; 378 a 390px phone's, beside the rail; 308 a 320px one's. */
const WIDTHS = [460, 378, 308];

const page = (width: number, tool: "claims" | "investigate", experimental: boolean, extra = "") =>
  `<style>${CSS}${extra}</style><div class="mode-band has-about" style="left:0;width:${width}px">` +
  `<button type="button" class="band-about">i</button>` +
  `<div class="band-head">${renderToStaticMarkup(
    createElement(
      Fragment,
      null,
      sourcesHead({ view: tool, onView: () => {}, ownerSlug: "a-piece", works: Array.from({ length: 17 }), links: [], experimental }),
      createElement(ToolBack, { tool, onBack: () => {} }),
    ),
  )}</div></div>`;

describe.skipIf(chrome === null)("Sources' head on a tool, in Chrome", () => {
  it("shows the whole crumb, clear of the (i) and the chips, at every band width", { timeout: 60_000 }, async () => {
    const { chromium } = await import("playwright-core");
    if (chrome === null) throw new Error("no Chrome, and this test should have been skipped");
    const browser = await chromium.launch({ headless: true, executablePath: chrome, args: ["--no-sandbox"] });
    try {
      const p = await browser.newPage({ viewport: { width: 1280, height: 400 } });
      const look = (html: string) =>
        p.setContent(html).then(() =>
          p.evaluate(() => {
            const find = (selector: string) => {
              const el = document.querySelector<HTMLElement>(selector);
              if (!el) throw new Error(`the head did not render ${selector}`);
              return el;
            };
            const bar = find(".rcp-views");
            const tool = find(".where-crumb-tool");
            const head = find(".band-head");
            const crumbRight = Math.max(
              find(".where-back").getBoundingClientRect().right,
              tool.getBoundingClientRect().right,
            );
            return {
              /* The chips' bar scrolls inside itself, so a squeezed bar shows as more to scroll. */
              chipsHidden: bar.scrollWidth - bar.clientWidth,
              barWidth: bar.getBoundingClientRect().width,
              headRoom: head.clientWidth - parseFloat(getComputedStyle(head).paddingLeft) - parseFloat(getComputedStyle(head).paddingRight),
              nameCut: tool.scrollWidth - tool.clientWidth,
              /* Positive is how far the crumb reaches past the (i)'s left edge. */
              underTheI: crumbRight - find(".band-about").getBoundingClientRect().left,
              headOverflow: head.scrollWidth - head.clientWidth,
            };
          }),
        );
      for (const width of WIDTHS) {
        for (const tool of ["claims", "investigate"] as const) {
          for (const experimental of [false, true]) {
            const at = `${tool}, ${width}px, experimental ${experimental}`;
            const now = await look(page(width, tool, experimental));
            expect(now.underTheI, `the crumb clears the (i): ${at}`).toBeLessThanOrEqual(0);
            expect(now.nameCut, `the tool's name is whole: ${at}`).toBeLessThanOrEqual(1);
            expect(now.headOverflow, `nothing pushes past the head: ${at}`).toBeLessThanOrEqual(1);
            /* The chips may scroll, but only for want of a line, never because of the crumb. */
            if (now.chipsHidden > 1) {
              expect(now.barWidth, `the chips have the whole line: ${at}`).toBeGreaterThanOrEqual(now.headRoom - 1);
            }
          }
        }
      }

      const before = await look(page(378, "claims", true, ONE_LINE));
      expect(before.underTheI, "the control: on one line the crumb runs under the (i)").toBeGreaterThan(0);
    } finally {
      await browser.close();
    }
  });
});

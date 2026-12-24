// @vitest-environment jsdom
/**
 * **A tool's crumb takes a second line when it does not fit beside the chips,
 * and only truncates its name when that line is itself too short — in Chrome.**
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
 * the UI font, token and reader sheets inlined, after
 * tests/masthead-facts-wrap-in-chrome.test.tsx. The head is the real chip row
 * and the real crumb, rendered to markup. Its control puts the one-line
 * head back and asserts the crumb escapes the header's content area again.
 * That control proves containment can fail; actual overlap with the (i) is
 * checked separately in both dimensions. Skipped where there is no Chrome.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { chromePath } from "../scripts/browser-sign-in.js";
import { SOURCES_EXPERIMENTS } from "../src/web/params.js";
import { SOURCES_TOOLS, ToolBack, type WhereChild } from "../src/web/WhereItSitsPanel.js";
import { sourcesHead } from "./helpers/sources-head.js";
import { readerCss } from "./helpers/stylesheets.js";

const chrome = (() => {
  try {
    return chromePath();
  } catch {
    return null;
  }
})();

// Package @imports are outside readerCss(): use the same UI face as the app,
// locally, so the fit does not depend on the machine's fallback font.
const font = readFileSync(join(process.cwd(), "node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2")).toString("base64");
const CSS = `@font-face { font-family: 'Geist Variable'; font-weight: 100 900;
  src: url(data:font/woff2;base64,${font}) format('woff2'); }
${readFileSync(join(process.cwd(), "styles/tokens.css"), "utf8")}\n${readerCss()}`;

/** Restore the parent commit's layout, including its gap and crumb margin. */
const ONE_LINE = `
.band-head:has(> .where-crumb) { flex-wrap: nowrap; gap: 0.45rem; }
.where-crumb { margin-left: 0.6rem; }
`;

/** 460 is the default band at 1280; phone bands lose 12px to the rail.
 * 288 checks the narrow name budget; 760 leaves room for both to fit inline. */
const WIDTHS = [760, 460, 378, 308, 288];

const page = (width: number, tool: WhereChild, experimental: boolean, extra = "", about = true) =>
  `<style>${extra}</style><div class="mode-band${about ? " has-about" : ""}" style="left:0;width:${width}px">` +
  (about ? `<button type="button" class="band-about">i</button>` : "") +
  `<div class="band-head">${renderToStaticMarkup(
    createElement(
      Fragment,
      null,
      sourcesHead({ view: tool, onView: () => {}, ownerSlug: "a-piece", works: Array.from({ length: 17 }), links: [], experimental }),
      createElement(ToolBack, { tool, onBack: () => {} }),
    ),
  )}</div></div>`;

describe.skipIf(chrome === null)("Sources' head on a tool, in Chrome", () => {
  it("wraps before cutting a name, keeping the chips and the (i) clear", { timeout: 60_000 }, async () => {
    const { chromium } = await import("playwright-core");
    if (chrome === null) throw new Error("no Chrome, and this test should have been skipped");
    const browser = await chromium.launch({ headless: true, executablePath: chrome, args: ["--no-sandbox"] });
    try {
      for (const coarse of [false, true]) {
        const context = await browser.newContext({ viewport: { width: 1280, height: 400 }, hasTouch: coarse });
        const p = await context.newPage();
        expect(await p.evaluate(() => matchMedia("(any-pointer: coarse)").matches), "the pointer rules are actually active").toBe(coarse);
        /* The sheets and the font load once; each case then replaces only the band. */
        await p.setContent(`<style>${CSS}</style><main></main>`);
        for (const weight of [400, 600]) {
          expect(await p.evaluate(async (w) => (await document.fonts.load(`${w} 13px "Geist Variable"`)).length, weight), "the UI font loaded").toBeGreaterThan(0);
        }
        const look = (html: string) =>
          p.evaluate((markup) => {
            const main = document.querySelector("main");
            if (!main) throw new Error("the page has no main");
            main.innerHTML = markup;
            const find = (selector: string) => {
              const el = document.querySelector<HTMLElement>(selector);
              if (!el) throw new Error(`the head did not render ${selector}`);
              return el;
            };
            const bar = find(".rcp-views");
            const tool = find(".where-crumb-tool");
            const crumb = find(".where-crumb");
            const back = find(".where-back");
            const head = find(".band-head");
            const corner = document.querySelector<HTMLElement>(".band-about");
            const headRect = head.getBoundingClientRect();
            const barRect = bar.getBoundingClientRect();
            const crumbRect = crumb.getBoundingClientRect();
            const backRect = back.getBoundingClientRect();
            const toolRect = tool.getBoundingClientRect();
            const headStyle = getComputedStyle(head);
            const left = headRect.left + parseFloat(headStyle.paddingLeft);
            const right = headRect.left + head.clientWidth - parseFloat(headStyle.paddingRight);
            const overlaps = (a: DOMRect, b: DOMRect) =>
              Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
              Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
            return {
              /* The chips' bar scrolls inside itself, so a squeezed bar shows as more to scroll. */
              chipsHidden: bar.scrollWidth - bar.clientWidth,
              barWidth: barRect.width,
              crumbWidth: crumbRect.width,
              headRoom: right - left,
              wholeCrumbWidth: backRect.width + parseFloat(getComputedStyle(crumb).columnGap) + tool.scrollWidth,
              nameCut: tool.scrollWidth - tool.clientWidth,
              nameWidth: tool.clientWidth,
              backCut: back.scrollWidth - back.clientWidth,
              contentOverflow: Math.max(barRect.right, backRect.right, toolRect.right) - right,
              contentUnderflow: left - Math.min(barRect.left, backRect.left, toolRect.left),
              underTheI: corner !== null && [barRect, backRect, toolRect].some((r) => overlaps(r, corner.getBoundingClientRect())),
              chipsOverlapCrumb: overlaps(barRect, crumbRect),
              inline: Math.min(barRect.bottom, crumbRect.bottom) - Math.max(barRect.top, crumbRect.top) > 0.5,
              headOverflow: head.scrollWidth - head.clientWidth,
            };
          }, html);
        const check = (now: Awaited<ReturnType<typeof look>>, at: string) => {
          expect(now.underTheI, `the (i) is clear in both dimensions: ${at}`).toBe(false);
          expect(now.chipsOverlapCrumb, `the crumb clears the chips: ${at}`).toBe(false);
          expect(now.contentOverflow, `the contents stay before the reserved corner: ${at}`).toBeLessThanOrEqual(1);
          expect(now.contentUnderflow, `the contents stay inside the left padding: ${at}`).toBeLessThanOrEqual(1);
          expect(now.backCut, `the way back stays whole: ${at}`).toBeLessThanOrEqual(1);
          expect(now.nameWidth, `the name has visible space: ${at}`).toBeGreaterThan(0);
          expect(now.headOverflow, `nothing pushes past the head: ${at}`).toBeLessThanOrEqual(1);
          if (now.nameCut > 1) {
            expect(now.crumbWidth, `only a whole line may truncate the name: ${at}`).toBeGreaterThanOrEqual(now.headRoom - 1);
            expect(now.wholeCrumbWidth, `the full crumb really needs more than a line: ${at}`).toBeGreaterThan(now.headRoom);
          }
          // Scrolling is justified only when the chips have the whole line.
          if (now.chipsHidden > 1) {
            expect(now.barWidth, `the chips have the whole line: ${at}`).toBeGreaterThanOrEqual(now.headRoom - 1);
          }
        };
        for (const width of WIDTHS) {
          for (const tool of [...SOURCES_TOOLS, ...SOURCES_EXPERIMENTS]) {
            for (const experimental of [false, true]) {
              const at = `${tool}, ${width}px, experimental ${experimental}, coarse ${coarse}`;
              const now = await look(page(width, tool, experimental));
              check(now, at);
              if (width === 760) expect(now.inline, `no extra line when both fit: ${at}`).toBe(true);
              if (width === 288) expect(now.inline, `a narrow band needs the second line: ${at}`).toBe(false);
            }
          }
        }
        check(await look(page(288, "investigate", true, "", false)), `without an about corner, coarse ${coarse}`);

        const before = await look(page(378, "claims", true, ONE_LINE));
        expect(before.contentOverflow, `the control: the one-line crumb escapes the content area, coarse ${coarse}`).toBeGreaterThan(1);
        await context.close();
      }
    } finally {
      await browser.close();
    }
  });
});

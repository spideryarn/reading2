/**
 * A fetched page must not be able to write itself to the server's stderr.
 *
 * Stage 2 (src/read-article.ts § `sourceDom`) builds a JSDOM from HTML we did not write. JSDOM's **default**
 * virtual console forwards its own errors straight to `console`, and one of
 * them quotes the page: a malformed `@import` produces
 *
 *   Could not parse CSS @import URL "<what the page said>"
 *   relative to base URL "<the full source URL, query string and all>"
 *
 * That goes round Pino, `errorFields` and redaction alike — none of which can
 * reach a string somebody else's library printed. docs/project/logging.md
 * forbids it, and nothing in this repo could have caught it, because the leak
 * is a dependency's rather than ours.
 *
 * Found by a GPT Sol review on 2026-08-26, the fourth round of that class.
 *
 * **The first assertion is the load-bearing one.** It proves the default really
 * does leak, using the same input. Without it, this file would go green the day
 * JSDOM changed its default or the `@import` branch moved — testing nothing,
 * and looking exactly like a passing test. That mistake was made twice earlier
 * the same day, which is why it is spelled out here.
 */
import { JSDOM, VirtualConsole } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { pageText } from "../src/author-page.js";
import { splitIntoBlocks } from "../src/blocks.js";
import { runTool, type ToolContext } from "../src/chat-tools.js";
import { extractPreview } from "../src/link-previews.js";
import { htmlDocumentText, readPaperText } from "../src/paper-text.js";
import { defaultFirstPages } from "../src/source-guess-run.js";

/** An `@import` href `new URL()` genuinely rejects: unterminated IPv6 bracket. */
const PAGE = `<html><head><style>@import "http://[LEAKED-PAGE-TEXT";</style></head><body><p>hi</p></body></html>`;
const SOURCE = "https://source.example/article?token=LEAKED-URL";

/** Everything written to console.error / console.warn while `run` executes. */
async function consoleFrom(run: () => unknown): Promise<string[]> {
  const lines: string[] = [];
  const error = console.error;
  const warn = console.warn;
  console.error = (...a: unknown[]) => void lines.push(a.map(String).join(" "));
  console.warn = (...a: unknown[]) => void lines.push(a.map(String).join(" "));
  try {
    await run();
    // The scan runs during parse, but give any queued emit a turn regardless.
    await new Promise((r) => setTimeout(r, 50));
  } finally {
    console.error = error;
    console.warn = warn;
  }
  return lines;
}

describe("JSDOM's console, on a page we did not write", () => {
  it("really does print the page and the source URL when left at its default", async () => {
    const lines = await consoleFrom(() => void new JSDOM(PAGE, { url: SOURCE }));
    const leaked = lines.join("\n");
    expect(leaked, "JSDOM no longer leaks here — the test below now proves nothing").toContain(
      "LEAKED-PAGE-TEXT",
    );
    expect(leaked).toContain("LEAKED-URL");
  });

  it("prints nothing at all with the virtual console stage 2 passes", async () => {
    const lines = await consoleFrom(
      () => void new JSDOM(PAGE, { url: SOURCE, virtualConsole: new VirtualConsole() }),
    );
    expect(lines).toEqual([]);
  });

  it("is what src/read-article.ts actually does", async () => {
    // Pinned by reading the source: the alternative is a test that passes while
    // the real call site quietly goes back to the default.
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../src/read-article.ts", import.meta.url), "utf8");
    expect(src).toMatch(/virtualConsole:\s*new VirtualConsole\(\)/);
  });
});

/**
 * **Every other place that parses a whole page**, each run rather than read:
 * a `virtualConsole` typed into the wrong constructor would satisfy a regex.
 */
describe("no reader of a whole page prints it", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const served = async () => new Response(PAGE, { status: 200, headers: { "content-type": "text/html" } });

  const READERS: [string, () => unknown][] = [
    ["author-page § pageText", () => expect(pageText(PAGE).text).toContain("hi")],
    ["blocks § splitIntoBlocks", () => expect(splitIntoBlocks(PAGE).blocks.map((b) => b.text)).toEqual(["hi"])],
    ["link-previews § extractPreview", () => void extractPreview(PAGE, SOURCE)],
    ["paper-text § htmlDocumentText", () => void htmlDocumentText(PAGE)],
    [
      "paper-text § readPaperText",
      async () => {
        const fetchImpl = vi.fn(served);
        await readPaperText(SOURCE, { fetch: { fetchImpl, resolve: async () => ["93.184.216.34"] } });
        expect(fetchImpl).toHaveBeenCalledOnce();
      },
    ],
    [
      "source-guess-run § defaultFirstPages",
      async () =>
        expect(
          await defaultFirstPages({ kind: "html", bytes: new TextEncoder().encode(PAGE) } as Parameters<typeof defaultFirstPages>[0]),
        ).toBe("hi"),
    ],
    [
      "chat-tools § read_web_page",
      async () => {
        const fetchImpl = vi.fn(served);
        vi.stubGlobal("fetch", fetchImpl);
        /* A literal address, so no name is looked up. */
        await runTool("read_web_page", { url: "https://93.184.216.34/page" }, { meta: {}, blocks: [] } as unknown as ToolContext);
        expect(fetchImpl).toHaveBeenCalledOnce();
      },
    ],
  ];

  it.each(READERS)("%s", async (_where, read) => {
    expect(await consoleFrom(read)).toEqual([]);
  });
});

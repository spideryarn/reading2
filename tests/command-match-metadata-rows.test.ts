/**
 * **The command bar's Metadata rows, checked without rendering anything** —
 * the section rows, Archive and Export, stage B of
 * docs/plans/261002c-commands-do-more-and-an-interface-model-vision.md.
 *
 * Greg, 2026-10-01 (SPIDERYARN-READING2-8D): *"Add a lot more Metadata
 * functionality to Commands … look for ways to make Commands more powerful and
 * universal and an easy-to-use way to do most things."*
 *
 * The words live in src/web/article-commands.ts, a leaf for rerun-commands.ts's
 * reason, so the ranking can be stated on exactly the rows production builds.
 * What Enter does — the address, the PATCH, the download — is the bar's, and
 * is in tests/command-bar-metadata-rows.test.tsx.
 */
import { describe, expect, it } from "vitest";
import { METADATA_RERUN_STEPS } from "../src/rerun-steps.js";
import { MODES } from "../src/modes.js";
import { type Command, commandText, modeCommand, rankCommands } from "../src/web/command-match.js";
import {
  REFETCH_SECTION_ROW,
  RESET_SECTION_ROW,
  SECTION_ROWS,
  archiveCommand,
  exportCommand,
  sectionCommand,
} from "../src/web/article-commands.js";
import { METADATA_SECTIONS } from "../src/web/params.js";
import { rerunCommand } from "../src/web/rerun-commands.js";

const close = () => ({ kind: "close" }) as const;

/** The list in the order the bar hands it over, for one archive state. */
function list(archived: boolean): readonly Command[] {
  return [
    ...MODES.map(modeCommand),
    ...SECTION_ROWS.map((row) => sectionCommand(row, close)),
    archiveCommand(archived, close),
    exportCommand(close),
    ...METADATA_RERUN_STEPS.map((step) => rerunCommand(step, close)),
  ];
}

const labels = (commands: readonly Command[]): string[] => commands.map((c) => commandText(c).label);
const first = (query: string, archived = false): string | undefined =>
  labels(rankCommands(query, list(archived)))[0];

describe("the section rows", () => {
  it("are High-powered AI, AI processing and Access & sharing — not Export, not What it cost", () => {
    expect(SECTION_ROWS.map((row) => row.label)).toEqual([
      "High-powered AI",
      "AI processing",
      "Share this article",
    ]);
  });

  it("land only in sections the page accepts as an address", () => {
    for (const row of SECTION_ROWS) {
      expect(METADATA_SECTIONS as readonly string[], row.label).toContain(row.section);
    }
    /* High-powered AI has no section of its own: its switch is the first thing
       in AI processing (high-powered-ai.md). */
    expect(SECTION_ROWS.find((r) => r.label === "High-powered AI")?.section).toBe("ai-processing");
    expect(SECTION_ROWS.find((r) => r.label === "Share this article")?.section).toBe("access-sharing");
  });

  it("answer to the words a reader would use for a stronger model", () => {
    for (const query of [
      "high-powered",
      "high power",
      "opus",
      "more powerful ai",
      "stronger model",
      "better model",
    ]) {
      expect(first(query), query).toBe("High-powered AI");
    }
  });

  it("answer to the words for sharing, without taking `public` from the shared shelf", () => {
    for (const query of ["access", "share", "sharing", "publish", "private", "make public"]) {
      expect(first(query), query).toBe("Share this article");
    }
    /* Still listed for `public`, below anything that has the word as a name or
       a nickname of its own (the shared-articles page, in the real bar). */
    expect(labels(rankCommands("public", list(false)))).toContain("Share this article");
  });

  it("answer to AI processing by name, and leave every compound re-run phrase to its row", () => {
    expect(first("ai processing")).toBe("AI processing");
    expect(first("pipeline")).toBe("AI processing");
    for (const query of ["rerun glossary", "regenerate terms", "glossary again", "redo quotes"]) {
      expect(first(query), query).toMatch(/› Run again$/);
    }
    expect(first("glossary")).toBe("Glossary");
  });
});

/**
 * **Start this article again** — Greg, 2026-10-29 (`spya-gkmgdd`): *"I was
 * trying to find a way with [the command bar] to sort of re-import or reload
 * or reset a page"*. Plan 261029l. The bar adds it only while the experimental
 * switch is on (CommandBar.tsx § `metadataRows`), so it is ranked here in a
 * list of its own rather than in `list`.
 */
describe("Start this article again", () => {
  const withReset = (): readonly Command[] => [
    ...list(false),
    sectionCommand(RESET_SECTION_ROW, close),
  ];
  const firstWithReset = (query: string): string | undefined =>
    labels(rankCommands(query, withReset()))[0];

  it("lands on AI processing, where the reset is the first row", () => {
    expect(RESET_SECTION_ROW.section).toBe("ai-processing");
    expect(SECTION_ROWS).not.toContain(RESET_SECTION_ROW);
  });

  it("answers the words Greg used, and the usual others", () => {
    for (const query of ["re-import", "reimport", "reset", "start again", "start over"]) {
      expect(firstWithReset(query), query).toBe("Start this article again");
    }
  });

  it("takes none of the bare verbs from the AI processing row, nor a re-run row's phrase", () => {
    for (const query of ["rerun glossary", "regenerate terms", "rerun structure", "structure again"]) {
      expect(firstWithReset(query), query).toMatch(/› Run again$/);
    }
    expect(firstWithReset("pipeline")).toBe("AI processing");
  });

  it("spends nothing and only opens", () => {
    const row = sectionCommand(RESET_SECTION_ROW, close);
    expect(row.kind === "action" && row.generates).toBe(false);
    expect(row.kind === "action" && row.opensOnly).toBe(true);
  });
});

describe("Archive", () => {
  it("is named for what pressing it does, which follows the state", () => {
    expect(commandText(archiveCommand(false, close)).label).toBe("Archive this article");
    expect(commandText(archiveCommand(true, close)).label).toBe("Put this article back");
  });

  it("is found by its words in each state", () => {
    for (const query of ["archive", "hide", "put away", "remove from shelf"]) {
      expect(first(query, false), query).toBe("Archive this article");
    }
    for (const query of ["unarchive", "restore", "put back", "put back on shelf"]) {
      expect(first(query, true), query).toBe("Put this article back");
    }
  });

  it("never answers the opposite word with the opposite act", () => {
    /* `unarchive` over a live article, and `hide` over an archived one, must
       not reach a row whose Enter does the other thing. */
    expect(labels(rankCommands("unarchive", list(false)))).not.toContain("Archive this article");
    expect(labels(rankCommands("put back", list(false)))).not.toContain("Archive this article");
    expect(labels(rankCommands("hide", list(true)))).not.toContain("Put this article back");
  });

  it("has one id whichever way round, so the selection does not jump when it flips", () => {
    const a = archiveCommand(false, close);
    const b = archiveCommand(true, close);
    expect(a.kind === "action" && b.kind === "action" && a.id === b.id).toBe(true);
  });
});

describe("Export", () => {
  it("is found by its words", () => {
    for (const query of ["export", "download", "zip", "backup", "export this article"]) {
      expect(first(query), query).toBe("Export this article");
    }
  });
});

describe("every new row", () => {
  it("spends nothing, and waits for a query", () => {
    const rows = [
      ...SECTION_ROWS.map((row) => sectionCommand(row, close)),
      archiveCommand(false, close),
      archiveCommand(true, close),
      exportCommand(close),
    ];
    for (const row of rows) {
      expect(row.kind).toBe("action");
      if (row.kind !== "action") continue;
      expect(row.generates, row.label).toBe(false);
      expect(row.typedOnly, row.label).toBe(true);
    }
    expect(rankCommands("", list(false))).toHaveLength(MODES.length);
  });
});

/**
 * **Fetch this article again** — Greg, 2026-12-28 (`spya-reusv7`): *"I want a way
 * to kind of reload it"*, of a page that had changed. *Start this article again*
 * used to answer `reload article`, and re-reads our stored copy. Plan 261228d.
 */
describe("Fetch this article again", () => {
  const both = (): readonly Command[] => [
    ...list(false),
    sectionCommand(RESET_SECTION_ROW, close),
    sectionCommand(REFETCH_SECTION_ROW, close),
  ];
  const firstOf = (query: string): string | undefined => labels(rankCommands(query, both()))[0];

  it("answers the words for a page that has changed", () => {
    for (const query of [
      "reload", "reload article", "refresh article", "refetch", "re-fetch",
      "fetch again", "new version", "latest version", "update article",
    ]) {
      expect(firstOf(query), query).toBe("Fetch this article again");
    }
  });

  it("leaves Start this article again its own words", () => {
    for (const query of ["re-import", "reset", "start again", "start over"]) {
      expect(firstOf(query), query).toBe("Start this article again");
    }
  });

  it("spends nothing and only opens AI processing", () => {
    expect(REFETCH_SECTION_ROW.section).toBe("ai-processing");
    const row = sectionCommand(REFETCH_SECTION_ROW, close);
    expect(row.kind === "action" && row.generates).toBe(false);
    expect(row.kind === "action" && row.opensOnly).toBe(true);
  });
});

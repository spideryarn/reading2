/**
 * **A stored find, read back through `GET /api/bibliography/:slug` — in Postgres.**
 * src/store/pg-citation-finds.ts and the read half in `loadBibliography` (`attachFinds`, `attachLookups`).
 *
 * The rules about choosing a page for an upload are tests/citation-find.test.ts,
 * with the model injected. What only the real composition can show is
 * here: a row in the real `citation_finds`, and the GET a page refresh makes
 * reading it back onto its entry.
 *
 * 1. **A kept page is stored and read back onto its entry** — a searched row
 *    reads as `web`, with the search result's own URL and title, not the
 *    model's.
 * 2. **A link the article gave wins** over a stored find for the same id — a
 *    re-run can turn a searched row into a DOI row and inherit its id.
 * 3. **A looked-up row the article linked keeps its DOI link and gains the
 *    reading**, and a list made again with a different `why` drops the reading
 *    and keeps the link.
 *
 * The finds here are seeded directly into the table. The press that made
 * them, *Look it up* and then Bibliography's *Dig deeper*, is gone (plan
 * 261227e); readers' rows are not.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { lookupContext, lookupContextHash } from "../src/citation-lookup.js";
import { closeDb, getDb } from "../src/db/client.js";
import { articleRevisions, articles, citationFinds } from "../src/db/schema.js";
import { DIG_DEEPER_MODEL } from "../src/dig-deeper.js";
import { loadEnvLocal } from "../src/env.js";
import type { BlockId, Bibliography, BibliographyResponse, CitationLookup, CitedWork } from "../src/types.js";
import { acceptAny, asTestOwner, AUTHED_HEADERS, TEST_OWNER } from "./helpers/authed.js";
import { pgReady } from "./helpers/pg-ready.js";
import { scratchArticleInPg, type ScratchArticle } from "./helpers/scratch-article.js";

loadEnvLocal();

const SLUG = "test-citation-find-route";
/* Real ids: `ID_PATTERN` rejects `1`, `i`, `l` and `o`. */
const SEARCHED = "spya-fndr2a";
const GIVEN = "spya-fndr2b";

const PAPER = "https://arxiv.org/abs/2001.08361";
const PAPER_TITLE = "[2001.08361] Scaling Laws for Neural Language Models";
const TITLE = "Scaling Laws for Neural Language Models";

await pgReady({
  suite: "tests/citation-finds-read-back-pg.test.ts",
  tables: ["spideryarn.revision_blocks", "spideryarn.citation_finds"],
});

const { handleApi } = await import("../src/routes.js");
const { citationFindStore, loadArticle } = await import("../src/store/index.js");

let article: ScratchArticle | undefined;

const FOUND_AT = "2026-09-30T00:00:00.000Z";

const SUPPORT_QUOTE = "The loss scales as a power-law with model size";
const DOES_QUOTE = "We study empirical scaling laws for language model performance";
const PUBLISHER_PAGE = "https://publisher.example/doi/10.1000/given";

const WHY = "The curve the piece extrapolates from.";

/** Rewrite one row's `why` in the stored list — what a list made again does. */
async function setWhy(id: string, why: string): Promise<void> {
  const db = getDb();
  const [row] = await db
    .select({ revision: articles.currentRevisionId })
    .from(articles)
    .where(eq(articles.id, article?.articleId ?? ""));
  if (!row?.revision) throw new Error("the scratch article has no current revision");
  const [rev] = await db
    .select({ bibliography: articleRevisions.bibliography })
    .from(articleRevisions)
    .where(eq(articleRevisions.id, row.revision));
  const bibliography = rev?.bibliography as Bibliography;
  const next = { ...bibliography, citations: bibliography.citations.map((w) => (w.id === id ? { ...w, why } : w)) };
  await db.update(articleRevisions).set({ bibliography: next }).where(eq(articleRevisions.id, row.revision));
}

function work(over: Partial<CitedWork> & Pick<CitedWork, "id">, at: BlockId): CitedWork {
  return {
    key: `work:${over.id}`,
    title: TITLE,
    authors: "Kaplan, J.",
    year: "2020",
    why: WHY,
    mentions: [],
    citedAt: [at],
    firstCited: at,
    citedInBody: true,
    url: "https://scholar.google.com/scholar?q=x",
    linkFrom: "search",
    ...over,
  };
}

beforeAll(async () => {
  article = await scratchArticleInPg(SLUG, { ownerId: TEST_OWNER });
  const first = article.blocks[0]?.id as BlockId;
  const bibliography: Bibliography = {
    version: "citations/2",
    generator: "test",
    slug: SLUG,
    sourceHash: "test",
    citations: [
      work({ id: SEARCHED }, first),
      work({ id: GIVEN, url: "https://doi.org/10.1000/given", linkFrom: "doi" }, first),
    ],
    capped: false,
    generatedAt: "2026-09-12T00:00:00.000Z",
    elapsedMs: 1,
  };
  const db = getDb();
  const [row] = await db
    .select({ revision: articles.currentRevisionId })
    .from(articles)
    .where(eq(articles.id, article.articleId));
  if (!row?.revision) throw new Error("the scratch article has no current revision");
  await db.update(articleRevisions).set({ bibliography }).where(eq(articleRevisions.id, row.revision));
  /* A find stored against the row whose article gave a DOI — what a re-run
     that turned a searched row into a DOI row and inherited its id leaves. */
  await seedFind(GIVEN, {
    url: "https://example.org/not-the-doi",
    title: "A page found earlier",
    host: "example.org",
    searches: 1,
    model: "test",
    foundAt: new Date(),
  });
}, 120_000);

afterAll(async () => {
  await article?.remove();
  await closeDb();
});

/** One JSON request and its response. */
async function request(method: string, url: string): Promise<{ status: number; body: unknown }> {
  const req = Object.assign(
    (async function* () {
      yield* [Buffer.from("{}")];
    })(),
    { method, url, headers: AUTHED_HEADERS },
  ) as unknown as IncomingMessage;
  let written = "";
  let status = 0;
  const res = {
    statusCode: 0,
    writableEnded: false,
    destroyed: false,
    setHeader() {},
    writeHead(s: number) {
      status = s;
      (this as { statusCode: number }).statusCode = s;
    },
    flushHeaders() {},
    on() {},
    write(piece: string) {
      written += piece;
      return true;
    },
    end(piece?: string) {
      if (piece) written += piece;
      (this as { writableEnded: boolean }).writableEnded = true;
    },
  } as unknown as ServerResponse;
  await handleApi(req, res, acceptAny);
  return { status: status || (res as unknown as { statusCode: number }).statusCode, body: written ? JSON.parse(written) : null };
}

async function listed(id: string): Promise<CitedWork | undefined> {
  const got = await request("GET", `/api/bibliography/${SLUG}`);
  expect(got.status).toBe(200);
  return (got.body as BibliographyResponse).bibliography.citations.find((w) => w.id === id);
}

/** Raw historical columns: no retired application writer or codec in the fixture. */
async function seedFind(entryId: string, values: Omit<typeof citationFinds.$inferInsert, "articleId" | "entryId" | "ownerId">): Promise<void> {
  if (!article) throw new Error("the scratch article has not been seeded");
  await getDb().insert(citationFinds).values({ articleId: article.articleId, entryId, ownerId: TEST_OWNER, ...values })
    .onConflictDoUpdate({ target: [citationFinds.articleId, citationFinds.entryId], set: values });
}

/**
 * What a quick check of this row left behind: its reading, under the
 * fingerprint of the row and the article as they are now, and the model that
 * press used. The hash is the read half's own function, because that function
 * is the only thing that can say whether a kept check is current.
 */
async function assessed(id: string): Promise<CitationLookup> {
  const row = await listed(id);
  if (!row) throw new Error(`the list has no ${id}`);
  const loaded = await asTestOwner(() => loadArticle(SLUG));
  const text = new Map(loaded.blocks.map((b) => [b.id, b.text] as const));
  return {
    state: "assessed",
    host: "publisher.example",
    searches: 1,
    model: "anthropic/claude-sonnet-5",
    at: FOUND_AT,
    contextHash: lookupContextHash(lookupContext(row, (at) => text.get(at)), DIG_DEEPER_MODEL),
    evidenceHash: "0123456789abcdef",
    excerptWords: 20,
    verdict: { support: "supports", quote: SUPPORT_QUOTE },
    paperDoes: { says: "It measures how a language model's loss falls as the model grows.", quote: DOES_QUOTE },
  };
}

describe("a stored find, read back through GET /api/bibliography/:slug", () => {
  it("shows a kept find on its entry", async () => {
    expect(await listed(SEARCHED)).toMatchObject({ linkFrom: "search" });

    await seedFind(SEARCHED, {
      url: PAPER,
      title: PAPER_TITLE,
      host: "arxiv.org",
      searches: 1,
      model: "test",
      foundAt: new Date(FOUND_AT),
    });

    const [row] = await getDb()
      .select()
      .from(citationFinds)
      .where(and(eq(citationFinds.articleId, article?.articleId ?? ""), eq(citationFinds.entryId, SEARCHED)));
    expect(row).toMatchObject({ url: PAPER, title: PAPER_TITLE, host: "arxiv.org", searches: 1 });

    const entry = await listed(SEARCHED);
    expect(entry).toMatchObject({ url: PAPER, linkFrom: "web", found: { title: PAPER_TITLE, host: "arxiv.org" } });
  });

  it("never lets a stored find override a link the article gave", async () => {
    /* The premise: the find the suite seeded for this row is really there. */
    const stored = await asTestOwner(() => citationFindStore.load(SLUG, GIVEN));
    expect(stored).toMatchObject({ url: "https://example.org/not-the-doi" });

    expect(await listed(GIVEN)).toMatchObject({ url: "https://doi.org/10.1000/given", linkFrom: "doi" });
    expect((await listed(GIVEN))?.found).toBeUndefined();
  });

  /* From plan 260929g a linked row could be looked up too (R-3), so a kept
     check can sit on one — and the article's link still always wins. */
  it("reads a kept check back onto a row the article linked, and its DOI link stays", async () => {
    const lookup = await assessed(GIVEN);
    if (lookup.state !== "assessed") throw new Error("the fixture must be assessed");
    await seedFind(GIVEN, {
      url: PUBLISHER_PAGE,
      title: TITLE,
      host: "publisher.example",
      searches: 1,
      model: "test",
      foundAt: new Date(FOUND_AT),
      lookupState: "assessed",
      lookupContextHash: lookup.contextHash,
      lookupEvidenceHash: lookup.evidenceHash,
      lookupExcerptWords: lookup.excerptWords,
      lookupSupport: "supports",
      lookupSupportQuote: SUPPORT_QUOTE,
      lookupPaperDoes: "It measures how a language model's loss falls as the model grows.",
      lookupPaperDoesQuote: DOES_QUOTE,
    });

    const entry = await listed(GIVEN);
    expect(entry).toMatchObject({ url: "https://doi.org/10.1000/given", linkFrom: "doi" });
    expect(entry?.found).toBeUndefined();
    expect(entry?.lookup).toMatchObject({
      state: "assessed",
      verdict: { support: "supports", quote: SUPPORT_QUOTE },
      paperDoes: { quote: DOES_QUOTE },
    });
  });

  it("drops the reading, and keeps the link, when the list is made again with a different why", async () => {
    await setWhy(GIVEN, "A different use of the same work, from a list made again.");
    try {
      const entry = await listed(GIVEN);
      expect(entry).toMatchObject({ url: "https://doi.org/10.1000/given", linkFrom: "doi" });
      expect(entry?.lookup).toBeUndefined();
    } finally {
      await setWhy(GIVEN, WHY);
    }
    expect((await listed(GIVEN))?.lookup?.state).toBe("assessed");
  });
});

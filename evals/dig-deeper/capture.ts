/**
 * **The search step, run once per example and frozen** — plan 261001s §
 * Holding the search step fixed.
 *
 * Production's `searchFirst` (Luna + Exa, and the reader's library), aimed
 * exactly as `makeLookUpTerm` and the comment route aim it, then production's
 * request built by `buildExplainMessages`.
 *
 * What is frozen goes to the gitignored run directory and never into git
 * (Sol F9): it holds web excerpts and passages from the reader's other
 * articles.
 */
import { createHash } from "node:crypto";
import type { AiRequestBody } from "../../src/ai-call.js";
import { articleWithIds } from "../../src/article-prompt.js";
import { DIG_ANSWER_TOKENS, DIG_DEEPER_MODEL, type DigFindings, searchFirst } from "../../src/dig-deeper.js";
import { buildExplainMessages, MAX_SEARCHES } from "../../src/explain.js";
import { anchorIn } from "../../src/term-lookup.js";
import type { Block, Meta } from "../../src/types.js";
import type { Example } from "./examples.js";

export const CAPTURE_VERSION = 1;

/** One shared call of the press, as the ledger recorded it. */
export interface SharedCall {
  job: string;
  model: string;
  answeredBy: string | null;
  usd: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  ms: number;
}

export interface Capture {
  version: typeof CAPTURE_VERSION;
  exampleId: string;
  entry: Example["entry"];
  slug: string;
  capturedAt: string;
  commit: string;
  /** sha256 of `articleWithIds(meta, blocks)` — a later run refuses an article that changed. */
  articleSha256: string;
  /** Production's answer request exactly as production builds it: Opus, tools on, 4,000 tokens. */
  production: { job: "dig-deeper"; request: AiRequestBody };
  findings: DigFindings;
  /** Where the press is, and what it asks about. */
  explain?: { blockId: string; quote: string; subject: string; chosenBlockId: string | null };
  /** Wall-clock milliseconds of each shared step, for what the reader waits. */
  timings: { searchMs: number };
  /** The shared calls (the search), with their cost. */
  shared: SharedCall[];
}

export function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function articleSha(meta: Meta, blocks: readonly Block[]): string {
  return sha256(articleWithIds(meta, blocks));
}

/**
 * **Production's dug explain request**, the body `explainStream` hands
 * `runStream` when `dig` is set (src/explain.ts). tests/dig-deeper-eval.test.ts
 * drives the real `explainStream` with a stubbed fetch and checks this equals
 * what it sent, so the copy cannot drift.
 */
export function productionExplainRequest(
  meta: Meta,
  blocks: Block[],
  blockId: string,
  quote: string,
  findings: DigFindings,
  model: string = DIG_DEEPER_MODEL,
): AiRequestBody {
  return {
    model,
    max_tokens: DIG_ANSWER_TOKENS,
    tools: [{ type: "openrouter:web_search", parameters: { max_uses: MAX_SEARCHES, max_results: 5 } }],
    messages: buildExplainMessages(meta, blocks, blockId, quote, findings, null),
  };
}

/** The store and library, injected so this file imports no database at load. */
export interface CaptureDeps {
  loadArticle(slug: string): Promise<{ meta: Meta; blocks: Block[] }>;
  loadGlossary(slug: string): Promise<{ glossary: { entries: { id: string; name: string; aliases: string[] }[] } }>;
  library: NonNullable<Parameters<typeof searchFirst>[0]["library"]>;
  commit: string;
}

/** Refuse before spending: every gold block id and the comment's quote must be in the article. */
export function checkExample(example: Example, blocks: readonly Block[]): void {
  const ids = new Set(blocks.map((b) => b.id as string));
  const missing = example.gold.grounded.flatMap((g) => g.blocks).filter((id) => !ids.has(id));
  if (missing.length > 0) throw new Error(`${example.id}: gold block ids not in the article: ${missing.join(", ")}`);
  if (example.entry === "comment") {
    const block = blocks.find((b) => b.id === example.blockId);
    if (!block) throw new Error(`${example.id}: block ${example.blockId} is not in the article`);
    if (!block.text.includes(example.quote)) throw new Error(`${example.id}: the quote is not verbatim in ${example.blockId}`);
  }
  if (example.entry === "glossary" && !ids.has(example.chosenBlockId)) {
    throw new Error(`${example.id}: chosen block ${example.chosenBlockId} is not in the article`);
  }
}

const articleFor = (meta: Meta) => ({ title: meta.title, author: meta.byline, date: meta.publishedAt });

/**
 * Capture one example. **Spends** (the search step) — call it inside
 * `paidStep`.
 */
export async function captureExample(example: Example, deps: CaptureDeps): Promise<Omit<Capture, "shared">> {
  const article = await deps.loadArticle(example.slug);
  checkExample(example, article.blocks);
  const base = {
    version: CAPTURE_VERSION,
    exampleId: example.id,
    entry: example.entry,
    slug: example.slug,
    capturedAt: new Date().toISOString(),
    commit: deps.commit,
    articleSha256: articleSha(article.meta, article.blocks),
  } as const;

  let blockId: string;
  let quote: string;
  let subject: string;
  if (example.entry === "glossary") {
    let entry = { name: example.term, aliases: [] as string[] };
    if (example.entryId) {
      const { glossary } = await deps.loadGlossary(example.slug);
      const stored = glossary.entries.find((e) => e.id === example.entryId);
      if (!stored) throw new Error(`${example.id}: no glossary entry ${example.entryId}`);
      entry = { name: stored.name, aliases: stored.aliases };
    }
    /* `makeLookUpTerm`'s anchor: the first block using the name or an alias. */
    const anchor = anchorIn(entry, article.blocks);
    if (!anchor) throw new Error(`${example.id}: the article never uses "${entry.name}"`);
    blockId = anchor.blockId;
    quote = anchor.quote;
    subject = entry.name;
  } else {
    blockId = example.blockId;
    quote = example.quote;
    subject = example.quote;
  }
  const started = Date.now();
  const findings = await searchFirst({
    slug: example.slug,
    subject,
    article: articleFor(article.meta),
    context: article.blocks.find((b) => b.id === blockId)?.text,
    library: deps.library,
  });
  const searchMs = Date.now() - started;
  return {
    ...base,
    production: {
      job: "dig-deeper",
      request: productionExplainRequest(article.meta, article.blocks, blockId, quote, findings),
    },
    findings,
    explain: { blockId, quote, subject, chosenBlockId: example.entry === "glossary" ? example.chosenBlockId : null },
    timings: { searchMs },
  };
}

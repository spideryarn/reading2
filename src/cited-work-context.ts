/**
 * **One cited work, as the article gives it** — its details and the passages
 * that cite it, capped, and the page a current quick check matched to it.
 *
 *   citedWorkContext(row, textOf)  → { title, authors, year, why, passages, … }
 *   matchedPageUrlOf(row, find)    → "https://arxiv.org/abs/…" | null
 *
 * What chat's `read_cited_work` (src/read-cited-work.ts) aims the paper read
 * with (src/paper-evidence.ts). Pure: no model call, no database.
 *
 * It was the pure half of Bibliography's *Dig deeper*, named `investigate` in
 * the code, until that went on 2026-12-27 (plan 261227e), and the fingerprint
 * that attached a kept answer to its row went with it.
 */
import type { CitationFind, CitedWork } from "./types.js";
import { WHY_NOT_DESCRIBED } from "./types.js";

/** Each citing passage, in characters. */
export const CITED_WORK_PASSAGE_CAP = 1_200;
/** The first mention's paragraph and up to two more. */
const CITED_WORK_PASSAGES = 3;
/** The reference entry, in characters. */
const CITED_WORK_REFERENCE_CAP = 500;

/** What we say about the work, capped. */
export interface CitedWorkContext {
  title: string;
  authors: string | null;
  year: string | null;
  /** The reference entry as the article gives it, capped. */
  reference: string | null;
  /** The row's link and where it came from. */
  url: string;
  linkFrom: CitedWork["linkFrom"];
  why: string;
  /** The citing passages, in order, each capped. */
  passages: string[];
}

/**
 * The matched page's address, or `null`: the attached lookup must be current,
 * must have identified a page, and must be the lookup stored on this find.
 */
export function matchedPageUrlOf(work: CitedWork, find: CitationFind | null): string | null {
  const lookup = work.lookup;
  if (!lookup || !find?.lookup) return null;
  if (lookup.state !== "assessed" && lookup.state !== "unreadable") return null;
  if (find.lookup.contextHash !== lookup.contextHash || find.lookup.evidenceHash !== lookup.evidenceHash) {
    return null;
  }
  return find.url;
}

type WorkFields = Pick<
  CitedWork,
  "title" | "authors" | "year" | "reference" | "entry" | "url" | "linkFrom" | "why" | "firstCited" | "citedAt"
>;

/** The context for one row, from a block-text lookup. */
export function citedWorkContext(
  work: WorkFields,
  textOf: (blockId: string) => string | undefined,
): CitedWorkContext {
  const ids = [work.firstCited, ...work.citedAt.filter((id) => id !== work.firstCited)];
  const passages: string[] = [];
  for (const id of ids) {
    const text = textOf(id);
    if (text === undefined || text.trim() === "") continue;
    passages.push(text.slice(0, CITED_WORK_PASSAGE_CAP));
    if (passages.length >= CITED_WORK_PASSAGES) break;
  }
  return {
    title: work.title,
    authors: work.authors ?? null,
    year: work.year ?? null,
    /* `entry` is the whole article-owned reference-list entry, including the
       PDF list that has no rendered block. It is stronger identity evidence
       than the shorter citation place. */
    reference: (work.entry ?? work.reference?.quote ?? null)?.slice(0, CITED_WORK_REFERENCE_CAP) ?? null,
    url: work.url,
    linkFrom: work.linkFrom,
    why: work.why ?? WHY_NOT_DESCRIBED,
    passages,
  };
}

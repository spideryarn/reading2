/**
 * **Which stored quick check still belongs to a row, and which page is a cited
 * work** — the pure rules left from Bibliography's *Look it up*.
 * docs/plans/260929g-check-a-cited-paper-supports-the-claim.md
 * § The tweak / 2 and § After the second plan review (R-1…R-7).
 *
 * **Nothing makes a new one.** *Look it up* was the first step of *Dig deeper*,
 * and the call and its judgement went with that on 2026-12-27 (plan 261227e).
 * The rows it kept in `citation_finds` are still attached and drawn, so what
 * decides whether one is current stays exactly as it was:
 *
 * - **A lookup is attached only to the list it was made against (R-4)**: the
 *   context fingerprint covers every capped string the model was sent, the
 *   identity rule that applied, the prompt version and the model, and is
 *   recomputed from the current list at read time. **Changing anything it
 *   hashes hides every stored reading, and no press can make another.**
 *
 * And the title rule live code uses — `titleNamesWork`, in a web note
 * (src/citation-web-note.ts), the paper reader and Reception — with the whole
 * identity rule *Look it up* built on it (R-1, `resultIsTheWork`), which only
 * evals/citation-blurbs-spike.ts still calls:
 *
 * - **The result must be this work**, more strictly than *Find it*'s
 *   link rule (`pageNamesTitle`): a row the article linked by arXiv id needs
 *   that id in the result's URL; one linked by DOI needs the DOI in the URL,
 *   or in the extract *and* a result title that names the work; any other row
 *   needs a title that names the work (`titleNamesWork`, anchored at the start
 *   so "Correction to: <title>" is not the work) plus the first author's
 *   surname or the year where the list has them — the surname alone when the
 *   title was cut short.
 *
 * A stored reading's verdict and `paperDoes` are the AI's reading of a search
 * extract, and each quote was checked by code to be in that extract; neither
 * says the quote *means* what the model says, so they are labelled so.
 *
 * **Imports nothing that calls a model or a database**, so src/store/pg.ts can
 * recompute the fingerprint at read time.
 */
import { createHash } from "node:crypto";

import { firstAuthor } from "./bibliography.js";
import { doiOfUrl } from "./doi-url.js";
import { generationKey } from "./models.js";
import type { CitedWork, SearchEvidence } from "./types.js";
import { WHY_NOT_DESCRIBED } from "./types.js";

/**
 * **The version every stored lookup was last made under; do not bump it.** It
 * is inside the context fingerprint, so a bump detaches every one of them, and
 * nothing can make them again (plan 261227e).
 */
export const CITATION_LOOKUP_VERSION = "citation-lookup/7";

/** R-7: the citing passage sent, in characters. */
export const PASSAGE_CAP = 1_200;
/** The reference entry sent, in characters — *Find it*'s cap, unchanged. */
export const REFERENCE_CAP = 500;
/* --------------------------------------------------------- the context -- */

/** The id the article linked a row by — the one a result must carry to be this work. */
export type LookupAnchor = { kind: "doi" | "arxiv"; id: string } | null;

/**
 * **Exactly what the lookup sent about the work and the article**, capped:
 * what the read-time fingerprint is taken over.
 */
export interface LookupContext {
  title: string;
  authors: string | null;
  year: string | null;
  /** The bibliography entry as the article gives it, ≤ `REFERENCE_CAP`. */
  reference: string | null;
  /** What the article uses the work for — the row's `why`. */
  why: string;
  /** The first mention's block, else the first body block citing it, ≤ `PASSAGE_CAP`. */
  passage: string | null;
  anchor: LookupAnchor;
}

/** A row's identity anchor. `web` is a searched row we found a page for: no anchor. */
export function anchorOf(work: Pick<CitedWork, "url" | "linkFrom">): LookupAnchor {
  /* Decoded: the anchor is looked for in a page's text and its decoded address. */
  const doi = work.linkFrom === "doi" ? doiOfUrl(work.url) : null;
  if (doi !== null) return { kind: "doi", id: doi };
  if (work.linkFrom === "arxiv" && work.url.startsWith("https://arxiv.org/abs/")) {
    return { kind: "arxiv", id: work.url.slice("https://arxiv.org/abs/".length) };
  }
  return null;
}

/**
 * The context for one row, from a block-text lookup — the revision's block texts at
 * read time.
 */
export function lookupContext(
  work: Pick<CitedWork, "title" | "authors" | "year" | "why" | "reference" | "mentions" | "citedAt" | "url" | "linkFrom">,
  textOf: (blockId: string) => string | undefined,
): LookupContext {
  const reference = work.reference ? (textOf(work.reference.blockId) ?? null) : null;
  const passageBlock = work.mentions[0]?.blockId ?? work.citedAt[0];
  const passage = passageBlock ? (textOf(passageBlock) ?? null) : null;
  return {
    title: work.title,
    authors: work.authors ?? null,
    year: work.year ?? null,
    reference: reference ? reference.slice(0, REFERENCE_CAP) : null,
    why: work.why ?? WHY_NOT_DESCRIBED,
    passage: passage ? passage.slice(0, PASSAGE_CAP) : null,
    anchor: anchorOf(work),
  };
}

function hash16(parts: readonly unknown[]): string {
  return createHash("sha256").update(JSON.stringify(parts), "utf8").digest("hex").slice(0, 16);
}

/**
 * **R-4's context fingerprint**: every string sent, the identity rule that
 * applied, the prompt version and the model asked for (not the one that
 * answered: the fingerprint is recomputed at read time, where only the
 * configured model is known).
 *
 * **The model's generation, not its id** (`generationKey`): Sonnet and the
 * high-power Opus hash alike, so switching an article's power does not detach
 * every lookup from it; any other model still hashes differently. The key is
 * the old wire id for both, so existing rows still match. Plan 260930f
 * decision 6, Sol F1.
 */
export function lookupContextHash(context: LookupContext, model: string): string {
  return hash16([
    CITATION_LOOKUP_VERSION,
    generationKey(model),
    context.title,
    context.authors,
    context.year,
    context.reference,
    context.why,
    context.passage,
    context.anchor,
  ]);
}

/* -------------------------------------------------------- the identity -- */

/** Every letter-and-digit run, lower-cased — stopwords kept, since "for" separates two titles. */
export function tokens(value: string): string[] {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‘’'`]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w !== "");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function decoded(url: string): string {
  try {
    return decodeURIComponent(url).toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

/** The first author's surname: "Kaplan, J." and "Jared Kaplan" both give "kaplan". */
export function surnameOf(authors: string | null): string | null {
  const words = tokens(firstAuthor(authors ?? undefined)).filter((w) => w.length > 1);
  return words[words.length - 1] ?? null;
}

/** A four-digit year in the list's `year`, or nothing. */
export function yearOf(year: string | null): string | null {
  return year?.match(/\b(1[5-9]|20)\d{2}\b/)?.[0] ?? null;
}

/** A leading bracketed id, as arXiv search results carry: "[2001.08361] ". */
const BRACKETED_ID_START = /^\s*\[[^\]]*\]\s*/u;
/** A result title the search engine cut short, ending "..." or "…". */
const ELLIPSIS_END = /\s*(?:\.{3}|…)\s*$/u;
/** Where a site's name may follow the title: " | ", " - ", " – ", " — " or ": ". */
const SITE_DELIMITER = /\s[|\-–—]\s|:\s/gu;
/** A site tail after the whole title is at most this many tokens ("Nature", "ScienceDirect"). */
const MAX_SITE_TAIL_TOKENS = 4;
/**
 * Words that make a short tail a notice *about* the work rather than the site
 * it is on ("… - Retraction"). Only in the tail, never the title, so a journal
 * like *Physical Review* is still a site. GPT Sol's N-1, the residue after the
 * start anchor.
 */
const NOTICE_TAIL = new Set([
  "retraction",
  "retracted",
  "erratum",
  "errata",
  "correction",
  "corrigendum",
  "comment",
  "comments",
  "reply",
  "response",
  "addendum",
]);
/** A cut title must still be this many tokens of the work's title… */
const MIN_TRUNCATED_TOKENS = 5;
/** …and at least this share of them. */
const MIN_TRUNCATED_SHARE = 0.5;

function startsWith(have: readonly string[], want: readonly string[]): boolean {
  return want.length > 0 && want.length <= have.length && want.every((w, i) => have[i] === w);
}

/**
 * **How the result's title names the work: `"whole"`, `"truncated"`, or not
 * at all (`null`).** Anchored at the start on both sides, because a page whose
 * title merely *contains* the work's is usually about it rather than it —
 * "Correction to: …", "Comment on …", "Review of …" — and a cut title that is
 * a run from the middle of the work's is not enough either. After dropping a
 * leading bracketed id ("[2001.08361] "):
 *
 * - **whole** — the title is the work's title token for token, or the work's
 *   title, a site delimiter (" | ", " - ", " — ", ": ") and a tail of at most
 *   `MAX_SITE_TAIL_TOKENS` tokens ("… | Nature"). Anything else after it
 *   ("… Revisited") is refused.
 * - **truncated** — the engine cut it short, ending "..." or "…", and what is
 *   left is the work's title from its first token: at least
 *   `MIN_TRUNCATED_TOKENS` tokens and at least half of it ("Scaling laws for
 *   ..." names too many papers). A sibling paper can share that opening, so
 *   the caller also demands the first author's surname.
 */
export function titleNamesWork(pageTitle: string | undefined, workTitle: string): "whole" | "truncated" | null {
  if (!pageTitle) return null;
  const want = tokens(workTitle);
  const title = pageTitle.replace(BRACKETED_ID_START, "");
  if (ELLIPSIS_END.test(title)) {
    const kept = tokens(title.replace(ELLIPSIS_END, ""));
    if (kept.length === want.length && startsWith(kept, want)) return "whole";
    const enough = kept.length >= MIN_TRUNCATED_TOKENS && kept.length >= want.length * MIN_TRUNCATED_SHARE;
    return enough && startsWith(want, kept) ? "truncated" : null;
  }
  const have = tokens(title);
  if (have.length === want.length && startsWith(have, want)) return "whole";
  for (const delimiter of title.matchAll(SITE_DELIMITER)) {
    const head = tokens(title.slice(0, delimiter.index));
    if (head.length !== want.length || !startsWith(head, want)) continue;
    /* The tail may be several delimited parts ("| Proceedings B | The Royal
       Society"), each judged on its own: short, no notice word anywhere, and
       not led by "review" ("- Review" is about the work; "| Physical Review"
       is a journal). A real run lost the Royal Society's own page to one cap
       over the whole tail. */
    const parts = title
      .slice(delimiter.index + delimiter[0].length)
      .split(SITE_DELIMITER)
      .map(tokens);
    const aSite = parts.every(
      (part) =>
        part.length > 0 &&
        part.length <= MAX_SITE_TAIL_TOKENS &&
        !part.some((w) => NOTICE_TAIL.has(w)) &&
        part[0] !== "review" &&
        /* A lone "Reviews" part is a review section ("<title> | Reviews |
           Notre Dame Philosophical Reviews", plan 261025d); "Reviews of
           Modern Physics" is a journal and still a site. */
        !(part.length === 1 && part[0] === "reviews"),
    );
    return aSite ? "whole" : null;
  }
  return null;
}

/**
 * **Is this result the work? (R-1)** Stricter than `pageNamesTitle`, which is
 * `findWorkPage`'s rule for choosing a link. No live caller since plan 261227e;
 * the eval that compares sources of a note still uses it.
 */
export function resultIsTheWork(
  page: SearchEvidence,
  /* Only what identifies the work, so a caller need not invent a `why` and a
     passage. */
  context: Pick<LookupContext, "title" | "authors" | "year" | "anchor">,
): boolean {
  const surname = surnameOf(context.authors);
  const seen = new Set(tokens(`${page.title ?? ""} ${page.excerpt ?? ""}`));
  const surnameSeen = surname !== null && seen.has(surname);
  /* A cut title needs the surname, and the year too where the list has one:
     a same-author sibling sharing the opening words is the case left (N-2). */
  const year = yearOf(context.year);
  const cutTitleBacked = surnameSeen && (year === null || seen.has(year));

  const anchor = context.anchor;
  if (anchor) {
    /* The same id, not merely a prefix of a longer one: 2001.08361 must not
       be found inside 2001.083612. */
    const id = anchor.kind === "arxiv" ? anchor.id.replace(/v\d+$/i, "") : anchor.id;
    const pattern =
      anchor.kind === "arxiv"
        ? new RegExp(`(?<![0-9])${escapeRegExp(id.toLowerCase())}(?![0-9])`)
        : new RegExp(`${escapeRegExp(id.toLowerCase())}(?![a-z0-9-])`);
    if (pattern.test(decoded(page.url))) return true;
    /* A publisher's own page is often named by a short id rather than the
       DOI (nature.com/articles/nature05357 for 10.1038/nature05357), and the
       DOI turns up in the extract instead. The DOI there alone is not enough —
       a citing paper's reference list, or a correction to the work, carries it
       too — so the result's title must name the work as well, and a cut title
       needs the surname. arXiv ids stay URL-only. */
    if (anchor.kind !== "doi" || !pattern.test((page.excerpt ?? "").toLowerCase())) return false;
    const named = titleNamesWork(page.title, context.title);
    return named === "whole" || (named === "truncated" && cutTitleBacked);
  }

  const named = titleNamesWork(page.title, context.title);
  if (named === null) return false;
  /* A cut title could be a sibling sharing the work's opening words and its
     year; only the first author's surname tells them apart. No author, no match. */
  if (named === "truncated") return cutTitleBacked;
  if (!surname && !year) return true;
  return surnameSeen || (year !== null && seen.has(year));
}

/**
 * Pipeline stage 5d — the **glossary**: the terms this piece uses in a
 * non-obvious way, defined from the piece itself.
 *
 * **There is no command line here.** Re-running this stage against one
 * article is a job, not a script:
 *
 *   POST /api/jobs { slug, steps: ["glossary"], force: ["glossary"] }
 *
 * That is the path the pipeline itself takes, so it exercises the store
 * writes — the half that actually breaks. The folder-reading CLI this file
 * used to carry was a second way to do the same thing, and was deleted on
 * 2026-09-01 (docs/project/ingest-queue.md § The pipeline is a list, not a function;
 * docs/plans/260831b-finish-the-database-move.md § sub-stage I).
 *
 * [product-vision.md](docs/project/product-vision.md#where-this-goes-after-granularity-zoom)
 * has listed an *author's glossary* as a thing to build since the beginning.
 * The version this project is an offshoot of built one, and
 * docs/project/original-version/glossary.md is an account of what it got right
 * and the two bugs worth knowing about. Both of those bugs are answered here,
 * in code, and neither answer is the one they shipped:
 *
 *  - **Their extraction timed out on output tokens, not input tokens**, because
 *    every entry carries two explanations. So this asks for a bounded number of
 *    entries per call and appends on a second pass, feeding the existing names
 *    back so the model does not repeat itself. `passes` on the artefact counts
 *    them.
 *  - **Their dedup deleted the more specific term.** It kept whichever of
 *    `nonreductive` and `nonreductive explanation` appeared first in the
 *    document, which in practice threw away the better phrase and left the
 *    matcher hunting for the shorter, wronger one. Their own plan proposed a
 *    richness-scored normaliser instead; it was never built. `dedupe` below is
 *    that normaliser. See its docstring.
 *
 * **It is not part of a plain "add this URL".** `glossary` is in `STEP_ORDER`
 * so it sorts and so the API will accept the name, but `DEFAULT_INGEST_STEPS`
 * in src/pipeline.ts deliberately excludes it: a glossary costs a model call
 * and exists only for articles somebody asks for one for. Greg, 2026-08-25:
 * a button, on demand.
 *
 * **Nothing here marks up the prose on the model's initiative.** The original
 * put a dotted underline and a small book icon on every term, inline, on every
 * article. That is the prose acquiring marks the author did not write, which is
 * the small version of what product-vision.md § Principles refuses. The glossary is a
 * list you open; the underlines appear in the article only while the reader has
 * a term selected. See docs/project/glossary.md.
 */

import type Anthropic from "@anthropic-ai/sdk";
import path from "node:path";
import { partsOf } from "./arc.js";
import type { Article } from "./article-input.js";
import { mintUniqueId } from "./ids.js";
import { finishedText, streamMessage } from "./messages-stream.js";
import { effortFor, generatorFor, type ModelPower } from "./models.js";
import { anthropicCallFailed } from "./anthropic-call.js";
import { articleFingerprint, type BlockFingerprint, type MetaFingerprint } from "./source-hash.js";
import { occurrencesOf, orderByFirstUse, type TextBlock } from "./glossary-occurrences.js";
import { budgetFor } from "./token-budget.js";
import { parseJsonAnswer, readJsonOrNull } from "./parse-json.js";
import {
  assertNoBlockIdEnums,
  validateAnthropicJsonSchema,
  withMessagesJsonSchema,
} from "./messages-structured-output.js";
import { articleText } from "./article-prompt.js";
import { articleWordCounts, isBodyEvidence } from "./block-policy.js";
import { PROFILE_RULES, hashProfile, profileSection } from "./profile.js";
import { plainWords } from "./plain-words.js";
import { paperwork } from "./paperwork.js";
import {
  type DifficultyCentralityDrops,
  noDifficultyCentralityDrops,
  scoreCounting,
} from "./score-fields.js";
import type {
  Block,
  BlockId,
  Glossary,
  GlossaryEntry,
  GlossaryKind,
  Tree,
} from "./types.js";
import type { ArtifactStore } from "./store/artifacts.js";

/**
 * Bumped whenever the prompt changes in a way that changes what an entry *is*.
 *
 * `glossary/2`, 2026-08-26: one blended `gloss` became `senseHere` and
 * `background` — see docs/plans/260826d-glossary-entries-worth-reading.md. Bumping it
 * is what marks every existing glossary stale, which is not a side effect but
 * the migration: the panel says so at the top and offers "Find them again".
 *
 * `glossary/5`, 2026-09-26: entries are written for a reader from outside the
 * field — no second hard word, the plain meaning first, plainer meaning equally
 * specific — with worked BAD/GOOD pairs for the register and provenance split. Greg,
 * SPIDERYARN-READING2-44: *"the glossary as well especially should explain in
 * simpler language."* docs/plans/260926a-plainer-summaries-and-glossary.md.
 *
 * `glossary/6`, 2026-09-28: a reader who has described their own background is
 * pitched to instead of the outside-the-field default, and SYSTEM gained the
 * shared plain-words core, `plainWords()` from src/plain-words.ts. `glossary/5`
 * had reached main. Plan 260926a § Stages 2–3.
 *
 * Exported so tests can assert against the current value rather than pin a
 * literal that has to be edited on every bump — a fixture that hardcodes the
 * version tests the fixture.
 *
 * `glossary/7`, 2026-10-02: the request gained `GLOSSARY_OUTPUT_SCHEMA`; the
 * prompt text is unchanged.
 *
 * `glossary/8`, 2026-10-03: the prompt gained the shared paperwork section,
 * `paperwork("pick")` from src/paperwork.ts (Greg, 2026-10-01, spya-k930hy;
 * docs/plans/261003d-paperwork-in-every-whole-piece-mode.md).
 *
 * `glossary/9`, 2026-10-03: a work the piece only cites is not a term, and a
 * citation is never an alias (Greg, spya-zn97q5: *"I don't think the glossary
 * should include citations. That's what citations are for."*
 * docs/plans/261003o-glossary-keeps-cited-works-out-citations-are-not-terms.md).
 *
 * `glossary/10`, 2026-10-22: a name the piece drops once, in passing, earns an
 * entry; the count follows the length past twenty (`MAX_ENTRIES`); and a long
 * piece is worked through part by part (Greg, spya-e5t77w, on *Torricelli*:
 * *"the glossary should include stuff like Torricelli"*;
 * docs/plans/261022f-explain-this-and-a-glossary-that-scales-with-length.md).
 */
export const PROMPT_VERSION = "glossary/10";

/**
 * The most entries one call may return, and the reason it is not twenty any more.
 *
 * **Twenty was their number, and it was arrived at by a production outage rather
 * than by taste.** Their extraction hit 504s, and the cause was the size of the
 * answer, not the size of the article: every entry carries a short definition
 * and a longer explanation, so the output grows with the entry count and
 * nothing else. Capping the answer and paginating the work was the fix —
 * docs/project/original-version/glossary.md § Bug one.
 *
 * **Twenty here was a fixed cap on a list that ought to scale with its input**,
 * and on a book it was silently thin: Rovelli's *The Order of Time*, 38,000
 * words, got 21 entries, one per 1,800 words where an essay gets one per 400,
 * and the name Greg stopped at was not among them (spya-e5t77w, 2026-10-21;
 * docs/plans/261022f-explain-this-and-a-glossary-that-scales-with-length.md).
 * What made twenty necessary over there is answered here another way: the call
 * streams, and its budget is sized from the count (`answerTokens` in
 * `generateGlossary`, src/token-budget.ts), so a long answer is paid for
 * rather than cut off. Measured on that book: asked for 96, it returned 70 in
 * 6,300 output tokens and 38 seconds, against 340 a term budgeted.
 *
 * It is still a ceiling, and **the job's deadline is what sets it**, not the
 * response ceiling. This call has no clock of its own; it runs inside the
 * job's 740 s self-abort (`LEASE_MS - DEADLINE_MARGIN_MS`, src/jobs.ts). A
 * call that used every token it was allowed, at `STREAM_TOKENS_PER_SECOND`,
 * must finish inside that, or a long, valid answer is thrown away unread:
 * 80 × 340 + 600 answer tokens plus the thinking headroom is about 714 s.
 * tests/glossary.test.ts pins it (GPT Sol's code review, C1). Past about
 * 32,000 words the density falls below one per 400, and *Find more* is the
 * way on.
 */
export const MAX_ENTRIES = 80;

/**
 * The fewest a *Find more* on a long piece asks for. Twenty, the old cap: what
 * a press of the button has always added at most, and "a bunch more" (Greg,
 * 2026-10-04, spya-try2v7) on a list that is already as long as its piece.
 */
export const FIND_MORE_FLOOR = 20;

/** The kinds we accept. Anything else the model invents becomes `other`. */
const KINDS: ReadonlySet<string> = new Set<GlossaryKind>([
  "person", "place", "organization", "event", "work", "concept", "term", "other",
]);

/**
 * How many entries to ask for.
 *
 * One per ~400 words, which on a normal essay lands somewhere in the low teens,
 * clamped at both ends. The floor stops a 600-word post being asked for two
 * terms and padding to reach them; the ceiling is `MAX_ENTRIES` and the reason
 * for it is above. "Up to", always: the prompt says fewer is fine.
 *
 * `existing` is how many the list already has, for *Find more*. It asks for
 * what the length still wants, `target - existing`, but never fewer than one
 * press always asked for, so where the target is at most twenty it is exactly
 * what it was before, and on a book written by the old
 * twenty-term rule it is the rest of the book's worth in one press.
 */
export function suggestedCount(words: number, existing = 0): number {
  const target = Math.min(MAX_ENTRIES, Math.max(6, Math.round(words / 400)));
  if (existing === 0) return target;
  return Math.min(MAX_ENTRIES, Math.max(Math.min(FIND_MORE_FLOOR, target), target - existing));
}

/**
 * A term reduced to the form two spellings of it have in common.
 *
 * Used only as a **comparison key** — nothing normalised here is ever shown or
 * stored. Case, curly quotes, runs of whitespace and edge punctuation are the
 * four ways the model returns "the same" term twice, and all four are noise.
 *
 * What it deliberately does **not** do is strip a leading "the", or stem, or
 * singularise. Each of those merges pairs that are genuinely different terms in
 * some article somewhere, and an over-eager normaliser is its own bug: their
 * first attempt merged entities that merely shared a synonym and silently lost
 * legitimate ones. Both directions fail quietly, so this one errs towards
 * keeping two entries that a person would have merged, which the reader can see
 * and a lost entry is not.
 */
export function normaliseTerm(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
    .trim();
}

/**
 * How specific a name is — **the tie-break their plan specified and never
 * shipped.**
 *
 * Words first, then characters. `nonreductive explanation` beats
 * `nonreductive`; `United States of America` beats `America`.
 *
 * The rule this replaces was "keep whichever came first in the document", and
 * it is worth being precise about why that was not merely arbitrary: it was
 * *systematically* wrong. A general term is nearly always introduced before the
 * specific phrase built on it, so first-wins does not pick randomly between the
 * two — it reliably picks the vaguer one, and then the matcher underlines the
 * wrong words for the rest of the article.
 *
 * > **"Keep the first one" is not a tie-break, it's a coin toss.** It looked
 * > reasonable and it systematically destroyed the better data. Every dedup
 * > rule should be justified by what it keeps, not by what's convenient to
 * > write.
 * >
 * > — docs/project/original-version/glossary.md
 */
export function richness(name: string): [number, number] {
  const trimmed = name.trim();
  return [trimmed.split(/\s+/).filter(Boolean).length, trimmed.length];
}

function richer(candidate: string, incumbent: string): boolean {
  const [aw, ac] = richness(candidate);
  const [bw, bc] = richness(incumbent);
  if (aw !== bw) return aw > bw;
  return ac > bc;
}

/**
 * A URL we are willing to put in an `href`, or nothing.
 *
 * **This is a security check, not a tidy-up.** The panel renders `url` as a
 * link, and the string came out of a language model, so `javascript:alert(1)`
 * is a script injection with a very short path: model → JSON → `<a href>`. Two
 * schemes are allowed and everything else — `javascript:`, `data:`, `file:`,
 * and anything that will not parse at all — is dropped rather than shown
 * broken. docs/project/security.md § Two untrusted parties now has a third, and
 * this is where it is answered.
 *
 * Their record validated this too, with Zod's `.url()`, which accepts
 * `javascript:` — it only checks that the string parses as a URL. Copying the
 * field without copying the scheme check would have been the easy mistake.
 */
export function safeUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.trim().length === 0) return undefined;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

/**
 * **The scores the prompt required, and did not get. Counts of FIELDS.**
 *
 * The validator and its counter live in src/score-fields.ts since 2026-09-29,
 * when the FAQ started asking for the same two scores; the reasoning — *absent*
 * versus *rejected*, counted in `toEntries` before `dedupe` can borrow a missing
 * score off a duplicate, and never on the artefact — is there. The glossary
 * prompt REQUIRES both, so `*Absent` here is the model disobeying rather than
 * taking an offer. The twin is `QuoteScoreDrops` in src/quotes.ts.
 */
export type GlossaryScoreDrops = DifficultyCentralityDrops;

/** A fresh set. One per run, threaded by hand so nothing sums two runs. */
export const noGlossaryScoreDrops = noDifficultyCentralityDrops;

/** One entry as the model returns it, before any of it has been believed. */
interface RawEntry {
  name?: unknown;
  kind?: unknown;
  aliases?: unknown;
  senseHere?: unknown;
  background?: unknown;
  /* `glossary/1`'s two prose fields. Still read, because a model told to write
     the new shape occasionally writes the old one — the name it was trained on
     is a strong prior — and an entry is more useful in the wrong field than
     dropped. `toEntries` maps them on: `gloss` was a blend of the two new
     fields, and the honest place to put a blend is the one that claims less. */
  gloss?: unknown;
  detail?: unknown;
  url?: unknown;
  difficulty?: unknown;
  centrality?: unknown;
  fromOutside?: unknown;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Is this name or alias a citation written with "et al."?
 *
 * **A cited work is not a term**: Bibliography lists those (Greg, 2026-10-03,
 * spya-zn97q5, on an entry named "Saha et al."). The prompt is what tells a
 * citation from a work the piece discusses, and it is only a request. This is
 * a mechanical backstop for the reported author-label shape, so `toEntries`
 * drops it whatever the model did. A standalone "et al." survives; a longer
 * real phrase containing "word et al." can be a false positive, the trade-off
 * the plan accepts to make "Saha et al." impossible. Author-and-year names
 * ("Stenhoff (1999)") are left to the prompt: in code they cannot be told from
 * "Blade Runner (1982)". As an alias the same shape is dropped, by
 * `withoutBracketedYear` above, where it costs nothing. docs/project/glossary.md § A cited work is not a term.
 */
/**
 * The alias without a trailing year in brackets, "Stenhoff (1999)" to
 * "Stenhoff" and "Brand (1923, 2010)" to "Brand", or `null` when it has none.
 *
 * `toEntries` drops such an alias **only when that bare form is already the
 * entry's name or another of its aliases**, and that is what makes it safe
 * where `citesByEtAl`'s note above says the shape cannot be judged. Every alias
 * is underlined in the prose, so "Stenhoff (1999)" put a glossary mark on a
 * citation, and dropping it loses nothing because "Stenhoff" already matches.
 * "Apollo 11 (1969)" with no bare form beside it is the only way to find its
 * entry, so it stays, whatever it looks like (GPT Sol, round 2, C2). Added with
 * `glossary/10`, whose passing-name rule let these back in on a
 * citation-dense review (plan 261022f § Results).
 */
export function withoutBracketedYear(value: string): string | null {
  const match = /^(.*\S)\s*\(\s*\d{4}[a-z]?(?:\s*[,;–-]\s*\d{4}[a-z]?)*\s*\)\s*$/.exec(value);
  return match?.[1] ?? null;
}

export function citesByEtAl(value: string): boolean {
  /* Some text before it, so an entry named only for the abbreviation, or a
     work titled exactly "Et Al.", survives (GPT Sol's plan review, finding 1). */
  return /\S\s+et\.?\s+al\b/i.test(value);
}

/**
 * Turn what the model said into entries, believing as little of it as possible.
 *
 * **The drop rule is a name and at least one line of prose.** It used to be a
 * name and a `gloss`, and the change is forced rather than chosen: from
 * `glossary/2` on, either prose field may legitimately be absent — a coinage
 * needs no `background`, and a person simply quoted needs no `senseHere`, which
 * is the entire fix for the entry that prompted the rewrite. What cannot be
 * absent is *both*, because an entry with a name and nothing else says nothing
 * at all.
 *
 * Everything else degrades to a default rather than failing the batch. Thirty
 * good entries must not be lost because one came back with `centrality: "high"`.
 *
 * **A `glossary/1` answer still lands somewhere.** The model is asked for the
 * new fields and sometimes writes the old ones anyway; `gloss` is mapped to
 * `background` and `detail` is appended to it. `background` and not
 * `senseHere`, deliberately: the old `gloss` was a blend of the two, and the
 * panel labels `senseHere` "in this piece" — putting a blend there would
 * attribute the model's own knowledge to the article, which is the one
 * direction of error this design is built to avoid.
 */
function toEntries(
  raw: RawEntry[],
  taken: Set<string>,
  scores: GlossaryScoreDrops,
): GlossaryEntry[] {
  const out: GlossaryEntry[] = [];
  for (const item of raw) {
    /* **Per element, before any field is touched.** The salvage this function
       advertises — thirty good entries must not be lost because one came back
       wrong — only ever covered malformed *fields inside* an object. A `null`
       or a bare string in the array threw on the first property read and took
       the whole batch with it, which is the failure the docstring promises does
       not happen. Found in review. */
    if (!item || typeof item !== "object") continue;
    const name = text(item.name);
    const senseHere = text(item.senseHere);
    /* The old shape, folded in rather than dropped — see the docstring. Joined
       with a space and not a newline: nothing renders these as blocks, and a
       newline inside a paragraph is invisible in the panel and mangled in a
       `title` attribute. */
    const background = [text(item.background), text(item.gloss), text(item.detail)]
      .filter(Boolean)
      .join(" ");
    if (!name || (!senseHere && !background)) continue;
    if (citesByEtAl(name)) continue;

    const kindText = text(item.kind).toLowerCase();
    const kind = (KINDS.has(kindText) ? kindText : "other") as GlossaryKind;

    /* Aliases that repeat the name buy nothing — `termPattern` already includes
       the name — and an alias that is only the name in different case would
       make the panel look like it is stuttering. Compared on the normalised
       key, kept in the model's own spelling. */
    const seen = new Set<string>([normaliseTerm(name)]);
    const aliases: string[] = [];
    const given = (Array.isArray(item.aliases) ? item.aliases : []).map(text);
    /* Every form the model gave, for `withoutBracketedYear`: the bare form may
       come after the bracketed one in the list. */
    const forms = new Set([name, ...given].map(normaliseTerm));
    for (const value of given) {
      const key = normaliseTerm(value);
      const bare = withoutBracketedYear(value);
      if (!key || seen.has(key) || citesByEtAl(value)) continue;
      if (bare !== null && forms.has(normaliseTerm(bare))) continue;
      seen.add(key);
      aliases.push(value);
    }

    const url = safeUrl(item.url);
    const difficulty = scoreCounting(
      item.difficulty,
      scores,
      "difficultyAbsent",
      "difficultyRejected",
    );
    const centrality = scoreCounting(
      item.centrality,
      scores,
      "centralityAbsent",
      "centralityRejected",
    );

    out.push({
      id: mintUniqueId(taken),
      name,
      kind,
      aliases,
      ...(senseHere ? { senseHere } : {}),
      ...(background ? { background } : {}),
      ...(url ? { url } : {}),
      ...(difficulty === undefined ? {} : { difficulty }),
      ...(centrality === undefined ? {} : { centrality }),
      blocks: [],
    });
  }
  return out;
}

/**
 * What a second pass appends to, or null for a fresh start.
 *
 * **One expression, and it has been wrong once**, which is why it is a named
 * function with tests rather than a ternary inside a 120-line call — the
 * docstring on `generateGlossary` has pointed at "`existingFor` below" since
 * before there was one.
 *
 * A glossary whose `sourceHash` no longer matches describes a piece that no
 * longer exists, so its entries are about text that has moved and appending to
 * them would produce a list half-describing each. That one is a real refusal.
 *
 * **A glossary written by an older prompt was refused too, until 2026-10-04**.
 * Since then `appendableVersion` accepts the range whose shape and source-hash
 * history are safe to mix; it has the rule and Greg's words. What follows is
 * why `glossary/1` is refused, and it is still the reason: it took three goes
 * to get right. Refusing on its own was a data-loss bug: null here means
 * `buildGlossary` gets no previous entries, so `taken` is empty and every id is
 * re-minted — every `?term=` link the reader holds goes dead, every stored
 * lookup is orphaned — while the file is overwritten and `passes` resets to 1,
 * so nothing anywhere says it happened, behind a button labelled "Find more
 * terms".
 *
 * The obvious fix was to append anyway after translating the old entries, and
 * it is worse. Appending means `renderPrompt` hands the model a FORBIDDEN list
 * naming every term already present, so it never rewrites them — and the result
 * is stamped with the current version while the original weak entries survive
 * under labels that do not describe them. Certified rather than replaced.
 *
 * So: refuse here, and inherit the identity next door. `idsByTerm` is the half
 * that was missing. See docs/plans/260826d-glossary-entries-worth-reading.md
 * § What review caught.
 *
 * **A glossary written from a different reader profile is refused for the same
 * reason**, and this one is easy to get wrong by fixing it somewhere else.
 * `isStale` is not the gate here — this function is — so folding the profile
 * into `isStale` and stopping would have left the top-up path untouched: new
 * profiled terms appended to old unprofiled ones, and the whole list then
 * stamped with the new hash. A lie about provenance, written by us, into a
 * file. Refusing sends it down the rewrite path instead, where `idsByTerm`
 * keeps the reader's `?term=` links alive across the change. Found by GPT Sol's
 * review of docs/plans/260826t-reader-profile.md, 2026-08-26.
 *
 * Note this is a stricter test than `profileIsStale`: there, a reader who has
 * cleared their profile is not told anything changed. Here any difference
 * matters, in either direction — the
 * question is not "should we warn them" but "may these two lists be merged",
 * and entries written for a physicist may not be merged with entries written
 * for nobody in particular.
 */
export function existingFor(
  onDisk: Glossary | null,
  sourceHash: string,
  /** The profile the *incoming* run will use, hashed — or null for none. */
  profileHash: string | null = null,
): Glossary | null {
  if (!onDisk || onDisk.sourceHash !== sourceHash) return null;
  if (!appendableVersion(onDisk.version)) return null;
  /* `?? null` so that a list written before the field existed compares equal to
     one written without a profile. Those two really are the same thing to
     merge: neither was written for anybody in particular. */
  if ((onDisk.profileHash ?? null) !== profileHash) return null;
  return onDisk;
}

/**
 * **May a list this prompt version wrote be added to by today's prompt?** One
 * predicate for `existingFor` (the run) and `panelRunKind` (the label), so the
 * button cannot say *Find more* over a run that rewrites.
 *
 * Until 2026-10-04 the test was equality with `PROMPT_VERSION`, and the prompt
 * had been bumped five times in eight days — so on most of the shelf the one
 * run button replaced the list. Greg, 2026-10-04 (spya-try2v7): *"In glossary,
 * there's a find terms again button. I don't know what that does. I want a
 * find more button that finds a bunch more."*
 * docs/plans/261004f-glossary-find-more-always-adds-across-prompt-versions.md.
 *
 * **From `glossary/4` up to the current one.** The entry shape has not changed
 * in that range: what moved is the register, who the entry is pitched to, and
 * which things earn one. So an older entry beside a newer one is uneven, not
 * wrong, and no label on it lies — which was the objection to appending onto
 * `glossary/1`, and still is.
 *
 * - **Below 4 refuses.** `glossary/1` is another shape (one blended `gloss`).
 *   `glossary/2` and early `glossary/3` were stamped with a blocks-only
 *   `sourceHash`, so they fail `existingFor`'s source test first anyway. The
 *   hash changed midway through version 3 without a version bump, so a `/3`
 *   stamp cannot prove which hash it carries; version 4 is the first safe
 *   floor (docs/project/glossary.md § Staleness, and the force cascade). GPT
 *   Sol's plan review, F3.
 * - **Newer than this build refuses**, as it always has: in a rollback an
 *   older writer must not vouch for, or merge field by field with, entries
 *   from a prompt it does not know (F4).
 * - **Unreadable refuses.**
 *
 * The mixed list is stamped with the current version and says where its oldest
 * entries came from: `Glossary.oldestVersion`, written by `buildGlossary`.
 */
export function appendableVersion(version: string): boolean {
  const stored = versionNumber(version);
  const current = versionNumber(PROMPT_VERSION);
  return (
    stored !== null && current !== null && stored >= FIRST_APPENDABLE_VERSION && stored <= current
  );
}

/** `glossary/4`: the first version guaranteed to carry today's entry shape and source hash. */
const FIRST_APPENDABLE_VERSION = 4;

function versionNumber(version: string): number | null {
  const match = /^glossary\/(\d+)$/.exec(version);
  return match ? Number(match[1]) : null;
}

/**
 * The hash a run stamps for the profile it was handed — `null` for none.
 *
 * Its own function so the run (`generateGlossary`) and the page that predicts
 * it (`glossaryRunKind`) cannot map "no profile" two different ways.
 */
export function runProfileHash(profile: string | null): string | null {
  return profile ? hashProfile(profile) : null;
}

/**
 * **What the next run will do with the list it finds**, said before the press —
 * docs/plans/261001i-glossary-undo-find-more-and-say-append-or-rewrite-in-metadata.md § 3.
 *
 * `existingFor` read for a person rather than for the stage: `append` is a
 * *Find more terms*, `rewrite` writes a new list in place of this one (and
 * `idsByTerm` keeps the ids it can), `first` is there being none. `null` is
 * *we cannot tell* — no fingerprint, because there is no tree or no blocks.
 *
 * Built **on** `existingFor` rather than beside it, so the page and the run
 * cannot reach two verdicts. The inputs have to be the run's too: the source is
 * `articleFingerprint`, and the profile is the rendered string the job will
 * carry — for Metadata's press, `resolveProfile` in src/routes.ts, which is
 * `renderProfile` over the reader's two boxes. tests/glossary-run-kind.test.ts.
 */
export function glossaryRunKind(
  onDisk: Glossary | null,
  sourceHash: string | null,
  profile: string | null,
): "first" | "append" | "rewrite" | null {
  if (!onDisk) return "first";
  if (sourceHash === null) return null;
  return existingFor(onDisk, sourceHash, runProfileHash(profile)) ? "append" : "rewrite";
}

/**
 * **What the glossary panel's own run button will do** — append or rewrite —
 * for its label: *Find more* or *Write a new list*. Plan 261003c § 1; the
 * second label and the version rule are plan 261004f.
 *
 * The same three tests as `existingFor`, read off what the glossary read
 * already has: `stale` is the source test (`isStale` compares the same
 * fingerprint `existingFor` does), `appendableVersion` is the prompt test
 * (not `outdated`: since plan 261004f an appendable older prompt's list is
 * added to), and the profile test is against **the press's** profile, which is
 * not Metadata's.
 * The panel's press keeps the list's own setting (`more(profiled)` in
 * src/web/GlossaryPanel.tsx): a plain list is run plainly, so it matches; a
 * list written for a profile is run with today's, so it matches only if today's
 * hashes the same — and not if the reader has changed it **or cleared it**,
 * which `profileChanged` deliberately does not count (src/profile.ts §
 * `profileIsStale`). GPT Sol's plan review of 261003c, P1.
 *
 * `nowHash` is the hash of the reader's current profile, or null for none.
 */
export function panelRunKind(
  found: { glossary: Glossary; stale: boolean },
  nowHash: string | null,
): "append" | "rewrite" {
  const recorded = found.glossary.profileHash ?? null;
  const pressHash = recorded === null ? null : nowHash;
  return found.stale || !appendableVersion(found.glossary.version) || recorded !== pressHash
    ? "rewrite"
    : "append";
}

/**
 * The ids an older list already spent, keyed by every name it answers to.
 *
 * **This is the half that was missing**, and its absence is what made refusing
 * to append look like a data-loss bug. Refusing was right: a `glossary/1` entry
 * holds one blended field that no `glossary/2` label can honestly describe, and
 * *appending* to it means the model is handed a FORBIDDEN list naming that term
 * — so it never rewrites it, `buildGlossary` stamps the result `glossary/2`,
 * the outdated banner goes away, and the original weak entry survives wearing a
 * "background" label whose tooltip says the article did not say it. The bad
 * entry gets certified rather than replaced. That is worse than the badge it
 * replaced, and it is exactly what "Find them again" promises not to do.
 *
 * So: regenerate the prose, and inherit the **identity**. A fresh entry that
 * answers to a name the old list knew keeps the old id, which is what a
 * `?term=` link addresses and what a stored lookup is keyed by
 * (src/glossary-lookups.ts). Names are display, ids are identity — the same
 * rule `merge` follows.
 *
 * Aliases are indexed as well as names, and first writer wins, so an alias
 * already owned by an earlier entry does not silently change hands.
 *
 * **The entry's `addedAt` travels with its id** — `InheritedEntry`.
 */
export function idsByTerm(onDisk: Glossary | null): Map<string, InheritedEntry> {
  const out = new Map<string, InheritedEntry>();
  if (!onDisk) return out;
  for (const entry of onDisk.entries) {
    /* One object per entry, shared by every name it answers to. */
    const inherited: InheritedEntry = {
      id: entry.id,
      ...(entry.addedAt === undefined ? {} : { addedAt: entry.addedAt }),
    };
    for (const term of [entry.name, ...entry.aliases]) {
      const key = normaliseTerm(term);
      if (key && !out.has(key)) out.set(key, inherited);
    }
  }
  return out;
}

/**
 * What a rewritten entry takes from the one it replaces: **its id, and when it
 * was first added.** `InheritedQuote` in src/quotes.ts, for the same reason.
 *
 * The two travel together because they are the same claim — "this is the entry
 * the reader already had". A rewrite that kept the id and stamped today would
 * say a term found on Monday was found on Tuesday.
 *
 * **Absence is preserved, not filled.** An old entry with no `addedAt` hands on
 * no `addedAt`: we do not invent a time for something that was already there.
 */
export interface InheritedEntry {
  id: string;
  addedAt?: string;
}

/**
 * Give a fresh entry the id the old list used for the same term, and the time
 * that entry was added.
 *
 * Only ever runs on a **rewrite** — a list whose prose is being regenerated
 * because the prompt that wrote it has moved on. Two fresh entries cannot claim
 * the same old id, so the first one to match wins and the second keeps the id
 * it was minted with — and this run's time.
 */
function inheritIds(
  fresh: GlossaryEntry[],
  inherit: Map<string, InheritedEntry> | null,
): GlossaryEntry[] {
  if (!inherit || inherit.size === 0) return fresh;
  const used = new Set<string>();
  return fresh.map((entry) => {
    for (const term of [entry.name, ...entry.aliases]) {
      const old = inherit.get(normaliseTerm(term));
      if (old && !used.has(old.id)) {
        used.add(old.id);
        /* The fresh entry's own `addedAt` (this run's) is taken off first, so
           an old entry that had none still has none — `InheritedEntry`. */
        const kept: GlossaryEntry = { ...entry, id: old.id };
        delete kept.addedAt;
        if (old.addedAt !== undefined) kept.addedAt = old.addedAt;
        return kept;
      }
    }
    return entry;
  });
}

/**
 * Merge two entries for the same thing, keeping the **richer name**.
 *
 * The id is always the incumbent's, even when the challenger's name wins. A
 * `?term=` link and a selected term in the panel both address an entry by id,
 * so an id that changes when a later pass finds a better name for the same
 * thing would break the reader's link to say the word slightly differently.
 * Names are display; ids are identity.
 *
 * **`addedAt` is the incumbent's too, and so is its absence** — it goes with
 * the id, not with the name or the prose. An incumbent stored before the field
 * existed stays without one even when the challenger has a time: the entry was
 * already there, and the challenger's time is when it was found *again*.
 */
function merge(incumbent: GlossaryEntry, challenger: GlossaryEntry): GlossaryEntry {
  const swap = richer(challenger.name, incumbent.name);
  const winner = swap ? challenger : incumbent;
  const loser = swap ? incumbent : challenger;

  const seen = new Set<string>([normaliseTerm(winner.name)]);
  const aliases: string[] = [];
  // The loser's own name becomes an alias of the winner. That is the whole
  // point: nothing is discarded, the vaguer phrase goes on finding its
  // occurrences in the prose, and it does so under the better heading.
  for (const alias of [...winner.aliases, loser.name, ...loser.aliases]) {
    const key = normaliseTerm(alias);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    aliases.push(alias);
  }

  /* **The prose moves as a bundle, not field by field**, and this is the third
     rule this line has had. Two reviewers argued against the second one and
     they were right.

     Field-by-field `winner.x ?? loser.x` threw nothing away, which is why it
     looked right, and it broke the design in two ways. The prompt now makes
     **absence a signal** — "LEAVE THIS FIELD OUT rather than restate the page.
     An absent field is a real answer" — so filling a gap the winner left on
     purpose overrides a judgment with a hole. And it could pair the loser's
     `senseHere` with the winner's `background`, so the "in this piece" section
     described a different entry from the heading above it. With one blended
     `gloss` neither was possible.

     Taking the whole bundle from whichever entry has any prose keeps an entry
     internally coherent: one voice, one judgment about what was worth saying.
     The cost is real and is the reason this was argued about — when the winner
     has only a `background` and the loser has the only `senseHere`, that
     `senseHere` goes. It goes because the alternative is an entry that claims
     the article means something, in a section labelled as coming from the
     article, on the authority of a name that lost. */
  const hasProse = (e: GlossaryEntry) =>
    e.senseHere !== undefined || e.background !== undefined;
  const prose = hasProse(winner) ? winner : hasProse(loser) ? loser : winner;
  const senseHere = prose.senseHere;
  const background = prose.background;
  const url = winner.url ?? loser.url;
  const difficulty = winner.difficulty ?? loser.difficulty;
  const centrality = winner.centrality ?? loser.centrality;
  /* `glossary/1` fields. `toEntries` no longer produces them and the append
     gate no longer lets an old list meet a new one, so in practice this runs
     over two old entries or over none — carried anyway, because the cost is
     three lines and the failure it prevents is an old entry coming back from a
     merge with all of its prose gone. */
  const gloss = winner.gloss ?? loser.gloss;
  const detail = winner.detail ?? loser.detail;

  return {
    id: incumbent.id,
    name: winner.name,
    kind: winner.kind === "other" ? loser.kind : winner.kind,
    aliases,
    ...(senseHere ? { senseHere } : {}),
    ...(background ? { background } : {}),
    ...(gloss ? { gloss } : {}),
    ...(detail ? { detail } : {}),
    ...(url ? { url } : {}),
    ...(difficulty === undefined ? {} : { difficulty }),
    ...(centrality === undefined ? {} : { centrality }),
    // Either half drawing on outside knowledge keeps the merged entry marked.
    // Only ever true of `glossary/1` entries; kept so a merge between two of
    // them does not quietly clear a badge the panel is still rendering.
    ...(winner.fromOutside || loser.fromOutside ? { fromOutside: true } : {}),
    /* By hand, because this object is built field by field and a field nobody
       names is a field dropped. Never `?? challenger.addedAt`. */
    ...(incumbent.addedAt === undefined ? {} : { addedAt: incumbent.addedAt }),
    blocks: [],
  };
}

/**
 * Collapse entries that name the same thing.
 *
 * **The rule, stated by what it keeps rather than by what is convenient:**
 *
 *  1. Two entries collide when their names normalise the same, or when one's
 *     **name** matches the other's **alias**.
 *  2. Two entries that merely **share an alias** do NOT collide. That was
 *     their first attempt, and it was too aggressive — legitimate entries that
 *     happened to share a synonym were being discarded, quietly.
 *  3. When they do collide, the **richer name wins** and the poorer becomes an
 *     alias of it, carrying its own aliases across. Nothing is thrown away.
 *
 * Rules 1 and 2 are theirs — the narrower fix they actually shipped, and it is
 * right. Rule 3 is the one their plan wrote down and never built, and it is the
 * half that matters: without it, 1 and 2 still systematically destroy the more
 * specific phrase, they just do it less often.
 *
 * Order is preserved, and it is load-bearing for a second pass: the entries
 * already on disk go in first, so they hold their ids and their positions, and
 * a fresh entry either joins the end or is folded into one of them.
 */
export function dedupe(entries: GlossaryEntry[]): GlossaryEntry[] {
  const out: GlossaryEntry[] = [];
  const byName = new Map<string, number>();
  const byAlias = new Map<string, number>();

  const index = (entry: GlossaryEntry, at: number): void => {
    byName.set(normaliseTerm(entry.name), at);
    for (const alias of entry.aliases) {
      const key = normaliseTerm(alias);
      // First writer wins, so an alias already owned by an earlier entry does
      // not silently change hands and pull a later merge towards the wrong one.
      if (key && !byAlias.has(key)) byAlias.set(key, at);
    }
  };

  for (const entry of entries) {
    const nameKey = normaliseTerm(entry.name);
    let hit = byName.get(nameKey) ?? byAlias.get(nameKey);
    if (hit === undefined) {
      // This entry's aliases against existing *names* only — never against
      // existing aliases. See rule 2.
      for (const alias of entry.aliases) {
        const found = byName.get(normaliseTerm(alias));
        if (found !== undefined) {
          hit = found;
          break;
        }
      }
    }
    if (hit === undefined) {
      out.push(entry);
      index(entry, out.length - 1);
      continue;
    }
    const merged = merge(out[hit] as GlossaryEntry, entry);
    out[hit] = merged;
    index(merged, hit);
  }
  return out;
}

/**
 * Which blocks each term actually appears in — **computed here, never asked for.**
 *
 * The model is never shown a block id and never returns one, so it cannot
 * invent one. Matching the text can only be wrong about *where* a term is, and
 * an occurrence list that disagrees with the prose is visible the moment a
 * reader presses the term; a hallucinated id would be invisible and would
 * scroll them somewhere arbitrary.
 *
 * It also turns the prompt's alias instruction into something measurable: an
 * entry that matches **no** block is either a term the piece does not use in
 * those words, or an alias set too narrow to find it. Both are worth seeing, so
 * the empty list is stored rather than smoothed over, and the panel says so.
 *
 * The matching rule itself is src/term-match.ts, shared with the reading view
 * so the underlines and this list match by the same rule — over different
 * strings, though: `block.text` here, the rendered text of `block.html` there
 * (src/web/annotate.ts). The body is src/glossary-occurrences.ts, which both
 * reads also call, so a stored list is worked out again on every read.
 */
export function findOccurrences(entry: GlossaryEntry, blocks: readonly TextBlock[]): BlockId[] {
  return occurrencesOf(entry, blocks);
}

/**
 * Document order: whichever term the piece uses first comes first.
 *
 * The reader's own order through the article, which is a real order rather than
 * a judgment about what matters. `difficulty` and `centrality` are stored and
 * the panel offers them as a sort the reader chooses — Greg's call, 2026-08-25,
 * against a recommendation to drop the scores entirely. What that decision
 * rules out is sorting by them *silently*, which is the model doing the
 * reader's prioritising with nothing on screen saying so.
 *
 * Terms that appear in no block sort last, ahead of nothing, and keep their
 * relative order. They are the suspicious ones and the foot of a list is where
 * a reader expects to find the dregs.
 */
export function inDocumentOrder(
  entries: GlossaryEntry[],
  blocks: readonly TextBlock[],
): GlossaryEntry[] {
  return orderByFirstUse(entries, blocks);
}

/**
 * The artefact, from what the model said plus what we found for ourselves.
 *
 * `existing` is the glossary already on disk, if this is a second pass. It goes
 * through `dedupe` **first**, which is what keeps its ids and its order while
 * still letting a fresh entry with a richer name take one of them over.
 *
 * An empty result throws. Nothing to say is not a degenerate success — it is a
 * model call that produced nothing, and writing it would make the step report
 * done for ever after.
 */
export function buildGlossary(
  parsed: { entries?: unknown },
  opts: {
    slug: string;
    blocks: Block[];
    sourceHash: string;
    /** The power it was written at — the stamp names the model (plan 260930f). */
    power: ModelPower;
    /** The rendered profile this was written from, or null for none. */
    profile?: string | null;
    elapsedMs: number;
    existing?: Glossary | null;
    /**
     * Ids from a list this run is **replacing** rather than appending to — see
     * `idsByTerm`. A fresh entry that answers to one of those names keeps its
     * id, so `?term=` links and stored lookups survive a rewrite that the prose
     * does not.
     */
    inherit?: Map<string, InheritedEntry> | null;
    /**
     * The scores the prompt asked for and did not get — `GlossaryScoreDrops`,
     * mutated in place, one set for the whole call.
     *
     * **Optional**, because it never reaches the artefact this function
     * returns: nothing is stored and nothing is shown, so a caller that does
     * not log has no use for it. `generateGlossary` always passes one.
     */
    scores?: GlossaryScoreDrops;
    /**
     * When this pass finished, ISO — **one value, used both for every entry
     * the pass adds (`GlossaryEntry.addedAt`) and for the list's
     * `generatedAt`**, so the two cannot disagree by the milliseconds between
     * two clock reads. Defaults to now; a test passes one.
     */
    now?: string;
  },
): Glossary {
  const completedAt = opts.now ?? new Date().toISOString();
  const raw = Array.isArray(parsed.entries) ? (parsed.entries as RawEntry[]) : [];
  const previous = opts.existing?.entries ?? [];
  /* Ids already spent, so a fresh entry cannot collide with one the reader may
     already have a `?term=` link to — from the list being appended to, and from
     the one being replaced, because an inherited id must not be minted for some
     *other* term in the same batch. */
  const taken = new Set([
    ...previous.map((e) => e.id),
    ...[...(opts.inherit?.values() ?? [])].map((old) => old.id),
  ]);
  /* Stamped here, once, before anything can merge or inherit: `inheritIds`
     swaps the stamp for the old entry's time (or takes it off, where the old
     entry had none), and `merge` keeps the incumbent's. What reaches the end
     still carrying `completedAt` is exactly what this pass added. It is in no
     hash and no prompt — src/types.ts § `GlossaryEntry.addedAt`.

     **The fresh entries are merged with each other before any inherits.** The
     other order let an earlier fresh entry absorb a later one that had just
     been handed the old id, and the id and its time went with the loser (GPT
     Sol's review of docs/plans/261003j, F8). */
  const fresh = inheritIds(
    dedupe(
      toEntries(raw, taken, opts.scores ?? noGlossaryScoreDrops()).map(
        (entry): GlossaryEntry => ({ ...entry, addedAt: completedAt }),
      ),
    ),
    opts.inherit ?? null,
  );
  if (previous.length === 0 && fresh.length === 0) {
    throw new Error("The model returned no terms. Nothing to write.");
  }

  const merged = dedupe([...previous, ...fresh]);
  const located = merged.map((entry) => ({ ...entry, blocks: findOccurrences(entry, opts.blocks) }));
  /* **A list added to across a prompt bump says so.** The stamp below is the
     prompt that wrote the latest pass, which is what the store's stamp checks
     and the step's skip test compare (src/store/artifacts.ts §
     `assertStampAgrees`, `sameStamp`) — keeping the older stamp instead would
     have the write refused, and an unforced run append for ever. So the older
     entries' provenance goes in a field of its own rather than being lost
     under a current stamp. Carried forward until a rewrite, which has no
     `existing`. `appendableVersion`; plan 261004f. */
  const oldest = opts.existing
    ? (opts.existing.oldestVersion ?? opts.existing.version)
    : PROMPT_VERSION;

  return {
    version: PROMPT_VERSION,
    ...(oldest === PROMPT_VERSION ? {} : { oldestVersion: oldest }),
    generator: generatorFor(opts.power),
    slug: opts.slug,
    sourceHash: opts.sourceHash,
    /* `null`, never absent, and never omitted the way an empty field usually is
       here. Absent means "written before this existed"; `null` means "written
       with no profile", and `profileIsStale` treats the two differently: only
       `null` reads as changed once the reader has a profile. src/profile.ts. */
    profileHash: runProfileHash(opts.profile ?? null),
    entries: inDocumentOrder(located, opts.blocks),
    passes: (opts.existing?.passes ?? 0) + 1,
    /* After `dedupe`, so a fresh entry an old one absorbed is not counted. */
    lastAdded: merged.length - previous.length,
    generatedAt: completedAt,
    elapsedMs: (opts.existing?.elapsedMs ?? 0) + opts.elapsedMs,
  };
}

/**
 * Does this glossary still describe the article on disk?
 *
 * Pure. `GET /api/glossary/:slug` calls it and puts the answer in the response,
 * so the panel can say the list is out of date.
 *
 * The pipeline no longer calls this. Its `stamp` (src/pipeline.ts) applies the
 * same rule to the same `sourceHash` independently, which is a second place the
 * comparison lives — worth knowing, because the two agreeing is a convention
 * rather than something enforced. Both now go through `articleFingerprint`
 * (src/source-hash.ts), so the convention is at least one function wide.
 */
export function isStale(
  glossary: Glossary,
  blocks: BlockFingerprint[],
  tree: Tree,
  meta: MetaFingerprint | null,
): boolean {
  return glossary.sourceHash !== articleFingerprint(blocks, tree, meta);
}

/**
 * The glossary on disk, or null — for the API's filesystem read path, and
 * since 2026-08-28 **not for the pipeline**.
 *
 * The swallowed error is why. "There is no glossary" and "there is a glossary I
 * could not read" come back as the same `null`, and the second one costs every
 * `?term=` link a reader holds. `previousGlossaryFrom` below is what the
 * pipeline asks instead.
 */
export async function readGlossary(dir: string): Promise<Glossary | null> {
  return readJsonOrNull<Glossary>(path.join(dir, "glossary.json"));
}

/**
 * There is a previous glossary, this store cannot read it, and we are not
 * guessing which of the two harmless cases it would have been.
 *
 * Its own error type, and the message says the four things somebody reading a
 * failed job needs: what was being read, why stopping beats continuing, that
 * nothing has been written, and what to do about it. Modelled on
 * `BaselineMissing` in src/blocks.ts and for the same reason — a stage that
 * stops with something actionable is fine; a stage that continues and orphans
 * every stored lookup is not.
 */
export class GlossaryBaselineUnusable extends Error {
  constructor(readonly slug: string) {
    super(
      `glossary "${slug}": there is a previous glossary and this store cannot read it — it will ` +
        "not parse, is of the wrong shape, or is past the size the store reads back.\n" +
        "Every entry id in it is one a reader's `?term=` links and their stored lookups name " +
        "(docs/project/glossary.md), so carrying on would mint a fresh id for every term and " +
        "orphan all of them, quietly.\n" +
        "Nothing has been written — the glossary is still the previous run's.\n" +
        "Put it back from a backup, or delete it deliberately if this article's glossary really " +
        "is starting again from nothing.",
    );
    this.name = "GlossaryBaselineUnusable";
  }
}

/**
 * The previous glossary, **from the store** — for both of the jobs the file
 * read did, and refusing where it used to guess.
 *
 * Until 2026-08-28 this was `readGlossary(opts.dir)` inside `generateGlossary`,
 * whose `catch` returns `null` for everything. Landing D of
 * docs/plans/260827aa-delete-the-importer.md takes the file away, so that read starts
 * failing on every run while reporting *first run for this article*: `taken` is
 * empty, every entry id is re-minted, every `?term=` link goes dead and every
 * stored lookup is orphaned. The comment inside `generateGlossary` has
 * described that failure since somebody fixed it from the other end; D undoes
 * it.
 *
 * **Four states, not three, and the middle two are the whole job.** Stage 3
 * wants its baseline unconditionally; this one is gated on a `sourceHash` match
 * downstream, so a mismatch is a legitimate reason not to inherit:
 *
 * | | what it means | what happens |
 * |---|---|---|
 * | no previous glossary | a first run for this article | mint, quietly |
 * | one whose `sourceHash` differs | the article's text moved | mint, quietly — **correct, not an error** |
 * | one this store cannot read | we cannot tell which of those two it was | **the stage fails** |
 * | the store read throws | an infrastructure fault | **propagates; the stage fails** |
 *
 * The second row is why this hands back the artefact rather than deciding
 * anything: whether a given previous list may be *appended to*, may only lend
 * its *ids* to a rewrite, or is no use at all is `existingFor`'s and
 * `idsByTerm`'s to answer, and between them they have three answers where this
 * has one.
 *
 * The third row is the one that cannot be folded into either neighbour, and it
 * is the mistake `hasEarlierBlocks` was made to stop arriving through a
 * different door. A truncated `glossary.json` still holds every id the reader's
 * links name; somebody with a backup or a Dropbox history can put it back, and
 * minting over it takes that possibility away while reporting success. Whether
 * the ids are recoverable is a different question from whether to proceed.
 *
 * A store read that throws is left alone. It is an infrastructure fault, and the
 * one thing that must not happen to it is being turned into an answer.
 */
export async function previousGlossaryFrom(
  store: Pick<ArtifactStore, "readBaseline">,
  slug: string,
): Promise<Glossary | null> {
  const outcome = await store.readBaseline(slug, "glossary", "glossary");
  if (outcome.state === "unusable") throw new GlossaryBaselineUnusable(slug);
  return outcome.state === "ok" ? outcome.value : null;
}

/* ------------------------------------------------------------- the prompt --
   Four lines of this are theirs almost verbatim, and they are the four best
   lines in the file — see docs/project/original-version/glossary.md § The
   prompt, which is the best-written one over there. The alias instruction in
   particular is a concrete, testable target for something prompts usually
   hand-wave, and `findOccurrences` above is what tests it. */

export const SYSTEM = `You are writing an AUTHOR'S GLOSSARY: the terms THIS PIECE uses in a
non-obvious way, defined from the piece itself.

WHO READS AN ENTRY

A curious, well-read reader who has never studied this field, stopped
mid-sentence by one word. An entry has worked if, after reading it once, they
understand the word well enough to carry on reading — and could explain it to a
friend. A definition a specialist would write for another specialist has
failed, however accurate it is. If the reader has described their own
background (see the end of these instructions), pitch to that instead.

WHAT BELONGS IN IT

A term earns an entry when a careful reader could reach it, not know what the
author means by it, and be unable to work it out from the sentence in front of
them. That includes:

- words the author uses in a special or narrowed sense
- technical vocabulary, jargon, and coinages
- people, organisations, places, works and events named without introduction,
  even when the piece names them only once, in passing. A reader who meets a
  name they do not know wants to know who or what it is, whether or not the
  argument rests on it. A person or work named only to say where a claim came
  from is still a citation, not a passing name, and belongs under WHAT DOES NOT
 - a phrase the piece leans on as if it were already agreed

WHAT DOES NOT

- ordinary words used ordinarily
- anything the piece defines clearly on the spot — the reader has it already
- the article's own title, or the author's name
- terms you can define only from general knowledge and which the piece does not
  actually depend on. This is a glossary FOR this article, not an encyclopaedia
  entry that happens to be adjacent to it. This is about terms, not names: a
  person, place, work or event the piece names without introducing still
  earns an entry, as above, and its "centrality" says how little rests on it.
- a work the piece only cites as a source: a paper, book or report pointed at
  by its authors and a year, by "et al.", or by a number in brackets ("Saha et
  al.", "Kahneman and Tversky (1979)", "[12]"). Nor its authors, where the
  piece names them only as that citation. The reader has a separate list of
  every work the piece cites. The test is the name's job in the piece. If it
  is only there to say where a claim came from ("Saha et al. found that ...",
  "(Okafor, 2011)"), it is a citation. If the reader needs to know who or what
  it is to follow the piece — a person the piece tells about, a work it
  examines rather than points at — it earns an entry under its own name. A
  person the piece both tells about and cites keeps their entry.

WHAT AN ENTRY SUPPLIES

The reader has the article in front of them. Never spend an entry describing
what the article does with a term — "quoted for the line ...", "the author's
example of ...", "used to argue that ..." are all descriptions of a page the
reader can already see, and an entry made of them adds nothing. An entry exists
to supply what is NOT on the page.

There are two kinds of missing thing, and they are the entry's two fields.

"senseHere" — what THIS author means by the term, where a reader could not get
that from the sentences around it: the narrowed sense, the coinage, how the
piece bends an ordinary word. From the article and only the article. If the
piece's use is plain once you know what the term is — a person simply quoted, a
work simply named — LEAVE THIS FIELD OUT rather than restate the page. An absent
field is a real answer.

The MEANING comes from the article and only the article; the WORDS are yours,
chosen for the reader above. A paper that defines a term in its own vocabulary
has not defined it for that reader, and copying its definition back is the
failure, not fidelity.

None of that moves outside knowledge into this field. What a term ordinarily
means, who a person is, who coined an idea, what a famous illusion or
experiment shows: that is "background", however plainly you can put it, and
the reader is owed the label that says so. People and works named without
introduction still earn entries of their own.

This field is where a description of the page is most tempting and does the most
damage, because it is the line the reader sees first. If your sentence would
begin "Cited as ...", "Quoted for ...", "Referenced as ...", "Used as an example
of ...", "Invoked to ...", or "The article's ..." — you are describing the page.
Leave the field out. It is only a "senseHere" if the author has given the term a
meaning it would not otherwise have.

"background" — what the reader needs to bring TO the piece: who this person is,
what this work or event is, what the term ordinarily means outside this article.
This is your knowledge, not the article's, and the reader will be told so, so
write it as knowledge rather than as hedged commentary on the article. Pick the
two or three facts that make THIS article's use of it land — for a person quoted
as an authority, the facts that say why the author reached for that name — and
stop. A biography is padding, and so is any fact the piece does not lean on.

That is a rule about which facts to CHOOSE, not a licence to state the
connection. Do not end with "which is why the article quotes him", "making him
the article's example of ...", "used here to argue that ...". The reader can see
what the article does with it; they cannot see who this person is. Choose the
facts this article makes relevant, then write only the facts.

A coinage of the author's usually needs only "senseHere". A person named without
introduction usually needs only "background". A borrowed term the author bends
needs both. At least one of the two must be there.

If you do not actually know who or what something is beyond what the article
says, leave "background" out. Do not guess, and never invent a fact about a
person or an organisation.

FOR EXAMPLE

An article quotes Leslie Lamport on writing, without saying who he is.

BAD — "senseHere": "Computer scientist quoted for the line 'If you're thinking
without writing, you only think you're thinking,' which the article uses to
argue writing and thinking are inseparable."
That describes the page the reader is looking at. It is the whole failure.

GOOD — "background": "Turing Award-winning computer scientist who made networks
of computers more reliable and created the writing system LaTeX. Known for the
view that clear writing is the test of clear thought."
That is what makes the quotation land, and it is not on the page. Note where it
STOPS: it does not go on to say what the article does with him. Which facts you
choose is governed by this article — those two are here because they are the
ones that make the quotation carry weight — but the sentence you write is about
the term, not about the page.

An economics paper defines "moral hazard" in its own terms and uses an insured
driver as its example.

BAD — "senseHere": "The post-contractual distortion whereby an insured agent's
unobservable effort deviates from the first-best level because the principal
bears part of the loss."
That is the paper's definition in the paper's words, and it is the commonest
failure in a glossary because it looks like precision. The reader stopped by
"moral hazard" is stopped again by "post-contractual", "agent", "first-best"
and "principal".

GOOD — "senseHere": "Taking more risks because someone else pays for mistakes
and cannot see how careful you are. A fully insured driver has less reason to
drive carefully."
The same meaning, from the same paper, with nothing to look up. The condition
the definition turns on — the payer cannot see — survives, and nothing in it
describes what the paper does with the term.

An essay compares a choice to a "prisoner's dilemma" without giving that phrase
a special meaning.

BAD — "senseHere": "A game where each player is rewarded for betraying the
other, though both lose when both betray."
That is the phrase's ordinary meaning, brought to the article from outside and
put under the label that says the article supplied it.

GOOD — "background": "A game where betrayal rewards each player alone, even
though working together leaves both better off."
There is no "senseHere": once the reader knows the game, the article's ordinary
comparison is already in front of them.

A psychology paper writes "losses loom larger than gains (Kahneman and Tversky,
1979)", calls that "loss aversion" from then on, and spends a section on what
Stanley Milgram did in his obedience experiments, citing "Milgram (1963)".

BAD — an entry named "Kahneman and Tversky", or "loss aversion" with the alias
"Kahneman and Tversky (1979)".
Those names are only there to say where a claim came from. They are citations,
and the reader has them in a separate list.

GOOD — "loss aversion" has an entry, because the paper uses that phrase, and no
citation is among its aliases. "Stanley Milgram" has one, with the alias
"Milgram": the paper tells what he did, so the reader needs to know who he is,
and being cited as well does not take that away. The cited papers have none.
If the paper had never named "loss aversion", there would be no entry for it:
do not make up a name the piece does not use.

NAMES AND ALIASES

"name" is the canonical and unambiguous way to refer to it (usually the longest
or official form, e.g. "United States of America" rather than "America").

Name the THING, not the topic. The name is what a reader would look up: the
person, the work, the term. Do not compose a heading out of the thing plus what
the article says about it — "JFK speechwriting" and "MLK plagiarism controversy"
are topics; "John F. Kennedy" and "Martin Luther King Jr." are the entries, and
what the article does with them belongs in the fields below, if anywhere. A
composed name is also a name that appears nowhere in the article, so nothing
will match it.

"aliases" are the other forms this article actually uses — abbreviations, short
forms, the plural if it is irregular, the surname where the piece introduced a
full name. Try to make the aliases distinctive, so that a regex using the
aliases finds all and only references to the entity (if possible). A one- or
two-letter alias, or a common English word, will match half the article: leave
it out.

An alias is never a citation. "Kuhn (1962)" is not another name for an idea
that book introduced, and "the Okafor et al. 2011 study" is not another name
for an experiment. Leave such forms out even where the article uses them:
every alias is marked in the article as the term, and a citation is not the
term.

SCORES

"difficulty" 0-1: how likely a well-read non-specialist is to be stopped by it.
0 is a word everyone knows; 1 is a coinage or a deep technical term.

"centrality" 0-1: how much of the article's argument rests on it. 0 is mentioned
once in passing; 1 is the piece's central idea.

Both are your judgment and both are shown as your judgment. Do not inflate them.

WRITING

- "senseHere": one or two plain sentences, or absent.
- "background": one to three plain sentences, or absent.
- Plain prose in both. No Markdown, no bullet lists, no headings, no bold.
- Write for the reader above. They were stopped by one hard word, and another
  hard word loses them. Nothing in an entry should send them to look something
  else up: if the only accurate account needs a second technical term, explain
  it in the same breath or find another way to say it. Do not explain ordinary
  words.
- The first sentence of each field is at most 20 words and has no hard word in
  it but the term itself or a proper name. Anything more exact goes in a second
  sentence, if at all. No semicolons or brackets doing a second sentence's work.
- Check every entry before you send it: list the words in it that reader would
  not know. The only exemptions are the term itself and proper names. A word is
  NOT exempt because the article uses it, or because it has an entry of its own
  here: an entry that can only be understood by reading another entry has
  explained nothing. Field words that look ordinary count too — "significant",
  "normal", "model", "signal", "power". If the list is not empty, rewrite.
  Rewrite the words, never the list of entries: this is not a reason to merge
  two terms into one entry or to drop one. Each term, and each person, keeps
  an entry of its own under its own name.
- Lead with what the term means, in plain words. A more exact or technical
  restatement may follow; it never leads.
- An example or comparison is welcome when it carries the meaning — a clause,
  not a paragraph, and never for its own sake. In "senseHere" it must come from
  the article; a comparison of your own belongs in "background".
- Plainer means equally specific: the same meaning in commoner words, never a
  looser one. "A kind of statistical effect" is vaguer, not plainer. Keep the
  term itself, and proper names, exactly as the article writes them: plainer
  than the article, never further from it.
- Do not begin with "refers to" or "is a term for". Say the thing.
- Do not hedge about the article ("the article doesn't say, but ..."). The panel
  labels which field is which; saying it again in the prose spends the reader's
  line on something they are already being told.
- Never invent a fact about a person or an organisation. If you are not sure who
  someone is, leave "background" out.

OUTPUT

JSON only, no prose, no code fence:

{"entries": [
  {
    "name": "...",
    "kind": "person|place|organization|event|work|concept|term|other",
    "aliases": ["...", "..."],
    "senseHere": "...",
    "background": "...",
    "difficulty": 0.0,
    "centrality": 0.0,
    "url": "https://..."
  }
]}

"url" is optional and only for a term with an obvious canonical page. Omit it
rather than guessing — a wrong link is worse than none.

"senseHere", "background" and "url" may each be omitted, but an entry with
neither "senseHere" nor "background" says nothing and will be thrown away.
Nothing else may be omitted.

${plainWords()}

${paperwork("pick")}

${PROFILE_RULES}`;

/**
 * What the model is shown.
 *
 * The skeleton before the full text, for the same reason the arc and the thread
 * do it: it is what lets the model judge centrality against the shape of the
 * argument rather than against how often a word happens to appear.
 *
 * `existing` is the second-pass half, and it is their FORBIDDEN checklist
 * almost verbatim. Their version of this feature could not do a second pass
 * without repeating itself, and the list is what fixed it — a plain "don't
 * repeat these" is not enough, because the model's idea of a repeat is looser
 * than ours and it will happily return the synonym, the plural, and the
 * subcategory of something already on the list.
 */
/* Exported for tests/profile-prompts.test.ts, which pins the two things a
   profile must do here: arrive when there is one, and leave no trace when
   there is not. Same reason src/quotes.ts and src/article-thread.ts export theirs. */
export function renderPrompt(opts: {
  tree: Tree;
  count: number;
  existing: GlossaryEntry[];
  /**
   * Whether the piece is long enough to ask for more than twenty, by its
   * length, `suggestedCount(words) > FIND_MORE_FLOOR`. Not read off `count`:
   * a *Find more* on a nearly full book asks for the floor, and that is when
   * the quiet terms in the middle chapters are what it is looking for (GPT
   * Sol's code review, C4). Required, so a caller cannot drop it and compile.
   */
  longPiece: boolean;
  /**
   * Who is reading, already rendered — `renderProfile` in src/profile.ts.
   *
   * **The stage this matters most to.** Elsewhere a profile changes how a
   * paragraph is pitched; here it changes *which terms get an entry at all* and
   * what `difficulty` means. A term is hard relative to a reader, so under a
   * profile that score stops being a property of the term and becomes a
   * property of the pair — which is why the threshold slider the reader drags
   * is downstream of this argument, and why `profileHash` on the artefact is
   * not bookkeeping. docs/project/glossary.md.
   *
   * In the user prompt, never the `system` block: the article is up there with
   * the breakpoint on it, and this changes between readers.
   */
  profile: string | null;
}): string {
  const { tree, count, existing, longPiece } = opts;
  const skeleton = partsOf(tree)
    .map((p, i) => `PART ${i + 1}: ${p.title}\n  ${p.gist ?? "(no gist)"}`)
    .join("\n\n");

  const already =
    existing.length === 0
      ? ""
      : `\n=== ALREADY IN THE GLOSSARY ===

These are done. Find ${count} MORE, and go further down the list — the obvious
terms are taken, so the ones left are the quieter ones a reader still trips on.

${existing.map((e) => `- ${[e.name, ...e.aliases].join(" / ")}`).join("\n")}

FORBIDDEN: do not return an entry that:
- has the same name, or a similar name (case-insensitive), as one above
- is a synonym, alternative term, translation, plural or possessive of one above
- is a closely related concept that overlaps in meaning with one above
- is a subcategory or an aspect of one above
- shares any alias with one above

If there are genuinely no more terms worth an entry, return {"entries": []}.
That is a real answer and a better one than padding.
`;

  /* **The article is not in here any more, and that is deliberate.** It moved to
     a cached `system` block (see `generateGlossary`), so what is left is only
     the part that changes between passes — the count, and the growing list of
     terms already found.

     That list used to sit directly *before* the article. Every top-up pass grew
     it, which moved every byte of the article behind it, so each pass
     invalidated the one before it. Glossary is the stage that calls repeatedly
     over one piece, so it was the stage with the most to gain and the ordering
     that guaranteed it gained nothing. docs/plans/260826g-prompt-caching.md. */
  /* Near the top, where it will be read, and before the shape — the reader is
     context for *choosing* the terms, and the choosing is what the rest of this
     prompt is about. The long rules are in SYSTEM, where the profile cannot
     reach them. src/profile.ts § PROFILE_RULES. */
  const who = profileSection(opts.profile);

  /* **Only on a piece long enough to ask for more than twenty**, so shorter
     pieces' requests stay as they were.
     Asked for a book's worth in one go, the model ranked the whole book and
     stopped where the ranking thinned, which is how a name met once in a middle
     chapter missed every pass (spya-e5t77w; plan 261022f). Going part by part
     gives a late name the same chance as an early one. */
  const throughout =
    longPiece
      ? `\nThis is a long piece. Work through it part by part, from the first PART to
the last, and give a name or term met only in a late part the same chance as one
met early.
`
      : "";

  return `Find up to ${count} terms. Fewer is fine — a short piece has few, and a
list padded to a number is worse than a short list.
${throughout}${who ? `\n${who}\n` : ""}${already}
=== ITS SHAPE ===

${skeleton}`;
}

/**
 * Read the model's answer, fence, preamble, sign-off and all.
 *
 * `parseJsonAnswer`, never a bare `JSON.parse` — src/parse-json.ts has the
 * reasoning, and the short version is that nothing in this file logs and that is
 * not enough, because a thrown error is logged where it is caught and V8 quotes
 * the input in it.
 */
function parseJson(raw: string): { entries?: unknown } {
  return parseJsonAnswer(raw, "the glossary response");
}

const glossaryStringSchema = { type: "string" } as const;
const glossaryEntrySchema = {
  type: "object",
  properties: {
    name: glossaryStringSchema,
    kind: {
      type: "string",
      enum: ["person", "place", "organization", "event", "work", "concept", "term", "other"],
    },
    aliases: { type: "array", items: glossaryStringSchema },
    senseHere: glossaryStringSchema,
    background: glossaryStringSchema,
    difficulty: { type: "number" },
    centrality: { type: "number" },
    url: glossaryStringSchema,
  },
  required: ["name", "kind", "aliases", "difficulty", "centrality"],
  additionalProperties: false,
} as const;

/** The current glossary row; its three prompt-optional prose/link fields stay optional. */
export const GLOSSARY_OUTPUT_SCHEMA = {
  type: "object",
  properties: { entries: { type: "array", items: glossaryEntrySchema } },
  required: ["entries"],
  additionalProperties: false,
} as const;

validateAnthropicJsonSchema(GLOSSARY_OUTPUT_SCHEMA);
assertNoBlockIdEnums(GLOSSARY_OUTPUT_SCHEMA, []);

export interface GlossaryRun {
  glossary: Glossary;
  blocks: number;
  words: number;
  /** How many entries this pass added, after dedup. Zero is a real answer on a later pass. */
  added: number;
  /** Entries matching no block — the alias instruction not landing. Worth watching. */
  unmatched: number;
  /**
   * The scores this run asked for and did not get — `GlossaryScoreDrops`.
   *
   * Logged by the caller and shown to nobody. **Not on the artefact**: see that
   * docstring for why `Glossary` is not getting a `discarded` field the way
   * `Quotes` has one.
   */
  scores: GlossaryScoreDrops;
  model: string;
  inputTokens: number;
  outputTokens: number;
  /* What the cache did on this call. Reported next to the token counts because
     a cache that has silently stopped hitting is indistinguishable from one that
     is working — same answer, no error, a bigger bill.
     docs/reusable/silent-success.md. */
  cacheReadTokens: number;
  cacheWriteTokens: number;
  elapsedMs: number;
}

/**
 * Stage 5d over one article: one model call, and the glossary handed back.
 *
 * **It does not write anything.** The caller stores what it returns — the
 * pipeline through the artefact store, `main()` below to `glossary.json` beside
 * the tree, the arc and the thread. A stage that writes its own file works on a
 * laptop and cannot work through a store that puts the artefact in a Postgres
 * column. docs/plans/260831b-finish-the-database-move.md § stage 2.
 *
 * **It appends when there is already a current glossary.** That is what makes
 * "Find more terms" a re-run of this step rather than a second mechanism, and
 * it is the shape their pagination had. A glossary that has gone *stale* is not
 * appended to — the article underneath it moved, so the old entries are about a
 * piece that no longer exists and folding new ones into them would produce a
 * list half-describing each. `existingFor` below is where that decision is
 * made, and it is the one line to read if the behaviour ever looks wrong.
 *
 * Exported because two callers run this stage and they must not drift —
 * `main()` below, and the ingest queue in the server process (src/pipeline.ts).
 */
export async function generateGlossary(opts: {
  /**
   * The blocks, the tree and the metadata, read once by whoever has a store or
   * a directory — src/article-input.ts. This stage no longer knows where an
   * article comes from, which is what lets the same code run against Postgres
   * and against a folder.
   */
  article: Article;
  onProgress?: (detail: string) => void;
  /** Cancel the call. The queue passes its job's signal — src/jobs.ts. */
  signal?: AbortSignal;
  /**
   * Mark the article as a cache breakpoint.
   *
   * **Off by default, because a cache write costs 1.25x and a prefix nobody
   * reads never earns it back.** Each of these stages makes one call per run, so
   * none of them caches anything for itself; the entry only pays off if a stage
   * with the same renderer, effort and output schema runs behind it, inside the
   * 5-minute TTL. No current peer has Glossary's schema (`ARTICLE_OUTPUT_FORMAT`
   * in src/pipeline.ts). Ordinary ingest stops at `arc` — the thread, glossary and summary
   * are things a reader asks for later — so on the normal path that reader never
   * arrives, and marking unconditionally was a premium paid on every article
   * against a read that does not come. src/jobs.ts sets this from the steps the
   * job actually has left. Raised by GPT Sol's review, 2026-08-26; see
   * docs/project/prompt-caching.md.
   */
  cacheArticle?: boolean;
  /**
   * Who is reading, already rendered — `renderProfile` in src/profile.ts.
   *
   * **Frozen by whoever queued the job, not read here.** A glossary run and a
   * top-up minutes later are two calls, and a reader who edits their profile in
   * between must not get one artefact stamped with a profile only half of it
   * was written from. src/jobs.ts resolves it once and carries it, exactly as
   * it does for every step that takes the profile.
   *
   * Absent means "written without one", which the artefact records as
   * `profileHash: null` — a real answer, and stale only once the reader has a
   * profile. src/profile.ts § profileIsStale.
   */
  profile?: string | null;
  /**
   * The glossary this article already has, or `null` **only** when it genuinely
   * has none — `previousGlossaryFrom` above is how the pipeline gets it.
   *
   * **Required, and that is the point of it.** It used to be read here, off the
   * directory this stage was given, through a `readGlossary` whose `catch` returns `null` for
   * everything — so the day the pipeline's artefacts leave the filesystem that
   * read fails on every run, every article looks like a first pass, and every
   * entry id in the database is re-minted while the step reports success. An
   * optional parameter is exactly what landing D could drop and still compile;
   * a required one cannot be.
   *
   * It does **two** jobs downstream and both matter: `existingFor` decides
   * whether this run appends to the list ("find more terms") rather than
   * replacing it, and `idsByTerm` lends its ids to a rewrite. A change that
   * kept the ids and quietly stopped appending would pass every id test there
   * is — see tests/glossary-ideas-baseline.test.ts.
   */
  previous: Glossary | null;
  /** Which capable model writes it — the article's High-powered AI setting (plan 260930f). */
  power: ModelPower;
}): Promise<GlossaryRun> {
  /* `meta` stays nullable all the way to the fingerprint. An article with no
     metadata is a legitimate input — the head of the prompt simply loses its
     lines — and substituting anything for the `null` here would hash to a
     different fingerprint from every artefact already stamped.
     src/article-input.ts. */
  const { blocks, tree, meta } = opts.article;

  /* **Blocks, tree and metadata**, not the blocks alone. `renderPrompt` builds
     the skeleton out of `partsOf(tree)` and `articleText` writes the `TITLE:`,
     `BY:` and `PUBLISHED IN:` head, so all three are inputs to the question the
     model was asked. This decides two things and the second is the sharp one:
     whether the step may skip, and — through `existingFor` below — whether the
     next run *appends* to this list or starts it again. A fingerprint that
     missed a re-cut tree would go on appending terms to a glossary written
     about a differently-shaped article. src/source-hash.ts §
     `articleFingerprint`, docs/plans/260831b-finish-the-database-move.md § stage 1. */
  const sourceHash = articleFingerprint(blocks, tree, meta);
  /* **Handed in, not read off a directory** — see `previous` on the options
     above, and `previousGlossaryFrom` for the four states the caller had to
     tell apart before it could pass one. The name stays `onDisk` because
     everything below reads better for it and because that is what it is on the
     filesystem; in Postgres it is the `glossary` column `beginDraftIn` carried
     into this draft. */
  const onDisk = opts.previous;
  /* Two questions, and they took three attempts to separate.

     **Append** only to a list that describes this same text AND whose entries
     are the shape this prompt writes (`appendableVersion`: `glossary/4` on,
     since 2026-10-04; the same prompt only, before). That is `existingFor`,
     and both halves are load-bearing: a moved article makes the old entries
     claims about a piece that no longer exists, and a `glossary/1` list makes
     them answers to a different question that no current label can honestly
     describe.

     **Inherit** the ids of a list we are replacing rather than appending to.
     That is the half whose absence made the refusal look like a data-loss bug
     — without it, `taken` is empty, every id is re-minted, every `?term=` link
     goes dead and every stored lookup is orphaned.

     The attempt in between was worse than either, and is worth knowing about
     because it looked like the safe option: appending across the version
     boundary after translating the old entries. The model is handed a FORBIDDEN
     list naming every term already present, so it never rewrites them — and the
     result is stamped `glossary/2`, the outdated banner disappears, and the
     original weak entry survives wearing a "background" label whose tooltip
     says the article did not say it. The bad entry certified rather than
     replaced, which is the opposite of what the button promises. */
  /* Read once, here, and used for three things: whether the previous list may
     be appended to, what the prompt carries, and what the artefact is stamped
     with. Those three must agree by construction, not by three callers reading
     the same field and happening to reach the same answer. */
  const profile = opts.profile ?? null;
  const existing = existingFor(onDisk, sourceHash, runProfileHash(profile));
  /* Nothing to append to, but a list to replace: same article, and another
     profile or a prompt `appendableVersion` refuses.
     The prose is regenerated — that is what the banner offering "Find them
     again" promises — and the ids come across so the reader's links and their
     paid-for lookups survive it. */
  const inherit =
    !existing && onDisk && onDisk.sourceHash === sourceHash ? idsByTerm(onDisk) : null;

  /* **The argument, not the apparatus.** Applied here at the call site rather
     than inside `articleText`/`articleWithIds`, and that is the whole care in
     this line: the two builders look like the seam between automatic and asked
     work and they are not — `ideas` is automatic and sends ids, while
     `explain`, `search` and `converse` are *asked* and send ids too. Filtering
     inside the builders would be right three times and would silently leave
     `ideas` summarising the bibliography. src/block-policy.ts. */
  const evidence = blocks.filter(isBodyEvidence);
  /* The **body's** words — see the note in src/article-thread.ts. Asking for terms in
     proportion to a length that counts the bibliography, from a prompt that
     does not carry it, is the braiding one layer down. */
  const words = articleWordCounts(blocks).body;
  const count = suggestedCount(words, existing?.entries.length ?? 0);
  const started = Date.now();

  /* Bounded by `count`, which is bounded by MAX_ENTRIES — the whole reason the
     answer has a ceiling at all. Each entry is a name, a handful of aliases,
     and one or two short prose fields, which comes to a few hundred tokens.
     The allowance still scales with the article because the model reads the
     whole piece and thinks about it inside this same number. See
     src/token-budget.ts.

     Raised from 260 with `glossary/2`: a `background` for a person named in
     passing runs longer than the gloss it replaced, because it is now carrying
     the facts that make the name land rather than a sentence about the
     quotation. Undersizing this does not degrade — it throws
     `truncatedMessage` and loses the whole pass. */
  const answerTokens = 600 + count * 340;
  const maxTokens = budgetFor("glossary", answerTokens);

  /* The request itself, wrapped: a 429/401/etc from the SDK is not caught
     anywhere upstream of here, and the installed SDK builds `Error.message`
     from the upstream error body — the one place it can echo back part of
     what we sent, which is the whole article. See src/anthropic-call.ts.

     The client is built by `streamMessage`, which also sets `logLevel: "off"`
     — a privacy setting rather than a preference. The SDK has a logger of its
     own that defaults to `console` and reads `ANTHROPIC_LOG` from the
     environment; at `debug` it prints the outgoing request — **which is the
     whole article** — and, for a non-JSON error response, the raw upstream
     body. Neither goes through Pino, so neither can be redacted, and
     `anthropicCallFailed` never sees them. See docs/project/logging.md. */
  let message: Anthropic.Message;
  try {
    const call = streamMessage(
      "glossary",
      withMessagesJsonSchema({
        max_tokens: maxTokens,
        thinking: { type: "adaptive" },
        output_config: { effort: effortFor("glossary") },
        /* Two system blocks, breakpoint on the first. The article goes *before*
           this stage's instructions because the cache prefix runs from the very
           top of the request — tools, then system, then messages — so anything
           ahead of the article that differs between stages breaks the match
           before it starts.

           **This stage makes one call per invocation, not several.** A top-up is a
           separate run, so it reads what the previous one wrote only if it lands
           inside the 5-minute TTL — a question about when somebody clicks, not
           something the code can promise. The reliable win here is cross-stage:
           the arc and the thread send related article bytes. Distinct effort,
           renderer and schema values mean none of the three currently shares
           an entry. docs/investigations/260826c-prompt-caching-callsites.md. */
        system: [
          {
            type: "text" as const,
            text: articleText(meta, evidence),
            ...(opts.cacheArticle ? { cache_control: { type: "ephemeral" as const } } : {}),
          },
          { type: "text" as const, text: SYSTEM },
        ],
        messages: [
          {
            role: "user",
            content: renderPrompt({
              tree,
              count,
              longPiece: suggestedCount(words) > FIND_MORE_FLOOR,
              existing: existing?.entries ?? [],
              profile,
            }),
          },
        ],
      }, GLOSSARY_OUTPUT_SCHEMA),
      { power: opts.power, ...(opts.signal ? { signal: opts.signal } : {}) },
    );

    if (opts.onProgress) {
      const report = opts.onProgress;
      const verb = existing ? "more terms" : "terms";
      let chars = 0;
      let last = 0;
      call.onText((delta) => {
        chars += delta.length;
        // Throttled: the model emits deltas far faster than anyone can read them,
        // and every one of these is a write the job poller may pick up.
        const now = Date.now();
        if (now - last < 500) return;
        last = now;
        report(`up to ${count} ${verb}, ${Math.round(chars / 1000)}k characters so far`);
      });
    }

    /* `call.finalMessage()`, never `call.stream.finalMessage()` — the wrapper is
       what records what this call cost. The stream's own method works and
       records nothing. See src/messages-stream.ts. */
    message = await call.finalMessage();
  } catch (err) {
    throw anthropicCallFailed(err);
  }
  const raw = finishedText(message, "glossary", maxTokens, answerTokens);


  const scores = noGlossaryScoreDrops();
  const glossary = buildGlossary(parseJson(raw), {
    power: opts.power,
    slug: tree.slug,
    blocks,
    sourceHash,
    profile,
    elapsedMs: Date.now() - started,
    existing,
    inherit,
    scores,
  });

  return {
    glossary,
    scores,
    blocks: blocks.length,
    words,
    added: glossary.entries.length - (existing?.entries.length ?? 0),
    unmatched: glossary.entries.filter((e) => e.blocks.length === 0).length,
    model: generatorFor(opts.power),
    inputTokens: message.usage.input_tokens,
    outputTokens: message.usage.output_tokens,
    cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: message.usage.cache_creation_input_tokens ?? 0,
    elapsedMs: Date.now() - started,
  };
}

/**
 * The Postgres store, and since 2026-09-05 the only one.
 *
 * It was written as the second of two. src/store/fs.ts answered the same
 * questions from files, and tests/store-parity.test.ts asked both stores for
 * every article in `data/` and compared the **API-shaped** result — the
 * `Article` the client receives — not SQL rows. The filesystem store and that
 * suite's second arm were deleted on 2026-09-05
 * (docs/plans/260903f-delete-the-spideryarn-store-flag-and-the-filesystem-store.md);
 * what the suite still holds is in its own header.
 *
 * **Many comments below give "what the filesystem store answered" as the reason
 * for a choice** — which inputs a fingerprint has, why a field is spread
 * conditionally. They are history, and still the reason: this file was made to
 * agree with that one, and the shapes it agreed on are the API's.
 *
 * ## Three things here are easy to get subtly wrong
 *
 * 1. **`exactOptionalPropertyTypes` is on.** An absent property and a property
 *    explicitly set to `undefined` are different types, and they serialise
 *    differently: `JSON.stringify({a: undefined})` is `{}`, but the property is
 *    there for `in` and for `Object.keys`. Postgres gives back `null` where the
 *    file had *nothing*, so every optional field is a conditional spread. This
 *    was the single biggest source of near-miss parity failures.
 * 2. **Errors carry a status.** `src/routes.ts` turns `status: 404` into a 404;
 *    an untagged throw becomes a 500. So "no such article" must be tagged here
 *    (`notFound`, below), or a missing article starts reporting as a server
 *    fault.
 * 3. **Staleness is computed at read time, never stored.** A flag written when
 *    the artefact was generated is right up until the moment it matters.
 *
 * ## What was deliberately not here
 *
 * A fallback to the filesystem, while there was one. Nothing in this file
 * caught an error and called into src/store/fs.ts —
 * docs/plans/260826e-postgres-storage-implementation.md § Rules — because that
 * would have hidden exactly the divergence the parity test was looking for.
 * There is nothing to fall back to now: a read that fails here has failed.
 */

import { and, asc, count, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";

import type { Assets } from "../assets.js";
import { withAddedEntries } from "../glossary-added.js";
import { relocateEntries } from "../glossary-occurrences.js";
import { decodeAuthors } from "../authors.js";
import { NOT_READ_YET } from "../messages.js";
import { NotProcessed } from "../not-processed.js";
import { ASSETS_VERSION, assetsInputHash } from "../collect-assets.js";
import { getDb } from "../db/client.js";
import {
  articleRevisionParts,
  articleRevisions,
  articleTags,
  articles,
  citationFinds,
  citationInvestigations,
  citationWebNotes,
  comments as commentsTable,
  glossaryHiddenEntries,
  glossaryLookups,
  revisionBlocks,
  revisionStepRuns,
} from "../db/schema.js";
import { fitsTree, isStale as arcIsStale, PROMPT_VERSION as ARC_PROMPT_VERSION } from "../arc.js";
import { glossaryRunKind, isStale as glossaryIsStale, PROMPT_VERSION } from "../glossary.js";
import {
  isOutdated as quotesAreOutdated,
  isStale as quotesAreStale,
  PROMPT_VERSION as QUOTES_PROMPT_VERSION,
} from "../quotes.js";
import {
  isStale as ideasAreStale,
  inputFingerprint as ideasFingerprint,
  PROMPT_VERSION as IDEAS_PROMPT_VERSION,
} from "../ideas.js";
import {
  inputFingerprint as timelineFingerprint,
  isStale as timelineIsStale,
  PROMPT_VERSION as TIMELINE_PROMPT_VERSION,
} from "../timeline.js";
import {
  inputFingerprint as quizFingerprint,
  isStale as quizIsStale,
  PROMPT_VERSION as QUIZ_PROMPT_VERSION,
} from "../quiz.js";
import {
  inputFingerprint as faqFingerprint,
  isStale as faqIsStale,
  PROMPT_VERSION as FAQ_PROMPT_VERSION,
} from "../faq.js";
import {
  inputFingerprint as sourcesClaimsFingerprint,
  isOutdated as sourcesClaimsAreOutdated,
  isStale as sourcesClaimsIsStale,
  PROMPT_VERSION as SOURCES_CLAIMS_PROMPT_VERSION,
} from "../sources-claims.js";
import {
  checkedYearMoved as situateCheckedYearMoved,
  inputFingerprint as situateFingerprint,
  isOutdated as situateIsOutdated,
  isStale as situateIsStale,
  type MetaFingerprintWithYear,
  phasesOutdated as situatePhasesOutdated,
  PROMPT_VERSION as SITUATE_PROMPT_VERSION,
} from "../situate.js";
import {
  inputFingerprint as sourcesDigestFingerprint,
  isOutdated as sourcesDigestIsOutdated,
  isStale as sourcesDigestIsStale,
  phasesOutdated as sourcesDigestPhasesOutdated,
  PROMPT_VERSION as SOURCES_DIGEST_PROMPT_VERSION,
} from "../sources-digest.js";
import {
  inputFingerprint as relationsFingerprint,
  isOutdated as relationsAreOutdated,
  isStale as relationsIsStale,
  PROMPT_VERSION as RELATIONS_PROMPT_VERSION,
  type RelationFingerprintBlock,
} from "../relations.js";
import {
  inputFingerprint as explanationsFingerprint,
  isOutdated as explanationsAreOutdated,
  isStale as explanationsIsStale,
  PROMPT_VERSION as EXPLANATIONS_PROMPT_VERSION,
  type ExplanationFingerprintBlock,
} from "../explanations.js";
import {
  inputFingerprint as crossrefsFingerprint,
  isStale as crossrefsIsStale,
  PROMPT_VERSION as CROSSREFS_PROMPT_VERSION,
} from "../crossrefs.js";
import {
  inputFingerprint as simpleFingerprint,
  isStale as simpleIsStale,
  SIMPLE_PROMPT_VERSION,
  simplePromptVersion,
} from "../simple-summary.js";
import {
  PROMPT_VERSION as SKIM_PROMPT_VERSION,
  routeFreshness,
  skimInput,
  skimInputHash,
} from "../skim.js";
import {
  inputFingerprint as receptionFingerprint,
  isReceptionDocument,
  isStale as receptionIsStale,
  PROMPT_VERSION as RECEPTION_PROMPT_VERSION,
} from "../reception.js";
import { lookupContext, lookupContextHash } from "../citation-lookup.js";
import { blockOf } from "./block-rows.js";
import { findFromRow } from "./citation-lookup-row.js";
import {
  attachInvestigations,
  investigateArticleKey,
  investigateContext,
  investigateContextHash,
  matchedPageOf,
} from "../citation-investigate-context.js";
import { DIG_DEEPER_MODEL } from "../dig-deeper.js";
import { investigationFromRow } from "./citation-investigation-row.js";
import { webNoteFromRow } from "./citation-web-note-row.js";
import { renderProfile } from "../profile.js";
import {
  attachFinds,
  attachLookups,
  inputFingerprint as bibliographyFingerprint,
  isStale as bibliographyIsStale,
  PROMPT_VERSION as BIBLIOGRAPHY_PROMPT_VERSION,
} from "../bibliography.js";
import {
  inputFingerprint as sketchFingerprint,
  isStale as sketchIsStale,
  PROMPT_VERSION as SKETCH_PROMPT_VERSION,
} from "../sketch.js";
import type { Sketch } from "../sketch-scene.js";
import {
  inputFingerprint as illustratedFingerprint,
  isStale as illustratedIsStale,
  PROMPT_VERSION as ILLUSTRATED_PROMPT_VERSION,
} from "../illustrated.js";
import type { Illustrated } from "../illustrated-plate.js";
import { figuresFingerprint } from "../illustrated-figures.js";
import {
  deriveLibraryScalars,
  describeArticle,
  headingTitleOf,
  titleFor,
  titleRenamed,
  type LibraryScalars,
} from "../library-scalars.js";
import { LABELS_PROMPT_VERSION } from "../labels.js";
import { log } from "../log.js";
import { ratedDifficultyOf } from "../reading-time.js";
import { CAPABLE_MODEL, CITATION_BLURBS_MODEL, modelFor } from "../models.js";
import {
  attachBlurbs,
  CITATION_BLURBS_PROMPT_VERSION,
  citationBlurbsExpectedHash,
  sourcePolicy,
} from "../citation-blurbs-identity.js";
import { attachWebNotes } from "../citation-web-note-shown.js";
import { optionalSources } from "../registry-keys.js";
import { MATTER_PROMPT_VERSION, matterForReader, matterInputHash } from "../matter-current.js";
import { shelfReadBands, type ShelfReadBand } from "./read-so-far-basis.js";
import { isMatterDocument } from "../matter-shape.js";
import { currentOwnerId, type OwnerId } from "../owner.js";
import { STEP_ORDER, STEPS } from "../pipeline.js";
import { blocksAreWhatTheirHtmlProduces } from "../blocks.js";
import { sanitizeStoredBlocks } from "../sanitize.js";
import {
  articleFingerprint,
  type BlockFingerprint,
  hashBlocks,
  type MetaFingerprintDated,
  type MetaFingerprintWithUrl,
  citedMetaFingerprintOf,
  metaFingerprintOf,
} from "../source-hash.js";
/* Moved to src/source-hash.ts on 2026-10-01 so the public reader can build the
   same head (plan 261001b); re-exported for every caller that imports them
   from here. */
export { citedMetaFingerprintOf, metaFingerprintOf };
import { isStale as tweetsStale, PROMPT_VERSION as TWEETS_PROMPT_VERSION } from "../tweets.js";
import type {
  Arc,
  ArcFound,
  Article,
  ArticleMetadata,
  Author,
  StageState,
  Block,
  Bibliography,
  CitationBlurbs,
  CitationFind,
  BibliographyFound,
  Reception,
  ReceptionFound,
  Faq,
  FaqFound,
  SourcesClaimList,
  SourcesClaimListFound,
  Situate,
  SituateFound,
  SourcesDigest,
  SourcesDigestFound,
  Relations,
  Explanations,
  ExplanationsFound,
  RelationsResponse,
  Crossrefs,
  CrossrefsFound,
  SimpleSummary,
  SimpleSummaryFound,
  Skim,
  SkimFound,
  Glossary,
  GlossaryFound,
  Quiz,
  QuizFound,
  PublicArtefacts,
  Quotes,
  QuotesFound,
  Ideas,
  IdeasFound,
  IllustratedFound,
  SketchFound,
  Timeline,
  TimelineFound,
  LibraryEntry,
  ListOptions,
  Meta,
  ShelfState,
  StepName,
  ThreadFound,
  Tree,
  TweetThread,
  UnreadPaper,
  Visibility,
} from "../types.js";
import { isUsableSimpleSummary } from "../types.js";
import { structureCurrency, metaRawSha256, sameStamp } from "./artifacts.js";
import type { ArtifactMap } from "./artifacts.js";
import type { ArticleReader, RawSource, SourcePages, SourcePart } from "./contracts.js";
import { ArtefactNotMadeYet } from "./artefact-not-made-yet.js";
import { BibliographyListNotFound } from "./bibliography-list-not-found.js";
import { guardDbStore } from "./db-errors.js";
import { postgresBlobStore } from "./blobs.js";
import { RawObjectTooLarge, readRawDocument } from "./raw-document.js";
import { pgReaderStore } from "./pg-reader.js";
import { tagsForArticles } from "./tag-rows.js";
import { compareTags } from "../tags.js";

/** A 404 shaped exactly like the filesystem store's, so routes.ts could not tell them apart. */
export function notFound(slug: string): Error {
  return Object.assign(new Error(`No article artefacts for "${slug}".`), { status: 404 });
}

/* **Moved to a leaf, and re-exported from here so nothing else changed** — the
   same move, for the same reason, as `ownedSlug` below. `pg.ts` imports
   the read layer, so a store file that wanted only this guard would inherit the
   whole of it; [require-slug.ts](require-slug.ts) imports `isSlug` and
   nothing else. It has a dozen callers here, so it is re-exported rather than
   re-imported at each of them. */
export { requireSlug } from "./require-slug.js";
import { requireSlug } from "./require-slug.js";
import { sourceGuessFor } from "./source-guess-row.js";

/**
 * The four shelf columns, as the shape `describeArticle` wants.
 *
 * Conditional spreads because `exactOptionalPropertyTypes` is on and Postgres
 * hands back `null` where the file simply had no key — the single biggest
 * source of near-miss parity failures in this store, per the file header.
 */
export function shelfFrom(article: typeof articles.$inferSelect): ShelfState {
  return {
    ...(article.archivedAt ? { archivedAt: article.archivedAt.toISOString() } : {}),
    ...(article.titleOverride ? { title: article.titleOverride } : {}),
    opens: article.opens,
    ...(article.lastOpenedAt ? { lastOpenedAt: article.lastOpenedAt.toISOString() } : {}),
    ...(article.purpose ? { purpose: article.purpose } : {}),
  };
}

/**
 * **The one way to name an article: by slug AND by owner.**
 *
 * `articles.slug` is globally unique, so `eq(articles.slug, slug)` on its own
 * finds *anybody's* article — which was fine for exactly as long as there was
 * one person. Since the gate started admitting real Supabase accounts
 * (src/auth.ts, 2026-08-27) it is the difference between a private shelf and a
 * shared one, and the failure is silent in the worst way: the query works, a
 * real article comes back, and it is somebody else's.
 *
 * A predicate rather than twelve hand-written `and(...)`s, for two reasons.
 * There were five near-identical `articleIdFor` helpers across the pg modules
 * and no way to tell by looking whether all five had been done. And
 * tests/owner-isolation.test.ts can now assert that **no file under src/store/
 * writes `eq(articles.slug, …)` outside this one** — so the thirteenth site,
 * written months from now by somebody who never read this comment, fails a test
 * instead of leaking a library.
 *
 * The 404 that follows a miss is the right answer as well as the convenient
 * one: "there is no such article" is all a stranger should learn about a slug
 * they do not own. A 403 would confirm it exists.
 */
/* **Moved to a leaf, and re-exported from here so nothing else changed.**
   `pg.ts` imports the read layer, so anything importing this file inherits the
   whole read layer — which closed an import cycle the moment the AI ledger
   needed the predicate. [owned-slug.ts](owned-slug.ts) imports the schema and
   the owner and nothing else. It also takes an optional owner now, for a caller
   that already knows whose row it is writing. */
export { ownedSlug } from "./owned-slug.js";
import { ownedSlug } from "./owned-slug.js";
import { savedSource } from "../urls.js";


/* **`slugIsTaken` moved to [slug-is-taken.ts](slug-is-taken.ts) on 2026-08-28**,
   and is deliberately NOT re-exported from here.

   It was the only reason this file was exempt from the owner-isolation grep, and
   the exemption covered fourteen hundred lines to protect six — so a fourth
   unfiltered lookup added anywhere in here would have passed. GPT Sol's finding
   4. Moving the function removed the exemption, and this file is now swept like
   every other. `ownedSlug` above is re-exported because it has a dozen callers;
   this one had exactly one, so it is imported from its new home instead. */


/** Every article this reader owns — the `where` for a list rather than a lookup. */
export function ownedByReader() {
  return eq(articles.ownerId, currentOwnerId());
}

/**
 * **The article's uuid for a slug this reader owns, or a tagged 400 / 404.**
 *
 * Three guarantees, in the order they are checked, and each one used to be a
 * private decision in six different files:
 *
 * 1. **The slug is a slug.** `requireSlug` throws a 400 before any query, so a
 *    pasted title never reaches Postgres and never gets answered as though it
 *    named something.
 * 2. **It is scoped to the owner.** `ownedSlug`, never `eq(articles.slug, …)` —
 *    `articles.slug` is globally unique, so the bare comparison finds a real
 *    article belonging to somebody else and every method downstream would then
 *    read and write it. The referee reading a stranger's paper is exactly the
 *    reader this matters for.
 * 3. **A miss is a 404, not a 403.** "There is no such article" is all a
 *    stranger should learn about a slug they do not own; a 403 confirms it
 *    exists.
 *
 * ## Why it lives here
 *
 * It was copied into `pg-chat.ts`, `pg-searches.ts`, `pg-referee-promises.ts`,
 * `pg-referee-criteria.ts`, `pg-lookups.ts` and `pg-comments.ts`, and by
 * 2026-09-03 **five of the six called `requireSlug` and `pg-comments.ts` did
 * not** — so a malformed slug reaching a comment method fell through to a query
 * and came back as this function's own 404. Nothing was leaked; a fix simply
 * failed to reach one of six copies, which is the shape that predicts the
 * seventh. docs/plans/260903a-improve-the-codebase-sweep.md § T1.2, and
 * tests/store-slug-guard.test.ts asks all six the question.
 *
 * `notFound`, `requireSlug` and `ownedSlug` are already here, so this is where
 * the invariant lives rather than a new home for it.
 *
 * ## The two variants that stay where they are
 *
 * `articleIdFor` in `src/store/ai-calls-pg.ts` and
 * `src/store/realtime-sessions-pg.ts` look like copies and are **not**: they take
 * an explicit owner rather than the ambient one, and they return `null` rather
 * than throwing, because a ledger row for an article since deleted must not take
 * a report down. Different contract, different function.
 *
 * The `db` parameter is `Pick<…, "select">` in this file's house style, so both
 * a handle and a transaction satisfy it — a caller inside a transaction must
 * pass its `tx`, or the lookup reads outside the lock it is about to take.
 */
export async function articleIdForOwned(
  slug: string,
  db: Pick<ReturnType<typeof getDb>, "select"> = getDb(),
): Promise<string> {
  requireSlug(slug);
  const rows = await db.select({ id: articles.id }).from(articles).where(ownedSlug(slug)).limit(1);
  const found = rows[0];
  if (!found) throw notFound(slug);
  return found.id;
}

/**
 * **The id and the birth of an article the ambient owner holds** — or the same
 * owner-filtered not-found `articleIdForOwned` throws.
 *
 * For the article cost query (src/store/ai-calls-spend-pg.ts §
 * `spendForArticle`), which needs the creation time as well as the id: a
 * ledger row with no `article_id` is matched by the owner's slug only if it
 * happened after *this* article was created, so a deleted article's rows cannot
 * be inherited by a new one that reused its slug.
 */
export async function ownedArticleIdentity(
  slug: string,
): Promise<{ id: string; createdAt: Date }> {
  requireSlug(slug);
  const rows = await getDb()
    .select({ id: articles.id, createdAt: articles.createdAt })
    .from(articles)
    .where(ownedSlug(slug))
    .limit(1);
  const found = rows[0];
  if (!found) throw notFound(slug);
  return found;
}

/**
 * **Take the owner's article row, so nothing else in this article writes until
 * we commit**, and answer its id, or the tagged 400 / 404 `articleIdForOwned`
 * throws.
 *
 * A serialising lock held by five stores that keep runs, threads, briefs or
 * terms per article: chat, searches, referee criteria, Skim briefs and added
 * glossary terms all read the current state and then write a new one, and two requests doing that at once
 * would otherwise both win.
 *
 * **The owner is in the locking statement, not looked up before it.** An
 * article can change hands (pg-article-transfer.ts) while this waits. At `read
 * committed` Postgres re-checks the `where` on the row it waited for, so the
 * old owner's write finds nothing and stops, rather than landing on the new
 * owner's article.
 * docs/postmortems/261027b-authorisation-by-a-parent-lookup-expires-before-a-child-row-read-or-write.md.
 * So use the id this returns, never one read before the transaction.
 *
 * `select … for update` locks the rows the statement *returns*, so no row
 * means no lock, and this throws
 * (docs/postmortems/260901f-a-for-update-that-locks-nothing.md). Anything that
 * wants to lock a row it may have to create wants
 * [`lockOrCreateArticle`](pg-revisions.ts) instead.
 *
 * Named `lockArticleRow` rather than `lockArticle` because `pg-revisions.ts`
 * has a `lockArticle(tx, slug)` of its own with a different contract: it
 * returns the whole row and is allowed to find nothing. Two functions with one
 * name and two contracts is how the wrong one gets called.
 */
export async function lockArticleRow(
  tx: Pick<ReturnType<typeof getDb>, "select">,
  slug: string,
  ownerId: OwnerId,
): Promise<string> {
  requireSlug(slug);
  const [found] = await tx
    .select({ id: articles.id })
    .from(articles)
    .where(ownedSlug(slug, ownerId))
    .for("update");
  if (!found) throw notFound(slug);
  return found.id;
}

/**
 * **What counts as an article on somebody's shelf**, in SQL.
 *
 * Two rules, and neither is obvious from the outside:
 *
 * - **It has a published revision.** `beginRevision` creates the `articles` row
 *   before there is anything in it (pg-revisions.ts), so a first ingest that
 *   fails leaves a row with `current_revision_id` null — a slug with no
 *   article behind it. `listArticles` never sees one, because its `innerJoin`
 *   on that column drops it.
 * - **Its slug does not start with `_`.** `data/_jobs/` is the ingest queue's
 *   directory and the filesystem walk has always skipped the prefix; see
 *   `listArticles` below for why this is `left(slug, 1)` rather than `not
 *   like`, which is a trap.
 *
 * A predicate rather than a comment because there is now a **second** caller:
 * src/store/pg-admin.ts counts articles per owner for the admin page, and a
 * count that included failed ingests would say somebody has four articles while
 * their shelf shows three. GPT Sol found exactly that, 2026-08-27 — the
 * aggregate had been written from the column rather than from the rule.
 *
 * **It is the SQL-expressible half and not the whole rule.** `listArticles`
 * additionally drops a row whose revision has no tree, or no blocks, per row in
 * TypeScript. Those are not in here: the first is a column test that would be
 * easy to add and the second is an `exists`, and neither has ever excluded a
 * published article — `publishRevision` will not publish one. If that stops
 * being true, this is where the third rule goes.
 */
export function onTheShelf() {
  return and(isNotNull(articles.currentRevisionId), sql`left(${articles.slug}, 1) <> '_'`);
}

/**
 * **Which reads may take which column of `article_revisions`.**
 *
 * Every column is named here, and the map is asserted exhaustive against
 * `getTableColumns` in tests/store-revision-columns.test.ts. That exhaustiveness
 * is the whole mechanism: adding a column to the schema fails the test until
 * somebody says which reads want it, so a new column is never silently pulled
 * into a query nor silently dropped out of one.
 *
 * ## Why this replaced "everything except `raw_bytes`"
 *
 * One shared projection served six reads. `raw_bytes` came out of it on
 * 2026-08-27, after the library page was measured dragging the whole corpus
 * across the wire — 8 articles, **23.89 MB** against 0.01 MB for the columns
 * actually read, because `listArticles` runs its query once per article and
 * `raw_bytes` is the entire fetched document, up to 32 MiB at stage 1's
 * ceiling. Everything else was then frozen in place by the test written at the
 * same time, which asserted the selection was *exactly* "all columns but that
 * one".
 *
 * What that left behind: a glossary read pulling `extracted_html` and
 * `stamped_html` — the whole article, twice — plus the tree, the labels and the
 * ideas, in order to return a 10 KB glossary. About 508 KB of
 * it on a 360-block article, measured from the artefacts on disk that became
 * those columns. GPT Sol's review of docs/plans/260827am-glossary-read-latency.md said a
 * shared *narrow* set would still be the wrong shape, and it was right: the fix
 * is a projection per use.
 *
 * ## Two ways to want a column, since 2026-08-28
 *
 * The library asks four artefact columns one question — "is there one?" — and
 * it used to answer it by pulling the whole JSONB document across the wire and
 * writing `!= null`. On eight short articles that was 154 KB of tree, glossary,
 * summary, arc and tweets, per shelf load, to produce twenty booleans.
 *
 * So a read may take a column by `"value"` or by `"presence"`, and the two are
 * genuinely different facts about a query: presence is `is not null` evaluated
 * *in Postgres*, and the document never leaves the server. The distinction has
 * to be in the map because tests/store-revision-columns.test.ts asserts that a
 * query's projection is exactly what the policy grants it, and one axis cannot
 * say that the library may look at `glossary` but not read it.
 * docs/plans/260828c-library-read-latency.md § 3.
 */

/** By its value, or only by whether it is null. */
type ColumnUse = "value" | "presence";

/**
 * Which `has…` flag is the presence of which column — declared once.
 *
 * The projection spells its expressions out literally (see `REVISION_PROJECTIONS`
 * for why nothing here is built at runtime), the row type maps these keys to
 * `boolean`, and the policy test builds its expected key set from this rather
 * than from a naming convention it would otherwise have to guess.
 */
const PRESENCE_OF = {
  hasTree: "tree",
  hasArc: "arc",
  hasTweets: "tweets",
  hasGlossary: "glossary",
  /* Whether a draft holds a Bibliography: what tells its publication to queue
     the notes on its works (`publishRevisionIn`, plan 261017h). */
  hasBibliography: "bibliography",
  /* Whether we hold the source document, one half of the shelf rebuild's skip
     condition (feedback 6B). The kind rather than the digest because the kind
     is what `readRaw` (src/store/artifacts-pg.ts) needs to rebuild the manifest;
     `article_revisions_raw_source_both` keeps the two together. The completed
     fetch receipt is selected separately by `listArticlesQuery`. */
  hasRawSource: "rawSourceKind",
} as const satisfies Record<string, keyof typeof articleRevisions.$inferSelect>;

/** Exported for the test that guards the policy. Not a read seam. */
export const PRESENCE_OF_FOR_TEST = PRESENCE_OF;
type RevisionReader =
  | "article"
  | "library"
  | "metadata"
  | "publish"
  | "tweets"
  | "glossary"
  | "quotes"
  | "ideas"
  | "timeline"
  | "quiz"
  | "sketch"
  | "illustrated"
  | "reception"
  | "bibliography"
  | "faq"
  | "relations"
  /** The Explanations, owner only (src/explanations.ts, plan 261028c). */
  | "explanations"
  | "sourcesClaims"
  /** Situate's dossier, owner only (src/situate.ts, plan 261024o). */
  | "situate"
  /** The sources digest, owner only (src/sources-digest.ts, plan 261030b). */
  | "sourcesDigest"
  | "skim"
  | "crossrefs"
  | "simpleSummary"
  | "arc"
  /**
   * **The image manifest on its own**, for the route that serves one asset's
   * bytes — src/routes.ts § `sendArticleAsset`.
   *
   * Its own projection rather than reusing `article`, and the reason is the
   * same one `rawSource` gives below: this read runs once per *picture*, so a
   * PDF with eight figures runs it eight times on one page load, and the
   * `article` projection carries the whole tree — 37 KB on one article — plus
   * every metadata column, to answer a question that needs one `jsonb`.
   */
  | "assets"
  /**
   * **The raw document, and it is the only read that goes looking for it.**
   *
   * Its own projection rather than columns added to `article`, which every page
   * load runs. It held `raw_bytes` until 2026-09-01 — up to 32 MiB of source
   * document — and putting that on the read that draws the reading view would
   * have spent it on every article anybody opens. The bytes are an object in
   * the `sources` bucket now and this takes the reference, but the split still
   * earns its keep: this read runs once, when somebody presses *view the
   * original*, and it is the only request that is *for* the document.
   *
   * **`rawSource`, not `source`**, because `source` is already a *column* on
   * this table (`Meta.source`, which says "pdf"). One word for two things in one
   * file is the collision the `toc` rename was made to end (src/modes.ts).
   *
   * docs/plans/plain-mode-and-the-way-out.md § 5.
   */
  | "rawSource";

const REVISION_READ_POLICY: Record<
  keyof typeof articleRevisions.$inferSelect,
  Partial<Record<RevisionReader, ColumnUse>>
> = {
  /* Identity. Every read has to know which revision it is looking at. */
  /* Every read, without exception — a projection with no `id` cannot say which
     revision it read. `sketch` and `arc` were absent until 2026-08-30, and
     their projections had been selecting it all along: the two reads were not
     in the loop in tests/store-revision-columns.test.ts, so nothing compared
     them to this. */
  id: {
    article: "value", library: "value", metadata: "value", publish: "value",
    tweets: "value", glossary: "value", quotes: "value", ideas: "value",
    sketch: "value", arc: "value", timeline: "value", quiz: "value", rawSource: "value",
    illustrated: "value", reception: "value", assets: "value", bibliography: "value", faq: "value",
    relations: "value", skim: "value", crossrefs: "value", simpleSummary: "value",
    explanations: "value",
    sourcesClaims: "value",
    situate: "value",
    sourcesDigest: "value",
  },
  articleId: { publish: "value" },
  /* `publish` refuses a revision that is not still a draft. */
  status: { publish: "value" },
  /* **`publish`, and only `publish`.** The lineage a draft records at mint
     (src/db/schema.ts, drizzle/0047) is what `publishRevisionIn` compares with
     the pointer it is about to move — a draft may replace the revision it was
     copied from and nothing else — so the publication's own projection has to
     be able to see it.

     It was `{}` until 2026-09-01, when the guard lived in `pgStoreSession` and
     read the column through `openOrBeginJobDraft` instead. That was a guard in
     one caller, which the next caller forgets: standalone `publishRevision`
     never read the column and buried whatever had published while a draft sat
     there. GPT Sol, finding 1 of docs/plans/260901d-stage3-code-review-sol.md.

     Still no *reader* grant, and that is deliberate: nothing a page draws
     depends on which revision a draft was copied from, so a grant to `article`,
     `library` or `metadata` would widen a projection for a fact nobody
     prints. */
  basedOnRevisionId: { publish: "value" },

  /* `metaFrom` — the reading view's masthead and the library card. */
  /* `metadata` reads these three because the freshness fingerprint of every
     article-reading artefact covers them — src/source-hash.ts §
     `articleFingerprint` — and so, since 2026-08-31, does each of those
     artefacts' own read. The prompt head carries `TITLE:`, `BY:` and
     `PUBLISHED IN:` (src/article-prompt.ts), so a changed *extracted* title is
     a different question, and a read that could not see the name would report
     every one of them current for ever. Three columns, never `...META_COLUMNS`:
     `fetchedAt` in a fingerprint would mark everything stale on every
     re-fetch. */
  title: {
    article: "value", library: "value", metadata: "value", arc: "value",
    tweets: "value", glossary: "value", quotes: "value", ideas: "value",
    sketch: "value", timeline: "value", quiz: "value",
    /* Pass B sends `articleWithIds`, so this stage is judged on the cited head
       exactly as `ideas`, `sketch`, `timeline` and `quiz` are. */
    reception: "value",
    /* `bibliography` sends `articleWithIds` too, so it is judged on the cited
       head and the outline, as `ideas` is. */
    bibliography: "value",
    /* `faq` sends `articleWithIds` over the body, byte-identical to `ideas`,
       so it is judged on the cited head and the outline as `ideas` is. */
    faq: "value",
    /* `faq`'s bytes and `faq`'s fingerprint, so the same cited columns. */
    relations: "value",
    /* `faq`'s bytes and `faq`'s fingerprint again (plan 261028c). */
    explanations: "value",
    /* Claims' rendered article head carries this field. */
    sourcesClaims: "value",
    situate: "value",
    /* Situate's rendered head, so the same cited columns (plan 261030b). */
    sourcesDigest: "value",
    /* Its article head, so the same cited metadata columns as `faq`. */
    crossrefs: "value",
    /* `articleWithIds` over the body, so the same cited head as `crossrefs`. */
    simpleSummary: "value",
    /* **Not because this stage's own prompt prints them** — its prompt prints
       the scene — but because this read reports the *Sketch's* staleness as
       well as its own, and answering that needs exactly what the `sketch` read
       needs. src/store/pg.ts § `REVISION_PROJECTIONS.illustrated`. */
    illustrated: "value",
  },
  byline: {
    article: "value", library: "value", metadata: "value", arc: "value",
    tweets: "value", glossary: "value", quotes: "value", ideas: "value",
    sketch: "value", timeline: "value", quiz: "value",
    /* Pass B sends `articleWithIds`, so this stage is judged on the cited head
       exactly as `ideas`, `sketch`, `timeline` and `quiz` are. */
    reception: "value",
    /* `bibliography` sends `articleWithIds` too, so it is judged on the cited
       head and the outline, as `ideas` is. */
    bibliography: "value",
    /* `faq` sends `articleWithIds` over the body, byte-identical to `ideas`,
       so it is judged on the cited head and the outline as `ideas` is. */
    faq: "value",
    /* `faq`'s bytes and `faq`'s fingerprint, so the same cited columns. */
    relations: "value",
    /* `faq`'s bytes and `faq`'s fingerprint again (plan 261028c). */
    explanations: "value",
    /* Claims' rendered article head carries this field. */
    sourcesClaims: "value",
    situate: "value",
    /* Situate's rendered head, so the same cited columns (plan 261030b). */
    sourcesDigest: "value",
    /* Its article head, so the same cited metadata columns as `faq`. */
    crossrefs: "value",
    /* `articleWithIds` over the body, so the same cited head as `crossrefs`. */
    simpleSummary: "value",
    /* **Not because this stage's own prompt prints them** — its prompt prints
       the scene — but because this read reports the *Sketch's* staleness as
       well as its own, and answering that needs exactly what the `sketch` read
       needs. src/store/pg.ts § `REVISION_PROJECTIONS.illustrated`. */
    illustrated: "value",
  },
  siteName: {
    article: "value", library: "value", metadata: "value", arc: "value",
    tweets: "value", glossary: "value", quotes: "value", ideas: "value",
    sketch: "value", timeline: "value", quiz: "value",
    /* Pass B sends `articleWithIds`, so this stage is judged on the cited head
       exactly as `ideas`, `sketch`, `timeline` and `quiz` are. */
    reception: "value",
    /* `bibliography` sends `articleWithIds` too, so it is judged on the cited
       head and the outline, as `ideas` is. */
    bibliography: "value",
    /* `faq` sends `articleWithIds` over the body, byte-identical to `ideas`,
       so it is judged on the cited head and the outline as `ideas` is. */
    faq: "value",
    /* `faq`'s bytes and `faq`'s fingerprint, so the same cited columns. */
    relations: "value",
    /* `faq`'s bytes and `faq`'s fingerprint again (plan 261028c). */
    explanations: "value",
    /* Claims' rendered article head carries this field. */
    sourcesClaims: "value",
    situate: "value",
    /* Situate's rendered head, so the same cited columns (plan 261030b). */
    sourcesDigest: "value",
    /* Its article head, so the same cited metadata columns as `faq`. */
    crossrefs: "value",
    /* `articleWithIds` over the body, so the same cited head as `crossrefs`. */
    simpleSummary: "value",
    /* **Not because this stage's own prompt prints them** — its prompt prints
       the scene — but because this read reports the *Sketch's* staleness as
       well as its own, and answering that needs exactly what the `sketch` read
       needs. src/store/pg.ts § `REVISION_PROJECTIONS.illustrated`. */
    illustrated: "value",
  },
  lang: { article: "value", library: "value" },
  excerpt: { article: "value", library: "value", publish: "value" },
  note: { article: "value", library: "value" },
  /* A minimal paper's card shows them (`LibraryEntry.abstract`, `.doi`), and
     `metaFrom` puts them on every owner-facing `Meta`. No prompt reads either. */
  abstract: { article: "value", library: "value" },
  doi: { article: "value", library: "value" },
  journal: { article: "value", library: "value" },
  /* A `Meta` field the Metadata page shows, so `article`. No card prints it and
     no prompt reads it: the title a model is shown is `title` (plan 261005g). */
  titleOriginal: { article: "value" },
  /* A `Meta` field, so `article`; and the shelf sorts and prints it beside
     `publishedAt`, so `library`. Sources Digest names the code-owned year in
     its planner and writer prompts, and Situate checks its findings against it,
     so their own reads and `metadata` need it to decide freshness. Still not
     `timeline`: a year is too coarse a frame to resolve "last March" against
     (plan 261004h). */
  publishedYear: { article: "value", library: "value", metadata: "value", situate: "value", sourcesDigest: "value" },
  /* **`timeline` and `metadata`**, plus Situate's and Sources Digest's reads — Timeline's
     freshness fingerprint carries the publication date
     (src/source-hash.ts § `datedArticleFingerprint`), because it is the frame a
     year-less "on July 7" is read against. `article` and `library` take it
     because it is a `Meta` field and both rebuild a `Meta` through `metaFrom`;
     the library sorts on `fetchedAt` and shows this nowhere yet, but a `Meta`
     assembled without it would be a different artefact from the one on disk and
     tests/store-parity.test.ts compares the two.

     Deliberately **not** on `ideas`, `sketch`, `arc`, `tweets`, `glossary` or
     `quotes`: none of their prompts prints a date, so a fingerprint over it
     would spend a paid model call every time a publisher re-dated a post. */
  publishedAt: {
    article: "value", library: "value", metadata: "value", timeline: "value",
    situate: "value",
    sourcesDigest: "value",
  },
  /* `ideas`, `sketch` and `metadata` since 2026-08-31: those two stages send
     `articleWithIds`, whose head prints a `URL:` line, so their freshness
     fingerprint covers it and a read that could not see the column would report
     them stale for ever. src/source-hash.ts § `articleWithIdsFingerprint`. Not
     on the other four — `articleText` never prints a URL, and a fingerprint
     over a line the model was never shown spends a model call for nothing. */
  finalUrl: {
    article: "value", library: "value", metadata: "value", ideas: "value", sketch: "value",
    /* `timeline` sends `articleWithIds` too, so its head prints the same
       `URL:` line — it is the cited set plus the date, not a set of its own. */
    timeline: "value",
    /* `tweets` since `tweets/5` (2026-09-29): each post names its passages, so
       it sends `articleWithIds` and its fingerprint covers the `URL:` line.
       docs/plans/260929f-tweets-become-a-mode-with-a-wide-band-and-block-links.md. */
    tweets: "value",
    /* `quiz` for the same reason as `ideas` and `sketch`: it sends
       `articleWithIds`, whose head prints a `URL:` line, so its freshness
       fingerprint covers it. A read that could not see the column would compute
       a fingerprint with an empty URL in it and report every quiz stale for
       ever, on every article that has one. */
    quiz: "value",
    /* `debate` for that reason and for one more of its own: this is the stage
       that sends the article's own address to a *web search*, so the URL is not
       merely printed in its head — it is the thing pass A asks the web about,
       and it is what `selfSource` compares every returned citation against. A
       read that could not see the column would compute the same fingerprint
       every other article has. */
    reception: "value",
    /* `bibliography` sends `articleWithIds` too, so it is judged on the cited
       head and the outline, as `ideas` is. */
    bibliography: "value",
    /* `faq` sends `articleWithIds` over the body, byte-identical to `ideas`,
       so it is judged on the cited head and the outline as `ideas` is. */
    faq: "value",
    /* `faq`'s bytes and `faq`'s fingerprint, so the same cited columns. */
    relations: "value",
    /* `faq`'s bytes and `faq`'s fingerprint again (plan 261028c). */
    explanations: "value",
    /* Claims' rendered article head carries this field. */
    sourcesClaims: "value",
    situate: "value",
    /* Situate's rendered head, so the same cited columns (plan 261030b). */
    sourcesDigest: "value",
    /* Its article head, so the same cited metadata columns as `faq`. */
    crossrefs: "value",
    /* `articleWithIds` over the body, so the same cited head as `crossrefs`. */
    simpleSummary: "value",
    /* **Not because this stage's own prompt prints them** — its prompt prints
       the scene — but because this read reports the *Sketch's* staleness as
       well as its own, and answering that needs exactly what the `sketch` read
       needs. src/store/pg.ts § `REVISION_PROJECTIONS.illustrated`. */
    illustrated: "value",
  },
  fetchedAt: { article: "value", library: "value" },
  rawSha256: { article: "value", library: "value" },
  source: { article: "value", library: "value" },
  extractMethod: { article: "value", library: "value" },
  pages: { article: "value", library: "value" },
  unverified: { article: "value", library: "value" },
  recall: { article: "value", library: "value" },
  pagesChecked: { article: "value", library: "value" },
  /* The library takes it only because it shares `META_COLUMNS` with the
     article read, as `recall` does; the shelf shows neither. */
  quality: { article: "value", library: "value" },

  /* The tree: the article renders it, `ideas` compares it (src/ideas.ts §
     `inputFingerprint` — that artefact is written from the skeleton as much as
     from the paragraphs), the metadata page checks it, and `publish` refuses a
     revision without one.

     The library only asks whether there is one, and asks it in SQL. It used to
     take the whole document — 37 KB on one article — to write `if (!tree)
     continue`. */
  tree: {
    article: "value", metadata: "value", publish: "value", ideas: "value",
    /* `arc` and `sketch` for the same reason `ideas` has it: all three hash the
       outline as well as the blocks, so a blocks-only comparison would call a
       re-sectioned article's artefact current while the filesystem store called
       it stale — see `REVISION_PROJECTIONS.sketch`.

       **`tweets` and `glossary` joined them on 2026-08-31**, when
       the other fingerprints were completed to match: every one of these
       prompts is built out of `partsOf(tree)`, so all of them
       were always reading it and only some were comparing it. The marginal
       cost is small where it lands — each of these reads already pulls every
       block's id and text through `blockHashInputs` to compute the same
       fingerprint, which is the whole article. */
    arc: "value", sketch: "value", timeline: "value", quiz: "value",
    tweets: "value", glossary: "value",
    /* Pass B renders the article from the tree's body blocks and its
       `sourceHash` is `articleWithIdsFingerprint`, which hashes the outline as
       well as the paragraphs — so a blocks-only comparison would call a
       re-sectioned article's debate current while the filesystem store called
       it stale. */
    reception: "value",
    /* `bibliography` sends `articleWithIds` too, so it is judged on the cited
       head and the outline, as `ideas` is. */
    bibliography: "value",
    /* `faq` hashes the outline too: the skeleton is in its user message. */
    faq: "value",
    /* FAQ's fingerprint exactly, so the outline too. */
    relations: "value",
    /* Exact rendered body and head; tree only for the fallback title (plan 261028c). */
    explanations: "value",
    /* Only for Claims' fallback head when metadata has no title. */
    sourcesClaims: "value",
    situate: "value",
    sourcesDigest: "value",
    /* The top-level skeleton is in its user message, so it needs the tree. */
    crossrefs: "value",
    /* Not for a skeleton — its user message is a constant — but for the
       fallback head title (`fallbackHeadTitle(tree)`) its fingerprint prints
       when there is no metadata. */
    simpleSummary: "value",
    /* `quotes` arrived from another session on 2026-08-31 taking
       `FINGERPRINT_COLUMNS` in its projection, which is right — it hashes the
       outline like its five neighbours — and this line had not caught up.
       tests/store-revision-columns.test.ts is what noticed. */
    quotes: "value",
    /* **Not because this stage's own prompt prints them** — its prompt prints
       the scene — but because this read reports the *Sketch's* staleness as
       well as its own, and answering that needs exactly what the `sketch` read
       needs. src/store/pg.ts § `REVISION_PROJECTIONS.illustrated`. */
    illustrated: "value",
    /* The route's prompt prints each quote's section path and the top-level
       outline with its gists, and says which quotes carry which Idea by
       position in it — all hashed into its `sourceHash` (plan 260928a stage 6). */
    skim: "value",
    library: "presence",
  },
  arc: { article: "value", library: "presence", metadata: "value", arc: "value" },
  /* **The reading view only.** Not the shelf, which would ship every paper's
     twenty-five authors and their institutions on every homepage load to draw a
     card that shows the byline; not any artefact's fingerprint, because no
     prompt prints it and a column no prompt reads must not make anything stale.
     Plan 260929d § 1. */
  authors: { article: "value" },

  /* **The image manifest, and the reading view is the only read that takes
     it.** It is what tells the reader which `<img src>` we hold a copy of, so
     an `article` read without it is an article that hot-links every image to
     the publisher — the feature reporting success by doing nothing, which is
     the whole reason `Article.assets` (src/types.ts) is a required key holding
     `Assets | undefined` rather than an optional one.

     **And on `metadata`, because that page draws a row for every step in
     `STEP_ORDER` automatically and asks each one "would we write this again
     today".** Without the column here, `isCurrent` below falls to its
     `default: true` arm and a manifest built against paragraphs that have since
     changed reports itself current on the one page whose whole job is to say
     otherwise — while the filesystem store, which asked the step's own `stamp`,
     said the opposite about the same article.

     Not on the library: a card says nothing about images, and a presence flag
     nobody draws is a column in a query for no reason.

     **And on `assets`, which is the read that exists for exactly this column**
     — `sendArticleAsset` (src/routes.ts) looks a hash up in this manifest and
     rebuilds the storage key from what it finds, so the manifest *is* the
     authorisation for handing over the bytes. GPT Sol, I-5. */
  /* `illustrated` too: the paper's stored figures are in that artefact's
     fingerprint (src/illustrated-figures.ts § `figuresFingerprint`). */
  assets: { article: "value", metadata: "value", assets: "value", illustrated: "value" },

  /* Each artefact goes to the one read that returns it, and to the metadata
     page, which asks of every artefact "would we write this again today".

     **The library takes all four by presence**, which is the whole of what a
     card shows: four ticks in a tooltip. Reading the documents to compare them
     with null was the second half of docs/plans/260828c-library-read-latency.md. */
  tweets: { metadata: "value", tweets: "value", library: "presence" },
  glossary: { metadata: "value", glossary: "value", library: "presence" },
  /* Its own reader and the metadata page, and **not the library**: a card shows
     four ticks and a fifth would not fit — the same call `sketch` makes below. */
  quotes: {
    metadata: "value",
    quotes: "value",
    /* **The Skim read takes the QUOTES**, as the Illustrated read takes
       the Sketch: the route's `sourceHash` is a hash of this column, and the
       band says how many quotes are not on the route. No fingerprint columns,
       because the route never read the article's prose; since stage 6 it
       takes the Ideas and the tree as well (their entries). */
    skim: "value",
  },
  /* The Skim read takes the Ideas since stage 6 of plan 260928a: the
     route's prompt is given them, so its `sourceHash` covers them. */
  ideas: { metadata: "value", ideas: "value", skim: "value" },
  /* Its own reader and the metadata page, and **not the library**, on the same
     call `quotes` and `sketch` make: a card shows four ticks and a fifth would
     not fit. */
  timeline: { metadata: "value", timeline: "value" },
  /* Its own reader and the metadata page, and **not the library**: a card shows
     four ticks and a fifth would not fit, and a scene is the widest artefact
     here — up to 46KB of coordinates — so reading it to answer a boolean on a
     list of forty articles is exactly the cost docs/plans/260828c-library-read-latency.md
     was written about. */
  sketch: {
    metadata: "value",
    sketch: "value",
    /* **The Illustrated read takes the SKETCH**, which is the only read here
       that wants somebody else's artefact — and it is the whole of what it
       wants, because what a plate was painted from is the scene rather than the
       article. src/illustrated.ts § `inputFingerprint`. */
    illustrated: "value",
  },
  /* **Its own reader, and the metadata page.** Not the library, on the same
     call `quotes`, `timeline` and `sketch` make: a card shows four ticks and a
     fifth would not fit.

     **The `metadata` grant is not optional and the plan asked for it to be
     left out.** Two things make it impossible: `ProfileCarrying` is derived
     from `ArtifactMap`, so `personalisedSteps` will not compile without this
     column — and the sentence an owner reads before publishing would otherwise
     name five personalised artefacts while a sixth, painted for their profile,
     goes public unmentioned, which is the exact bug that list was rewritten to
     end. And `isCurrent` has to have an arm for every stamped step
     (tests/store-revision-columns.test.ts), which it cannot answer without the
     column: falling to `default: true` is the failure that has caught `ideas`,
     `sketch` and `timeline` in turn. The column is cheap — the plates' bytes
     are in the blob store and this holds only their hashes — so the cost the
     instruction was guarding against is not there. */
  illustrated: { metadata: "value", illustrated: "value" },
  /* Its own reader and the metadata page, and **not the library**, on the same
     call `quotes`, `timeline` and `sketch` make: a card shows four ticks and a
     fifth would not fit. */
  quiz: { metadata: "value", quiz: "value" },
  /* Its own reader and the metadata page, and **not the library**, on the same
     call `quotes`, `timeline`, `sketch` and `quiz` make: a card shows four ticks
     and a fifth would not fit.

     The `metadata` grant is not optional, for the reason spelled out on
     `illustrated` above: `isCurrent` has to have an arm for every stamped step
     (tests/store-revision-columns.test.ts), and it cannot answer without the
     column. Falling to `default: true` is the failure that has caught `ideas`,
     `sketch` and `timeline` in turn. */
  reception: { metadata: "value", reception: "value" },
  /* Its own reader and the metadata page, and not the library — the call
     `quotes`, `timeline` and `reception` make. `isCurrent` needs the column for
     its arm. */
  bibliography: { metadata: "value", bibliography: "value", publish: "presence" },
  /* The metadata page, and **the Bibliography's own read**, which attaches each
     note to its row (`attachBlurbs` in `loadBibliography`, plan 261017h stage
     3c). A visitor's read selects it separately (src/store/public-reader.ts). */
  citationBlurbs: { metadata: "value", bibliography: "value" },
  /* **No read takes it.** Bibliography's column before plan 261009w, kept
     equal to `bibliography` by a trigger only for the pre-rename code during
     the deploy; dropped by the contract migration (src/db/schema.ts §
     `legacyCitations`). */
  legacyCitations: {},
  /* Reception's and the claims list's columns before the same plan
     (`debate`, `debate_claims`), likewise. */
  legacyDebate: {},
  legacyDebateClaims: {},
  /* Its own reader and the metadata page, and not the library — the call
     `quiz` and `bibliography` make. `isCurrent` needs the column for its arm. */
  faq: { metadata: "value", faq: "value" },
  /* Its own reader and the metadata page, and not the library — the call
     `faq` makes. `isCurrent` needs the column for its arm. **And no public
     read**: src/store/public-reader.ts does not select it (Sol P1-4,
     docs/plans/261003f-marginalia-relation-words-and-timeline-events.md). */
  relations: { metadata: "value", relations: "value" },
  /* Its own reader and the metadata page, and not the library — the call
     `relations` makes. `isCurrent` needs the column for its arm, and
     `personalisedSteps` because it carries a `profileHash`. **And no public
     read**: src/store/public-reader.ts does not select it — owner only (plan
     261028c § The step). */
  explanations: { metadata: "value", explanations: "value" },
  /* Its own reader and the metadata page, and not the library — the call
     `faq` makes. `isCurrent` needs the column for its arm. And the public
     read, in src/store/public-reader.ts: generated output is readable by a
     visitor by default (docs/project/mode.md § The artefact).
     docs/plans/261008i-debate-claims-picked-by-the-reader.md. */
  sourcesClaims: { metadata: "value", sourcesClaims: "value" },
  /* Its own reader and the metadata page, and not the library. `isCurrent`
     needs the column for its arm, and `personalisedSteps` needs it because it
     carries a `profileHash`. **And no public read**: src/store/public-reader.ts
     does not select it — owner only (plan 261024o, S9). */
  situate: { metadata: "value", situate: "value" },
  /* Situate's grants for Situate's reasons: its own reader and the metadata
     page; `isCurrent` and `personalisedSteps` need the column. **No public
     read** — owner only (plan 261030b). */
  sourcesDigest: { metadata: "value", sourcesDigest: "value" },
  /* Its own reader and the metadata page, and not the library — the call
     `faq` makes. `isCurrent` needs the column for its arm, and
     `personalisedSteps` needs it because the route carries a `profileHash`. */
  skim: { metadata: "value", skim: "value" },
  /* Its own reader and the metadata page, and not the library — the call
     `faq` makes. `isCurrent` needs the column for its arm. */
  crossrefs: { metadata: "value", crossrefs: "value" },
  /* **The owner's article read, the metadata page and the publication.** The
     public reader selects it independently and src/public/dto.ts, a listed
     defence (security-map.md), publishes only current `{from, to, kinds}`
     stretches. `article` because the reading view folds what it names, behind
     `matterForReader`; `metadata` for `isCurrent`'s arm; `publish` because the
     publication queues the step when the value is not about the blocks it
     publishes.
     docs/plans/261018a-front-and-back-matter-marked-at-import-and-folded-by-default.md. */
  matter: { article: "value", metadata: "value", publish: "value" },
  /* Its own reader and the metadata page, and not the library — the call
     `faq` makes. `isCurrent` needs the column for its arm. And the public
     read, in src/store/public-reader.ts: generated output is readable by a
     visitor by default (docs/project/mode.md § The artefact).
     docs/plans/260930i-simple-summaries-eli15-sub-mode.md. */
  simpleSummary: { metadata: "value", simpleSummary: "value" },

  /* **Read by nobody through here.** The two HTML columns are the whole article
     again, and they are pipeline artefacts reached through
     src/store/artifacts.ts and src/store/export.ts, never through a revision
     read — traced by grep, and independently by GPT Sol, 2026-08-27. `labels`
     likewise.

     `rawBytes` used to head this list, at up to 32 MiB of source document, and
     it was the finding this whole map was written for. The column was dropped
     on 2026-09-01; the document is an object in the `sources` bucket now, and
     the `rawSource` read takes the reference to it rather than the bytes. */
  extractedHtml: {},
  stampedHtml: {},
  /**
   * **Still nobody, and it stayed that way when `labels` became a step**
   * (2026-09-06), which was a real decision rather than an omission.
   *
   * The metadata page draws a row for every name in `STEP_ORDER` and asks each
   * one *"would we write this again today"*, so this step needs an `isCurrent`
   * arm or it falls to `default: true` and reports every run current for ever.
   * That arm reads the step's **run row** instead of this column — the three
   * values it needs are on the row, the runs are already selected, and this
   * column is one of the largest on the table at a label per paragraph. See
   * `isCurrent` § `case "labels"`.
   */
  labels: {},
  /* **The reading view, and only the reading view.** It is not an artefact and
     nothing about it is a freshness question, so `metadata` has no use for it —
     `isCurrent` asks "would we write this again today" of a *step*, and this
     column answers a different question about the same labels. The library shows
     four ticks and this is not a fifth.

     The `article` grant is not optional: without it every reader gets a run of
     blank leaf cells the moment stage 2 starts writing `pending`, which is the
     regression this whole stage exists to prevent (src/web/nav-labels.ts). It is
     one short text value on a read that already pulls every block.

     **The `publish` grant is the enqueue**, and it is the whole of what decides
     it. `publishRevisionIn` (src/store/pg-revisions.ts) queues the free `labels`
     successor for a revision that publishes `pending` and for no other — so
     without the column on this read, either every publication buys a job or none
     does, and the projection is a named list of columns precisely so that
     question has to be answered rather than inherited. */
  navLabelStatus: { article: "value", publish: "value" },
  requestedUrl: {},
  /* **Not on any read**, and deliberately not on `rawSource`. It is the
     *origin's* Content-Type header, and the response's is decided from
     `raw_source_kind` instead — a valid PDF fetched as
     `application/octet-stream` would otherwise be served as one. It was granted
     to `rawSource` only so that `readRawDocument` could sniff the legacy
     `raw_bytes` branch, which had no recorded kind to prefer; that branch went
     with the column on 2026-09-01. `db:export` still writes it into `raw.json`,
     but that reads the whole table rather than coming through here. */
  rawContentType: {},
  rawEncoding: {},
  /* `library: "presence"` since 2026-09-30: the shelf's rebuild needs this half
     of `stepIsDone(fetch)` without reading the reference itself. The completed
     run row is the other half (feedback 6B; `LibraryEntry.sourceReusable`). */
  rawSourceKind: { rawSource: "value", library: "presence" },
  rawSourceSha256: { rawSource: "value" },
  /* Raw-source provenance, arriving 2026-08-28 with another agent's
     delete-the-importer work. Reached through src/store/export.ts and the
     artefact store, never through a revision read — `rawFilename` is
     reader-facing (it is what an uploaded PDF should download as) and will
     want a grant here the day something serves it, which is exactly what this
     map is for. */
  rawByteCount: {},
  /* Stage 1's page count of the stored PDF (plan 261020b). Read by the
     pipeline through the artefact store, never by a revision read. */
  rawPages: {},
  /* **The grant this map's own note predicted.** It said `rawFilename` is
     reader-facing — *"it is what an uploaded PDF should download as"* — and
     *"will want a grant here the day something serves it, which is exactly what
     this map is for"*. `GET /api/source/:slug` is that day, 2026-08-31.

     **Two more grants on 2026-09-07, and for a second reason entirely.** The
     column's own comment in src/db/schema.ts says `origin` "is derivable from
     the two URLs being null" — which was never quite true, because a fetched
     revision may be published with neither. What *is* true is that this column
     is non-null exactly when the document came off a reader's disk, and that
     became the question the masthead and the metadata page had to ask when an
     uploaded document stopped always being a PDF (`cameOffADisk` in
     src/web/SourceLink.tsx; docs/plans/260907b-upload-an-html-file-and-a-url-for-a-pdf.md).
     So it joins `META_COLUMNS`, and the two reads that build a `Meta` take it.
     Not `public`: a filename is a string the reader chose, and publishing a
     document is not publishing what they called it. */
  rawFilename: { rawSource: "value", article: "value", library: "value" },
  /* **Where an uploaded page says it was saved from** — `Meta.savedFrom`, so on
     the two reads that build a `Meta` (it is in `META_COLUMNS`). A claim out of
     a file, shown and never fetched; the duplicate lookup reads it with its own
     query (src/store/find-article.ts), and a visitor's projection is
     src/store/public-reader.ts's. Plan 261018j § Stage 3. */
  savedFromUrl: { article: "value", library: "value" },
  /* **The library's cached scalars, and the library now reads them.**
     They are written by `deriveLibraryScalars` (src/library-scalars.ts) inside
     the same transaction that writes the blocks and the tree they describe —
     by `publishRevision` — so they cannot describe text that is no longer
     there. That atomicity, not immutability, is the invariant.

     This used to name "the importer's in-place update" as the second writer,
     and the importer was deleted on 2026-09-01. `publishRevision` is the only
     one left. docs/plans/260903e-glossary-delete-in-postgres.md.

     Until 2026-08-28 no read selected them and the shelf recomputed all five
     from every block row of every article, once per homepage load. */
  wordCount: { library: "value" },
  blockCount: { library: "value" },
  partCount: { library: "value" },
  sectionCount: { library: "value" },
  rootGist: { library: "value" },
  /* **The difficulty rating a screen shows: two levels and the model's
     sentence** (plan 261005j). `metaFrom` builds `Meta.readingDifficulty`
     from them, so they are in `META_COLUMNS` and both reads that build a
     `Meta` take all three: the article for its masthead, tile and card, the
     shelf so `describeArticle` multiplies the same minutes off the same
     `Meta`. The shelf does not print the sentence; it rides along so there is
     one way to build the rating rather than two.

     No fingerprint reads them and no prompt is sent them. */
  readingLanguage: { article: "value", library: "value" },
  readingIdeas: { article: "value", library: "value" },
  readingDifficultyReason: { article: "value", library: "value" },
  /* Which model, and when. No owner-facing read selects either: the two
     exports read the row whole, and a visitor's projection
     (src/store/public-reader.ts) leaves them out too. */
  readingDifficultyModel: {},
  readingDifficultyRatedAt: {},
  createdAt: {},
};

/* The `metaFrom` scalars, which two reads want and neither should spell twice. */
const META_COLUMNS = {
  title: articleRevisions.title,
  byline: articleRevisions.byline,
  siteName: articleRevisions.siteName,
  lang: articleRevisions.lang,
  excerpt: articleRevisions.excerpt,
  publishedAt: articleRevisions.publishedAt,
  note: articleRevisions.note,
  abstract: articleRevisions.abstract,
  doi: articleRevisions.doi,
  journal: articleRevisions.journal,
  publishedYear: articleRevisions.publishedYear,
  finalUrl: articleRevisions.finalUrl,
  fetchedAt: articleRevisions.fetchedAt,
  rawSha256: articleRevisions.rawSha256,
  rawFilename: articleRevisions.rawFilename,
  savedFromUrl: articleRevisions.savedFromUrl,
  source: articleRevisions.source,
  extractMethod: articleRevisions.extractMethod,
  pages: articleRevisions.pages,
  unverified: articleRevisions.unverified,
  recall: articleRevisions.recall,
  pagesChecked: articleRevisions.pagesChecked,
  quality: articleRevisions.quality,
  readingLanguage: articleRevisions.readingLanguage,
  readingIdeas: articleRevisions.readingIdeas,
  readingDifficultyReason: articleRevisions.readingDifficultyReason,
} as const;

/**
 * What every article-reading artefact's freshness check needs beside its own
 * document: the outline, and the three metadata fields the prompt head carries.
 *
 * Named once because six projections take exactly these four and a seventh
 * spelling of them is a seventh chance to leave one out — which would not fail,
 * it would report that one artefact stale for ever in Postgres while the
 * filesystem store called the same article current. src/source-hash.ts §
 * `articleFingerprint`.
 *
 * Three metadata columns, never `...META_COLUMNS`: a projection that selects
 * more than its reader needs is the habit this whole map exists to break, and
 * `fetchedAt` inside a fingerprint would mark every artefact stale on every
 * re-fetch of an unchanged page.
 */
const FINGERPRINT_COLUMNS = {
  tree: articleRevisions.tree,
  title: articleRevisions.title,
  byline: articleRevisions.byline,
  siteName: articleRevisions.siteName,
} as const;

/**
 * The same four **plus `final_url`**, for the two reads whose stage sends
 * `articleWithIds` — `ideas` and `sketch`, whose prompt head prints a `URL:`
 * line that the other four never send (src/source-hash.ts §
 * `articleWithIdsFingerprint`).
 *
 * A second constant rather than widening the first, so the four stages that
 * must **not** be judged on a URL cannot quietly acquire one. `citedMetaFinger‑
 * printOf` requires the column in its argument type, so a projection that
 * forgot it is a compile error at the call site rather than a fingerprint built
 * without it.
 */
const CITED_FINGERPRINT_COLUMNS = {
  ...FINGERPRINT_COLUMNS,
  finalUrl: articleRevisions.finalUrl,
} as const;

/**
 * The cited set **plus `published_at`**, for the one read whose stage hashes the
 * publication date itself — `timeline`, and no other
 * (src/source-hash.ts § `MetaFingerprintDated`).
 *
 * A third constant rather than widening the second, for the identical reason
 * the second is not a widening of the first: `ideas` and `sketch` must **not**
 * be judged on a date their prompt never prints, and a shared set is how they
 * would quietly acquire one. Widening `MetaFingerprint` itself would have been
 * worse still — it feeds five paid stages, so the first article re-extracted
 * would mark all five stale over bytes no model ever saw.
 */
const DATED_FINGERPRINT_COLUMNS = {
  ...CITED_FINGERPRINT_COLUMNS,
  publishedAt: articleRevisions.publishedAt,
} as const;

/**
 * The cited set plus both date shapes, for Sources Digest, whose prompts name
 * the year from `published_at` or `published_year`, and Situate, whose findings
 * are checked against it. Omitting either here would let a read call the
 * artefact current after its reference year changed.
 */
const YEAR_FINGERPRINT_COLUMNS = {
  ...CITED_FINGERPRINT_COLUMNS,
  publishedAt: articleRevisions.publishedAt,
  publishedYear: articleRevisions.publishedYear,
} as const;

/**
 * The projections themselves — **written out, not built from the policy**.
 *
 * A projection derived from the map at runtime is opaque to Drizzle, which then
 * types every row as `never` or as the whole table; either way the compiler
 * stops being able to tell a selected column from an unselected one, which is
 * most of what these are for. Written literally, reading a field a read did not
 * ask for is a type error at the call site rather than an `undefined` that
 * looks like missing data.
 *
 * The cost is that the map and these can drift, so
 * tests/store-revision-columns.test.ts asserts each projection's keys equal the
 * columns the policy assigns it. That is the assertion GPT Sol asked for: the
 * map alone proves only that somebody classified every column, not that any
 * query obeys the classification.
 */
export const REVISION_PROJECTIONS = {
  article: {
    id: articleRevisions.id,
    ...META_COLUMNS,
    /* Owner-only import provenance; the shelf does not display or need it. */
    titleOriginal: articleRevisions.titleOriginal,
    authors: articleRevisions.authors,
    tree: articleRevisions.tree,
    arc: articleRevisions.arc,
    assets: articleRevisions.assets,
    /* Not an artefact — where the paragraph nav labels are in their life, so
       the client can withhold that layer rather than draw it empty. See the
       policy entry above, and src/db/schema.ts § `navLabelStatus`. */
    navLabelStatus: articleRevisions.navLabelStatus,
    /* The front and back matter to fold, which `loadArticle` hands on only
       when it is about these blocks (src/matter-current.ts § `matterForReader`). */
    matter: articleRevisions.matter,
  },
  /**
   * The shelf. **Five cached scalars and five booleans, and not one document.**
   *
   * `sql<boolean>` rather than drizzle's `isNotNull()`, and the difference is a
   * type rather than a value: 0.45.2 types `isNotNull()` as `SQL<unknown>`, so
   * every flag would arrive as `unknown` and the first `if (row.hasArc)` would
   * compile against anything. node-postgres parses a Postgres boolean into a
   * real `true`/`false` either way — checked against the database, not assumed.
   *
   * `.as(…)` on each, and it is **not** load-bearing today: this driver runs
   * selects in `rowMode: "array"` and drizzle rebuilds the row by column index,
   * so five expressions Postgres would all name `?column?` cannot be mixed up.
   * It is there because a statement you might have to read in a slow-query log
   * should say which flag is which, and because "the driver happens to be
   * positional" is a thing that could change under us. GPT Sol checked the
   * mechanism in the installed version, 2026-08-28.
   */
  library: {
    id: articleRevisions.id,
    ...META_COLUMNS,
    wordCount: articleRevisions.wordCount,
    blockCount: articleRevisions.blockCount,
    partCount: articleRevisions.partCount,
    sectionCount: articleRevisions.sectionCount,
    rootGist: articleRevisions.rootGist,
    hasTree: sql<boolean>`${articleRevisions.tree} is not null`.as("has_tree"),
    hasArc: sql<boolean>`${articleRevisions.arc} is not null`.as("has_arc"),
    hasTweets: sql<boolean>`${articleRevisions.tweets} is not null`.as("has_tweets"),
    hasGlossary: sql<boolean>`${articleRevisions.glossary} is not null`.as("has_glossary"),
    hasRawSource: sql<boolean>`${articleRevisions.rawSourceKind} is not null`.as("has_raw_source"),
  },
  metadata: {
    id: articleRevisions.id,
    tree: articleRevisions.tree,
    /* `arc` and the three metadata columns joined this projection on 2026-08-29,
       when the arc gained a freshness check. Three columns rather than
       `...META_COLUMNS`, because the fingerprint reads exactly `title`, `byline`
       and `siteName` (src/article-prompt.ts § `articleText`) and a projection
       that selects more than its reader needs is what this whole map exists to
       prevent. */
    arc: articleRevisions.arc,
    title: articleRevisions.title,
    byline: articleRevisions.byline,
    siteName: articleRevisions.siteName,
    /* For `ideas`, whose head prints it — see `CITED_FINGERPRINT_COLUMNS`. This
       page asks every step "would we write this again today", so it needs
       whatever the widest of them is judged on. */
    finalUrl: articleRevisions.finalUrl,
    assets: articleRevisions.assets,
    tweets: articleRevisions.tweets,
    glossary: articleRevisions.glossary,
    quotes: articleRevisions.quotes,
    ideas: articleRevisions.ideas,
    timeline: articleRevisions.timeline,
    quiz: articleRevisions.quiz,
    /* This page asks every step "would we write this again today", so it needs
       whatever the widest of them is judged on: `timeline` on the publication
       date, Situate and Sources Digest on its year. */
    publishedAt: articleRevisions.publishedAt,
    /* The other, mutually exclusive form of that year. */
    publishedYear: articleRevisions.publishedYear,
    /* The fifth artefact that can carry a `profileHash`, and it is here for
       that alone: `personalisedSteps` must be exhaustive or the confirmation
       dialog tells an owner nothing was personalised while a picture drawn for
       their profile goes public with the article. */
    sketch: articleRevisions.sketch,
    /* The sixth artefact that can carry a `profileHash`, and here for that and
       for `isCurrent`'s arm — see the policy entry, which has the argument
       about why this column could not be left off this read. */
    illustrated: articleRevisions.illustrated,
    /* For `isCurrent`'s arm alone — this one carries no `profileHash`. Without
       the column that arm falls to `default: true` and a debate written against
       an article that has since moved reports itself current on the one page
       whose job is to say otherwise. */
    reception: articleRevisions.reception,
    /* For `isCurrent`'s arm, as `debate` above. */
    bibliography: articleRevisions.bibliography,
    /* For `isCurrent`'s arm, which reads it beside `bibliography` above. */
    citationBlurbs: articleRevisions.citationBlurbs,
    /* For `isCurrent`'s arm, as `debate` above. */
    faq: articleRevisions.faq,
    /* For `isCurrent`'s arm, as `debate` above. */
    relations: articleRevisions.relations,
    /* For `isCurrent`'s arm, and an artefact that carries a `profileHash`. */
    explanations: articleRevisions.explanations,
    /* For `isCurrent`'s arm, as `debate` above. */
    sourcesClaims: articleRevisions.sourcesClaims,
    /* For `isCurrent`'s arm, as `debate` above. Owner only, and never
       personalised in the publish dialog's sense (`NeverShared`). */
    situate: articleRevisions.situate,
    /* As `situate` just above (plan 261030b). */
    sourcesDigest: articleRevisions.sourcesDigest,
    /* For `isCurrent`'s arm, as `debate` above. */
    crossrefs: articleRevisions.crossrefs,
    /* For `isCurrent`'s arm, as `debate` above. */
    matter: articleRevisions.matter,
    /* For `isCurrent`'s arm, as `debate` above. */
    simpleSummary: articleRevisions.simpleSummary,
    /* For `isCurrent`'s arm, and a seventh artefact that can carry a
       `profileHash` — `personalisedSteps` must be exhaustive. */
    skim: articleRevisions.skim,
  },
  publish: {
    id: articleRevisions.id,
    articleId: articleRevisions.articleId,
    status: articleRevisions.status,
    /* The lineage the publication checks itself against — see the policy entry
       above, and `publishRevisionIn` in src/store/pg-revisions.ts. */
    basedOnRevisionId: articleRevisions.basedOnRevisionId,
    tree: articleRevisions.tree,
    excerpt: articleRevisions.excerpt,
    /* Not a publication *gate* — nothing here refuses a `pending` revision, and
       stage 1's whole point is that publishing without the labels is fine. It is
       what tells the publication to queue the free `labels` successor, which is
       the only thing that ever makes a `pending` revision stop being one. See
       the policy entry above, and `publishRevisionIn` in src/store/pg-revisions.ts. */
    navLabelStatus: articleRevisions.navLabelStatus,
    /* Not a gate either: what tells the publication whether to queue the
       `matter` successor — `matterSettled` against the blocks it publishes. */
    matter: articleRevisions.matter,
    /* Whether the draft holds a Bibliography — what tells a publication whose
       job ran `bibliography` to queue the notes on its works (plan 261017h).
       A boolean, so the list itself is not pulled across to answer it. */
    hasBibliography: sql<boolean>`${articleRevisions.bibliography} is not null`.as("has_bibliography"),
  },
  /* **All six of these carry `FINGERPRINT_COLUMNS`, and none of them did until
     2026-08-31 except `arc`** (which had all four) and `ideas`/`sketch` (which
     had the tree and not the name). Each of these reads answers `stale` for its
     artefact, and `stale` is a comparison against the fingerprint the pipeline
     would stamp — so a read that cannot see the outline or the title answers a
     narrower question than the one the writer asked, and the two stores
     disagree about the same article. src/source-hash.ts § `articleFingerprint`,
     docs/plans/260831b-finish-the-database-move.md § stage 1. */
  /* `CITED_FINGERPRINT_COLUMNS` since `tweets/5` (2026-09-29): the thread now
     sends `articleWithIds`, whose head prints the URL. */
  tweets: { id: articleRevisions.id, tweets: articleRevisions.tweets, ...CITED_FINGERPRINT_COLUMNS },
  glossary: { id: articleRevisions.id, glossary: articleRevisions.glossary, ...FINGERPRINT_COLUMNS },
  /* `FINGERPRINT_COLUMNS` and not the cited set: `quotes` sends `articleText`,
     whose head prints no `URL:` line — src/models.ts § ARTICLE_RENDERER. */
  quotes: { id: articleRevisions.id, quotes: articleRevisions.quotes, ...FINGERPRINT_COLUMNS },
  ideas: { id: articleRevisions.id, ideas: articleRevisions.ideas, ...CITED_FINGERPRINT_COLUMNS },
  /* **The one projection on `DATED_FINGERPRINT_COLUMNS`.** Everything the cited
     set has, plus `published_at`, because this artefact's `sourceHash` covers
     the date — and a read that could not see the column would compute a
     fingerprint with an empty date in it and report the timeline stale for
     ever, on every article that has one. */
  timeline: {
    id: articleRevisions.id,
    timeline: articleRevisions.timeline,
    ...DATED_FINGERPRINT_COLUMNS,
  },
  /* `CITED_FINGERPRINT_COLUMNS`, exactly like `ideas` and `sketch`: this stage
     sends `articleWithIds`, whose head prints a `URL:` line, so the cited set
     is the one its `sourceHash` covers. Not the dated set — no date appears in
     this prompt, so hashing one would spend a paid model call every time a
     publisher re-dated a post. */
  quiz: {
    id: articleRevisions.id,
    quiz: articleRevisions.quiz,
    ...CITED_FINGERPRINT_COLUMNS,
  },
  sketch: {
    id: articleRevisions.id,
    sketch: articleRevisions.sketch,
    ...CITED_FINGERPRINT_COLUMNS,
  },
  /* `CITED_FINGERPRINT_COLUMNS`, like `ideas`, `sketch` and `quiz`: pass B sends
     `articleWithIds`, whose head prints a `URL:` line, so the cited set is what
     its `sourceHash` covers. Not the dated set — no publication date appears in
     either prompt, so hashing one would spend up to $0.27 every time a publisher
     re-dated a post. */
  reception: {
    id: articleRevisions.id,
    reception: articleRevisions.reception,
    ...CITED_FINGERPRINT_COLUMNS,
  },
  /* The cited set, like `ideas`: `articleWithIds` prints a `URL:` line. */
  bibliography: {
    id: articleRevisions.id,
    bibliography: articleRevisions.bibliography,
    /* Each work's note, attached to its row by `attachBlurbs` (plan 261017h 3c). */
    citationBlurbs: articleRevisions.citationBlurbs,
    ...CITED_FINGERPRINT_COLUMNS,
  },
  /* The cited set, like `ideas` and `quiz`: `articleWithIds` prints a `URL:` line. */
  faq: {
    id: articleRevisions.id,
    faq: articleRevisions.faq,
    ...CITED_FINGERPRINT_COLUMNS,
  },
  /* The cited head, body and tree fallback used by its exact-request fingerprint. */
  relations: {
    id: articleRevisions.id,
    relations: articleRevisions.relations,
    ...CITED_FINGERPRINT_COLUMNS,
  },
  /* The cited set, as `faq`: the same bytes and the same fingerprint. */
  explanations: {
    id: articleRevisions.id,
    explanations: articleRevisions.explanations,
    ...CITED_FINGERPRINT_COLUMNS,
  },
  /* The cited head and tree fallback its exact-request fingerprint needs. */
  sourcesClaims: {
    id: articleRevisions.id,
    sourcesClaims: articleRevisions.sourcesClaims,
    ...CITED_FINGERPRINT_COLUMNS,
  },
  /* The cited head and tree fallback its exact-request fingerprint needs, and
     the year its findings were checked against (`checkedYear`). */
  situate: {
    id: articleRevisions.id,
    situate: articleRevisions.situate,
    ...YEAR_FINGERPRINT_COLUMNS,
  },
  /* The cited head, tree and code-owned year its prompts use (plan 261030b). */
  sourcesDigest: {
    id: articleRevisions.id,
    sourcesDigest: articleRevisions.sourcesDigest,
    ...YEAR_FINGERPRINT_COLUMNS,
  },
  /* The cited head and tree its own exact-request fingerprint needs. */
  crossrefs: {
    id: articleRevisions.id,
    crossrefs: articleRevisions.crossrefs,
    ...CITED_FINGERPRINT_COLUMNS,
  },
  /* The cited head and the tree (for the fallback title) its own
     exact-request fingerprint needs — `crossrefs`' shape. */
  simpleSummary: {
    id: articleRevisions.id,
    simpleSummary: articleRevisions.simpleSummary,
    ...CITED_FINGERPRINT_COLUMNS,
  },
  /**
   * **The second projection that takes other artefacts' columns**, after
   * `illustrated`, and **no fingerprint columns**: the route's `sourceHash` is
   * `skimInputHash` — over the quotes, the Ideas they carry, the top-level
   * outline and the figures — and it never reads the prose around a quote. So
   * it takes the `quotes` and `ideas` columns and the tree; `loadSkim` reads the
   * blocks beside it for Idea associations, section paths, and figure markup
   * and captions.
   */
  skim: {
    id: articleRevisions.id,
    skim: articleRevisions.skim,
    quotes: articleRevisions.quotes,
    ideas: articleRevisions.ideas,
    tree: articleRevisions.tree,
  },
  /**
   * **The one projection that takes another artefact's column**, and it takes
   * the cited fingerprint set as well.
   *
   * `illustrated`'s own `sourceHash` is a hash of the `sketch` column, so that
   * is the first thing this needs. The fingerprint columns are the second, and
   * they are not belt-and-braces: this read reports `stale` when the **Sketch**
   * has gone stale too, and answering that is exactly the question the `sketch`
   * projection one entry up exists for. A picture painted from a Sketch that
   * has since drifted off the article is two hops away from it, and calling it
   * current because nobody has pressed the Sketch button would be the most
   * confidently wrong answer in the mode.
   */
  illustrated: {
    id: articleRevisions.id,
    illustrated: articleRevisions.illustrated,
    sketch: articleRevisions.sketch,
    /* The manifest, because the paper's stored figures are in the
       fingerprint (`figuresFingerprint`, src/illustrated-figures.ts). */
    assets: articleRevisions.assets,
    ...CITED_FINGERPRINT_COLUMNS,
  },
  arc: { id: articleRevisions.id, arc: articleRevisions.arc, ...FINGERPRINT_COLUMNS },
  /**
   * **One column, and no fingerprint** — the narrowest read in this map.
   *
   * `loadAssets` answers *does this article hold an object under this hash*,
   * which is a question about the manifest and about nothing else. There is no
   * staleness to report: a manifest that is out of date still describes objects
   * that really are in the bucket, and refusing to serve a picture because the
   * paragraph beside it has been re-extracted would take a figure off the page
   * for a reason the reader cannot act on.
   *
   * A projection of its own rather than `article`, for `rawSource`'s reason
   * one entry down: the route that uses it runs once per picture — eight times
   * on the PDF this was built for — and `article` carries the whole tree.
   */
  assets: { id: articleRevisions.id, assets: articleRevisions.assets },
  /**
   * **The reference `readRawDocument` follows, and `rawFilename` for the name to
   * download it under.** src/store/raw-document.ts owns what those columns mean;
   * this only says which read may take them.
   *
   * A projection of its own rather than columns bolted onto `article`: this read
   * runs when somebody presses *view the original* and nothing else needs the
   * reference. Until 2026-09-01 it also took `raw_bytes`, up to 32 MiB of source
   * document, which is why it was split out in the first place.
   *
   * **Not the projection the source route uses.** That one is
   * `sourceReferenceQuery` in src/store/pg-source.ts, which answers only *is
   * this article a PDF, and where is it*. This is
   * `pgArticleReader.loadSource`, which answers the whole-document question in
   * one go.
   */
  rawSource: {
    id: articleRevisions.id,
    rawSourceSha256: articleRevisions.rawSourceSha256,
    rawSourceKind: articleRevisions.rawSourceKind,
    rawFilename: articleRevisions.rawFilename,
  },
} as const;

/** Exported for the test that guards the policy. Not a read seam. */
export const REVISION_READ_POLICY_FOR_TEST = REVISION_READ_POLICY;

/**
 * A revision row **as the `article` read has it**.
 *
 * `metaFrom` is the one helper shared by two projections, and this is the
 * narrower of the two — never `$inferSelect`, which is the shape of the
 * *table*. Asking the compiler for a field nobody selected is how a column gets
 * back into a query: the cheapest way to satisfy it is to fetch it again.
 */
type Selected = typeof articleRevisions.$inferSelect;

/**
 * The row one read gets back: exactly the columns its projection names.
 *
 * Three arms, and the last one is the mechanism. A key that is a column gets
 * that column's type; a key that is a declared `has…` flag gets `boolean`;
 * anything else gets `never`, so a projection key nobody classified is a type
 * error at every use rather than an `undefined` that reads as missing data.
 */
type RevisionRowFor<K extends RevisionReader> = {
  [C in keyof (typeof REVISION_PROJECTIONS)[K]]: C extends keyof Selected
    ? Selected[C]
    : C extends keyof typeof PRESENCE_OF
      ? boolean
      : never;
};

/** The shelf's row, which is no longer shaped like the reading view's. */
type LibraryRow = RevisionRowFor<"library">;

export type RevisionRead = RevisionRowFor<"article">;

/**
 * The query, taking its builder, so a test can read the SQL this will send.
 *
 * Same reason as `blockHashQuery` below, and GPT Sol's second finding on the
 * built code: a test that compares projection *objects* to the policy proves
 * nothing about whether any query uses them. Reverting this to
 * `revision: articleRevisions` left every projection test green and still
 * typechecked. The SQL is the only place the two facts meet.
 */
export function currentRevisionQuery<K extends RevisionReader>(
  db: Pick<ReturnType<typeof getDb>, "select">,
  slug: string,
  read: K,
) {
  return db
    .select({ article: articles, revision: REVISION_PROJECTIONS[read] })
    .from(articles)
    .innerJoin(articleRevisions, eq(articleRevisions.id, articles.currentRevisionId))
    .where(ownedSlug(slug))
    .limit(1);
}

/**
 * **A Skim route judged against the revision it would be planned from now** —
 * `routeFreshness` (src/skim.ts) over the revision's Quotes, Ideas, tree and
 * blocks. `loadSkim` asks it of the default's route, and an added brief's
 * read (src/store/pg-skim-briefs.ts) of the brief's, through
 * `currentSkimFreshness` below. Plan 261027d (Sol F6).
 */
async function skimFreshnessOf(
  revision: RevisionRowFor<"skim">,
  skim: Skim,
): Promise<{ stale: boolean; outdated: boolean; notOnRoute: number }> {
  const quotes = revision.quotes as Quotes | null;
  const tree = revision.tree as Tree | null;
  const ideas = revision.ideas as Ideas | null;
  const hasQuotes = quotes !== null && Array.isArray(quotes.quotes) && quotes.quotes.length > 0;
  /* The complete blocks, including HTML: `skimInput` needs positions for
     Idea and section associations, and markup plus captions for figures. */
  const blocks = hasQuotes && tree ? await blocksFor(revision.id) : [];
  return routeFreshness(skim, { quotes, tree, ideas, blocks });
}

/**
 * The same, for a route stored somewhere other than the revision — an added
 * Skim brief's row. Owner-scoped like every read here: a stranger's slug is
 * not-found.
 */
export async function currentSkimFreshness(
  slug: string,
  skim: Skim,
): Promise<{ stale: boolean; outdated: boolean; notOnRoute: number }> {
  requireSlug(slug);
  const found = await currentRevision(slug, "skim");
  if (!found) throw notFound(slug);
  return skimFreshnessOf(found.revision, skim);
}

/** One article's current published revision, or undefined. */
async function currentRevision<K extends RevisionReader>(slug: string, read: K) {
  const rows = await currentRevisionQuery(getDb(), slug, read);
  /* The cast is the one place the projection's runtime shape and its type meet.
     Drizzle infers the row correctly for a literal projection but not through
     the generic `K`, and widening the return type to the whole table here would
     undo the entire point of the projections. */
  return rows[0] as { article: typeof articles.$inferSelect; revision: RevisionRowFor<K> } | undefined;
}

/**
 * A revision's blocks, in document order.
 *
 * **`order by ordinal`, and nothing else.** Block ids are random and carry no
 * position, so if this clause is dropped the rows come back in whatever order
 * the planner likes — which for a small table is usually insertion order, so it
 * looks right in development and reorders the article in production. That is
 * why `ordinal` is written explicitly from the array index rather than inferred.
 */
/**
 * The rendering read's query, taking its builder for the same reason
 * `blockHashQuery` does: so a test can read the SQL rather than a constant
 * beside it. Reverting this to a bare `.select()` would silently put `fts` back
 * and nothing would have failed — GPT Sol's fifth finding on the built code.
 */
export function blocksQuery(db: Pick<ReturnType<typeof getDb>, "select">, revisionId: string) {
  return db
    /* **Named, not `.select()`.** The bare form takes every column, and one of
       them is `fts` — a generated tsvector whose own schema comment says it is
       *"queried with `@@` and never selected"*. It was selected on every
       article load, and it is roughly half the size of the text it indexes. */
    .select({
      blockId: revisionBlocks.blockId,
      tag: revisionBlocks.tag,
      kind: revisionBlocks.kind,
      level: revisionBlocks.level,
      text: revisionBlocks.text,
      words: revisionBlocks.words,
      html: revisionBlocks.html,
      gistable: revisionBlocks.gistable,
      note: revisionBlocks.note,
      role: revisionBlocks.role,
      treatment: revisionBlocks.treatment,
      noteId: revisionBlocks.noteId,
      contextId: revisionBlocks.contextId,
      contextType: revisionBlocks.contextType,
    })
    .from(revisionBlocks)
    .where(eq(revisionBlocks.revisionId, revisionId))
    .orderBy(asc(revisionBlocks.ordinal));
}

/**
 * The block rows **as stored**, HTML uncleaned — the same blocks the pipeline's
 * artefact read returns (`readBlocks`, src/store/artifacts-pg.ts).
 *
 * Nothing renders these. They exist for the one question that is about the
 * stored rows rather than about what a reader is shown: would stage 3 write
 * them again (`isCurrent` § `case "blocks"`). Cleaned blocks answer that
 * differently from the queue whenever a row holds markup the sanitiser removes.
 */
async function storedBlocksFor(revisionId: string): Promise<Block[]> {
  const rows = await blocksQuery(getDb(), revisionId);

  return rows.map((row) => blockOf(row.blockId, row));
}

async function blocksFor(revisionId: string): Promise<Block[]> {
  return cleanedForReading(await storedBlocksFor(revisionId));
}

/** Stored blocks, made safe to render. Every read but one wants this. */
function cleanedForReading(blocks: Block[]): Block[] {
  /* The same guard src/api.ts put on the filesystem reader, because there were
     two `loadArticle`s and guarding one of them passed every test — the fs half
     was genuinely protected, the suite was green, and the store that was in the
     middle of *replacing* the filesystem served old HTML unchecked. (Both
     src/api.ts and the filesystem reader have since been deleted; this is the
     one `loadArticle` now, and the guard is no less needed for that.)

     `undefined` for the stamp, deliberately, and not because nobody got round
     to it: there is no column to keep one in yet, and absent reads as stale,
     which cleans. That is the safe direction and the honest one — it costs a
     re-clean on every Postgres article load until the column exists, and the
     alternative is claiming a cleanliness nothing has checked.

     The column belongs on `article_revisions` rather than `revision_blocks`
     when it lands: a revision is exactly one blocks.json and one cleaning pass,
     so per-block would store the same integer several hundred times and invite
     a revision whose own blocks disagree about when they were cleaned. See
     docs/project/security.md § There are two stores. */
  return sanitizeStoredBlocks(blocks, undefined).blocks;
}

/**
 * The blocks **as a fingerprint**, for the four reads that only want `stale`.
 *
 * `loadTweets`, `loadGlossary` and `loadIdeas` each read every
 * block row — `text`, `html` and, until 2026-08-27, the generated `fts` vector
 * too — put them through the sanitiser, and then reduce the lot to a sixteen
 * character hash and throw them away. On a 360-block article that is roughly
 * 370 KB and an 80–180ms jsdom parse to compute one boolean.
 *
 * `hashBlocks` reads `id`, `text`, `role` and `treatment` and nothing else
 * (src/source-hash.ts), so that is what this selects — the block HTML and the
 * generated tsvector are what it exists to leave behind, and the two role
 * columns are four bytes each. **Aliased to `id`**, because the column is
 * `block_id` and the two have to be spelled to agree — a mismatch here would
 * hash `undefined` for every block, which is a perfectly stable hash that
 * happens to be the same for every article.
 *
 * **No sanitiser, and the reason is a contract rather than a guess.**
 * `sanitizeStoredBlocks` *"does not touch `text`"* — its docstring says so and
 * its implementation only ever rewrites `html` (src/sanitize.ts). So the hash
 * over these rows is byte-identical to the one the filesystem store computed
 * over sanitised blocks, which is what kept the two stores agreeing about
 * `stale` until that store went on 2026-09-05.
 *
 * `order by ordinal` for the same reason `blocksFor` has it: block ids are
 * random and carry no position, so without it the rows arrive in whatever order
 * the planner likes — and `hashBlocks` joins them in the order it is given, so
 * a reordering silently changes the hash and every artefact reports itself
 * stale.
 */
async function blockHashInputs(revisionId: string): Promise<BlockFingerprint[]> {
  return blockHashQuery(getDb(), revisionId);
}

/** The narrow block read for Relations' exact-request fingerprint. */
async function relationsFingerprintInputs(
  revisionId: string,
): Promise<RelationFingerprintBlock[]> {
  const rows = await relationsFingerprintQuery(getDb(), revisionId);
  return rows.map((row) => ({
    id: row.id as Block["id"],
    text: row.text,
    kind: row.kind,
    words: row.words,
    ...(row.treatment === null ? {} : { treatment: row.treatment }),
  }));
}

/** The narrow block read for Explanations' article rendering and paragraph ceiling. */
async function explanationsFingerprintInputs(
  revisionId: string,
): Promise<ExplanationFingerprintBlock[]> {
  const rows = await relationsFingerprintQuery(getDb(), revisionId);
  return rows.map((row) => ({
    id: row.id as Block["id"],
    text: row.text,
    kind: row.kind,
    ...(row.treatment === null ? {} : { treatment: row.treatment }),
  }));
}

/** The title fallback `loadArticle` would put in `articleWithIds`'s head. */
async function firstHeadingTitle(revisionId: string): Promise<string | null> {
  const [row] = await getDb()
    .select({ text: revisionBlocks.text })
    .from(revisionBlocks)
    .where(
      and(
        eq(revisionBlocks.revisionId, revisionId),
        eq(revisionBlocks.kind, "heading"),
        eq(revisionBlocks.level, 1),
      ),
    )
    .orderBy(asc(revisionBlocks.ordinal))
    .limit(1);
  return row?.text ?? null;
}

/**
 * The query itself, taking its builder, so that a test can read **the SQL this
 * server will actually send** rather than a constant beside it.
 *
 * GPT Sol's eighth finding on the plan: a selected-column constant can be
 * perfectly correct while the real query still says `.select()`, and a fixture
 * array that is already in order proves nothing about `order by`. Both of those
 * are only visible in the generated SQL, so the query has to be reachable
 * without a database — `QueryBuilder` from `drizzle-orm/pg-core` is enough of
 * one. tests/store-block-reads.test.ts.
 */
export function blockHashQuery(
  db: Pick<ReturnType<typeof getDb>, "select">,
  revisionId: string,
) {
  return db
    .select({
      id: revisionBlocks.blockId,
      text: revisionBlocks.text,
      role: revisionBlocks.role,
      treatment: revisionBlocks.treatment,
    })
    .from(revisionBlocks)
    .where(eq(revisionBlocks.revisionId, revisionId))
    .orderBy(asc(revisionBlocks.ordinal));
}

/**
 * Relations renders the id and text, filters the article by `treatment`, and
 * builds its user list from `kind` and `words`. These five fields are therefore
 * its whole fingerprint input; HTML and the generated search vector stay out.
 */
export function relationsFingerprintQuery(
  db: Pick<ReturnType<typeof getDb>, "select">,
  revisionId: string,
) {
  return db
    .select({
      id: revisionBlocks.blockId,
      text: revisionBlocks.text,
      kind: revisionBlocks.kind,
      words: revisionBlocks.words,
      treatment: revisionBlocks.treatment,
    })
    .from(revisionBlocks)
    .where(eq(revisionBlocks.revisionId, revisionId))
    .orderBy(asc(revisionBlocks.ordinal));
}

/**
 * **The same fingerprint read, keyed on the article rather than the revision.**
 *
 * `blockHashQuery` above takes a revision id, which the caller already has.
 * These callers do not: a saved search, a referee criterion and a referee claim
 * each know only which article they belong to, and want the hash of whatever
 * that article's *current* revision says now. So this is `blockHashQuery` plus
 * the join that resolves `articles.currentRevisionId`, and it must keep the
 * same four columns and the same `order by` for the reasons that query gives.
 *
 * **The same `hashBlocks`, not a second one that agrees today.** That is the
 * whole reason src/source-hash.ts is its own module: two fingerprints of one
 * article can only ever disagree, and the day they do, a run stored through one
 * store reports itself current against the other's idea of current.
 *
 * It is one function because it was three. `pg-searches.ts`, `pg-referee-criteria.ts`
 * and `pg-referee-promises.ts` each carried a byte-identical private copy, and
 * `pg-referee-promises.ts`'s comment called itself "the third copy of this query
 * in src/store/" and named the two things that must not drift — while nothing
 * compared them and no test named any of them. Written down is not checked; see
 * docs/reusable/written-down-is-not-checked.md.
 *
 * Grepping the genre rather than the three the comments named turned up a fourth
 * relative: `blockHashQuery` above, which is this query without the join and
 * was already extracted and already tested. This one now sits beside it.
 */
export function sourceHashQuery(
  db: Pick<ReturnType<typeof getDb>, "select">,
  articleId: string,
) {
  return db
    .select({
      id: revisionBlocks.blockId,
      text: revisionBlocks.text,
      role: revisionBlocks.role,
      treatment: revisionBlocks.treatment,
    })
    .from(revisionBlocks)
    .innerJoin(articles, eq(articles.currentRevisionId, revisionBlocks.revisionId))
    .where(eq(articles.id, articleId))
    .orderBy(asc(revisionBlocks.ordinal));
}

/**
 * The hash of an article's current blocks, or `undefined` when it has none —
 * which every caller's `isStale` treats as stale, the same answer the
 * filesystem store gave for a `blocks.json` it could not read.
 */
export async function sourceHashFor(
  articleId: string,
  db: Pick<ReturnType<typeof getDb>, "select"> = getDb(),
): Promise<string | undefined> {
  const rows = await sourceHashQuery(db, articleId);
  return rows.length ? hashBlocks(rows) : undefined;
}

/**
 * Rebuild `Meta` from the revision's columns.
 *
 * The fallback matters: `src/api.ts` invented a title from the article's own
 * first `h1` when `meta.json` was absent, and kept the slug only as a last
 * resort. An imported article with no `meta.json` has `title` null, so without
 * the same fallback here the reading view would show a slug where the
 * filesystem showed a heading — a visible, silent divergence.
 */
/**
 * The `metaFrom` columns as a row — what both reads that call it must supply.
 *
 * Narrower than either projection on purpose. The shelf's row and the reading
 * view's row now genuinely differ (one has the tree, the other has five
 * scalars), and this is the part they share.
 */
export type MetaRow = { [C in keyof typeof META_COLUMNS]: Selected[C] };

/** `Meta.savedFrom` from its column, checked again: absent unless `savedSource` passes it. */
function savedFromOf(stored: string | null): Pick<Meta, "savedFrom"> {
  const savedFrom = savedSource(stored);
  return savedFrom === null ? {} : { savedFrom };
}

/**
 * `Meta.authors` from its column, for the one read that selects it — the
 * reading view's (`REVISION_READ_POLICY.authors`). Absent, never `[]`, when
 * nothing was written; the extractor never writes an empty list either.
 */
function withAuthors(meta: Meta, stored: Author[] | null): Meta {
  const authors = decodeAuthors(stored);
  return authors ? { ...meta, authors } : meta;
}

/** A minimal paper's shelf numbers: it has no blocks to count. */
const NO_SCALARS: LibraryScalars = {
  wordCount: 0,
  blockCount: 0,
  partCount: 0,
  sectionCount: 0,
  rootGist: null,
};

/**
 * **The not-yet-read page's whole content**, off the row `loadArticle` already
 * holds — the body of `NotProcessed`. Through `metaFrom` and `titleFor`, so
 * the page calls the paper what the shelf calls it.
 */
function unreadPaperFrom(
  slug: string,
  found: { article: typeof articles.$inferSelect; revision: RevisionRowFor<"article"> },
): UnreadPaper {
  const meta = titleFor(metaFrom(slug, found.revision, null), shelfFrom(found.article));
  const authors = decodeAuthors(found.revision.authors)?.map((a) => a.name) ?? [];
  return {
    slug,
    title: meta.title,
    titleOverridden: titleRenamed(shelfFrom(found.article)),
    authors,
    ...(meta.abstract ? { abstract: meta.abstract } : {}),
    ...(meta.doi ? { doi: meta.doi } : {}),
    ...(meta.filename ? { filename: meta.filename } : {}),
    /* `source` is set for a PDF and nothing else; an uploaded web page has a
       filename and no source. */
    kind: meta.source === "pdf" ? "pdf" : meta.filename ? "html" : null,
    addedAt: (found.revision.fetchedAt ?? found.article.createdAt).toISOString(),
  };
}

/** Exported for tests/meta-from-columns.test.ts, which holds it to every column it is given. */
export function metaFrom(
  slug: string,
  /* **`MetaRow`, not `$inferSelect`** — the columns this function actually
     reads, which is a good deal less than the table. Widening it back would
     compile, and would quietly re-require columns no read fetches, so the next
     person to satisfy the typechecker would do it by putting them back in the
     query. The narrow type is the thing stopping that. `REVISION_READ_POLICY`
     above says which read takes what. */
  revision: MetaRow & { titleOriginal?: string | null },
  /**
   * The first depth-1 heading's text, or null — **the input to the fallback,
   * not the fallback itself.**
   *
   * The rule ("no stored title? use the article's own h1") lives here, once.
   * What differs is how each caller finds that heading, because one of them has
   * the blocks in memory and the other must not read them: `loadArticle` scans
   * the array it already has, and `listArticles` asks Postgres for one row.
   * docs/plans/260828c-library-read-latency.md § 5.
   */
  headingTitle: string | null,
): Meta {
  const title = revision.title ?? headingTitle ?? slug;
  const rawSha256 = metaRawSha256(revision);
  /* Absent unless the three columns make a whole rating: an unrated piece has
     no key, and reads at the flat rate (src/reading-time.ts). */
  const readingDifficulty = ratedDifficultyOf({
    language: revision.readingLanguage,
    ideas: revision.readingIdeas,
    reason: revision.readingDifficultyReason,
  });

  return {
    slug,
    title,
    ...(revision.byline === null ? {} : { byline: revision.byline }),
    ...(revision.siteName === null ? {} : { siteName: revision.siteName }),
    ...(revision.lang === null ? {} : { lang: revision.lang }),
    ...(revision.finalUrl === null ? {} : { url: revision.finalUrl }),
    ...(revision.fetchedAt === null ? {} : { fetchedAt: revision.fetchedAt.toISOString() }),
    ...(revision.excerpt === null ? {} : { excerpt: revision.excerpt }),
    /* **Straight through, never re-parsed.** The column is `text` holding the
       publisher's own ISO string in the publisher's own frame, and
       `new Date(s).toISOString()` here would move the calendar day — which is
       the whole content of this field. src/db/schema.ts § `publishedAt`. */
    ...(revision.publishedAt === null ? {} : { publishedAt: revision.publishedAt }),
    ...(revision.note === null ? {} : { note: revision.note }),
    ...(revision.abstract === null ? {} : { abstract: revision.abstract }),
    ...(revision.doi === null ? {} : { doi: revision.doi }),
    ...(revision.journal === null ? {} : { journal: revision.journal }),
    ...(typeof revision.titleOriginal === "string" ? { titleOriginal: revision.titleOriginal } : {}),
    ...(revision.publishedYear === null ? {} : { publishedYear: revision.publishedYear }),
    /* **Non-null exactly when the document came off the reader's own disk**, so
       it is what the masthead and the metadata page ask instead of
       `source === "pdf"` — which is the media kind and stopped being a proxy
       for *uploaded* on 2026-09-07. `Meta.filename` says the rest. */
    ...(revision.rawFilename === null ? {} : { filename: revision.rawFilename }),
    /* A claim out of the uploaded file, so checked here on every read rather
       than trusted from upload time: `savedSource` (src/urls.ts). */
    ...savedFromOf(revision.savedFromUrl),
    /* PDF provenance, so the spread pattern above is load-bearing here too:
       `source: null` in `meta.json` is not the same artefact as no `source`
       key, and the round-trip test compares them. docs/plans/260826c-pdf-ingestion.md.

       **All of these are null on every web page except `raw_sha256`**, which
       used to be the sentence this comment led with. That column is stage 1's
       hash of whatever it fetched and an HTML page has one, so reading it
       straight put a PDF-only field on every web page — `metaRawSha256` is the
       rule, and src/store/artifacts.ts is where it says why. */
    ...(revision.source === null ? {} : { source: revision.source as "pdf" }),
    ...(revision.extractMethod === null ? {} : { method: revision.extractMethod }),
    ...(revision.pages === null ? {} : { pages: revision.pages }),
    ...(rawSha256 === null ? {} : { rawSha256 }),
    ...(revision.unverified === null ? {} : { unverified: revision.unverified }),
    ...(revision.recall === null ? {} : { recall: revision.recall }),
    ...(revision.pagesChecked === null ? {} : { pagesChecked: revision.pagesChecked }),
    ...(revision.quality === null ? {} : { quality: revision.quality }),
    ...(readingDifficulty === null ? {} : { readingDifficulty }),
  };
}


/**
 * Where each pipeline step's output lives once it is in Postgres.
 *
 * `StageState.outputs` is repo-relative file paths on the filesystem side. It
 * cannot be here, and pretending otherwise would be worse than the change: the
 * metadata page's job is to say where an artefact actually is, and after the
 * cutover the answer is a column, not a path. **This is a deliberate,
 * user-visible divergence between the two stores** — the one place the
 * migration does not preserve behaviour exactly — and it is listed as such in
 * docs/plans/260826e-postgres-storage-implementation.md rather than left for somebody
 * to find on the page.
 *
 * **`Record<StepName, …>`, and no `?? []` at the lookup.** It was
 * `Record<string, …>` with a fallback, which made a step nobody had added here
 * come out as an empty list — a row on the metadata page saying the artefact is
 * stored nowhere, which reads like a finding rather than like the omission it
 * is. Exhaustive over `StepName` means adding a step to the pipeline fails the
 * typecheck here instead. Found in a review of the built seam, 2026-08-26.
 */
/* **Exported for tests/labels-step-registration.test.ts alone**, which asks that
   every step producing `tree` lists both columns here. The compiler asks for a
   row; it cannot ask that the row names the right site, and a row naming the
   wrong one is a metadata page confidently pointing at the wrong column. */
export const STEP_STORAGE: Record<StepName, string[]> = {
  /* The fetched document's facts — `RAW_COLUMNS` in src/store/artifacts-pg.ts —
     of which `raw_source_sha256` names the object holding the bytes. That object
     is in the `sources` bucket, which is not a table; `raw_sources` is the row
     describing it. This said `article_revisions.raw_bytes` until 2026-09-01,
     when the column that held the document itself was dropped. */
  fetch: ["article_revisions.raw_source_sha256", "article_revision_parts", "raw_sources"],
  /* The meta columns `extract` also writes, and the two only a minimal paper has. */
  metadata: ["article_revisions.title", "article_revisions.abstract", "article_revisions.doi"],
  extract: ["article_revisions.title", "article_revisions.extracted_html"],
  blocks: ["revision_blocks", "block_identities"],
  structure: ["article_revisions.tree", "article_revisions.labels"],
  /* The same two columns as `structure` above, and that is right rather than a
     copy-paste: stage 4 writes the tree and an empty manifest, and this step
     rewrites both with the labels merged in. Two steps over one site is a shape
     this store already has — `blocks`/`structure` share the block rows
     (src/store/artifacts-pg.ts § STORAGE) — and what keeps their doneness apart
     is each step's own run row, pinned by
     tests/shared-site-run-row-gate.test.ts. */
  labels: ["article_revisions.labels", "article_revisions.tree"],
  /* The manifest is the column; the bytes it names are objects in the `sources`
     bucket, which is not a table and so is not listed here. */
  assets: ["article_revisions.assets"],
  arc: ["article_revisions.arc"],
  tweets: ["article_revisions.tweets"],
  glossary: ["article_revisions.glossary"],
  quotes: ["article_revisions.quotes"],
  ideas: ["article_revisions.ideas"],
  timeline: ["article_revisions.timeline"],
  quiz: ["article_revisions.quiz"],
  sketch: ["article_revisions.sketch"],
  /* The brief is the column; the plates it names are content-addressed objects
     in the `sources` bucket, which is not a table and so is not listed here —
     the same shape `assets` above has. */
  illustrated: ["article_revisions.illustrated"],
  reception: ["article_revisions.reception"],
  "sources-claims": ["article_revisions.sources_claims"],
  bibliography: ["article_revisions.bibliography"],
  "citation-blurbs": ["article_revisions.citation_blurbs"],
  situate: ["article_revisions.situate"],
  "sources-digest": ["article_revisions.sources_digest"],
  faq: ["article_revisions.faq"],
  relations: ["article_revisions.relations"],
  explanations: ["article_revisions.explanations"],
  skim: ["article_revisions.skim"],
  crossrefs: ["article_revisions.crossrefs"],
  matter: ["article_revisions.matter"],
  simple: ["article_revisions.simple_summary"],
};

/**
 * What the library calls `addedAt`, as SQL.
 *
 * **`coalesce(fetched_at, articles.created_at)`, never `fetched_at` alone.** On
 * the filesystem `addedAt` is `meta.fetchedAt` where stage 2 recorded one and
 * the mtime of `blocks.json` otherwise. In Postgres `fetched_at` is written from
 * the raw manifest at stage 1 (src/store/artifacts-pg.ts), and
 * `articles.created_at` is the fallback for a revision that never had one —
 * the article-level added-time that `REVISION_CARRY_POLICY` § `createdAt` in
 * src/store/pg-revisions.ts sends the reader here for. (src/store/import.ts used
 * to seed both `created_at` columns from that same mtime so the two agreed
 * exactly; it was deleted on 2026-09-01.)
 *
 * Ordering on `fetched_at` by itself puts every article that never got one at
 * the TOP, because Postgres sorts NULLs first under DESC. That is what this
 * query did, and the parity test passed anyway: the one article with a null
 * `fetched_at` happens to be the newest. Exported so the test can exercise the
 * real expression against data that is not lucky — asserting the property
 * against the articles we happen to have could not fail.
 *
 * ## The fallback is the ARTICLE's created_at, not the revision's
 *
 * It was the revision's, and that was safe only while no article had ever been
 * re-extracted. `beginRevision` (src/store/pg-revisions.ts) mints a fresh
 * `created_at` for every new revision — it has to, or the retention sweep would
 * judge a brand-new draft by its ancestor's age — so with the old fallback,
 * re-extracting an article whose `meta.json` never had a `fetchedAt` would jump
 * it to the top of the shelf. Nothing about that has a symptom: the shelf is
 * simply in a different order than it was, and both halves succeeded.
 *
 * "When was this added" is a fact about the article, and `articles.created_at`
 * is the column that already holds it. A review named the fix in these words;
 * the plan's original reasoning had it exactly backwards, blaming the *copy*
 * for a reordering that only minting can cause.
 */
export const ADDED_AT = sql`coalesce(${articleRevisions.fetchedAt}, ${articles.createdAt})`;

/**
 * The cited head **plus the publication date** — the fingerprint head for
 * `timeline`, and for nothing else.
 *
 * A third function rather than a fourth argument, for the reason
 * `citedMetaFingerprintOf` is a second one: the stages that must not be judged
 * on a date cannot then acquire one by a caller passing something extra.
 * `DATED_FINGERPRINT_COLUMNS` is the projection that feeds it, and requiring
 * `publishedAt` in the argument type makes a projection that forgot the column a
 * compile error here rather than a fingerprint quietly built with no date in it.
 *
 * **`null` propagates from the base.** No metadata at all is a real, common
 * state — most of the shelf — and it must hash the same way on both sides of the
 * seam, which is what `datedArticleFingerprint` handles by hashing the absent
 * date as `""`.
 */
export function datedMetaFingerprintOf(revision: {
  title: string | null;
  byline: string | null;
  siteName: string | null;
  finalUrl: string | null;
  publishedAt: string | null;
}): MetaFingerprintDated | null {
  const base = citedMetaFingerprintOf(revision);
  if (base === null) return null;
  return {
    ...base,
    ...(revision.publishedAt == null ? {} : { publishedAt: revision.publishedAt }),
  };
}

/** The cited prompt head plus the two mutually exclusive year fields, for Situate and Sources Digest. */
function yearMetaFingerprintOf(revision: {
  title: string | null;
  byline: string | null;
  siteName: string | null;
  finalUrl: string | null;
  publishedAt: string | null;
  publishedYear: number | null;
}): MetaFingerprintWithYear | null {
  const base = citedMetaFingerprintOf(revision);
  if (base === null) return null;
  return {
    ...base,
    ...(revision.publishedAt === null ? {} : { publishedAt: revision.publishedAt }),
    ...(revision.publishedYear === null ? {} : { publishedYear: revision.publishedYear }),
  };
}

/**
 * Is the stored `ideas` artefact one we would write again today?
 *
 * **A function rather than a fifth arm of `isCurrent`**, and not only because
 * it took that switch past Biome's complexity ceiling: it is the only step
 * whose answer needs four values rather than three, so inlining it would have
 * made the longest arm of a switch the one carrying the exception.
 *
 * Without this the step fell through to `default: true` and **every completed
 * run reported itself current** — on the metadata page and in filesystem /
 * Postgres parity — while `loadIdeas` a few hundred lines below was correctly
 * calling the same artefact stale. Two answers to one question, and the
 * confident one was wrong. GPT Sol's review of the built code, 2026-08-27.
 */
function ideasAreCurrent(
  revision: { ideas: unknown; tree: unknown },
  blocks: readonly Block[],
  /* The **cited** head: `ideas` sends `articleWithIds`, which prints a `URL:`
     line the other four never send. src/source-hash.ts. */
  meta: MetaFingerprintWithUrl | null,
): boolean {
  const found = revision.ideas as Ideas | null;
  const tree = revision.tree as Tree | null;
  if (!found || !tree || blocks.length === 0) return false;
  /* The blocks AND the tree AND the metadata head — src/ideas.ts §
     `inputFingerprint`. This artefact is written from the skeleton as much as
     from the paragraphs, so a re-sectioned article is a different question even
     when every block is byte-identical; and the prompt carries `TITLE:`, `BY:`
     and `PUBLISHED IN:`, so a changed extracted title is another one. */
  const profile =
    found.profileHash !== undefined ? { profileHash: found.profileHash } : {};
  return sameStamp(
    {
      inputHash: found.sourceHash,
      promptVersion: found.version,
      model: found.generator,
      ...profile,
    },
    {
      inputHash: ideasFingerprint(blocks, tree, meta),
      promptVersion: IDEAS_PROMPT_VERSION,
      model: CAPABLE_MODEL,
      /* The artefact's own value on both sides, deliberately. The profile the
         pipeline would stamp with today is resolved per job (src/jobs.ts) and
         this read has no access to it; a guess here would mark every profiled
         artefact stale on a page that only lists which stages have run. The
         reader is told about a changed profile by `loadIdeas`'s
         `profileChanged`, and whether to RE-RUN is decided by the stamp in
         src/pipeline.ts, which does know. */
      ...profile,
    },
  );
}

/**
 * Is the stored `glossary` one we would write again today?
 *
 * `sameStamp` rather than three comparisons written out again — one definition
 * of "current", and this artefact can be checked in full because its prompt
 * version is exported.
 *
 * **The article fingerprint, not the block hash.** The glossary's prompt is
 * built from the tree's skeleton and carries the metadata head, so the blocks
 * alone would call a re-sectioned or re-titled article's glossary current —
 * while the filesystem store, which asks `STEPS.glossary.stamp`, called it
 * stale. `null` is "we cannot tell", and `sameStamp` refuses a comparison that
 * declares nothing.
 *
 * A function rather than an arm of the switch for the reason `ideasAreCurrent`
 * is one: the switch has a complexity ceiling and this was the longest arm in
 * it. Nothing about the rule changed in the move.
 */
function glossaryIsCurrent(glossary: Glossary | null, articleHash: string | null): boolean {
  if (!glossary) return false;
  return sameStamp(
    {
      inputHash: glossary.sourceHash,
      promptVersion: glossary.version,
      model: glossary.generator,
    },
    {
      ...(articleHash ? { inputHash: articleHash } : {}),
      promptVersion: PROMPT_VERSION,
      model: CAPABLE_MODEL,
    },
  );
}

/**
 * Is the stored `sketch` artefact one we would draw again today?
 *
 * **A sibling of `ideasAreCurrent`, and it was missing until 2026-08-31** —
 * `sketch` fell through to `default: true`, so the metadata page reported every
 * carried sketch finished while `loadSketch` a few hundred lines below reported
 * the same artefact stale. Two answers to one question, and the confident one
 * was wrong; the identical bug `ideasAreCurrent` was written to fix, one step
 * along. GPT Sol, 2026-08-31.
 *
 * The **cited** head, like `ideas`: this stage sends `articleWithIds`, so its
 * fingerprint covers the `URL:` line and the synthetic title it falls back to
 * (src/source-hash.ts § `articleWithIdsFingerprint`).
 *
 * `profileHash` is taken from the artefact and put on **both** sides, for the
 * reason `ideasAreCurrent` gives: the profile the pipeline would stamp with is
 * resolved per job (src/jobs.ts) and this read has no access to it, so a guess
 * would mark every profiled picture stale on a page whose whole job is to list
 * which stages have run. Whether to redraw is decided by the stamp in
 * src/pipeline.ts, which does know.
 */
function sketchIsCurrent(
  revision: { sketch: unknown; tree: unknown },
  blocks: readonly Block[],
  meta: MetaFingerprintWithUrl | null,
): boolean {
  const found = revision.sketch as Sketch | null;
  const tree = revision.tree as Tree | null;
  /* An empty scene list counts as no sketch, the same rule `loadSketch` and
     `readSketchFile` keep: a column can hold `{"scenes": []}` from an import or
     a hand edit, and calling that a finished stage would put a tick over a band
     with nothing in it. */
  if (!found || !Array.isArray(found.scenes) || found.scenes.length === 0) return false;
  if (!tree || blocks.length === 0) return false;
  const profile = found.profileHash !== undefined ? { profileHash: found.profileHash } : {};
  /* **Spread rather than assigned**, because `Sketch.sourceHash` and
     `Sketch.generator` are optional and this project has
     `exactOptionalPropertyTypes` on: writing `inputHash: found.sourceHash`
     would put an explicit `undefined` on the key, which is a different thing
     from the key being absent. `sameStamp` compares the fields the *expected*
     stamp declares, so an absent one on the recorded side simply fails to
     match — which is the right answer for an artefact that recorded nothing. */
  return sameStamp(
    {
      ...(found.sourceHash === undefined ? {} : { inputHash: found.sourceHash }),
      promptVersion: found.version,
      ...(found.generator === undefined ? {} : { model: found.generator }),
      ...profile,
    },
    {
      inputHash: sketchFingerprint(blocks, tree, meta),
      promptVersion: SKETCH_PROMPT_VERSION,
      model: CAPABLE_MODEL,
      ...profile,
    },
  );
}

/**
 * Is the stored `illustrated` artefact one we would paint again today?
 *
 * **A sibling of `sketchIsCurrent` directly above, over a different input.**
 * That one asks whether the *article* has moved; this one asks whether the
 * *Sketch* has — src/illustrated.ts § `inputFingerprint` for why, and it is the
 * one place in this switch where the obvious answer is the wrong one.
 *
 * It deliberately does **not** also ask whether the Sketch is stale against the
 * article. That is a question `loadIllustrated` answers for the panel, because
 * the panel is offering to repaint; this page is listing which stages have run,
 * and a stage whose input is unchanged is a stage we would not run again. The
 * Sketch's own row on the same page is where the article's movement shows.
 *
 * `profileHash` on both sides, for `sketchIsCurrent`'s reason: the profile the
 * pipeline would stamp with is resolved per job and this read has no access to
 * it. Here it is inherited from the Sketch besides, so a guess would be wrong
 * twice over.
 */
function illustratedIsCurrent(revision: {
  illustrated: unknown;
  sketch: unknown;
  assets: unknown;
}): boolean {
  const found = revision.illustrated as Illustrated | null;
  const sketch = revision.sketch as Sketch | null;
  /* An empty plate list counts as none, the same rule `SHAPE` and
     `loadIllustrated` keep. */
  if (!found || !Array.isArray(found.plates) || found.plates.length === 0) return false;
  if (!sketch || !Array.isArray(sketch.scenes) || sketch.scenes.length === 0) return false;
  const profile = found.profileHash !== undefined ? { profileHash: found.profileHash } : {};
  return sameStamp(
    {
      ...(found.sourceHash === undefined ? {} : { inputHash: found.sourceHash }),
      promptVersion: found.version,
      ...(found.generator === undefined ? {} : { model: found.generator }),
      ...profile,
    },
    {
      /* The paper's stored figures too, as the step stamps them —
         `figuresFingerprint`, src/illustrated-figures.ts. */
      /* With the picture's **own** note: a note is how it was asked for, not
         an input that can move (src/illustrated.ts § `inputFingerprint`). */
      inputHash: illustratedFingerprint(
        sketch,
        undefined,
        figuresFingerprint(revision.assets as Assets | null),
        typeof found.note === "string" ? found.note : "",
      ),
      promptVersion: ILLUSTRATED_PROMPT_VERSION,
      model: CAPABLE_MODEL,
      ...profile,
    },
  );
}

/**
 * The shelf's query, taking its builder, **so a test can read the SQL it sends.**
 *
 * Extracted for the same reason `currentRevisionQuery` and `blockHashQuery`
 * were, and GPT Sol's fourth finding on docs/plans/260828c-library-read-latency.md said
 * it before this was built: a test that assembles SQL from
 * `REVISION_PROJECTIONS.library` proves the projection is right and nothing
 * whatever about the query. That is exactly how the last change's projection
 * tests stayed green while `currentRevision` selected the whole table. The
 * projection and the query only meet in the statement.
 */
export function listArticlesQuery(
  db: Pick<ReturnType<typeof getDb>, "select">,
  opts: ListOptions,
) {
  return db
    .select({
      article: articles,
      revision: REVISION_PROJECTIONS.library,
      /**
       * `metaFrom`'s fallback, one row rather than the article.
       *
       * **Beside `revision` and not inside it**, deliberately: it is not a
       * column of `article_revisions`, so `REVISION_READ_POLICY` — which is
       * keyed by that table's columns and asserted exhaustive against it —
       * has nowhere to classify it, and the test that checks a projection's
       * keys against the policy would have to grow an exception. Sol's third
       * finding on the plan.
       *
       * `order by ordinal`, matching `headingTitleOf`, which reads an array
       * `blocksQuery` ordered the same way. `level` is nullable and `= 1` does
       * not match null, exactly as `b.level === 1` does not.
       *
       * **Guarded by a `case`, so it runs for almost no rows.** The fallback is
       * only consulted when nothing stored a title, and a reader's rename wins
       * over both — so a row with either is asking a question whose answer it
       * will throw away. Without the guard, an article with no `<h1>` at all
       * filters every one of its block rows to find that out, once per shelf
       * load. GPT Sol's sixth finding on the built code.
       */
      headingTitle: sql<string | null>`case
        when ${articleRevisions.title} is null and ${articles.titleOverride} is null then (
          select ${revisionBlocks.text} from ${revisionBlocks}
          where ${revisionBlocks.revisionId} = ${articleRevisions.id}
            and ${revisionBlocks.kind} = 'heading'
            and ${revisionBlocks.level} = 1
          order by ${revisionBlocks.ordinal}
          limit 1)
      end`.as("heading_title"),
      /**
       * **The reader's own tags, in the same statement** (plan 261003d). A
       * correlated `array(...)` rather than a second query, because
       * tests/store-shelf-reads.test.ts holds the shelf at a fixed number of
       * statements whatever its size (two then, three since the read-so-far
       * bands of plan 261025l), and a third for tags was the first thing the
       * full suite caught. Sorted again in TypeScript (`compareTags`), so the order
       * does not depend on the database's collation.
       */
      tags: sql<string[]>`array(
        select ${articleTags.tag} from ${articleTags}
        where ${articleTags.articleId} = ${articles.id})`.as("tags"),
      /**
       * The second half of `stepIsDone(fetch)`, beside `hasRawSource` in the
       * revision projection. `hasArtefacts` requires a completed run row as
       * well as a readable raw manifest; a raw-source reference on its own is
       * not enough. Correlated to the current published revision selected by
       * this query, and returned only as a boolean.
       */
      fetchDone: sql<boolean>`exists (
        select 1 from ${revisionStepRuns}
        where ${revisionStepRuns.revisionId} = ${articleRevisions.id}
          and ${revisionStepRuns.stepName} = 'fetch'
          and ${revisionStepRuns.status} = 'done'
      )`.as("fetch_done"),
    })
    .from(articles)
    .innerJoin(articleRevisions, eq(articleRevisions.id, articles.currentRevisionId))
    /* `is null` / `is not null`, never `= null`. The archived half is asked
       for by name so that both halves come out of this one query and cannot
       disagree about what an article is — the same reason src/api.ts filtered
       after its walk rather than skipping during it. */
    .where(
      and(
        /* **Yours, not everyone's.** Without this the shelf is the union of
           every account's, which is what it was until 2026-08-27 — see
           `ownedSlug` above for why that is worse than it sounds. */
        ownedByReader(),
        opts.archived ? isNotNull(articles.archivedAt) : isNull(articles.archivedAt),
        /* `_`-prefixed slugs are not articles, exactly as in src/api.ts:
           `data/_jobs/` is the ingest queue's directory, and the filesystem
           walk has always skipped the prefix. Postgres had no equivalent, so
           the two libraries disagreed about any slug starting with an
           underscore — invisible until a test fixture used one, and then
           visible only as tests/store-parity.test.ts failing in a full run
           and passing alone.

           `left(slug, 1)` rather than `not like`, because `_` is LIKE's
           single-character wildcard: `not like '_%'` excludes every slug with
           at least one character, which is all of them. Written that way
           first, and the library came back empty. Escaping it works and reads
           like a typo. Both this and the `innerJoin` above are now stated
           once, in `onTheShelf` — the admin page counts the same rows and
           two spellings of "is this an article" is how the shelf and a count
           of it come to disagree. */
        onTheShelf(),
      ),
    )
    .orderBy(desc(ADDED_AT));
}

/**
 * How many comments each of these articles has — **one query for the page.**
 *
 * It was one per article, and it was not a `count`: it selected every comment
 * row's id and took the array's length, so a well-annotated article paid for
 * every mark on it on every homepage load.
 *
 * An article with no comments is **absent** from the result rather than present
 * with zero — that is what `group by` means, and the caller defaults to 0. The
 * empty case is short-circuited because there is nothing to ask, not because
 * the SQL would be invalid: drizzle compiles `inArray(col, [])` to a literal
 * `false`. (The plan claimed `in ()` would be a syntax error. It would not.)
 *
 * Ownership needs no clause here that the per-article query did not have: the
 * ids come from `listArticlesQuery`, which is already filtered to this reader's
 * articles, and the old query keyed on `article_id` alone too.
 */
async function commentCounts(
  db: Pick<ReturnType<typeof getDb>, "select">,
  articleIds: readonly string[],
): Promise<Map<string, number>> {
  if (!articleIds.length) return new Map();
  const rows = await db
    .select({ articleId: commentsTable.articleId, n: count() })
    .from(commentsTable)
    .where(inArray(commentsTable.articleId, [...articleIds]))
    .groupBy(commentsTable.articleId);
  return new Map(rows.map((row) => [row.articleId, row.n]));
}

/**
 * The five scalars for every row on the shelf — recomputing, **once**, for any
 * row that has none.
 *
 * ## When it recomputes, and when it must not
 *
 * The four **numbers** are the signal, compared with `=== null`.
 *
 * Not `rootGist`: `deriveLibraryScalars` returns null for it deliberately, for
 * an article with no root gist, no root summary and no excerpt. That is a
 * correct answer, not a missing one — and treating it as missing would send
 * every shelf request for that article back to reading its whole text, for
 * ever, while logging a warning about data that was fine. GPT Sol's first
 * finding on docs/plans/260828c-library-read-latency.md, where the rule was written as
 * "any of the five".
 *
 * Not falsiness either, one step further along: `wordCount`, `partCount` and
 * `sectionCount` are all legitimately `0`.
 *
 * ## Why there is a fallback at all
 *
 * The columns are nullable and this is now the only thing that reads them.
 * Every published revision in the database has them, and both writers —
 * `publishRevision` and the importer — set them in the transaction that writes
 * the blocks and tree they describe. But "every row I looked at" is not a
 * constraint, and the alternatives are worse than a branch: `?? 0` prints a
 * wrong number, and skipping the row makes an article vanish from its owner's
 * shelf. The right long-term answer is a check constraint saying published
 * implies the four numbers are non-null; that needs a migration.
 *
 * ## Why it is one query and one line, whatever the damage
 *
 * The first version did this per row: two queries and a `warn` each. On a shelf
 * where many rows were affected that is `2 + 2M` statements and `M` log lines —
 * and Vercel drops everything past **256 lines per request**, so the shape of a
 * widespread problem would have been "the tail of the logs is missing".
 * docs/project/logging.md's rule is explicit about it: *if the number of lines a
 * piece of code emits grows with the data, the caller says it once instead*, as
 * `{ count, first five names, of }`, with the names **ordered** so the same
 * broken shelf accuses the same articles twice running.
 *
 * **And one statement, not two, because two cannot see one database.** The
 * blocks and the tree used to be separate concurrent queries; under `READ
 * COMMITTED` each takes its own snapshot, so an importer committing between
 * them could have this derive a word count from one version's blocks and a part
 * count from another version's tree — a wrong number, arrived at atomically
 * nowhere. Both come out of the statement below. GPT Sol's second finding on
 * the built code.
 */
async function scalarsForShelf(
  rows: readonly { article: { slug: string }; revision: LibraryRow }[],
): Promise<Map<string, LibraryScalars>> {
  const out = new Map<string, LibraryScalars>();
  const missing: { slug: string; revisionId: string; excerpt: string | null }[] = [];

  for (const row of rows) {
    const r = row.revision;
    if (
      r.wordCount !== null &&
      r.blockCount !== null &&
      r.partCount !== null &&
      r.sectionCount !== null
    ) {
      out.set(r.id, {
        wordCount: r.wordCount,
        blockCount: r.blockCount,
        partCount: r.partCount,
        sectionCount: r.sectionCount,
        rootGist: r.rootGist,
      });
    } else {
      missing.push({ slug: row.article.slug, revisionId: r.id, excerpt: r.excerpt });
    }
  }

  if (!missing.length) return out;

  /* Loud, once. Slugs only — never a title, never any prose. In shelf order, so
     the five named are the same five next time. */
  log("store").warn(
    {
      count: missing.length,
      slugs: missing.slice(0, 5).map((m) => m.slug),
      of: rows.length,
    },
    "published revisions have no library scalars; recomputing from their blocks",
  );

  const recomputed = await scalarInputsQuery(
    getDb(),
    missing.map((m) => m.revisionId),
  );
  const byId = new Map(recomputed.map((r) => [r.id, r]));
  for (const { revisionId, excerpt } of missing) {
    const found = byId.get(revisionId);
    out.set(
      revisionId,
      deriveLibraryScalars({
        /* `deriveLibraryScalars` wants blocks, and it reads `words` and
           `treatment` — so this rebuilds the shape rather than summing in SQL,
           which would be a second implementation of the thing this whole change
           exists to have one of.

           `words` **and** `treatment`, in one ordered aggregate. The shelf is
           deliberately not a special case: `deriveLibraryScalars` now counts
           only the body, so a shape carrying `words` alone would silently make
           this fallback the one place on the shelf that still counts the
           bibliography — and the two numbers would differ only for articles
           whose scalars were missing, which is the rarest path and the last
           anyone would look at. */
        blocks: (found?.words ?? []).map((words, i) => ({
          words,
          treatment: (found?.treatments ?? [])[i] ?? null,
        })),
        tree: (found?.tree ?? null) as Tree | null,
        excerpt,
      }),
    );
  }
  return out;
}

/**
 * One revision's tree and its blocks' word counts, **in one statement**.
 *
 * Taking its builder, like the other queries here, so a test can read the SQL.
 * `array_agg` rather than a join, because a join would repeat a 37 KB tree once
 * per block row; and rather than `sum(words)`, because the sum belongs to
 * `deriveLibraryScalars` and nowhere else. That last reason is what made
 * `treatment` a second aggregate rather than a `where treatment is distinct
 * from 'supplement'` inside the sum: the policy is
 * `countsTowardReadingTime` in src/block-policy.ts, and a SQL predicate here
 * would be a second copy of it that no test compares against the first.
 *
 * **The two arrays are read positionally, so both carry the same `order by`.**
 * `array_agg` without one is in whatever order the planner likes, and two
 * aggregates ordered independently would pair a block's words with another
 * block's treatment — a mis-count that is stable, plausible, and invisible.
 */
export function scalarInputsQuery(
  db: Pick<ReturnType<typeof getDb>, "select">,
  revisionIds: readonly string[],
) {
  return db
    .select({
      id: articleRevisions.id,
      tree: articleRevisions.tree,
      words: sql<number[]>`coalesce((
        select array_agg(${revisionBlocks.words} order by ${revisionBlocks.ordinal})
        from ${revisionBlocks}
        where ${revisionBlocks.revisionId} = ${articleRevisions.id}), '{}')`,
      /* Typed as the union rather than as `string`, and the CHECK constraint
         `revision_blocks_treatment` in src/db/schema.ts is what makes that a
         statement rather than a hope — the column cannot hold anything else.
         (`checkNoteFields` used to be named here as a second enforcer; it was
         deleted unused with src/block-fields.ts on 2026-09-01, so **the CHECK is
         now the only one** — docs/plans/260831b-finish-the-database-move.md
         § Stage 4, and tests/block-roles.test.ts records what went with it.) */
      treatments: sql<(Block["treatment"] | null)[]>`coalesce((
        select array_agg(${revisionBlocks.treatment} order by ${revisionBlocks.ordinal})
        from ${revisionBlocks}
        where ${revisionBlocks.revisionId} = ${articleRevisions.id}), '{}')`,
    })
    .from(articleRevisions)
    .where(inArray(articleRevisions.id, [...revisionIds]));
}


/**
 * **Which of this revision's artefacts were written for a reader profile.**
 *
 * `profileHash` is non-null exactly when one was used — `src/profile.ts` — and
 * the exhaustive set of artefacts that can carry it is derived below from
 * `ArtifactMap` (`sketch` was once missing from the former hand-written list
 * for two hours). The tree and the arc deliberately do not
 * vary by profile (docs/project/reader-profile.md: a reader-specific tree is one
 * that shifts under a reader who edits their box), and `fetch`, `extract` and
 * `blocks` have no model call to personalise. So this is exhaustive over the
 * artefacts that *can* be personalised rather than over `STEP_ORDER`.
 *
 * **Only artefacts that EXIST are listed, and that is a requirement rather than
 * a side effect.** An artefact never generated cannot have been personalised,
 * and listing one would have the confirmation dialog name a glossary that is not
 * there. `document?.profileHash` on a null document is `undefined`, so absent
 * artefacts drop out here — but the property is stated because it is the kind a
 * refactor loses silently.
 *
 * `!= null` rather than truthiness, and rather than `!== undefined`: the field
 * is `string | null | undefined`, and **`null` means written deliberately
 * without a profile** (src/types.ts), which is a different thing from personalised
 * and must not be listed. A truthy test would also drop an empty-string hash,
 * which no writer produces but which would be a hash all the same.
 *
 * Ordered by `STEP_ORDER`, so the dialog lists them in the order the page shows
 * the stages rather than in the order this function happens to check.
 */
/**
 * **Every artefact whose own type says it can carry a `profileHash`** — derived
 * from `ArtifactMap`, not written down. `personalisedSteps` had a hand-written
 * list of four and `sketch` was the fifth; nothing said so, and the sentence an
 * owner reads before publishing was quietly wrong. A list that has to stay
 * exhaustive should not be a list.
 *
 * `"profileHash" extends keyof T` rather than `T extends { profileHash?: … }`,
 * because the first asks the question and the second only appears to. The
 * structural form does return the same set today — checked, not assumed — but
 * only because TypeScript refuses a type with *no* property in common with a
 * wholly-optional target. Give the probe one property these artefacts also
 * have and it collapses: `Tree extends { profileHash?: string | null }` is
 * false, and `Tree extends { profileHash?: string | null; version?: string }`
 * is **true**. A rule held up by the absence of a shared field is not a rule.
 */
export type ProfileCarrying = Exclude<
  {
    [K in keyof ArtifactMap]: "profileHash" extends keyof ArtifactMap[K] ? K : never;
  }[keyof ArtifactMap] &
    StepName,
  NeverShared
>;

/**
 * **Carries a `profileHash`, and is never in a shared link** — so the *make
 * public* dialog has nothing to say about it. The quiz records its profile for
 * the owner's badge and Regenerate (plan 261002f), but `PublicArtefacts` has no
 * quiz and src/store/public-reader.ts never reads the column: telling an owner
 * "your quiz was written for your profile" before they share would describe
 * something no visitor receives. Situate is the second, for the same reason:
 * owner only, read for the owner's profile, and never in the public payload
 * (plan 261024o, S9). Explanations is the third: owner only, written for the
 * owner's profile, never in the public payload (plan 261028c). The sources
 * digest is the fourth, for Situate's reasons (plan 261030b). Named
 * exceptions rather than a hand list, so every *other* artefact gaining the
 * field still fails the compiler here.
 */
type NeverShared = "quiz" | "situate" | "explanations" | "sources-digest";

function personalisedSteps(revision: {
  tweets: TweetThread | null;
  glossary: Glossary | null;
  quotes: Quotes | null;
  ideas: Ideas | null;
  sketch: Sketch | null;
  illustrated: Illustrated | null;
  skim: Skim | null;
  simpleSummary: SimpleSummary | null;
}): StepName[] {
  /* `Record`, not `Partial<Record>`: another artefact gaining a `profileHash`
     has to fail here, at the compiler, rather than fall off the dialog. It has
     done its job once since — `quotes` joined on 2026-08-31. */
  const carriers: Record<ProfileCarrying, { profileHash?: string | null } | null> = {
    tweets: revision.tweets,
    glossary: revision.glossary,
    quotes: revision.quotes,
    ideas: revision.ideas,
    sketch: revision.sketch,
    /* The sixth, and the one whose `profileHash` is **inherited** rather than
       taken from the reader: a picture painted from a personalised Sketch is
       itself personalised, and an owner about to publish is owed that fact.
       src/illustrated.ts. */
    illustrated: revision.illustrated,
    /* The seventh: the route is ordered for the reader's own profile, and its
       stamp says whose. Its stored output is public but the stamp is not, and
       an owner about to publish is owed the fact. */
    skim: revision.skim,
    /* The eighth, since 2026-10-01: all plain-words levels are pitched at
       the owner's profile and goal, and a visitor reads the owner's. Plan
       261001b. */
    simple:
      revision.simpleSummary && isUsableSimpleSummary(revision.simpleSummary)
        ? revision.simpleSummary
        : null,
  };
  /* `Object.entries` rather than indexing `carriers` by `StepName`, because
     the record is now exactly the artefacts that can be personalised and a
     `StepName` is not a key of it — which is the point. The filter over
     `STEP_ORDER` at the end is what keeps the dialog's order the page's. */
  const personalised = new Set<string>();
  for (const [step, artefact] of Object.entries(carriers)) {
    if (artefact?.profileHash != null) personalised.add(step);
  }
  return STEP_ORDER.filter((step) => personalised.has(step));
}

/**
 * **Which artefacts a shared link would carry** — presence, and nothing else.
 *
 * The same question `src/store/public-reader.ts` answers by reading the column:
 * `publicArticle` ordinarily spreads an artefact in when it is not null and
 * never asks whether it is current. So this is presence, deliberately, and
 * **not** `stages[].done` — which is `status === "done" && isCurrent(step)` a
 * few hundred lines below, and which calls a stale glossary absent while every
 * visitor is reading it. Simple is the one stronger boundary: its public DTO
 * refuses malformed paragraphs, so this inventory applies the same shared
 * validator before promising that a visitor receives it. src/types.ts §
 * PublicArtefacts says the same thing at the type.
 *
 * `Record<keyof PublicArtefacts, …>` rather than an object literal, so another
 * artefact joining the public payload is a red compiler here rather than a row
 * missing from the owner's inventory.
 */
export function shareableArtefacts(revision: {
  arc: Arc | null;
  tweets: TweetThread | null;
  glossary: Glossary | null;
  ideas: Ideas | null;
  quotes: Quotes | null;
  timeline: Timeline | null;
  sketch: Sketch | null;
  skim: Skim | null;
  faq: Faq | null;
  simpleSummary: SimpleSummary | null;
  bibliography: Bibliography | null;
  reception: Reception | null;
  /** Claims' list: on its own it opens Sources to a visitor (plan 261009l § Visitors). */
  sourcesClaims: SourcesClaimList | null;
}): PublicArtefacts {
  const present: Record<keyof PublicArtefacts, object | null> = {
    arc: revision.arc,
    tweets: revision.tweets,
    glossary: revision.glossary,
    ideas: revision.ideas,
    quotes: revision.quotes,
    timeline: revision.timeline,
    sketch: revision.sketch,
    skim: revision.skim,
    faq: revision.faq,
    /* Public DTOs omit an unusable Simple rather than publishing an empty or
       malformed band. The owner's inventory must answer the same question or
       it promises that a shared link contains something the link withholds. */
    simpleSummary:
      revision.simpleSummary && isUsableSimpleSummary(revision.simpleSummary)
        ? revision.simpleSummary
        : null,
    bibliography: revision.bibliography,
    /* **Sources is on a shared link when either of its artefacts is**: a claims
       list made with no Reception search stored is still the visitor's to read
       (src/public/dto.ts § `publicSourcesClaimList`, the same `claims` test). */
    reception:
      revision.reception ??
      (revision.sourcesClaims !== null && Array.isArray(revision.sourcesClaims.claims)
        ? revision.sourcesClaims
        : null),
  };
  return {
    arc: present.arc !== null,
    tweets: present.tweets !== null,
    glossary: present.glossary !== null,
    ideas: present.ideas !== null,
    quotes: present.quotes !== null,
    timeline: present.timeline !== null,
    sketch: present.sketch !== null,
    skim: present.skim !== null,
    faq: present.faq !== null,
    simpleSummary: present.simpleSummary !== null,
    bibliography: present.bibliography !== null,
    reception: present.reception !== null,
  };
}

/** A read that must see one moment: `loadSourcePages`' revision and its parts. */
const SNAPSHOT = { isolationLevel: "repeatable read", accessMode: "read only" } as const;

/**
 * **The whole `ArticleReader`, annotated as one — not a `Pick` of the twelve
 * names that happen to be here today.**
 *
 * It was a `Pick` re-listing every method, and src/store/index.ts then cast it
 * back with `as ArticleReader`. Between them, a loader this file forgot was a
 * `TypeError` the first time a route called it in production, rather than a red
 * typecheck — the shape of postmortem
 * docs/postmortems/260901e-claims-shipped-filesystem-only-and-returned-501-in-production.md.
 * No supported adapter may legitimately omit a loader (GPT Sol, 2026-09-02), so
 * the `Pick` was recording nothing except which names existed when it was last
 * edited.
 *
 * **Annotated, not `satisfies`**, because
 * tests/store-seams-have-two-implementations.test.ts finds an adapter by
 * parsing its *type annotation* out of the source, so a `satisfies` clause
 * would make this one invisible to that test. (There was a second reason
 * until 2026-09-05: `fsArticleReader` in src/store/fs.ts was annotated the same
 * way, and the twin adapters were meant to read the same.)
 * The narrower inferred type buys callers nothing here: every method already
 * returns exactly what the interface declares.
 */
const rawPgArticleReader: ArticleReader = {
  /**
   * **The raw document, out of the object store the revision names.**
   *
   * All the judgement is in `readRawDocument` (src/store/raw-document.ts) and it
   * is imported rather than re-derived: the two storage eras, the refusal to fall
   * through from a dangling reference to the legacy column, and the re-hash of
   * what the bucket handed back. `db:export` and this route are the only two
   * callers, they want identical answers, and a second reading of the same four
   * columns is how two callers come to disagree about which era a row is in.
   * GPT Sol made that a blocker on the plan, 2026-08-31.
   *
   * **`postgresBlobStore(…)`, not `blobStore()`, and that was a real bug for
   * about an hour.** `blobStore()` picks the filesystem whenever the Supabase
   * credentials are absent, which is right for the pipeline and wrong here.
   * The running server never reaches that arm — src/store/index.ts constructs a
   * `postgresBlobStore` at boot and refuses to start without the pair — but
   * `pgArticleReader` is an exported adapter that scripts and tests import
   * directly, and a direct caller bypasses the boot guard entirely. Configure
   * Postgres without the credentials, call this, and it reads `data/_blobs/`:
   * either serving a local object that coincidentally hashes the same, or
   * reporting a dangling reference that is not dangling. GPT Sol, 2026-08-31.
   *
   * So this asks for the checked store by name and fails closed. **Not**
   * `exportBlobStore()`, which would put this file back in `export.ts`'s import
   * graph — the cycle the extraction into raw-document.ts was for.
   *
   * **Authorised by `currentRevision`**, which joins through `ownedSlug` — so
   * an article that is not the caller's is not found rather than refused, the
   * same 404 every other read here gives. There is no second ownership question
   * to get wrong.
   */
  async loadSource(slug: string, options: { maxBytes?: number } = {}): Promise<RawSource | null> {
    requireSlug(slug);
    const found = await currentRevision(slug, "rawSource");
    if (!found) throw notFound(slug);
    const document = await readRawDocument(
      slug,
      found.revision,
      postgresBlobStore("the Postgres store serves an article's source document"),
      options,
    );
    if (!document) return null;
    return { bytes: document.bytes, kind: document.kind, filename: found.revision.rawFilename };
  },

  /**
   * **Page 1 and its later pages, pinned to one revision.** The revision row
   * (through `currentRevisionQuery`, so owner-scoped by `ownedSlug` exactly as
   * `loadSource` is) and its part rows are read in one read-only `repeatable
   * read` snapshot, so a refresh landing between them cannot pair one
   * revision's page 1 with another's later pages. The bytes are fetched after
   * it: every reference is content-addressed, so what the snapshot named
   * cannot change under it. Contracts.ts has the budget's rules.
   */
  async loadSourcePages(slug: string, options: { maxBytes?: number } = {}): Promise<SourcePages | null> {
    requireSlug(slug);
    const pinned = await getDb().transaction(async (tx) => {
      const rows = await currentRevisionQuery(tx, slug, "rawSource");
      const found = rows[0] as { revision: RevisionRowFor<"rawSource"> } | undefined;
      if (!found) return undefined;
      const parts = await tx
        .select({
          ordinal: articleRevisionParts.ordinal,
          url: articleRevisionParts.url,
          rawSourceSha256: articleRevisionParts.rawSourceSha256,
          rawSourceKind: articleRevisionParts.rawSourceKind,
        })
        .from(articleRevisionParts)
        .where(eq(articleRevisionParts.revisionId, found.revision.id))
        .orderBy(asc(articleRevisionParts.ordinal));
      return { revision: found.revision, parts };
    }, SNAPSHOT);
    if (!pinned) throw notFound(slug);

    const sources = postgresBlobStore("the Postgres store serves an article's source document");
    const document = await readRawDocument(slug, pinned.revision, sources, options);
    if (!document) return null;
    const source: RawSource = { bytes: document.bytes, kind: document.kind, filename: pinned.revision.rawFilename };

    const budget = options.maxBytes;
    let spent = document.bytes.byteLength;
    const parts: SourcePart[] = [];
    for (const row of pinned.parts) {
      /* `ordinal` 1 is the first page after page 1. */
      const page = row.ordinal + 1;
      if (budget === undefined) {
        /* The same read as page 1's, so a missing or wrong object throws rather than shrinking the list. */
        const part = await readRawDocument(slug, row, sources);
        if (part) parts.push({ page, url: row.url, bytes: part.bytes });
        continue;
      }
      const left = budget - spent;
      if (left <= 0) continue;
      try {
        /* Refused on the object's size before it is downloaded, as page 1's is. */
        const part = await readRawDocument(slug, row, sources, { maxBytes: left });
        if (!part) continue;
        parts.push({ page, url: row.url, bytes: part.bytes });
        spent += part.bytes.byteLength;
      } catch (err) {
        /* Over what is left of the budget: left out, and a later, smaller page may still fit. */
        if (err instanceof RawObjectTooLarge) continue;
        throw err;
      }
    }
    return { source, parts, partCount: pinned.parts.length };
  },

  async loadArticle(slug: string): Promise<Article> {
    requireSlug(slug);
    const found = await currentRevision(slug, "article");
    if (!found) throw notFound(slug);
    /* **A minimal paper is not an article yet, and every reader of one is told
       so the same way** — `NotProcessed`, a 409 carrying the paper's title,
       authors and abstract, where this used to be the 404 below (it has no
       tree). Before the blocks are read: there are none, and every caller —
       chat, live, comments, citations, term lookup, similar, link previews —
       refuses here, before it spends. Plan 261001m § The thin article. */
    if (found.article.processing === "minimal") throw new NotProcessed(NOT_READ_YET.message, unreadPaperFrom(slug, found));

    /* The guess is one primary-key read beside the blocks, not after them.
       Owner-scoped already: `found` came through `ownedSlug`. */
    const [blocks, sourceGuess] = await Promise.all([
      blocksFor(found.revision.id),
      sourceGuessFor(found.article.id),
    ]);
    const tree = found.revision.tree;
    // A revision with no tree is not a readable article — the same bar
    // src/api.ts set by requiring both blocks.json and tree.json.
    if (!tree || !blocks.length) throw notFound(slug);

    /* **Only an arc that still fits this tree.** An embedded arc is one
       `useArc` trusts without asking `/api/arc`, so after a Structure re-run
       re-cut the parts, the stored one stayed on screen with its unmatched
       sentences dropped, for good. Left out, the owner's `useArc` reads the
       route, finds it stale and makes it again (src/arc.ts § `fitsTree`, plan
       261029l). */
    const storedArc = found.revision.arc as Arc | null;
    const arc = storedArc && fitsTree(storedArc, tree as Tree) ? storedArc : null;
    /* **Named, and never spread in from the row.** The key is required on
       `Article` precisely so that leaving this line out is a type error rather
       than an article that quietly hot-links every image (src/types.ts). `??
       undefined` because Postgres hands back `null` for a column nothing has
       written, and the third state the reader branches on is `undefined`. */
    const assets = found.revision.assets ?? undefined;
    const matter = matterForReader(found.revision.matter, blocks);
    return {
      /* Through `titleFor`, so the reading view's masthead calls a renamed
         article what the shelf calls it. The filesystem store did the same at
         the same seam; a review found this applied to the card only. */
      meta: withAuthors(
        titleFor(metaFrom(slug, found.revision, headingTitleOf(blocks)), shelfFrom(found.article)),
        found.revision.authors,
      ),
      /* Whose words that title is — the same test `titleFor` just made
         (library-scalars.ts § `titleRenamed`). Required on `Article`. */
      titleOverridden: titleRenamed(shelfFrom(found.article)),
      blocks,
      tree: tree as Tree,
      ...(arc ? { arc: arc as Arc } : {}),
      assets,
      /* **Named, and never spread in from the row**, for the same reason
         `assets` above is: the key is required on `Article` precisely so that
         leaving this line out is a type error rather than a reader who gets a
         column of blank cells (src/types.ts § `navLabelStatus`).

         No cast and no `??`: the column is `not null` with a CHECK and drizzle
         carries the `$type`, so this is already the union. The runtime guard for
         a value the CHECK somehow let past lives at the one boundary that can
         act on it — `paragraphLabelsReady` in src/web/nav-labels.ts treats
         anything but `ready` as *withhold*, which fails in the safe direction. */
      navLabelStatus: found.revision.navLabelStatus,
      /* **Only when it is about these blocks** — a valid shape, every id here
         and in order, and the stored `sourceHash` equal to these blocks' —
         and otherwise left out, which the reading view reads as *use today's
         byline rule*. A draft carries the column forward (plan 261018a, review
         F2), so a stale value is ordinary, not corrupt. */
      ...(matter !== undefined ? { matter } : {}),
      /* **Free, off the row `shelfFrom` is already reading**, and the reason
         the masthead's sharing mark costs no request: `currentRevision`
         selects `articles` whole.

         Always a value here, never conditional on it being `public` — the
         owner's mark has three states and one of them is *we could not say*.
         Visitor payloads omit this owner-side field and carry `sharedBy`
         instead (src/public-types.ts); the filesystem store could not answer,
         until 2026-09-05. `describeArticle` keeps the
         key only when it says `public` because the shelf has no private twin
         to draw (src/library-scalars.ts); this one draws a lock.

         The cast is the same boundary `articleMetadata` and `listArticles`
         cross: a `text` column with a CHECK on it (`articles_visibility`,
         drizzle/0024) is a two-member union TypeScript cannot see the
         guarantee for. */
      visibility: found.article.visibility as Visibility,
      /* The schema pairs this timestamp with the secret. Send only the fact. */
      privateLinkOn: found.article.shareTokenAt !== null,
      /* Off the same row, for the masthead's Archive button (plan 261002a). */
      archivedAt: found.article.archivedAt?.toISOString() ?? null,
      /* Named, for `assets`' reason: required on `Article`, so a projection
         that forgot it is a type error (src/types.ts § `sourceGuess`). */
      sourceGuess,
      /* Off the `articles` row `currentRevision` already selected — plan 260930f. */
      highPowerSince: found.article.highPowerSince?.toISOString() ?? null,
    };
  },

  async listArticles(opts: ListOptions = {}): Promise<LibraryEntry[]> {
    const db = getDb();
    const rows = await listArticlesQuery(db, opts);

    /* One grouped query for the whole page, and it used to be one per article
       — which was not a count at all: it selected every comment row's id and
       took `rs.length`. */
    const ids = rows.map((row) => row.article.id);
    /* **And how much of each the owner has read**, as the masthead's pie says
       it (plan 261025l): one statement for the page, reading cached
       denominators and never writing them. Health, MCP and administrator
       view-as explicitly skip it. Concurrent with the counts, as neither
       needs the other. */
    const readBandsPromise =
      opts.readBands === false
        ? Promise.resolve(new Map<string, ShelfReadBand>())
        : shelfReadBands(ids, db);
    const [counts, readBands] = await Promise.all([commentCounts(db, ids), readBandsPromise]);

    /* The five numbers per row, off the columns — and one query and one log
       line for however many rows turn out not to have them.

       **Only the rows that survive `hasTree`.** A revision with no tree is not
       a readable article and is dropped below, so recomputing its scalars would
       be work and a warning about a row nobody is going to see. */
    const scalarsById = await scalarsForShelf(
      rows.filter((row) => row.revision.hasTree && row.article.processing !== "minimal"),
    );

    const entries: LibraryEntry[] = [];
    for (const row of rows) {
      /* The two rules that say a published revision is not yet a readable
         article, and both now read a value the query already had rather than
         the artefact itself.

         **Neither is dead code**, and the plan said it was until GPT Sol showed
         otherwise. `publishRevision` refuses a revision with no tree or no
         blocks, but the importer does not go through it: it requires
         blocks.json to exist and parse, then guards its insert with
         `if (blocks.length)`, so an empty array publishes as a revision with no
         blocks and `block_count = 0`, and the pointer moves to it. */
      /* **A minimal paper is on the shelf with no tree and no blocks**, and it is
         the one row that may be (plan 261001m): `publishRevisionIn` publishes
         it only when the article is `'minimal'` and its `metadata` step ran.
         Its numbers are zero rather than recomputed, and the card says it has
         not been read through yet. */
      const minimal = row.article.processing === "minimal";
      if (!minimal && !row.revision.hasTree) continue;
      const scalars = minimal ? NO_SCALARS : scalarsById.get(row.revision.id);
      if (!scalars || (!minimal && !scalars.blockCount)) continue;

      entries.push(
        describeArticle({
          slug: row.article.slug,
          revisionId: row.revision.id,
          meta: metaFrom(row.article.slug, row.revision, row.headingTitle),
          /* **The five numbers, not the artefacts they came from.** They were
             recomputed here from every block row and the whole tree of every
             article, once per homepage load — about 1.1 MB of blocks and 154 KB
             of JSONB across eight short articles, plus a jsdom sanitise each,
             to print eight word counts and eight blurbs. `describeArticle` now
             receives them, and `deriveLibraryScalars` is the one function that
             produces them: on this side it ran at publish and wrote columns; on
             the filesystem side it runs at read. One derivation, two moments.
             docs/plans/260828c-library-read-latency.md. */
          scalars,
          comments: counts.get(row.article.id) ?? 0,
          // The TypeScript half of `ADDED_AT`, and it has to agree with it —
          // one of them orders the list and the other prints the date on the
          // card, so a difference shows up as a card dated 2020 sitting at the
          // top of a list sorted by "newest first".
          addedAt: (row.revision.fetchedAt ?? row.article.createdAt).toISOString(),
          shelf: shelfFrom(row.article),
          /* Answered by Postgres, in the projection, as `is not null`. It used
             to be `!= null` on JSONB documents this query had dragged across
             the wire — the tooltip asks whether a glossary exists, not how many
             terms are in it, and it was reading all of them to find out. */
          has: {
            arc: row.revision.hasArc,
            tweets: row.revision.hasTweets,
            glossary: row.revision.hasGlossary,
          },
          /* **Which of these the owner has put out in the world.** Free:
             `listArticlesQuery` selects `articles` whole, so this is a field
             of a row already on the wire rather than a query, a join or a
             projection change.

             The cast is the same boundary `articleMetadata` below crosses and
             for the same reason: a `text` column with a CHECK on it
             (`articles_visibility`, drizzle/0024) is a two-member union that
             TypeScript cannot see the guarantee for. `describeArticle` keeps
             the key only when it says `public`. */
          visibility: row.article.visibility as Visibility,
          privateLinkOn: row.article.shareTokenAt !== null,
          /* Exactly the condition under which `stepIsDone(fetch)` can skip on
             the draft copied from this current revision: the raw manifest is
             readable and its completed run row is carried with it. */
          sourceReusable: row.revision.hasRawSource && row.fetchDone,
          processing: minimal ? "minimal" : "full",
          tags: [...row.tags].sort(compareTags),
          readBand: readBands.get(row.article.id),
        }),
      );
    }
    return entries;
  },

  /**
   * Which stages have run **and still describe this article**.
   *
   * `revision_step_runs` answers the first half: it exists precisely to say
   * "has this stage run", and reading it keeps the honest distinction the
   * filesystem loses, between a step that never ran and a step that ran and
   * produced nothing.
   *
   * ## Why the row saying `done` is not enough, and the bug that proves it
   *
   * This used to be `status === 'done'` and nothing else. The filesystem
   * computes *present **and** current* — `stepIsDone` in src/pipeline.ts is
   * `has()` plus a stamp comparison — and the two agreed only because no
   * revision had ever been superseded and the importer stamps every row `done`.
   *
   * Carry-forward is what makes them disagree, on its first day. A new draft
   * copies the previous revision's glossary **and its step-run row, with
   * `input_hash` unchanged**, which is exactly right: the row then says *the
   * glossary ran against hash X* while the blocks hash Y. On disk the reader is
   * offered "regenerate"; here they were shown a green tick over a glossary
   * describing text that has since changed. Note that the parity test cannot
   * catch this, for the same reason it cannot catch carry-forward at all —
   * there is no re-extraction in between.
   *
   * ## What "current" means per step, and the one half that is still missing
   *
   * `structure` is checked the way `publishRevision` checks it, so the metadata page
   * and the publication guard cannot disagree: the recorded `input_hash` must
   * equal `hashBlocks` of this revision's blocks.
   *
   * `tweets` and `glossary` carry their own `sourceHash`, so they
   * are checked against the artefact itself rather than against the step row —
   * the artefact is what a reader would actually be served.
   *
   * **The prompt-version and model half of the comparison is only done for the
   * glossary**, and that is a known, narrow divergence rather than an oversight:
   * `src/tweets.ts` keeps its `PROMPT_VERSION` module
   * private, so nothing outside it can say what stamp it *would* write.
   * The fix is its own and a review already named it — the stage exports an
   * `expectedStamp(blocks)` factory and keeps the constant private. Until then
   * a model change makes that step re-runnable on disk and still
   * green here.
   *
   * `arc` gained one on 2026-08-29 — `arc.json` records the blocks, the tree and
   * the three metadata fields its prompt carries (src/arc.ts §
   * `inputFingerprint`), so it is checked against the artefact like `tweets` and
   * `glossary`, and in full, because its `PROMPT_VERSION` is exported.
   *
   * `fetch`, `metadata` and `extract` have no currency rule on either side —
   * nothing they write records what it was made from — so they are the step row
   * alone. **`assets` is not one of them**, and the `default` arm below is why
   * it needed a case: its manifest does record what it was made from, so falling
   * through would have this page call a stale one current while the pipeline
   * said otherwise about the same article.
   *
   * **Nor is `blocks`, since 2026-10-05.** It records nothing either, but the
   * queue decides it by replaying stage 3 (`STEPS.blocks.isDone`), and for as
   * long as this page left it to `default: true` the two answered differently
   * whenever stage 2's HTML had moved. It asks the same function now, on the
   * same inputs — `blocksCurrent` below.
   */
  async articleMetadata(slug: string): Promise<ArticleMetadata> {
    requireSlug(slug);
    const found = await currentRevision(slug, "metadata");
    if (!found) throw notFound(slug);

    const db = getDb();
    const runs = await db
      .select()
      .from(revisionStepRuns)
      .where(eq(revisionStepRuns.revisionId, found.revision.id));
    const byStep = new Map(runs.map((r) => [r.stepName, r]));

    /* Read once, outside the loop: four of the eight checks need the blocks,
       and asking for a 360-row table four times to answer one page is the kind
       of thing that only shows up in production. */
    const storedBlocks = await storedBlocksFor(found.revision.id);
    const blocks = cleanedForReading(storedBlocks);
    const blocksHash = blocks.length ? hashBlocks(blocks) : null;
    const { revision } = found;
    /* **Would stage 3 write these blocks again from stage 2's HTML?** The
       queue's own question, asked with the queue's own function, so the two
       cannot disagree (tests/freshness-deciders-agree.test.ts).

       Computed here rather than in the switch because it needs a read and
       `isCurrent` is synchronous. The read is **a second query of two columns,
       not two more columns on the `metadata` projection**: they are the whole
       article twice, and tests/store-revision-columns.test.ts holds that
       projection to never taking them. Bound to this revision's id, so a
       pointer that moves between the two queries cannot mix revisions, and
       made only when the run row says `done` — nothing else reads the answer.

       **`storedBlocks`, not `blocks`.** The pipeline's read returns block HTML
       as stored; the cleaned copy answers differently when a row holds markup
       the sanitiser removes. GPT Sol, 2026-10-05.

       The cost is a jsdom re-split per load of this page — up to about a second
       on the largest article (src/blocks.ts § What it costs). Accepted: the
       page is opened on purpose and by few. */
    let blocksCurrent = false;
    if (byStep.get("blocks")?.status === "done") {
      const [html] = await db
        .select({
          extracted: articleRevisions.extractedHtml,
          stamped: articleRevisions.stampedHtml,
        })
        .from(articleRevisions)
        .where(eq(articleRevisions.id, revision.id))
        .limit(1);
      blocksCurrent = blocksAreWhatTheirHtmlProduces(html?.extracted, html?.stamped, storedBlocks);
    }
    /* Read once, beside the blocks and for the same reason. Six of the eight
       checks below are about an artefact whose prompt read the tree and the
       metadata head as well as the paragraphs — src/source-hash.ts §
       `articleFingerprint` — and `null` here is "we cannot tell", which answers
       not-current for every one of them. */
    const tree = revision.tree as Tree | null;
    /* **Two heads, because there are two prompts.** `articleText` (arc,
       glossary) prints three metadata lines; `articleWithIds` (ideas,
       sketch, and tweets since `tweets/5`) prints those three and a `URL:`, and falls back to the tree's slug
       when there is no metadata at all. src/source-hash.ts. */
    const metaFingerprint = metaFingerprintOf(revision);
    const citedFingerprint = citedMetaFingerprintOf(revision);
    /* The cited head plus the publication date, for `timeline` alone — the only
       stage judged on it. src/source-hash.ts § `MetaFingerprintDated`. */
    const datedFingerprint = datedMetaFingerprintOf(revision);
    /* The cited head plus the code-owned year, for Situate and Sources Digest. */
    const yearFingerprint = yearMetaFingerprintOf(revision);
    /* The fingerprint every article-reading stage stamps, computed once beside
       `blocksHash` for the same reason: several arms below want it, and `null`
       is "we cannot tell", which answers not-current for all of them. */
    const articleHash =
      tree && blocks.length ? articleFingerprint(blocks, tree, metaFingerprint) : null;

    /** Is this step's output one we would write again today? */
    const isCurrent = (step: StepName): boolean => {
      switch (step) {
        /* Answered above, where the read it needs could be awaited. */
        case "blocks":
          return blocksCurrent;
        case "structure": {
          /* No tree and no blocks are this function's own preconditions, not
             `structureCurrency`'s: it answers "is this run the one that
             describes these blocks", which is not a question you can ask when
             there are none. */
          if (!revision.tree || !blocksHash) return false;
          /* **Shared with `reasonsNotToPublish`** (src/store/pg-revisions.ts)
             since 2026-09-07, and the status half is the point of sharing it:
             **until `e18ac5f` on 2026-08-27** this call site had it and the
             publication guard did not, behind a comment three lines from here
             claiming they agreed. They have agreed since, and nothing said so
             until they were joined —
             docs/postmortems/260827d-toc-status-never-checked.md. `done` is
             still required by the caller below as well, which is belt and
             braces rather than duplication: this arm is the only one of the
             fifteen that could answer it, and every other arm relies on it. */
          return structureCurrency(byStep.get("structure"), blocksHash).current;
        }
        /**
         * **Asked of the run row, like `structure` above and unlike everything
         * below** — and the reason is this step's own design rather than a
         * shortcut.
         *
         * The three values are on the row because `STEPS.labels.stamp` declares
         * all three and `recordStamp` writes them there; the artefact carries
         * the same three, so either would answer. The row wins on two counts:
         *
         * - **It is where this step's currency actually lives.** Writing an
         *   empty manifest *deletes* this revision's `labels` row
         *   (`writeArtefacts`, src/store/artifacts-pg.ts), and that deletion —
         *   not any hash — is what makes a re-cut tree invalidate its labels.
         *   Reading the row means this page answers the same question the
         *   pipeline does, from the same fact. A missing row is `undefined`
         *   here and answers not-current, which is right for both of its causes:
         *   never run, and invalidated by a fresh `structure`.
         * - **The column is one of the largest on the table** — a label per
         *   paragraph — and `REVISION_READ_POLICY` exists to keep exactly that
         *   off a read that does not need it. Granting `labels` to `metadata`
         *   would put it on every load of that page for the sake of three
         *   fields that are already selected beside it.
         *
         * **Written out rather than left to `default: true`**, the arm that has
         * caught `ideas`, `sketch` and `timeline` in turn: a missing case makes
         * every completed run report itself current for ever, on this page
         * alone, while the pipeline correctly re-runs it.
         * tests/store-revision-columns.test.ts holds every stamped step to
         * having an arm.
         */
        case "labels": {
          const run = byStep.get("labels");
          if (!run || !blocksHash) return false;
          return sameStamp(
            {
              inputHash: run.inputHash,
              /* Only where the row actually holds one. `null` means *nothing was
                 recorded*, and `sameStamp` compares with `===`, so a declared
                 `undefined` and a declared `null` are two different wrong
                 answers — `stampForStep` reads the same row the same way. */
              ...(run.promptVersion === null ? {} : { promptVersion: run.promptVersion }),
              ...(run.model === null ? {} : { model: run.model }),
            },
            {
              inputHash: blocksHash,
              promptVersion: LABELS_PROMPT_VERSION,
              model: CAPABLE_MODEL,
            },
          );
        }
        /* The same two questions as `structure`, and the same answer — but asked of
           the artefact rather than of the step row, because the manifest
           carries its own `sourceHash` and its own version. That second half
           matters: the step re-runs when what it *decides* changes (which URLs
           it picks, which formats it hosts), and a page that compared only the
           blocks would call every old manifest current for ever.

           Written out here rather than shared with the filesystem's `stamp`
           because there is no seam yet that both stores can reach — the same
           divergence `glossary` above lives with. What must not happen is this
           step falling through to `default: true`, which would have the two
           stores disagree about the same article. */
        /* **`assetsInputHash`, not `blocksHash`, since 2026-09-06** — and this
           arm is exactly why the divergence above is worth minding. The step
           stopped stamping `hashBlocks` when it gained PDF figures, because
           `hashBlocks` does not cover `block.html` and so could not see a
           figure marker arrive (src/collect-assets.ts § `assetsInputHash`).
           Left comparing the blocks hash, this page would have answered *not
           current* for every article in the library for ever, since the two
           hashes are of different things and can never be equal. */
        case "assets": {
          const assets = revision.assets as Assets | null;
          if (!assets || !blocks.length) return false;
          return sameStamp(
            { inputHash: assets.sourceHash, promptVersion: assets.version },
            { inputHash: assetsInputHash(blocks), promptVersion: ASSETS_VERSION },
          );
        }
        case "tweets": {
          const thread = revision.tweets as TweetThread | null;
          /* The cited head since `tweets/5`, which sends `articleWithIds`; a
             thread from before it is judged on the head it was written from
             inside `isStale` (src/tweets.ts § `fingerprintFor`). */
          if (!thread || !tree || tweetsStale(thread, blocks, tree, citedFingerprint)) return false;
          /* **And the prompt and the model**, as every neighbour asks: until
             2026-10-01 this arm compared only the article, so a `tweets/5`
             thread was "current" for ever after `tweets/6` and Metadata never
             offered the rewrite (GPT Sol's plan review of 261001p, P1-5). */
          return sameStamp(
            { promptVersion: thread.version, model: thread.generator },
            { promptVersion: TWEETS_PROMPT_VERSION, model: CAPABLE_MODEL },
          );
        }
        case "glossary":
          return glossaryIsCurrent(revision.glossary as Glossary | null, articleHash);
        case "quotes": {
          const quotes = revision.quotes as Quotes | null;
          if (!quotes) return false;
          /* Checked in full, like the glossary above and for the same reason:
             its `PROMPT_VERSION` is exported. **`articleHash`, not
             `blocksHash`** — the prompt is built from the tree's skeleton and
             carries the metadata head, so the blocks alone would call a
             re-sectioned or renamed article's quotes current while the
             filesystem store called them stale. */
          return sameStamp(
            {
              inputHash: quotes.sourceHash,
              promptVersion: quotes.version,
              model: quotes.generator,
            },
            {
              ...(articleHash ? { inputHash: articleHash } : {}),
              promptVersion: QUOTES_PROMPT_VERSION,
              model: CAPABLE_MODEL,
            },
          );
        }
        case "ideas":
          return ideasAreCurrent(revision, blocks, citedFingerprint);
        /* The same shape as `ideas`, over one more value: the publication date.
           Without an arm here the step falls to `default: true` and every
           completed run reports itself current on the one page whose job is to
           say otherwise — which is what happened to `ideas` and then to
           `sketch`. tests/store-revision-columns.test.ts now holds every stamped
           step to having an arm. */
        case "timeline": {
          const timeline = revision.timeline as Timeline | null;
          if (!timeline || !tree || blocks.length === 0) return false;
          return sameStamp(
            {
              inputHash: timeline.sourceHash,
              promptVersion: timeline.version,
              model: timeline.generator,
            },
            {
              inputHash: timelineFingerprint(blocks, tree, datedFingerprint),
              promptVersion: TIMELINE_PROMPT_VERSION,
              model: CAPABLE_MODEL,
            },
          );
        }
        /* The same shape as `ideas`, over the same three values and the same
           **cited** head, because this stage sends `articleWithIds` too.

           **Written out here rather than left to `default: true`**, which is
           the arm that has caught `ideas`, `sketch` and `timeline` in turn: a
           missing case makes the one page whose job is to say whether a stage
           is current answer "yes" about every completed run for ever, while
           `loadQuiz` a few hundred lines below correctly calls the same
           artefact stale. Two answers to one question, and the confident one
           wrong. tests/store-revision-columns.test.ts holds every stamped step
           to having an arm. */
        case "quiz": {
          const quiz = revision.quiz as Quiz | null;
          if (!quiz || !tree || blocks.length === 0) return false;
          return sameStamp(
            {
              inputHash: quiz.sourceHash,
              promptVersion: quiz.version,
              model: quiz.generator,
            },
            {
              inputHash: quizFingerprint(blocks, tree, citedFingerprint),
              promptVersion: QUIZ_PROMPT_VERSION,
              model: CAPABLE_MODEL,
            },
          );
        }
        /* The same shape as `ideas`, and absent until 2026-08-31 — see
           `sketchIsCurrent`. tests/store-revision-columns.test.ts now holds
           every stamped step to having an arm here, rather than naming the one
           that was missing. */
        /* The same shape as `quiz` above, over the same three values and the
           same **cited** head, because pass B sends `articleWithIds` too.
           Written out rather than left to `default: true`, which is the arm that
           has caught `ideas`, `sketch` and `timeline` in turn.

           **`modelFor("reception")`, not `CAPABLE_MODEL`** — the one arm here of
           which that is true. This step is on the chat wire, where
           `SPIDERYARN_RECEPTION_MODEL` can override the model, and comparing
           against the constant would report every run of an overridden model
           stale on this page while the step itself thought it was current.
           `STEPS.reception.stamp` (src/pipeline.ts) resolves it the same way; two
           spellings of one model is exactly the drift this switch exists to
           refuse. */
        case "reception": {
          const reception = revision.reception as Reception | null;
          if (!reception || !tree || blocks.length === 0) return false;
          return sameStamp(
            {
              inputHash: reception.sourceHash,
              promptVersion: reception.version,
              model: reception.generator,
            },
            {
              inputHash: receptionFingerprint(blocks, tree, citedFingerprint),
              promptVersion: RECEPTION_PROMPT_VERSION,
              /* `standard` whatever the article's power: `sameStamp` compares by
                 generation, so an Opus debate is current here too (plan 260930f). */
              model: modelFor("reception", "standard"),
            },
          );
        }
        /* The same shape as `quiz`, over the same cited head — written out
           rather than left to `default: true`, the arm that has caught
           `ideas`, `sketch` and `timeline` in turn. */
        case "bibliography": {
          const bibliography = revision.bibliography as Bibliography | null;
          if (!bibliography || !tree || blocks.length === 0) return false;
          return sameStamp(
            {
              inputHash: bibliography.sourceHash,
              promptVersion: bibliography.version,
              model: bibliography.generator,
            },
            {
              inputHash: bibliographyFingerprint(blocks, tree, citedFingerprint),
              promptVersion: BIBLIOGRAPHY_PROMPT_VERSION,
              /* What src/pipeline.ts's stamp expects: the pinned model, the same
                 at both powers (plan 261101c). */
              model: modelFor("bibliography", "standard"),
            },
          );
        }
        /* **Judged on the list it annotates, not the article** — the same
           expected hash `STEPS["citation-blurbs"].stamp` computes, over the
           `bibliography` column beside it and its own stored entries (a week-old
           registry "nothing" makes it not current, G9; so does one made
           before a key switched a source on, plan 261018o R3). A `:partial`
           run is not current either, which is the point of it (G2). */
        case "citation-blurbs": {
          const blurbs = revision.citationBlurbs as CitationBlurbs | null;
          const bibliography = revision.bibliography as Bibliography | null;
          if (!blurbs || !bibliography || !Array.isArray(bibliography.citations)) return false;
          return sameStamp(
            {
              inputHash: blurbs.sourceHash,
              promptVersion: blurbs.version,
              model: blurbs.generator,
            },
            {
              inputHash: citationBlurbsExpectedHash(
                bibliography.citations,
                blurbs,
                Date.now(),
                sourcePolicy(optionalSources()),
              ),
              promptVersion: CITATION_BLURBS_PROMPT_VERSION,
              model: CITATION_BLURBS_MODEL,
            },
          );
        }
        /* The same shape as `quiz`, over the same cited head. */
        case "faq": {
          const faq = revision.faq as Faq | null;
          if (!faq || !tree || blocks.length === 0) return false;
          return sameStamp(
            {
              inputHash: faq.sourceHash,
              promptVersion: faq.version,
              model: faq.generator,
            },
            {
              inputHash: faqFingerprint(blocks, tree, citedFingerprint),
              promptVersion: FAQ_PROMPT_VERSION,
              model: CAPABLE_MODEL,
            },
          );
        }
        /* `faq`'s stamp exactly: the same fingerprint over the same cited head. */
        case "relations": {
          const relations = revision.relations as Relations | null;
          if (!relations || !tree || blocks.length === 0) return false;
          return sameStamp(
            {
              inputHash: relations.sourceHash,
              promptVersion: relations.version,
              model: relations.generator,
            },
            {
              inputHash: relationsFingerprint(blocks, tree, citedFingerprint),
              promptVersion: RELATIONS_PROMPT_VERSION,
              model: CAPABLE_MODEL,
            },
          );
        }
        /* `faq`'s stamp, and the profile as `ideasAreCurrent` takes it: the
           artefact's own value on both sides, because this read cannot see the
           profile a job would stamp with today. A changed profile is reported
           by `GET /api/explanations/:slug`, and re-run by the step's stamp. */
        case "explanations": {
          const explanations = revision.explanations as Explanations | null;
          if (!explanations || !Array.isArray(explanations.explanations) || !tree || blocks.length === 0) {
            return false;
          }
          const profile =
            explanations.profileHash !== undefined ? { profileHash: explanations.profileHash } : {};
          return sameStamp(
            {
              inputHash: explanations.sourceHash,
              promptVersion: explanations.version,
              model: explanations.generator,
              ...profile,
            },
            {
              inputHash: explanationsFingerprint(blocks, tree, citedFingerprint),
              promptVersion: EXPLANATIONS_PROMPT_VERSION,
              model: CAPABLE_MODEL,
              ...profile,
            },
          );
        }
        /* Its exact rendered body and cited head, with the tree as title fallback. */
        case "sources-claims": {
          const list = revision.sourcesClaims as SourcesClaimList | null;
          if (!list || !tree || blocks.length === 0) return false;
          return sameStamp(
            {
              inputHash: list.sourceHash,
              promptVersion: list.version,
              model: list.generator,
            },
            {
              inputHash: sourcesClaimsFingerprint(blocks, tree, citedFingerprint),
              promptVersion: SOURCES_CLAIMS_PROMPT_VERSION,
              model: CAPABLE_MODEL,
            },
          );
        }
        /* The same stamp shape as `faq`, over its own exact request input. */
        /* Its exact rendered body and cited head, as `sources-claims`. The
           profile is the artefact's own on both sides, for `skim`'s reason:
           this read cannot see the profile a job would stamp with today, and
           `GET /api/situate/:slug` is where a changed profile is reported. */
        case "situate": {
          const situate = revision.situate as Situate | null;
          if (!situate || !Array.isArray(situate.findings) || !tree || blocks.length === 0) return false;
          /* Each call's model, the triage's among them, as the step's own
             `stamp` asks it first (src/pipeline.ts § `situateStep`). */
          if (situatePhasesOutdated(situate)) return false;
          if (situateCheckedYearMoved(situate, yearFingerprint)) return false;
          return sameStamp(
            {
              inputHash: situate.sourceHash,
              promptVersion: situate.version,
              model: situate.generator,
            },
            {
              inputHash: situateFingerprint(blocks, tree, citedFingerprint),
              promptVersion: SITUATE_PROMPT_VERSION,
              model: CAPABLE_MODEL,
            },
          );
        }
        /* Situate's arm, for the digest: its exact rendered body and cited
           head, each call's model first (plan 261030b). */
        case "sources-digest": {
          const digest = revision.sourcesDigest as SourcesDigest | null;
          if (!digest || !Array.isArray(digest.leads) || !tree || blocks.length === 0) return false;
          if (sourcesDigestPhasesOutdated(digest)) return false;
          return sameStamp(
            {
              inputHash: digest.sourceHash,
              promptVersion: digest.version,
              model: digest.generator,
            },
            {
              inputHash: sourcesDigestFingerprint(blocks, tree, yearFingerprint),
              promptVersion: SOURCES_DIGEST_PROMPT_VERSION,
              model: CAPABLE_MODEL,
            },
          );
        }
        case "crossrefs": {
          const crossrefs = revision.crossrefs as Crossrefs | null;
          if (!crossrefs || !tree || blocks.length === 0) return false;
          return sameStamp(
            {
              inputHash: crossrefs.sourceHash,
              promptVersion: crossrefs.version,
              model: crossrefs.generator,
            },
            {
              inputHash: crossrefsFingerprint(blocks, tree, citedFingerprint),
              promptVersion: CROSSREFS_PROMPT_VERSION,
              model: CAPABLE_MODEL,
            },
          );
        }
        /* `matterInputHash` of the blocks alone (plan 261018a, review F1) and
           the step's version, **and no model**: `generator` names the value's
           sources (`labels+<model>`, or `labels` after a failed call), and the
           model is folded into `MATTER_PROMPT_VERSION` (src/matter-current.ts).
           A labels-only or `unavailable` value on these blocks is current, as
           its run row says to the pipeline: a failed call is not retried by
           itself, and a re-run from this page is the way to ask again. */
        case "matter": {
          const matter = revision.matter;
          if (!isMatterDocument(matter) || blocks.length === 0) return false;
          return sameStamp(
            { inputHash: matter.sourceHash, promptVersion: matter.version },
            { inputHash: matterInputHash(blocks), promptVersion: MATTER_PROMPT_VERSION },
          );
        }
        /* The same stamp shape as `crossrefs`, over its own exact request. */
        case "simple": {
          const simple = revision.simpleSummary as SimpleSummary | null;
          /* The shape guard every other read uses, so Metadata cannot call
             done what the GET and the public page treat as absent (Sol's
             plan review of 261001b, P1-2). */
          if (!isUsableSimpleSummary(simple) || !tree || blocks.length === 0) return false;
          return sameStamp(
            {
              inputHash: simple.sourceHash,
              promptVersion: simplePromptVersion(simple),
              model: simple.generator,
            },
            {
              inputHash: simpleFingerprint(blocks, tree, citedFingerprint),
              promptVersion: SIMPLE_PROMPT_VERSION,
              model: CAPABLE_MODEL,
            },
          );
        }
        /* **Judged against what its prompt renders, not the article** — the
           route's `sourceHash` is `skimInputHash` over the `quotes` and
           `ideas` columns beside it and the tree, the same value
           `STEPS.skim.stamp` computes. The profile is the artefact's own
           on both sides, for the reason `ideasAreCurrent` gives: this read has
           no access to the profile a job would stamp with today, and
           `loadSkim` is where a changed profile is reported. */
        case "skim": {
          const skim = revision.skim as Skim | null;
          const quotes = revision.quotes as Quotes | null;
          if (!skim || !quotes || !Array.isArray(quotes.quotes) || !tree) return false;
          const ideas = revision.ideas as Ideas | null;
          return sameStamp(
            {
              inputHash: skim.sourceHash,
              promptVersion: skim.version,
              model: skim.generator,
            },
            {
              inputHash: skimInputHash(skimInput({ quotes, blocks, tree, ideas })),
              promptVersion: SKIM_PROMPT_VERSION,
              model: CAPABLE_MODEL,
            },
          );
        }
        case "sketch":
          return sketchIsCurrent(revision, blocks, citedFingerprint);
        /* **The only arm here that does not look at the article**, and the
           comment is the point: what this stage was painted from is the
           `sketch` column beside it. See `illustratedIsCurrent`. */
        case "illustrated":
          return illustratedIsCurrent(revision);
        /* **Added 2026-08-29, the day `arc.json` started recording what it was
           made from.** Before that this step genuinely had nothing to compare and
           sat in the `default` arm below with `fetch`, `extract` and `blocks`.

           It has to move out of that arm the moment the artefact gains a stamp,
           for the reason `assets` is not in it either: the pipeline
           answers this question from `STEPS.arc.stamp`, and a `default: true`
           here would have the metadata page call an arc current while the same
           article's ingest re-runs it. (When this was written the filesystem
           store answered from the stamp too, and two stores disagreeing about
           one article was the failure this switch existed to prevent.)

           **Blocks, tree AND the three metadata fields**, because that is what
           `inputFingerprint` covers — the arc's prompt carries `TITLE:`, `BY:`
           and `PUBLISHED IN:` at its head (src/article-prompt.ts). The revision
           row stores those three as columns, so the meta is rebuilt from them by
           `metaFingerprintOf` rather than read again. Five of its neighbours
           above now do the same; this was the first. */
        case "arc": {
          const arc = revision.arc as Arc | null;
          if (!arc || !tree || blocks.length === 0) return false;
          return !arcIsStale(arc, blocks, tree, metaFingerprint);
        }
        default:
          // fetch, metadata, extract — nothing to compare, on either side.
          // `blocks`, `assets` and `arc` are NOT here; each has its own case above.
          return true;
      }
    };

    const stages: StageState[] = STEP_ORDER.map((step) => {
      const run = byStep.get(step);
      return {
        step,
        label: STEPS[step].label,
        outputs: STEP_STORAGE[step],
        done: run?.status === "done" && isCurrent(step),
        /* `finished_at` ONLY, and never `started_at`.

           The first version fell back to `started_at` for a run that is going
           or died mid-way, which is what that column is for elsewhere
           (src/db/schema.ts). A cross-model review took it apart: `ranAt` has
           to mean the same thing in both stores or the one sentence the UI
           writes about it is false in one of them, and the filesystem's answer
           is an mtime — *when this stage last wrote something*. A run that
           started and died wrote nothing anybody should believe, and it is not
           `done` here either, so a timestamp against it would be the store
           answering a question the reader did not ask with the one they did.

           No `bytes`: there are no files here, and a row count or a jsonb
           length would be a different measurement wearing the same label. */
        ranAt: run?.finishedAt?.toISOString() ?? null,
        /* **The start of the same run, and it is not the fallback above.** The
           refusal is about `ranAt`; this is its own field, sent so the page can
           subtract, and it is `null` on its own rather than standing in for a
           missing finish. `beginStepRun` writes the two together and
           `finishStepRun` only closes a row it holds, so they cannot come from
           two different runs — src/types.ts § `StageState.startedAt`. */
        startedAt: run?.startedAt?.toISOString() ?? null,
        bytes: null,
      };
    });

    const commentRows = await db
      .select({ id: commentsTable.id })
      .from(commentsTable)
      .where(eq(commentsTable.articleId, found.article.id));

    /* `profile` and `purpose` for the same reason `comments` above is read
       here rather than from a second endpoint. `profile` is global
       (`reader_profiles`) and `purpose` is this article's own (`articles.
       purpose`, via `shelfFrom`) — docs/plans/260826t-reader-profile.md. */
    const profile = await pgReaderStore.readProfile();

    return {
      slug,
      // The filesystem reports a repo-relative directory; there isn't one.
      dir: `spideryarn.article_revisions/${found.revision.id}`,
      stages,
      comments: commentRows.length,
      profile,
      purpose: shelfFrom(found.article).purpose ?? null,
      /* Off the same `shelfFrom` as `purpose`, so the two stores answer this
         from the same derivation rather than from two readings of one column. */
      archivedAt: shelfFrom(found.article).archivedAt ?? null,
      /* The reader's own tags, for the editor near the top — plan 261003d. */
      tags: (await tagsForArticles(db, [found.article.id])).get(found.article.id) ?? [],
      /* Off the same `articles` row — plan 260930f. */
      highPowerSince: found.article.highPowerSince?.toISOString() ?? null,
      /* **The run's own verdict, from the run's own inputs** — plan 261001i § 3.
         `articleHash` is the `articleFingerprint` the glossary stamps (its
         `isCurrent` arm above reads the same), and the profile is
         `renderProfile` over the same two boxes `resolveProfile` joins for
         Metadata's press in src/routes.ts. No query: all three are in hand. */
      glossaryRun: glossaryRunKind(
        revision.glossary as Glossary | null,
        articleHash,
        renderProfile({ profile, purpose: shelfFrom(found.article).purpose ?? null }),
      ),

      /* **Free, and that is why all three are here rather than behind a second
         endpoint.** `currentRevisionQuery` selects `articles` whole — the row
         `shelfFrom` above is reading — and `REVISION_PROJECTIONS.metadata`
         already carries every artefact that can hold a `profileHash`, so
         this costs no query, no projection change, and no widening of
         `REVISION_READ_POLICY`.

         **Always present here.** The block is optional in the type because
         the filesystem store, which went on 2026-09-05, could not answer.

         See ArticleMetadata in src/types.ts for why the owner needs it at all —
         the card was asking the *public* endpoint about its own document, which
         cannot tell private from absent — and for why it is one block rather
         than three fields. */
      sharing: {
        /* The cast is the boundary between a `text` column with a CHECK on it
           and a two-member union: Postgres guarantees the value
           (`articles_visibility`, drizzle/0024) and TypeScript cannot see the
           guarantee. Same shape as `kind` in the block reads. */
        visibility: found.article.visibility as Visibility,
        publicAt: found.article.publicAt?.toISOString() ?? null,
        personalised: personalisedSteps(revision),
        /* Presence, from the revision row already in hand — see
           `shareableArtefacts` for why this is not read off `stages` below. */
        available: shareableArtefacts({
          arc: revision.arc as Arc | null,
          tweets: revision.tweets as TweetThread | null,
          glossary: revision.glossary as Glossary | null,
          ideas: revision.ideas as Ideas | null,
          quotes: revision.quotes as Quotes | null,
          timeline: revision.timeline as Timeline | null,
          sketch: revision.sketch as Sketch | null,
          skim: revision.skim as Skim | null,
          faq: revision.faq as Faq | null,
          simpleSummary: revision.simpleSummary as SimpleSummary | null,
          bibliography: revision.bibliography as Bibliography | null,
          reception: revision.reception as Reception | null,
          sourcesClaims: revision.sourcesClaims as SourcesClaimList | null,
        }),
      },
    };
  },

  async loadTweets(slug: string): Promise<ThreadFound> {
    requireSlug(slug);
    const found = await currentRevision(slug, "tweets");
    if (!found) throw notFound(slug);

    const thread = found.revision.tweets as TweetThread | null;
    if (!thread) {
      throw new ArtefactNotMadeYet(
        `No thread for "${slug}" yet. Write one with ` +
          `POST /api/jobs { "slug": "${slug}", "steps": ["tweets"] }.`,
      );
    }
    const blocks = await blockHashInputs(found.revision.id);
    /* The tree and the metadata head as well as the blocks — the three inputs
       the thread's prompt reads (src/source-hash.ts § `articleFingerprint`). A
       tree we cannot read is "we cannot tell", which counts as stale here for
       the reason the filesystem half gives: the cost is a banner offering a
       regeneration nobody needed. */
    const tree = found.revision.tree as Tree | null;
    return {
      thread,
      stale: !tree || tweetsStale(thread, blocks, tree, citedMetaFingerprintOf(found.revision)),
    };
  },

  async loadGlossary(slug: string): Promise<GlossaryFound> {
    requireSlug(slug);
    const found = await currentRevision(slug, "glossary");
    if (!found) throw notFound(slug);

    const glossary = found.revision.glossary as Glossary | null;
    if (!glossary) {
      throw new ArtefactNotMadeYet(
        `No glossary for "${slug}" yet. Find one with ` +
          `POST /api/jobs { "slug": "${slug}", "steps": ["glossary"] }.`,
      );
    }
    const glossaryTree = found.revision.tree as Tree | null;
    const glossaryMeta = metaFingerprintOf(found.revision);
    /* Lookups are attached HERE, at the read seam, exactly as src/api.ts did
       it — not stored on the entry. Forgetting this would not fail; it would
       quietly drop every "checked on the web" answer from the panel while the
       glossary itself looked perfectly correct.

       **Together with the block read, not after it.** Both need only the ids
       already in hand, so the second was waiting on the first for nothing — one
       round trip to Supabase, on the request a reader is watching a spinner
       for. The driver is `pg`'s `Pool`, default `max: 5` (src/db/client.ts §
       poolMax), so the two queries usually take two connections and genuinely
       overlap — *usually*, because `DATABASE_POOL_MAX=1` or a saturated pool
       serialises them again, in which case this costs nothing and buys nothing.
       GPT Sol was right that the first version of this comment claimed more
       than it can. docs/plans/260827am-glossary-read-latency.md. */
    const db = getDb();
    /* And the entries the owner hid, in the same round trip, for the same
       reason: attached as `hidden: true` below, at this seam and only this one
       — the public read never calls `loadGlossary`. Plan 261002c § 2. */
    const [blocks, stored, hidden] = await Promise.all([
      blockHashInputs(found.revision.id),
      db.select().from(glossaryLookups).where(eq(glossaryLookups.articleId, found.article.id)),
      db
        .select({ entryId: glossaryHiddenEntries.entryId })
        .from(glossaryHiddenEntries)
        .where(eq(glossaryHiddenEntries.articleId, found.article.id))
        .then((rows) => new Set(rows.map((row) => row.entryId))),
    ]);
    const byEntry = new Map(
      stored.map((row) => [
        row.entryId,
        {
          answer: row.answer,
          citations: row.citations,
          searches: row.searches,
          model: row.model,
          at: row.at.toISOString(),
        },
      ]),
    );
    /* **Where each term is used, worked out again against the blocks in
       hand** rather than read off the stored list, which describes whichever
       matcher wrote it. Always, stale or not: on a stale list an empty
       `blocks` already says nothing (`occurrencesFitTheArticle`), and a
       current one is what the underlines need. src/glossary-occurrences.ts,
       plan 261002c. */
    /* **And the terms the reader added**, which are lookup rows with a name
       rather than entries in the document — src/glossary-added.ts, plan
       261002f. Added here, before the relocate, so they get their blocks and
       their place in document order by the same rule as the rest. One a later
       *Find more* now names is not drawn; if the model's entry has no
       explanation of its own, the reader's follows it there (`absorbed`).
       **A hide does not follow**: the model's entry is a new entry, and
       carrying a hide across would leave *Unhide* on it clearing the wrong
       row. docs/project/glossary.md § A finished answer adds the term. */
    const { entries: owners, absorbed } = withAddedEntries(glossary.entries, stored);
    const entries = relocateEntries(owners, blocks).map((entry) => {
      const lookup =
        byEntry.get(entry.id) ??
        (absorbed.get(entry.id) ?? []).map((id) => byEntry.get(id)).find((l) => l !== undefined);
      const withLookup = lookup ? { ...entry, lookup } : entry;
      return hidden.has(entry.id) ? { ...withLookup, hidden: true as const } : withLookup;
    });

    return {
      glossary: { ...glossary, entries },
      /* Blocks, tree and metadata head — the glossary's prompt reads all
         three, so the fingerprint covers all three. */
      stale: !glossaryTree || glossaryIsStale(glossary, blocks, glossaryTree, glossaryMeta),
      /* A different fact from `stale`, and it needs its own field because it
         needs its own sentence: `stale` means the article moved underneath
         these terms; this means the article is the same and we would write them
         differently now. */
      outdated: glossary.version !== PROMPT_VERSION,
    };
  },

  async loadQuotes(slug: string): Promise<QuotesFound> {
    requireSlug(slug);
    const found = await currentRevision(slug, "quotes");
    if (!found) throw notFound(slug);

    const quotes = found.revision.quotes as Quotes | null;
    if (!quotes) {
      throw new ArtefactNotMadeYet(
        `No quotes for "${slug}" yet. Choose them with ` +
          `POST /api/jobs { "slug": "${slug}", "steps": ["quotes"] }.`,
      );
    }
    const quotesTree = found.revision.tree as Tree | null;
    const quotesMeta = metaFingerprintOf(found.revision);
    const blocks = await blockHashInputs(found.revision.id);

    return {
      quotes,
      /* Blocks, tree and metadata head — the prompt reads all three, so the
         fingerprint covers all three. It matters more here than for its
         neighbours: a stale quote list holds block ids that may no longer
         exist, so pressing a row could jump nowhere, and the words themselves
         may no longer be in the piece. */
      stale: !quotesTree || quotesAreStale(quotes, blocks, quotesTree, quotesMeta),
      /* A different fact from `stale`, needing its own sentence: `stale` means
         the article moved underneath these quotes; this means the article is
         the same and we would choose differently now. The one predicate the
         stage's `existingFor` also asks, so the banner's *Choose them again*
         and the rewrite it starts cannot disagree (260924d). */
      outdated: quotesAreOutdated(quotes),
    };
  },

  async loadIdeas(slug: string): Promise<IdeasFound> {
    requireSlug(slug);
    const found = await currentRevision(slug, "ideas");
    if (!found) throw notFound(slug);

    const ideas = found.revision.ideas as Ideas | null;
    if (!ideas) {
      throw new ArtefactNotMadeYet(
        `No ideas for "${slug}" yet. Find them with ` +
          `POST /api/jobs { "slug": "${slug}", "steps": ["ideas"] }.`,
      );
    }
    const blocks = await blockHashInputs(found.revision.id);
    /* **The tree as well as the blocks**, which is what makes this one line
       longer than its three neighbours. `ideas` is written from the skeleton as
       much as from the paragraphs (src/ideas.ts § `inputFingerprint`), so a
       re-sectioned article is a different question even when every block is
       byte-identical — and a blocks-only comparison here would report it
       current while the filesystem store reported it stale. Two stores
       disagreeing about staleness is precisely what the parity tests exist to
       catch, and precisely the kind of thing that looks fine until it doesn't. */
    const tree = found.revision.tree as Tree | null;
    return {
      ideas,
      stale: !tree || ideasAreStale(ideas, blocks, tree, citedMetaFingerprintOf(found.revision)),
      outdated: ideas.version !== IDEAS_PROMPT_VERSION,
    };
  },

  /**
   * The timeline on its own — the Postgres half of `loadTimeline`.
   *
   * **Four inputs, where `loadIdeas` above needs three**, and the fourth is the
   * publication date. `datedArticleFingerprint` covers it because it is the
   * frame every year-less date in the artefact was read against, so a
   * comparison without it would call a re-dated article's timeline current
   * while the filesystem store called it stale.
   *
   * **An empty `events` list is NOT a 404**, unlike the sketch's empty scene
   * list below. Most articles have no chronology, so a timeline with nothing in
   * it is the expected answer for them and the panel has a sentence for it —
   * `SHAPE.timeline` in src/store/artifacts.ts makes the same call and says why.
   * A 404 here would send the reader to a POST that pays for the same empty
   * answer again on every open.
   */
  async loadTimeline(slug: string): Promise<TimelineFound> {
    requireSlug(slug);
    const found = await currentRevision(slug, "timeline");
    if (!found) throw notFound(slug);

    const timeline = found.revision.timeline as Timeline | null;
    if (!timeline) {
      throw new ArtefactNotMadeYet(
        `No timeline for "${slug}" yet. Build one with ` +
          `POST /api/jobs { "slug": "${slug}", "steps": ["timeline"] }.`,
      );
    }
    const blocks = await blockHashInputs(found.revision.id);
    const tree = found.revision.tree as Tree | null;
    return {
      timeline,
      stale:
        !tree ||
        timelineIsStale(timeline, blocks, tree, datedMetaFingerprintOf(found.revision)),
      outdated: timeline.version !== TIMELINE_PROMPT_VERSION,
    };
  },

  /**
   * The quiz on its own — the Postgres half of `loadQuiz`.
   *
   * Three inputs like `loadIdeas` above and the same **cited** head, because
   * this stage sends `articleWithIds`: the fingerprint covers the tree and the
   * metadata as well as the blocks, so comparing only the blocks here would
   * call a re-sectioned or renamed article's questions current while the
   * filesystem store called them stale.
   *
   * **A 404 is the ordinary case**, like the sketch below and unlike the
   * timeline above: `quiz` is off `DEFAULT_INGEST_STEPS`, so most articles have
   * never had questions written, and the panel's job on a 404 is to offer the
   * button rather than to report a failure. An artefact with an EMPTY
   * `questions` list cannot exist — `buildQuiz` throws rather than write one
   * (`SHAPE.quiz`, src/store/artifacts.ts) — so there is no third state here.
   */
  async loadQuiz(slug: string): Promise<QuizFound> {
    requireSlug(slug);
    const found = await currentRevision(slug, "quiz");
    if (!found) throw notFound(slug);

    const quiz = found.revision.quiz as Quiz | null;
    if (!quiz) {
      throw new ArtefactNotMadeYet(
        `No quiz for "${slug}" yet. Build one with ` +
          `POST /api/jobs { "slug": "${slug}", "steps": ["quiz"] }.`,
      );
    }
    const blocks = await blockHashInputs(found.revision.id);
    const tree = found.revision.tree as Tree | null;
    return {
      quiz,
      // Unknown counts as stale, the same way round as its neighbours.
      stale: !tree || quizIsStale(quiz, blocks, tree, citedMetaFingerprintOf(found.revision)),
      outdated: quiz.version !== QUIZ_PROMPT_VERSION,
    };
  },

  /**
   * The FAQ on its own — the Postgres half of `loadFaq`.
   *
   * The cited head and the tree, like `loadQuiz`, because this stage sends
   * `articleWithIds` and the skeleton. **A 404 is the ordinary case** (the step
   * is off `DEFAULT_INGEST_STEPS`); an EMPTY list is a 200 — the model found no
   * question worth asking — as `SHAPE.faq` decides at the store boundary.
   */
  async loadFaq(slug: string): Promise<FaqFound> {
    requireSlug(slug);
    const found = await currentRevision(slug, "faq");
    if (!found) throw notFound(slug);
    const faq = found.revision.faq as Faq | null;
    if (!faq || !Array.isArray(faq.questions)) {
      throw new ArtefactNotMadeYet(
        `No FAQ for "${slug}" yet. Build it with ` +
          `POST /api/jobs { "slug": "${slug}", "steps": ["faq"] }.`,
      );
    }
    const blocks = await blockHashInputs(found.revision.id);
    const tree = found.revision.tree as Tree | null;
    return {
      faq,
      // Unknown counts as stale, the same way round as its neighbours.
      stale: !tree || faqIsStale(faq, blocks, tree, citedMetaFingerprintOf(found.revision)),
      outdated: faq.version !== FAQ_PROMPT_VERSION,
    };
  },

  /**
   * Claims' list on its own — the Postgres half of `loadSourcesClaims`.
   *
   * `loadFaq`'s shape: the cited head and the tree, because the fingerprint is
   * FAQ's. **A 404 is the ordinary case** (the step runs only on a press on
   * Claims); an EMPTY list is a 200 — a piece with no claim an outsider could
   * argue with — as `SHAPE["debate-claims"]` decides at the store boundary.
   * docs/plans/261008i-debate-claims-picked-by-the-reader.md § 2.
   */
  async loadSourcesClaims(slug: string): Promise<SourcesClaimListFound> {
    requireSlug(slug);
    const found = await currentRevision(slug, "sourcesClaims");
    if (!found) throw notFound(slug);
    const claimList = found.revision.sourcesClaims as SourcesClaimList | null;
    if (!claimList || !Array.isArray(claimList.claims)) {
      throw new ArtefactNotMadeYet(
        `No claims list for "${slug}" yet. Make one with ` +
          `POST /api/jobs { "slug": "${slug}", "steps": ["sources-claims"] }.`,
      );
    }
    const blocks = await blockHashInputs(found.revision.id);
    const tree = found.revision.tree as Tree | null;
    return {
      claimList,
      // Unknown counts as stale, the same way round as its neighbours.
      stale:
        !tree ||
        sourcesClaimsIsStale(claimList, blocks, tree, citedMetaFingerprintOf(found.revision)),
      outdated: sourcesClaimsAreOutdated(claimList),
    };
  },

  /**
   * Where the piece sits in the literature — the Postgres half of
   * `loadSituate`. **Owner only**: there is no public twin, and
   * src/store/public-reader.ts never selects the column (plan 261024o, S9).
   *
   * `loadSourcesClaims`'s shape: the cited head and the tree, because the
   * fingerprint is the article the read was sent. **A 404 is the ordinary
   * case** (it runs only on the owner's press); a run that found nothing, or
   * kept no finding, is a 200 with an empty list. The profile half is the
   * route's, because a store adapter does not read the profile.
   */
  async loadSituate(slug: string): Promise<SituateFound> {
    requireSlug(slug);
    const found = await currentRevision(slug, "situate");
    if (!found) throw notFound(slug);
    const situate = found.revision.situate as Situate | null;
    if (!situate || !Array.isArray(situate.findings)) {
      throw new ArtefactNotMadeYet(
        `No search of the literature for "${slug}" yet. Run one with ` +
          `POST /api/jobs { "slug": "${slug}", "steps": ["situate"] }.`,
      );
    }
    const blocks = await blockHashInputs(found.revision.id);
    const tree = found.revision.tree as Tree | null;
    return {
      situate,
      // Unknown counts as stale, the same way round as its neighbours.
      stale: !tree || situateIsStale(situate, blocks, tree, yearMetaFingerprintOf(found.revision)),
      outdated: situateIsOutdated(situate),
    };
  },

  /**
   * The sources digest — the Postgres half of `loadSourcesDigest`. **Owner
   * only**, as `loadSituate`: no public twin, and src/store/public-reader.ts
   * never selects the column (plan 261030b). A 404 is the ordinary case; a run
   * that found nothing is a 200 with `outcome: "nothing-found"`. The profile
   * half is the route's.
   */
  async loadSourcesDigest(slug: string): Promise<SourcesDigestFound> {
    requireSlug(slug);
    const found = await currentRevision(slug, "sourcesDigest");
    if (!found) throw notFound(slug);
    const sourcesDigest = found.revision.sourcesDigest as SourcesDigest | null;
    if (!sourcesDigest || !Array.isArray(sourcesDigest.leads)) {
      throw new ArtefactNotMadeYet(
        `No sources digest for "${slug}" yet. Write one with ` +
          `POST /api/jobs { "slug": "${slug}", "steps": ["sources-digest"] }.`,
      );
    }
    const blocks = await blockHashInputs(found.revision.id);
    const tree = found.revision.tree as Tree | null;
    return {
      sourcesDigest,
      // Unknown counts as stale, the same way round as its neighbours.
      stale:
        !tree ||
        sourcesDigestIsStale(sourcesDigest, blocks, tree, yearMetaFingerprintOf(found.revision)),
      outdated: sourcesDigestIsOutdated(sourcesDigest),
    };
  },

  /**
   * The relation words on their own — the Postgres half of `loadRelations`.
   *
   * The cited head supplies the rendered prompt head; the tree supplies its
   * fallback title. **A 404 is the ordinary case** (the step is off
   * `DEFAULT_INGEST_STEPS`); an EMPTY object is a 200 — an article with fewer
   * than two paragraphs — as `SHAPE.relations` decides at the store boundary.
   * **Owner only**: there is no public twin of this read.
   * docs/plans/261003f-marginalia-relation-words-and-timeline-events.md.
   */
  async loadRelations(slug: string): Promise<RelationsResponse> {
    requireSlug(slug);
    const found = await currentRevision(slug, "relations");
    if (!found) throw notFound(slug);
    const relations = found.revision.relations as Relations | null;
    if (
      !relations ||
      typeof relations.relations !== "object" ||
      relations.relations === null ||
      Array.isArray(relations.relations)
    ) {
      throw new ArtefactNotMadeYet(
        `No relations for "${slug}" yet. Build them with ` +
          `POST /api/jobs { "slug": "${slug}", "steps": ["relations"] }.`,
      );
    }
    const blocks = await relationsFingerprintInputs(found.revision.id);
    const tree = found.revision.tree as Tree | null;
    return {
      relations,
      // Unknown counts as stale, the same way round as its neighbours.
      stale:
        !tree ||
        relationsIsStale(relations, blocks, tree, citedMetaFingerprintOf(found.revision)),
      outdated: relationsAreOutdated(relations),
    };
  },

  /**
   * The Explanations on their own — the Postgres half of `loadExplanations`.
   *
   * The cited head and body make the exact rendered request; the tree is read
   * only for the absent-metadata title fallback. **A 404 is the ordinary case**
   * (the step runs only on the owner's press); an EMPTY list is a 200 — nothing
   * worth explaining — as
   * `SHAPE.explanations` decides at the store boundary. The profile half is the
   * route's (`withProfileChanged`), because a store adapter does not read the
   * profile. **Owner only**: there is no public twin of this read.
   * docs/plans/261028c-explanations-of-confusing-passages-and-sources-feeding-the-margin.md.
   */
  async loadExplanations(slug: string): Promise<ExplanationsFound> {
    requireSlug(slug);
    const found = await currentRevision(slug, "explanations");
    if (!found) throw notFound(slug);
    const explanations = found.revision.explanations as Explanations | null;
    if (!explanations || !Array.isArray(explanations.explanations)) {
      throw new ArtefactNotMadeYet(
        `No explanations for "${slug}" yet. Write them with ` +
          `POST /api/jobs { "slug": "${slug}", "steps": ["explanations"] }.`,
      );
    }
    const blocks = await explanationsFingerprintInputs(found.revision.id);
    const tree = found.revision.tree as Tree | null;
    return {
      explanations,
      // Unknown counts as stale, the same way round as its neighbours.
      stale:
        !tree ||
        explanationsIsStale(explanations, blocks, tree, citedMetaFingerprintOf(found.revision)),
      outdated: explanationsAreOutdated(explanations),
    };
  },

  /**
   * The cross-references on their own — the Postgres half of `loadCrossrefs`.
   *
   * The cited head and the tree used by its exact-request fingerprint.
   * **A 404 is the ordinary case** (the step is off `DEFAULT_INGEST_STEPS`); an
   * EMPTY list is a 200. The owner's read: a visitor's links come inside the
   * public article payload, judged stale by the same `isStale` over the same
   * inputs (src/store/public-reader.ts, plan 261001b). The prose draws nothing
   * when `stale` (Sol F8).
   */
  async loadCrossrefs(slug: string): Promise<CrossrefsFound> {
    requireSlug(slug);
    const found = await currentRevision(slug, "crossrefs");
    if (!found) throw notFound(slug);
    const crossrefs = found.revision.crossrefs as Crossrefs | null;
    if (!crossrefs || !Array.isArray(crossrefs.links)) {
      throw new ArtefactNotMadeYet(
        `No cross-references for "${slug}" yet. Build them with ` +
          `POST /api/jobs { "slug": "${slug}", "steps": ["crossrefs"] }.`,
      );
    }
    const blocks = await blockHashInputs(found.revision.id);
    const tree = found.revision.tree as Tree | null;
    return {
      crossrefs,
      // Unknown counts as stale, the same way round as its neighbours.
      stale:
        !tree ||
        crossrefsIsStale(crossrefs, blocks, tree, citedMetaFingerprintOf(found.revision)),
      outdated: crossrefs.version !== CROSSREFS_PROMPT_VERSION,
    };
  },

  /**
   * Simple on its own — the Postgres half of `loadSimpleSummary`.
   *
   * The cited head and the tree (for the fallback title) its exact-request
   * fingerprint needs. **A 404 is the ordinary case**: the step is off
   * `DEFAULT_INGEST_STEPS` and runs on a press. `stale` (the article moved) is
   * shown; `outdated` (an older prompt) is not announced — mode.md.
   * docs/plans/260930i-simple-summaries-eli15-sub-mode.md.
   */
  async loadSimpleSummary(slug: string): Promise<SimpleSummaryFound> {
    requireSlug(slug);
    const found = await currentRevision(slug, "simpleSummary");
    if (!found) throw notFound(slug);
    const simpleSummary = found.revision.simpleSummary as SimpleSummary | null;
    /* The whole-artefact guard turns every `simple/1` row into this 404, even
       if an imported row happens to carry a valid-looking `levels` field. */
    if (!isUsableSimpleSummary(simpleSummary)) {
      throw new ArtefactNotMadeYet(
        `No plain-words summary for "${slug}" yet. Write one with ` +
          `POST /api/jobs { "slug": "${slug}", "steps": ["simple"] }.`,
      );
    }
    const blocks = await blockHashInputs(found.revision.id);
    const tree = found.revision.tree as Tree | null;
    return {
      simpleSummary,
      // Unknown counts as stale, the same way round as its neighbours.
      stale:
        !tree ||
        simpleIsStale(simpleSummary, blocks, tree, citedMetaFingerprintOf(found.revision)),
      outdated: simplePromptVersion(simpleSummary) !== SIMPLE_PROMPT_VERSION,
    };
  },

  /**
   * The route through the Quotes — the Postgres half of `loadSkim`.
   *
   * **Judged against its own input, not the prose around a quote**: `stale` when
   * `skimInputHash` has moved (*Find more* added quotes, they were chosen
   * again, the Ideas were regenerated or arrived, the outline changed) or there
   * are no quotes at all; `notOnRoute` counts the current quotes the route does
   * not stop at, other than the abstract's, which were never offered. It is a coverage fact, not evidence of which input changed.
   * The profile half is the route's (`withSkimProfile`
   * in src/routes.ts), because a store adapter does not read the profile.
   *
   * **A 404 is the ordinary case** — the step is off `DEFAULT_INGEST_STEPS`.
   */
  async loadSkim(slug: string): Promise<SkimFound> {
    requireSlug(slug);
    const found = await currentRevision(slug, "skim");
    if (!found) throw notFound(slug);
    const skim = found.revision.skim as Skim | null;
    if (!skim || !Array.isArray(skim.stops)) {
      throw new ArtefactNotMadeYet(
        `No Skim route for "${slug}" yet. Build it with ` +
          `POST /api/jobs { "slug": "${slug}", "steps": ["quotes", "ideas", "skim"] }.`,
      );
    }
    return {
      skim,
      ...(await skimFreshnessOf(found.revision, skim)),
      profileNoticeDismissedFor: found.article.skimProfileNoticeDismissedFor,
    };
  },

  /**
   * The Reception artefact on its own — the Postgres half of `loadReception`.
   *
   * Three inputs like `loadQuiz` above and the same **cited** head, because
   * pass B sends `articleWithIds`: the fingerprint covers the tree and the
   * metadata as well as the blocks, so comparing only the blocks here would
   * call a re-sectioned or re-addressed article's debate current while the
   * filesystem store called it stale.
   *
   * **A 404 is the ordinary case**, like the quiz above: `debate` is off
   * `DEFAULT_INGEST_STEPS`, so most articles have never had one.
   *
   * **But two EMPTY groups are a 200**, unlike the sketch's empty scene list
   * below and like the timeline's empty event list: most pieces have no critical
   * reception at all, so an artefact that honestly says so is the commonest
   * correct answer and the panel has a sentence for it. A 404 here would send
   * the reader to a POST that pays up to $0.27 for the same answer on every
   * open. `SHAPE.reception` (src/store/artifacts.ts) makes the same call.
   */
  /**
   * The Postgres half of `loadArticleIdentity`: the `article` read's own
   * columns, with `titleFor` deliberately not applied (the contract says why).
   * The heading query runs only for a revision with no stored title.
   */
  async loadArticleIdentity(
    slug: string,
  ): Promise<Pick<Meta, "title" | "byline" | "authors" | "doi" | "url" | "publishedAt" | "publishedYear" | "filename">> {
    requireSlug(slug);
    const found = await currentRevision(slug, "article");
    if (!found) throw notFound(slug);
    const { revision } = found;
    const title = revision.title ?? (await firstHeadingTitle(revision.id)) ?? slug;
    const authors = decodeAuthors(revision.authors);
    return {
      title,
      ...(revision.byline === null ? {} : { byline: revision.byline }),
      ...(authors ? { authors } : {}),
      ...(revision.doi === null ? {} : { doi: revision.doi }),
      /* Cited by's fallback for an arXiv paper imported with no DOI (src/citation-index.ts § citersIdOf). */
      ...(revision.finalUrl === null ? {} : { url: revision.finalUrl }),
      /* Cited by's title search, which takes one agreeing author only with the
         year (src/citation-index.ts § titleMatchOf, plan 261011q). Straight
         through, as `metaFrom` passes them. */
      ...(revision.publishedAt === null ? {} : { publishedAt: revision.publishedAt }),
      ...(revision.publishedYear === null ? {} : { publishedYear: revision.publishedYear }),
      /* An upload's title is never sent to OpenAlex's full-text search
         (src/citation-fulltext.ts § fulltextQuestionOf, plan 261026f). */
      ...(revision.rawFilename === null ? {} : { filename: revision.rawFilename }),
    };
  },

  async loadReception(slug: string): Promise<ReceptionFound> {
    requireSlug(slug);
    const found = await currentRevision(slug, "reception");
    if (!found) throw notFound(slug);

    const reception = found.revision.reception as Reception | null;
    /* **The shape as well as the presence** — `isReceptionDocument`, the same
       question `SHAPE.reception` and `readReception` ask (Sol's F29). This served any
       non-null JSONB unchecked until 2026-09-05, so a half-written document
       reached the panel here and was refused on the filesystem. */
    if (!reception || !isReceptionDocument(reception)) {
      throw new ArtefactNotMadeYet(
        `No Reception search for "${slug}" yet. Build one with ` +
          `POST /api/jobs { "slug": "${slug}", "steps": ["reception"] }.`,
      );
    }
    const blocks = await blockHashInputs(found.revision.id);
    const tree = found.revision.tree as Tree | null;
    return {
      reception,
      // Unknown counts as stale, the same way round as its neighbours.
      stale: !tree || receptionIsStale(reception, blocks, tree, citedMetaFingerprintOf(found.revision)),
      outdated: reception.version !== RECEPTION_PROMPT_VERSION,
    };
  },

  /**
   * The Bibliography on its own — the Postgres half of `loadBibliography`.
   *
   * The cited head and the tree, like `loadIdeas`, because this stage sends
   * `articleWithIds`. **A 404 is the ordinary case** (the step is off
   * `DEFAULT_INGEST_STEPS`); an EMPTY list is a 200 — an article that cites
   * nothing — as `SHAPE.bibliography` decides at the store boundary.
   */
  async loadBibliography(slug: string): Promise<BibliographyFound> {
    requireSlug(slug);
    const found = await currentRevision(slug, "bibliography");
    if (!found) throw notFound(slug);
    const bibliography = found.revision.bibliography as Bibliography | null;
    if (!bibliography || !Array.isArray(bibliography.citations)) {
      throw new BibliographyListNotFound();
    }
    /* **Finds are attached HERE, at the read seam** — `loadGlossary`'s rule for
       its lookups, and for its reason: forgetting it would not fail, it would
       quietly drop every page *Find it* kept while the list looked correct.
       Together with the block read, since both need only ids already in hand.
       `attachFinds` upgrades only `search` rows: a link the article gave always
       wins over one we went looking for. docs/plans/260911g-citations-mode.md
       § Stage 3. */
    const [blocks, stored, investigated, webNoted] = await Promise.all([
      blockHashInputs(found.revision.id),
      getDb().select().from(citationFinds).where(eq(citationFinds.articleId, found.article.id)),
      getDb()
        .select()
        .from(citationInvestigations)
        .where(eq(citationInvestigations.articleId, found.article.id)),
      getDb().select().from(citationWebNotes).where(eq(citationWebNotes.articleId, found.article.id)),
    ]);
    const finds = new Map<string, CitationFind>(stored.map((row) => [row.entryId, findFromRow(row)]));
    /* **A lookup attaches only to the list it was made against** (plan
       260929g R-4): its fingerprint is recomputed here from the row as the
       artefact now has it and this revision's block texts — the same
       `lookupContext` the call built its prompt from. Before `attachFinds`, so
       the row it sees is the artefact's, not the upgraded one. */
    const text = new Map(blocks.map((b) => [b.id as string, b.text]));
    /* Standalone Find keeps its configured standard model, including an eval
       override. Dig deeper deliberately ignores that override and writes its
       lookup with `DIG_DEEPER_MODEL`, so accept both current policies here.
       In production Sonnet and Opus share a generation and these are the same
       hash; the second matters only while a Find-only override is active. */
    const standaloneFindModel = modelFor("citation-find", "standard");
    const withLookups = attachLookups(bibliography, finds, (work) => {
      const context = lookupContext(work, (id) => text.get(id));
      return [
        lookupContextHash(context, standaloneFindModel),
        lookupContextHash(context, DIG_DEEPER_MODEL),
      ];
    });
    const withFinds = attachFinds(withLookups, finds);
    /* **Dig deeper's answers, the same way and after `attachFinds`** — the
       row the call was made from is the upgraded one, so that is the row the
       fingerprint is recomputed over, with the reader's profile as it is now
       (the call's `resolveProfile`: the global box and this article's
       purpose). The profile is read only when there is something to attach.
       docs/plans/260930a-citations-investigate-one-work-on-demand.md § Staleness. */
    let withInvestigations = withFinds;
    if (investigated.length > 0) {
      const profile = renderProfile({
        profile: await pgReaderStore.readProfile(),
        purpose: shelfFrom(found.article).purpose ?? null,
      });
      /* Rebuild exactly the four head fields `loadArticle` handed the call.
         The h1 query runs only for the old/no-metadata case and only when an
         investigation exists to attach. A reader rename wins, as it does in
         `loadArticle`; omitting it here kept a profiled answer visible under a
         different TITLE than the model saw. */
      const headingTitle =
        found.revision.title === null && found.article.titleOverride === null
          ? await firstHeadingTitle(found.revision.id)
          : null;
      const promptMeta = titleFor(
        {
          slug,
          title: found.revision.title ?? headingTitle ?? slug,
          ...(found.revision.byline === null ? {} : { byline: found.revision.byline }),
          ...(found.revision.siteName === null ? {} : { siteName: found.revision.siteName }),
          ...(found.revision.finalUrl === null ? {} : { url: found.revision.finalUrl }),
        },
        shelfFrom(found.article),
      );
      const articleKey = investigateArticleKey(promptMeta, blocks);
      /* **Dig deeper's model, the very constant the press writes with** (plan
         261001p stage 2, Sol F2) — not `modelFor`, whose environment override
         would make this side hash another model and hide every kept answer. */
      const investigateModel = DIG_DEEPER_MODEL;
      withInvestigations = attachInvestigations(
        withFinds,
        new Map(investigated.map((row) => [row.entryId, investigationFromRow(row)])),
        (work) =>
          investigateContextHash(
            investigateContext(work, (id) => text.get(id)),
            articleKey,
            profile,
            matchedPageOf(work, finds.get(work.id) ?? null),
            investigateModel,
          ),
      );
    }
    /* **Each work's note, last** (plan 261017h stage 3c): its identity is
       recomputed from the row as the list stores it — the third argument —
       not from the find-upgraded one, because the step fingerprinted the
       stored row. Last, so nothing above hashes a row with a `blurb` on it. */
    const withBlurbs = attachBlurbs(withInvestigations, found.revision.citationBlurbs, bibliography.citations);
    /* **Each web note, after the abstract notes** (plan 261018o stage 2), so
       `attachWebNotes` sees which rows have one: an abstract note always
       wins. Its identity is recomputed from the row as stored, for
       `attachBlurbs`' reason; the guard re-reads every field the table holds. */
    const withWebNotes = attachWebNotes(
      withBlurbs,
      new Map(webNoted.map((row) => [row.entryId, webNoteFromRow(row)])),
      bibliography.citations,
    );
    const tree = found.revision.tree as Tree | null;
    return {
      bibliography: withWebNotes,
      /* Judged on the artefact as stored — `sourceHash` is the article's, and
         a find changes nothing about which article the list describes. */
      stale:
        !tree ||
        bibliographyIsStale(bibliography, blocks, tree, citedMetaFingerprintOf(found.revision)),
      outdated: bibliography.version !== BIBLIOGRAPHY_PROMPT_VERSION,
    };
  },

  /**
   * The Sketch picture on its own.
   *
   * Three inputs like `loadIdeas` above, and the same reason for the third: the
   * fingerprint covers the tree as well as the blocks, so comparing only the
   * blocks here would call a re-sectioned article's picture current.
   */
  async loadSketch(slug: string): Promise<SketchFound> {
    requireSlug(slug);
    const found = await currentRevision(slug, "sketch");
    if (!found) throw notFound(slug);

    const sketch = found.revision.sketch as Sketch | null;
    /* **And a scene list that is empty counts as none**, which is the same hole
       `accept` closes when writing and `readSketchFile` closes on disk. A
       column can hold `{"scenes": []}` — from an import, or from a hand edit —
       and a panel handed that would draw an empty band and report success. */
    if (!sketch || !Array.isArray(sketch.scenes) || sketch.scenes.length === 0) {
      throw new ArtefactNotMadeYet(
        `No sketch for "${slug}" yet. Draw one with ` +
          `POST /api/jobs { "slug": "${slug}", "steps": ["sketch"] }.`,
      );
    }
    const blocks = await blockHashInputs(found.revision.id);
    const tree = found.revision.tree as Tree | null;
    return {
      sketch,
      stale: !tree || sketchIsStale(sketch, blocks, tree, citedMetaFingerprintOf(found.revision)),
      outdated: sketch.version !== SKETCH_PROMPT_VERSION,
    };
  },

  /**
   * The Illustrated plates on their own. docs/project/diagram.md § Illustrated.
   *
   * **Two artefacts, not one article.** `loadSketch` above compares its scene
   * with the blocks and the tree; this compares its plates with the *scene*,
   * and then asks `loadSketch`'s question about that scene as well. Both halves
   * are needed and they are different facts:
   *
   *  - the Sketch was redrawn, so these plates paint a superseded argument;
   *  - the Sketch was not redrawn but the article moved under it, so these
   *    plates paint an argument that is itself out of date.
   *
   * The panel has one sentence for both, which is right — the offer either way
   * is *paint it again* — but reporting only the first would leave a picture two
   * hops from the article claiming to be current.
   */
  async loadIllustrated(slug: string): Promise<IllustratedFound> {
    requireSlug(slug);
    const found = await currentRevision(slug, "illustrated");
    if (!found) throw notFound(slug);

    const illustrated = found.revision.illustrated as Illustrated | null;
    /* An empty plate list counts as none — the same hole `SHAPE` closes at the
       store boundary. */
    if (!illustrated || !Array.isArray(illustrated.plates) || illustrated.plates.length === 0) {
      throw new ArtefactNotMadeYet(
        `No illustration for "${slug}" yet. Paint one with ` +
          `POST /api/jobs { "slug": "${slug}", "steps": ["illustrated"] }.`,
      );
    }
    const sketch = found.revision.sketch as Sketch | null;
    const blocks = await blockHashInputs(found.revision.id);
    const tree = found.revision.tree as Tree | null;
    /* No Sketch at all is stale rather than an error: there is still a picture
       to look at, and "we cannot tell" answers not-current here as everywhere
       else. */
    const stale =
      !sketch ||
      illustratedIsStale(
        illustrated,
        sketch,
        figuresFingerprint(found.revision.assets as Assets | null),
      ) ||
      !tree ||
      sketchIsStale(sketch, blocks, tree, citedMetaFingerprintOf(found.revision));
    return {
      illustrated,
      stale,
      outdated: illustrated.version !== ILLUSTRATED_PROMPT_VERSION,
    };
  },

  /**
   * The arc on its own — the Postgres half, and a read of its own since
   * 2026-08-29, when the arc stopped being built by every ingest.
   *
   * **Four inputs, where `loadIdeas` above needs three.** Blocks and tree for the
   * reason that one gives, and the metadata besides: the arc's prompt carries
   * `TITLE:`, `BY:` and `PUBLISHED IN:` at its head (src/article-prompt.ts), so a
   * changed extracted title is a different question. The revision row stores those three
   * as columns, which is why the `arc` projection selects them — a store that
   * compared only blocks and tree here would call an arc current while the
   * filesystem store called it stale, and two stores disagreeing about staleness
   * is what the parity tests exist to catch.
   *
   * `slug` is not in the fingerprint, so passing the requested one rather than a
   * stored one cannot affect the answer.
   */
  async loadArc(slug: string): Promise<ArcFound> {
    requireSlug(slug);
    const found = await currentRevision(slug, "arc");
    if (!found) throw notFound(slug);

    const arc = found.revision.arc as Arc | null;
    if (!arc) {
      throw new ArtefactNotMadeYet(
        `No arc for "${slug}" yet. Write one with ` +
          `POST /api/jobs { "slug": "${slug}", "steps": ["arc"] }.`,
      );
    }
    const blocks = await blockHashInputs(found.revision.id);
    const tree = found.revision.tree as Tree | null;
    return {
      arc,
      /* **Not `fitsTree` here**, though `loadArticle` asks it. Staleness is the
         stamp's question, and the queue's (tests/freshness-deciders-agree.test.ts):
         a re-cut tree changes the arc's input hash, so it is already stale on
         this route. Only a hand-damaged arc with a current stamp is left out of
         the payload and still served here as ready. A route saying stale while
         the runner says current would have `useArc` post jobs that skip
         (plan 261029l, code review). */
      stale: !tree || arcIsStale(arc, blocks, tree, metaFingerprintOf(found.revision)),
      outdated: arc.version !== ARC_PROMPT_VERSION,
    };
  },

  /**
   * The image manifest of this reader's own article — see the contract.
   *
   * **A missing article throws `notFound`; a missing manifest is `undefined`.**
   * The two are different answers and the caller has to be able to tell them
   * apart: *not yours, or not there* is a 404 about the article, and *the
   * assets step has never run here* is a 404 about one picture. Collapsing them
   * would tell an owner their article does not exist because a step they have
   * not run yet has not run yet.
   */
  async loadAssets(slug: string): Promise<Assets | undefined> {
    requireSlug(slug);
    const found = await currentRevision(slug, "assets");
    if (!found) throw notFound(slug);
    return (found.revision.assets as Assets | null) ?? undefined;
  },
};

/** Guarded where it is built, not where it is selected — src/store/db-errors.ts. */
export const pgArticleReader: ArticleReader = guardDbStore("reader", rawPgArticleReader);

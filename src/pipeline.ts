/**
 * The ingest pipeline, as data.
 *
 * Seven steps, each one a name, a label a reader can watch tick over, the
 * artefact it produces, and the function that produces it. Everything that
 * knows the *order* of the pipeline knows it from this file — and the last two,
 * `thread` and `glossary`, are in the order without being in the default, which
 * is why there are two lists below rather than one.
 *
 * Written as a list rather than as a function that calls four other functions
 * for one reason: Greg asked for jobs beyond "add this URL" — re-run one stage
 * after a prompt change, refresh an article from source, and *"potentially
 * it'll be used in other ways too"* (2026-08-25). All of those are the same
 * machinery given a different sub-list of these steps, so a job is a list of
 * step names and nothing here needs a special case for any of them.
 *
 * See docs/project/ingest-queue.md. The queue that runs these is src/jobs.ts;
 * the stage implementations belong to other agents and are reached through
 * their exported functions, never by reimplementing what they do.
 */
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { readArticle, tryReadArticle } from "./article-input.js";
import {
  ARC_OUTPUT_SCHEMA,
  generateArc,
  inputFingerprint as arcFingerprint,
  PROMPT_VERSION as ARC_PROMPT_VERSION,
} from "./arc.js";
import {
  BLOCKS_INPUT_HTML,
  blocksAreWhatTheirHtmlProduces,
  blocksArtefact,
  type BlocksRun,
  IdsNotCarried,
  NoBlocksProduced,
  ReplacementChanged,
  previousBlocksFrom,
  runBlocks,
} from "./blocks.js";
import type { Assets, PdfFigureEntry, PdfFigureFailure } from "./assets.js";
import {
  ASSETS_VERSION,
  assetsInputHash,
  collectAssets,
  describeStorageFailure,
  pdfFigureCaptionsIn,
  pdfFigureNeighboursIn,
  pdfFigureMarkersIn,
  STOPPED_PART_WAY,
} from "./collect-assets.js";
import { collectPdfFigures, type PdfFiguresRun } from "./collect-pdf-figures.js";
import { type FigureLocator, openRouterFigureLocator } from "./pdf-figure-locate.js";
import { ChallengePage, isChallengePage, ReadabilityRefused, TooLittleTextToRead, runExtract } from "./extract.js";
import {
  cameFromAnUpload,
  type ConvertedHtml,
  decodeHtml,
  type DocumentKind,
  type EuropePmcXml,
  FetchFailure,
  type FetchedDocument,
  fetchDocument,
  fetchEuropePmc,
  type RawManifest,
  type RawPart,
  RawDocumentUnavailable,
  readPartBytes,
  readRawBytes,
  storedDocumentBytes,
  uploadedFormat,
  writeConvertedRaw,
  writeRaw,
} from "./fetch.js";
import { findOpenCopy, paperIdsInUrls } from "./europe-pmc.js";
import { followPages, pagesDetail } from "./follow-pages.js";
import { JatsRefused, jatsToHtml } from "./jats.js";
import { convertUpload } from "./upload-convert.js";
import type { ConvertedFormat } from "./uploads.js";
import {
  GLOSSARY_OUTPUT_SCHEMA,
  generateGlossary,
  previousGlossaryFrom,
  PROMPT_VERSION as GLOSSARY_PROMPT_VERSION,
} from "./glossary.js";
import {
  generateIdeas,
  IDEAS_OUTPUT_SCHEMA,
  inputFingerprint as ideasFingerprint,
  previousIdeasFrom,
  PROMPT_VERSION as IDEAS_PROMPT_VERSION,
} from "./ideas.js";
import {
  generateQuotes,
  QUOTES_OUTPUT_SCHEMA,
  inputFingerprint as quotesFingerprint,
  previousQuotesFrom,
  PROMPT_VERSION as QUOTES_PROMPT_VERSION,
} from "./quotes.js";
import {
  generateTimeline,
  inputFingerprint as timelineFingerprint,
  previousTimelineFrom,
  PROMPT_VERSION as TIMELINE_PROMPT_VERSION,
  TIMELINE_OUTPUT_SCHEMA,
} from "./timeline.js";
import {
  generateQuiz,
  inputFingerprint as quizFingerprint,
  PROMPT_VERSION as QUIZ_PROMPT_VERSION,
  QUIZ_OUTPUT_SCHEMA,
} from "./quiz.js";
import {
  FAQ_OUTPUT_SCHEMA,
  generateFaq,
  inputFingerprint as faqFingerprint,
  PROMPT_VERSION as FAQ_PROMPT_VERSION,
} from "./faq.js";
import {
  SOURCES_CLAIMS_OUTPUT_SCHEMA,
  generateSourcesClaims,
  inputFingerprint as sourcesClaimsFingerprint,
  PROMPT_VERSION as SOURCES_CLAIMS_PROMPT_VERSION,
} from "./sources-claims.js";
import {
  RELATIONS_OUTPUT_SCHEMA,
  generateRelations,
  inputFingerprint as relationsFingerprint,
  PROMPT_VERSION as RELATIONS_PROMPT_VERSION,
} from "./relations.js";
import {
  EXPLANATIONS_OUTPUT_SCHEMA,
  generateExplanations,
  inputFingerprint as explanationsFingerprint,
  PROMPT_VERSION as EXPLANATIONS_PROMPT_VERSION,
  previousExplanationsFrom,
} from "./explanations.js";
import {
  CROSSREFS_OUTPUT_SCHEMA,
  generateCrossrefs,
  inputFingerprint as crossrefsFingerprint,
  PROMPT_VERSION as CROSSREFS_PROMPT_VERSION,
} from "./crossrefs.js";
import {
  generateSimpleSummary,
  inputFingerprint as simpleFingerprint,
  SIMPLE_LEVELS,
  SIMPLE_PROMPT_VERSION,
  SIMPLE_SUMMARY_OUTPUT_SCHEMA,
} from "./simple-summary.js";
import {
  generateReception,
  inputFingerprint as receptionFingerprint,
  PROMPT_VERSION as RECEPTION_PROMPT_VERSION,
} from "./reception.js";
import {
  generateBibliography,
  inputFingerprint as bibliographyFingerprint,
  PROMPT_VERSION as BIBLIOGRAPHY_PROMPT_VERSION,
  previousBibliographyFrom,
} from "./bibliography.js";
import { ownIdsOfPdf, withRegistryFacts, type OwnIds } from "./article-registry.js";
import { withAddressDay } from "./page-date.js";
import { rateReadingDifficulty, ratingParagraphs } from "./reading-difficulty.js";
import { lookupWork, type LookupResult, type WorkId } from "./bibliographic.js";
import { attachCitationRegistry, citationRegistryDeps } from "./citation-registry.js";
import {
  citationBlurbsModelDeps,
  generateCitationBlurbs,
  importedFromAPublicAddress,
  type CitationBlurbsDeps,
} from "./citation-blurbs.js";
import { CITATION_BLURBS_PROMPT_VERSION, citationBlurbsExpectedHash, sourcePolicy } from "./citation-blurbs-identity.js";
import { optionalSources } from "./registry-keys.js";
import { openRouterJson } from "./ai-call.js";
import {
  checkedYearMoved as situateCheckedYearMoved,
  generateSituate,
  inputFingerprint as situateFingerprint,
  phasesOutdated as situatePhasesOutdated,
  PROMPT_VERSION as SITUATE_PROMPT_VERSION,
  SITUATE_RATE_POLICY,
  SituateRefused,
  type SituateDeps,
  type SituateRun,
} from "./situate.js";
import { situateCiters } from "./situate-citers.js";
import {
  generateSourcesDigest,
  inputFingerprint as sourcesDigestFingerprint,
  phasesOutdated as sourcesDigestPhasesOutdated,
  PROMPT_VERSION as SOURCES_DIGEST_PROMPT_VERSION,
  SOURCES_DIGEST_RATE_POLICY,
  SourcesDigestRefused,
  type SourcesDigestDeps,
  type SourcesDigestRun,
} from "./sources-digest.js";
import type { AllowanceTaken, FetchAllowanceStore } from "./store/contracts.js";
import { citationEvidenceDeps } from "./citation-evidence.js";
import { attachReceptionRegistry, receptionRegistryDeps } from "./reception-registry.js";
import { declaredFailure, stageFailure } from "./job-failure.js";
import { extractHtmlMetadata, extractPaperMetadata, paperMeta, paperTitle } from "./paper-metadata.js";
import { europePmcPaper, type ResolvedPaper, resolvePaperSource } from "./paper-sources.js";
import { sameTarget } from "./urls.js";
import { modelTitleTidier } from "./title-tidy-model.js";
import { headText, plainTitle } from "./html.js";
import type { TitleTidier } from "./title-tidy.js";
import {
  generateSkim,
  PROMPT_VERSION as SKIM_PROMPT_VERSION,
  skimInput,
  skimInputHash,
} from "./skim.js";
import {
  type BriefBank,
  generateIllustrated,
  inputFingerprint as illustratedFingerprint,
  PROMPT_VERSION as ILLUSTRATED_PROMPT_VERSION,
} from "./illustrated.js";
import {
  figuresFingerprint,
  loadArticleFigures,
  MAX_FIGURE_BYTES,
} from "./illustrated-figures.js";
import { storePlateImage } from "./illustrated-image.js";
import { isStale as sketchIsStale } from "./sketch.js";
import { type IllustratedPlate, plateDrawn, plateFailed } from "./illustrated-plate.js";
import type { Sketch } from "./sketch-scene.js";
import {
  generateSketch,
  inputFingerprint as sketchFingerprint,
  PROMPT_VERSION as SKETCH_PROMPT_VERSION,
  SKETCH_OUTPUT_SCHEMA,
} from "./sketch.js";
import { frontMatterAuthorsReader } from "./front-matter-authors.js";
import { openingTitleReader } from "./opening-title.js";
import { openRouterAuthorsReader } from "./pdf-authors.js";
import { openRouterFrontMatterReader } from "./pdf-frontmatter.js";
import { runPdfExtract } from "./pdf-read.js";
import { MAX_PAGES, slotsForPages } from "./uploads.js";
import type { StagePricing } from "./billing/admission.js";
import { savedFromInHtml } from "./saved-from.js";
import { countPdfPages, pageLines, pass0, pdfIsUnreadable, refuseTooManyPages, TooManyPages } from "./pdf.js";
import { type NumberedReferenceList, referenceListFrom } from "./citation-reference-list.js";
import type { CheckpointStore } from "./store/checkpoints.js";
import { log } from "./log.js";
import { MATTER_PROMPT_VERSION, matterInputHash } from "./matter-current.js";
import { buildMatter } from "./matter-step.js";
import {
  ARTICLE_RENDERER,
  type ArticleStage,
  CAPABLE_MODEL,
  CITATION_BLURBS_MODEL,
  generatorFor,
  MATTER_MODEL,
  type ModelPower,
  modelFor,
  powerFor,
  STAGE_EFFORT,
} from "./models.js";
import type { AnthropicJsonSchema } from "./messages-structured-output.js";
import { STEP_ORDER } from "./step-order.js";
import { articleFingerprint, hashBlocks } from "./source-hash.js";
import { hashProfile, profileIsStale } from "./profile.js";
import {
  ARTICLE_ALL_NEW,
  REPLACEMENT_CHANGED,
  articleHadNoText,
  BILLING_NOT_AVAILABLE,
  longPdfQuotaReached,
  longPdfUses,
  pdfGrewOnRerun,
  PDF_NOT_PRICED,
  codeOfMessage,
  documentHadTooLittleText,
  documentIsABotCheck,
  documentHasNoArticle,
  CITATION_BLURBS_NO_BIBLIOGRAPHY,
  SITUATE_BUSY,
  SITUATE_CLAIMS_NOT_FOUND,
  SITUATE_SHORTLIST_EMPTY,
  SITUATE_LIMITED,
  SITUATE_RESTING,
  SITUATE_SEARCHES_FAILED,
  SITUATE_TOO_FEW_SEARCHES,
  SOURCES_DIGEST_BUSY,
  SOURCES_DIGEST_LIMITED,
  SOURCES_DIGEST_READERS_FAILED,
  SOURCES_DIGEST_RESTING,
  SOURCES_DIGEST_SEARCHES_FAILED,
  SOURCES_DIGEST_TOO_FEW_LEADS,
  FETCH_PAPER_MISSING,
  fetchFailed,
  ILLUSTRATE_NO_SKETCH,
  ILLUSTRATE_SKETCH_PROFILE,
  ILLUSTRATE_SKETCH_STALE,
  pdfTooManyPages,
  PLATES_NOT_REPEATED,
  type ReaderFacingFailure,
  SOURCE_DOCUMENT_DAMAGED,
  SOURCE_DOCUMENT_GONE,
  SKIM_NO_QUOTES,
  SKIM_ONLY_ABSTRACT_QUOTES,
} from "./messages.js";
import {
  canonicalKey,
  type RejectReason,
  MAX_UPLOAD_BYTES,
  rejectionFailure,
  stagingKey,
} from "./source.js";
import { readUpload, rejectUpload, settleUpload } from "./upload-records.js";
import { blobStore, CONTENT_TYPE, storeRawSource } from "./store/blobs.js";
import {
  type ArtifactKind,
  type ArtifactParts,
  type ArtifactReads,
  sameStamp,
  type StepStamp,
} from "./store/artifacts.js";
import { checkCoverage, generateStructure, type StructureSource } from "./structure.js";
import type { LeaseWindow } from "./another-window.js";
import { SLICES_FAILED_WORDS } from "./structure-slices.js";
import { LABELS_PROMPT_VERSION, generateLabels, mergeLabels } from "./labels.js";
import {
  generateArticleThread,
  inputFingerprint as articleThreadFingerprint,
  PROMPT_VERSION as ARTICLE_THREAD_PROMPT_VERSION,
  ARTICLE_THREAD_OUTPUT_SCHEMA,
} from "./article-thread.js";
import {
  awaitingStructure,
  type Block,
  type JobUpload,
  type Meta,
  type PaidPurchase,
  type StepName,
  type StepPreview,
  type StepProgress,
  type StoredReadingDifficulty,
  type AgreedReplacement,
  type JobRefusal,
  type RefusedCopy,
} from "./types.js";
import { getDb } from "./db/client.js";
import { articleRevisions, articles } from "./db/schema.js";
import { ownedSlug } from "./store/owned-slug.js";
import { pgFetchAllowanceStore } from "./store/pg-rate-limit.js";

/**
 * One line per step, saying what the step cost.
 *
 * **Why the logging lives here rather than in the stages.** Every model stage
 * already counts its own tokens and times its own call, and then hands those
 * numbers back in its run object — which the `run()` closures below receive and
 * currently reduce to a sentence for a progress bar. The stage command lines
 * printed them and the queue threw them away. So "what did this article's tree cost?" had no
 * answer once the web UI became the normal way to ingest. It has one now:
 * docs/project/ai-gateway.md § What an article costs to arrive.
 *
 * The numbers are all in scope *here*, at the seam the queue already owns, so
 * this file can answer that question without a single edit inside somebody
 * else's stage — see architecture.md#stage-ownership. The two exceptions are two
 * lines each: `structure` and `arc` keep `CAPABLE_MODEL` private, so they now return it.
 *
 * A module-level logger is fine and rule 4 in src/log.ts does not forbid it: it
 * carries the component name and nothing else. What must never be module-level
 * is a logger bound to *one job or request*, because several run concurrently in
 * one process and the lines would be attributed to the wrong article. Every
 * per-article field below is passed at the call site instead.
 */
const plog = log("pipeline");

export type { StepName };

/**
 * **The order, and the two types read off it, live in
 * [step-order.ts](./step-order.ts)** — `STEP_ORDER` re-exported here so that
 * every importer that has always said `from "./pipeline.js"` still can, and so
 * that there is one ordering in the repository rather than two.
 *
 * They moved out on 2026-09-04 because `src/web/useStepJob.ts` needs
 * `StepBefore` and may not import this file: it is a server module, and
 * `tests/client-imports.test.ts` holds the client to leaves. The leaf's header
 * has the reasoning, including why the `import type` that was there first is
 * not the exemption it looks like.
 *
 * Only this one name is re-exported. `StepBefore`'s one importer is the client,
 * which names the leaf directly, and `StepsMissingFromOrder` exists to be
 * checked beside the array it guards, by nothing importing it at all — a
 * re-export of either would be a second address for a name with no callers at
 * this one.
 */
export { STEP_ORDER };

/**
 * What "add this URL" runs: every step that makes the article readable.
 *
 * Not `thread` and not `glossary`. Each costs model calls over the whole
 * article and each is a thing you go to — a page, and a mode — so each is
 * generated when somebody asks for it, `{ steps: ["thread"] }` or
 * `{ steps: ["glossary"] }`, and never as a side effect of adding an article.
 * Greg was asked about both and said no to both, directly (2026-08-25), and
 * every paid step added since has followed the rule they established.
 *
 * **And not `arc`, since 2026-08-29**, which is a different argument from the
 * three above and worth keeping separate. Those are things a reader *goes to*.
 * The arc is part of the reading view itself — it is the L0 column — and it comes
 * out for latency: it was the last model call between pasting a URL and being
 * able to read. `src/web/useArc.ts` now asks for one when an owner opens an
 * article that has none.
 *
 * **Be clear about the size of that win, because it is smaller than it sounds.**
 * Measured over the one ingest in `data/_ai-calls.jsonl` that logged both: `structure`
 * 228s, `arc` 10s. This takes about 4% off the wait. Greg was shown that number
 * and chose to make the change anyway (2026-08-29). What makes it worth having
 * is not the 4%: it is that `arc` now behaves like every other asked-for stage,
 * and that it gained a real freshness check on the way (see its `stamp`), which
 * fixed a live silent-staleness bug.
 *
 * **The cost, recorded because nothing on screen will show it:** an article whose
 * owner has not opened it since this landed shows a *visitor* no arc, and a
 * visitor cannot ask for one — starting a job is a POST. `TableView` falls back
 * to the root gist, which looks fine. Greg was offered a second, non-blocking arc
 * job after ingest, which would have closed this, and chose the smaller change.
 * tests/visitor-gaps.test.ts pins it, so it stays a decision rather than becoming
 * a bug report. docs/plans/260829f-defer-arc-and-rename-hierarchy.md § 2.2.
 */
export const DEFAULT_INGEST_STEPS: StepName[] = [
  "fetch",
  "extract",
  "blocks",
  "structure",
  /* **And deliberately NOT `labels`, which is the whole of the 2026-09-06
     change and the one line nothing checks.**

     The label pass was inside `structure` and was 79.5–92% of its wall clock —
     one measured call took 602 s of a 682 s pass against a 740 s claimant
     deadline. Adding `labels` here would put every second of that back between
     pasting a URL and being able to read, which is exactly what the split
     removed. A freshly ingested article shows *"Paragraph labels are still
     arriving"* until a labels job runs for it (`nav_label_status`, stage 1).

     There is no compiler check and no test that can state a negative usefully,
     so this comment is the mechanism. If you are adding a step here, ask
     whether a reader has to wait for it before the article is readable.
     docs/plans/260906a-labels-leave-the-blocking-hierarchy-step.md. */
  /* In the default, unlike the four steps after `arc`: it costs no model call,
     and an article whose images are still hot-linked to the publisher announces
     the reader's IP to that publisher on every single read. That is the privacy
     leak this step exists to close, so closing it cannot be something somebody
     has to ask for. docs/plans/260829b-hosting-the-articles-images.md. */
  "assets",
];

export type ArticleOutputFormat = Readonly<{
  type: "json_schema";
  schema: AnthropicJsonSchema;
}> | null;

const jsonSchemaFormat = (schema: AnthropicJsonSchema): Exclude<ArticleOutputFormat, null> => ({
  type: "json_schema",
  schema,
});

/**
 * The third cache-key dimension, using the same exported schema object each
 * migrated stage hands to `withMessagesJsonSchema` at its request seam.
 *
 * `null` means the stage sends no `output_config.format`. A complete record is
 * deliberate: adding an article stage cannot quietly acquire the same
 * `undefined` identity as every other forgotten row.
 */
export const ARTICLE_OUTPUT_FORMAT: Readonly<Record<ArticleStage, ArticleOutputFormat>> = {
  arc: jsonSchemaFormat(ARC_OUTPUT_SCHEMA),
  thread: jsonSchemaFormat(ARTICLE_THREAD_OUTPUT_SCHEMA),
  glossary: jsonSchemaFormat(GLOSSARY_OUTPUT_SCHEMA),
  quotes: jsonSchemaFormat(QUOTES_OUTPUT_SCHEMA),
  ideas: jsonSchemaFormat(IDEAS_OUTPUT_SCHEMA),
  sketch: jsonSchemaFormat(SKETCH_OUTPUT_SCHEMA),
  timeline: jsonSchemaFormat(TIMELINE_OUTPUT_SCHEMA),
  quiz: jsonSchemaFormat(QUIZ_OUTPUT_SCHEMA),
  faq: jsonSchemaFormat(FAQ_OUTPUT_SCHEMA),
  relations: jsonSchemaFormat(RELATIONS_OUTPUT_SCHEMA),
  explanations: jsonSchemaFormat(EXPLANATIONS_OUTPUT_SCHEMA),
  "sources-claims": jsonSchemaFormat(SOURCES_CLAIMS_OUTPUT_SCHEMA),
  crossrefs: jsonSchemaFormat(CROSSREFS_OUTPUT_SCHEMA),
  simple: jsonSchemaFormat(SIMPLE_SUMMARY_OUTPUT_SCHEMA),
};

function sameOutputFormat(a: ArticleOutputFormat, b: ArticleOutputFormat): boolean {
  if (a === null || b === null) return a === b;
  /* The table above points at shared schema constants, so this is normally an
     identity comparison. Serialising states the wire contract as well: two
     independently assembled but byte-identical format values are compatible. */
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Will any of `later` read the cached article that `step` is about to write?
 *
 * Two stages share a cached article when they render it the same way **and**
 * send the same `output_config.effort` and `output_config.format`, because both
 * are part of the cache key
 * — measured. See src/models.ts for effort and rendering, and
 * `ARTICLE_OUTPUT_FORMAT` above for the exact format value.
 *
 * Anything not in the table is not an article-reading stage and shares nothing.
 */
export function sharesArticleCache(step: StepName, later: readonly StepName[]): boolean {
  const effort = STAGE_EFFORT[step as ArticleStage];
  if (effort === undefined) return false;
  const renderer = ARTICLE_RENDERER[step as ArticleStage];
  const format = ARTICLE_OUTPUT_FORMAT[step as ArticleStage];
  /* **All three dimensions, not just effort.** Effort is part of the cache key
     and that is the surprising half, which is why it got written down first —
     but the *bytes* are the obvious half, and they stopped being uniform when
     `ideas` arrived and had to send block ids. Grouping on effort alone would
     mark the article on an `arc` run because `ideas` is queued behind it at the
     same effort, pay the 1.25x write premium, and never collect a read: the two
     prompts do not agree on a single byte after the head.
     src/models.ts § ARTICLE_RENDERER. */
  return later.some(
    (s) =>
      STAGE_EFFORT[s as ArticleStage] === effort &&
      ARTICLE_RENDERER[s as ArticleStage] === renderer &&
      sameOutputFormat(ARTICLE_OUTPUT_FORMAT[s as ArticleStage], format),
  );
}

/**
 * **Should the step at `index` mark the article with a cache breakpoint?**
 *
 * This is `sharesArticleCache` applied to a whole job, and it exists as its own
 * named function because the shape of its argument is the thing that went wrong
 * and stayed wrong for eight days. `src/jobs.ts` used to build the list inline as
 * `job.steps.slice(i + 1)` — *later* steps only — which marks the stage that
 * **writes** the entry and never the one that **reads** it. The reader is the last
 * member of its group by construction, so it sent no `cache_control`, and a
 * request that carries no breakpoint performs no lookup however warm the entry is.
 * Every batched pair paid the 1.25x write premium and collected nothing.
 * docs/postmortems/260903c-the-conditional-article-cache-breakpoint-marks-the-writer-but-never-the-reader.md.
 *
 * **So: every *other* step of this job, in both directions, and position-blind.**
 * Caching is a two-party protocol and both parties have to carry the marker.
 *
 * **Why there is no "…and the earlier one actually ran" test**, which the
 * postmortem originally recommended and Fable talked us out of. The filter would
 * be `status === "done"`, and `done` does not mean *a warm entry exists*: a job
 * that stalls and resumes an hour later has `done` earlier steps whose entries
 * expired long ago, so the marker is exactly as speculative with the test as
 * without it. What the test would really buy is one avoided write premium in the
 * narrow case "earlier group member was `skipped`, none later" — about 1.3¢ on a
 * 17,000-word article — and it would cost a load-bearing dependency on `runStep`
 * mutating `job.steps` in place as it walks, which a reorder of the `StepContext`
 * construction would silently break.
 *
 * What it costs when it guesses wrong is bounded and small: the write premium on
 * one cold prefix, about 1.3¢ on a 17,000-word article. **Per group, not per
 * job** — an all-mode job where only one member of each of the three groups
 * actually runs wastes three of them, about 3.9¢ here, scaling with length. GPT
 * Sol, who also pointed out that `skipped` no more proves the absence of a warm
 * entry than `done` proves the presence of one.
 *
 * **The asymmetry is what decides it, and it is worth writing down** because it
 * points the other way from the instinct that built the original optimisation.
 * A marker sent onto a *cold* prefix costs 0.25x that prefix; a marker withheld
 * from a *warm* one costs 0.9x. Wrongly marking is 3.6x cheaper than wrongly
 * withholding, so where this predicate has to guess, it should guess *yes*.
 *
 * That same asymmetry is an argument for marking unconditionally — the way every
 * stage did before `24335207` — and we are deliberately not taking it, because
 * the break-even is a rate nobody has measured. **Two rates, and they are not
 * the same number:** per *call*, always-marking wins above a warm-hit rate of
 * 0.25/(0.25 + 0.9) ≈ 21.7%; per *pair*, where a first press always pays 0.25x
 * and only a second press inside the TTL collects 0.9x, it wins above a
 * conversion rate of 0.25/0.9 ≈ 27.8%. Measure whichever you are actually going
 * to observe, and say which. Deciding it by argument is precisely the class of
 * mistake the postmortem is about.
 */
export function cacheArticleForStep(steps: readonly StepName[], index: number): boolean {
  const step = steps[index];
  /* Both guards are defensive rather than reachable, and saying so is the point:
     `orderSteps` (src/jobs.ts) puts every job's names through a `Set` before one
     exists, so a job cannot hold a step twice and an index always lands. A
     forced re-run is a flag on the one entry, not a second copy of it.

     Filtering by position anyway, because it is the shape that stays correct if
     that ever changes: a name filter would drop the other copy of a repeated
     step along with this one, turning a genuine pair into a lone step that marks
     nothing. GPT Sol talked the first version of this comment out of claiming the
     repeat was a real job shape. */
  if (step === undefined) return false;
  return sharesArticleCache(
    step,
    steps.filter((_, i) => i !== index),
  );
}

/**
 * Steps the positional force-cascade must not sweep in — `cascadeForce`, in
 * src/jobs.ts. Forcing an earlier step does **not** force one of these; they
 * have to be named.
 *
 * **This is where the pipeline stops being one straight line, and it is worth
 * being exact about why.** `cascadeForce` encodes "invalidating a step
 * invalidates everything after it", which is sound for a chain where each step
 * eats what the one before it wrote. `thread` does not sit in that chain: it
 * reads `blocks.json` and `tree.json`, the same inputs the arc reads, and
 * nothing reads what it writes. Forcing `arc` in a job that also holds `thread`
 * would therefore spend a second model call to regenerate a thread whose inputs
 * did not move.
 *
 * The reason it is *safe* to take it out of the cascade is the other half of
 * this change, and the two must be read together: `thread` has a freshness
 * check of its own that compares the thread's `sourceHash` against what the
 * store holds.
 * So when the article really has changed it re-runs **without** being forced,
 * and `force` goes back to meaning only what it says — "run this even though it
 * looks current".
 *
 * `arc` stays in the cascade for exactly the inverse reason: it cannot tell
 * whether it is current, so its position is the only signal there is. Give it a
 * freshness check of its own and it belongs here too.
 *
 * `glossary` is here for both halves of the same argument: it reads the blocks
 * and the tree, nothing reads what it writes, and its `stamp` below compares the
 * stored `sourceHash` against what the store holds. **And one thing more that
 * `thread` does not have to worry about** — forcing this step *appends* a batch
 * of terms rather than replacing the list (src/glossary.ts § `generateGlossary`),
 * so being swept into the cascade would not merely waste a model call, it would
 * lengthen the reader's glossary as a side effect of re-fetching the article.
 *
 */
export const FORCE_ONLY_WHEN_NAMED: ReadonlySet<StepName> = new Set<StepName>([
  /* It reads the blocks alone and nothing in the pipeline reads what it
     writes; its `stamp` compares `matterInputHash` of the blocks, so blocks a
     forced `blocks` really changed re-run it without the cascade, and blocks
     that came out the same keep their stretches rather than buying the call
     again. docs/plans/261018a-front-and-back-matter-marked-at-import-and-folded-by-default.md. */
  "matter",
  /* **`labels` is deliberately NOT in this set, and that is the opposite call
     from `arc`'s one row down.**

     Every other name here reads the blocks and the tree and has nothing read
     what it writes, so the positional cascade would buy a model call for
     nothing. `labels` fails the second half of that: forcing `structure` re-cuts
     the tree, and a label written to tell a paragraph apart from *the wrong set
     of neighbours* is wrong in the one way this stage exists to prevent
     (src/labels.ts § `structureHash`). Re-running `structure` is precisely what
     invalidates the labels, so the cascade sweeping them in is the correct
     answer rather than a wasted call — and the store agrees with it in the
     stronger place: a forced `structure` writes a pending manifest, which
     deletes this step's receipt whether or not it was swept in.

     Left out rather than absent by accident: `arc` is in this set because it
     gained a freshness check of its own and its position stopped being the only
     signal it had. `labels` has a `stamp` too, and it still belongs in the
     cascade, because what the cascade encodes here is real — the tree it was
     written against has moved. */
  /* **`arc` joined on 2026-08-29, the day it got a `stamp`.** The paragraph above
     names the exact condition — "give it a freshness check of its own and it
     belongs here too" — and it now has one, over the blocks, the tree and the
     metadata its prompt carries. Its position is no longer the only signal it
     has, so being swept in by the cascade would only spend a model call
     rewriting an arc whose inputs had not moved. */
  "arc",
  "thread",
  "glossary",
  /* It reads `blocks.json` and `tree.json` and nothing reads what it writes, so
     the positional cascade would buy a model call for nothing. **And since
     2026-09-11 there is the glossary's second reason too**: forcing it appends
     to an unmoved list (Find more, src/quotes.ts § existingFor), so a force that
     arrived by cascade rather than by name would silently lengthen a reader's
     list and spend the call doing it. */
  "quotes",
  /* It reads the Quotes, and nothing reads what it writes, so the positional
     cascade would buy a model call for nothing — least of all the one case the
     cascade is most likely to meet, a forced `quotes` (Find more) one step
     before it. It does not need the cascade either: its `stamp` hashes the
     quote identities, offered words and priorities, so when Find more adds quotes it re-runs without
     being forced. And it replaces rather than appends.
     docs/plans/260928a-trajectory-mode-skim-a-paper-at-increasing-depth.md. */
  "skim",
  /* Same two reasons as the three above: it reads `blocks.json` and
     `tree.json`, nothing reads what it writes, so the positional cascade would
     buy a model call for nothing. Unlike the glossary, forcing it does not
     silently lengthen anything — `ideas` replaces rather than appends — but the
     first reason stands on its own. */
  "ideas",
  /* The same two reasons again: it reads `blocks.json` and `tree.json` (and the
     metadata, for the publication date), nothing reads what it writes, so the
     positional cascade would buy a model call for nothing. Its `stamp` below
     compares a stored `sourceHash` against what the store holds, so when the
     article really has moved it re-runs without being forced. And like `ideas`
     and unlike the glossary, forcing it replaces rather than appends. */
  "timeline",
  /* The same two reasons a fourth time: it reads `blocks.json` and `tree.json`,
     nothing else in the pipeline reads what it writes, so the positional
     cascade would buy a model call for nothing. And forcing it replaces rather
     than appends — with one consequence worth naming, because it is the whole
     of why the mark route has a 409 in it: a forced run mints a NEW `batchId`,
     so every question a reader is part-way through answering stops being
     markable. That is correct — the reference answers have been rewritten —
     and it is why an unnamed force must never reach this step.
     docs/plans/260831al-review-quiz-sub-mode.md § Marking. */
  "quiz",
  /* The same two reasons: it reads the blocks, the tree and the metadata,
     nothing else in the pipeline reads what it writes, so the positional
     cascade would buy a model call for nothing (Sol F9). Its `stamp` compares
     a stored `sourceHash`, so a moved article re-runs without being forced.
     And it replaces rather than appends. docs/plans/260916d-faq-mode.md. */
  "faq",
  /* `faq`'s two reasons again: it reads the blocks, the tree and the metadata,
     nothing in the pipeline reads what it writes, and it replaces rather than
     appends. docs/plans/261003f-marginalia-relation-words-and-timeline-events.md. */
  "relations",
  /* `faq`'s two reasons: it reads the blocks, the tree and the metadata, and
     nothing in the pipeline reads what it writes (plan 261028c). And a forced
     run is *Find more* when the list is current (it appends, as the glossary
     and quotes do — plan 261029e) and a rewrite otherwise; either way it is a
     paid call the reader asked for by name, never one a cascade should buy. */
  "explanations",
  /* The same two reasons: it reads the blocks and tree, and nothing except the
     separately requested `illustrated` stage reads what it writes, so a
     positional cascade would buy a model call the reader did not ask for. At
     `high`, its 194-second measured maximum supplied a third, timeout-specific
     reason; the move to `low` (42 seconds on average) removes that reason, not
     the two ordinary ones. */
  "sketch",
  /* All three of `sketch`'s reasons and it is dearer than any of them: $0.27 to
     $0.40 an article measured, of which 86–89% is the brief call, plus one
     image call per plate. A positional cascade that swept this in would spend
     that on somebody who pressed a button one band along. */
  "illustrated",
  /* All of `illustrated`'s reasons, and it is the only step here whose inputs
     are not in this repository at all: it reads `blocks.json`, `tree.json` and
     the metadata, but what it *returns* comes off the open web, so re-fetching
     the article is no reason whatever to buy the search again. Up to ~$0.27 a
     run, typically $0.13–0.20 (Stage 0b), and its `stamp` below compares a
     stored `sourceHash` against what the store holds, so when the article
     really has moved it re-runs without being forced. And it replaces rather
     than appends. */
  "reception",
  /* It reads the body and metadata head (with the tree as a title fallback),
     nothing in the pipeline reads what it writes, and it replaces rather than
     appends. A positional cascade from a press one band along must not buy it.
     docs/plans/261008i-debate-claims-picked-by-the-reader.md. */
  "sources-claims",
  /* A model call over the whole article that nothing else reads, so the
     positional cascade would buy it for nothing; and it replaces rather than
     appends. docs/plans/260911g-citations-mode.md. */
  "bibliography",
  /* It reads the Bibliography and nothing reads what it writes; a forced run
     asks every work again (~a cent), which a press one band along must not
     buy. Its `stamp` hashes every row's identity, so a list that names other
     works re-runs without being forced. Plan 261017h stage 3. */
  "citation-blurbs",
  /* The dearest press in Sources (about $0.40–0.50): web searches and a read
     over the whole article, which nothing else in the pipeline reads. Forcing
     the Bibliography one step before it must never buy it. Plan 261024o. */
  "situate",
  /* Situate's reasons, and dearer (about $0.85, $1.80 at worst): web searches,
     a reader per lead and an Opus write, which nothing else in the pipeline
     reads. Forcing the Bibliography before it must never buy it. Plan 261030b. */
  "sources-digest",
  /* The same two reasons as `faq`: it reads the blocks, the tree and the
     metadata, nothing else in the pipeline reads what it writes, so the
     positional cascade would buy a model call for nothing. Its `stamp` compares
     a stored `sourceHash`, so a moved article re-runs without being forced. And
     it replaces rather than appends.
     docs/plans/260930f-cross-reference-links-between-blocks-with-a-rich-hover-preview.md. */
  "crossrefs",
  /* `faq`'s two reasons again: it reads the blocks and the metadata, nothing
     in the pipeline reads what it writes, and it replaces rather than appends.
     docs/plans/260930i-simple-summaries-eli15-sub-mode.md. */
  "simple",
]);

export interface StepContext {
  slug: string;
  /** The source URL. Absent only when re-running a late stage on an article that has one on disk. */
  url?: string;
  /**
   * The file the reader uploaded, when that is where this article came from.
   *
   * Beside `url` rather than replacing it, and **only the acquisition step ever
   * reads it**. Stage 2 onwards work off `raw.json`, which both origins write
   * and neither signs — that is the seam docs/project/content-extraction.md
   * calls the entire design, and putting the origin into every context without
   * putting it into every step is what keeps it true.
   */
  upload?: JobUpload;
  /*
   * **`dir` and `htmlFile` stood here until 2026-09-05, and nothing goes back
   * in their place.** They were `data/<slug>` and `output/<slug>.html`, computed
   * by `contextPaths` on every step of every job and read by nothing but the
   * `outputs` closures that have gone with them. A step is told what it may
   * read and where its product goes by the `ArtifactStore` it is handed; a path
   * on the context is a second answer to that question, and the one the
   * filesystem store used to give.
   * docs/plans/260903f-delete-the-spideryarn-store-flag-and-the-filesystem-store.md § G.
   */
  /**
   * Say something short about how this step is going, and, for a step that
   * is counting real units (chunks, images), how many of them are done. A
   * report with `progress` reaches the job row, at most every
   * `REPORT_SAVE_EVERY_MS` (src/jobs.ts § `stepNotes`), so a poll sees it; one
   * without stays in memory, as every report did until plan 261020a.
   */
  report(detail: string, progress?: StepProgress): void;
  /**
   * **Show part of what this step is making, before it is over.** Unlike
   * `report` it is written to the job row, once per call, so the reader's poll
   * sees it; the runner takes it off the row again when the step ends, either
   * way (`JobStep.preview`, src/types.ts). Nothing is stored by it and it never
   * fails the step. `simple` is the only caller: Brief, while Fuller is written.
   * A command line or a test passes a no-op.
   */
  preview(preview: StepPreview): void;
  signal: AbortSignal;
  /**
   * **When this claimant stops** — `Date.now()`'s clock, and `undefined` where
   * nobody imposed one (a command line, a test).
   *
   * The signal above says *"stop now"*; this says *when* that will be, which is
   * a different and occasionally more useful thing: a step that fans out over
   * several paid calls can decline to **start** one it cannot finish, and hand
   * back with what it has bought already banked, rather than being aborted in
   * the middle of a call nobody will ever read. The structure step's deepening
   * wave is the only reader today (src/structure-deepen.ts § `runExpansionWave`).
   *
   * It is `LEASE_MS - DEADLINE_MARGIN_MS` after the claim, which is the same
   * instant `src/jobs.ts` sets its own timer for — one number, passed, rather
   * than two computed in two places.
   */
  deadlineAt?: number;
  /**
   * **Which job this step runs in**, `Job.id`. Absent from a command line or a
   * test. Illustrated keys the brief it banks between two windows on it, so
   * only this job's later windows read it back and a new press asks again
   * (src/illustrated.ts § `BriefBank`).
   */
  jobId?: string;
  /**
   * **Mark a purchase this job must not make twice**, on the job row and this
   * claim's fence (`JobStore.beginPaidStep`). `"begun"`: go ahead. `"begun-before"`:
   * an earlier window of this same job began it and never finished, so it may
   * already be paid for, and the step fails rather than buy it again.
   *
   * `oncePerJob` marks a whole step; this is for a step whose purchase comes
   * after its own deliberate hand-back, which marking the step would refuse —
   * Illustrated's plates. Absent from a command line or a test, where nothing
   * requeues. docs/plans/261009o-a-requeued-job-does-not-buy-the-illustrated-plates-again.md.
   */
  beginPaidWork?: (purchase: PaidPurchase) => Promise<"begun" | "begun-before">;
  /**
   * **Price a PDF stage 1 has counted, against this job's reservation** —
   * `priceFetchedPdf` in src/store/pg-billing.ts, bound to this claim by
   * src/jobs.ts like `beginPaidWork`. `previousPages` is the page count of the
   * raw source this fetch replaces (null for none, or a web page), which a
   * re-run with no reservation may not exceed for free. Called before the raw
   * is written or an upload promoted, so a refusal leaves nothing paid begun.
   * Absent from a command line or a test, where nothing is charged.
   * docs/plans/261020b-longer-documents-up-to-400-pages-cost-a-slot-per-100-pages.md.
   */
  priceFetchedPdf?: (pages: number, previousPages: number | null) => Promise<StagePricing>;
  /** `Job.replacing`'s copy: the refused page this job's owner asked for anyway. Plan 270102a. */
  replacing?: RefusedCopy;
  /**
   * Given only to a job whose refusal can be answered that way — one that has
   * itself fetched and extracted a web article again (`canBeReplaced`,
   * src/jobs.ts). `blocks` calls it just before it refuses.
   */
  onReplaceable?: (refusal: JobRefusal) => void;
  /**
   * **Stage 2's read-only belt**: does this job's reservation cover a PDF of
   * `pages`? `pdfPricing` in src/store/pg-billing.ts. Absent where nothing is
   * charged.
   */
  pdfIsPriced?: (pages: number) => Promise<"priced" | "unasked" | "underpriced">;
  /**
   * How long the queue allows this step, `STEP_BUDGET_MS[step]` in src/jobs.ts,
   * which this file cannot import. The structure step's slices path stops
   * itself inside it. `undefined` from a command line or a test.
   */
  stepBudgetMs?: number;
  /**
   * **Somebody asked for this step to be done again**, and this job has not
   * done it yet (src/jobs.ts § `stillForced`). Only a step that can keep part of
   * its stored artefact needs it: `citation-blurbs` keeps nothing under it.
   */
  forced?: true;
  /**
   * Which lease window of its job this step is running in, and whether the
   * queue would grant one more (src/another-window.ts § `LeaseWindow`). Absent
   * from direct calls without a queue, which reads as no further window. The
   * structure step's slices are the only reader: out of time with a window
   * left, they hand the job back and do not settle for the headings tree.
   */
  window?: LeaseWindow;
  /**
   * Who is reading, already rendered — `renderProfile` in src/profile.ts.
   *
   * Resolved once by whoever queued the job and carried here, never read from
   * storage by a step. Read the note on `Job.profile` in src/types.ts for why
   * that matters: a step that resolved it itself would let a profile edited
   * mid-run split one artefact across two profiles.
   *
   * **Not part of any step's `isDone`.** Staleness against a profile is a
   * separate question with its own answer — `profileIsStale` in src/profile.ts
   * — which the reader's panel asks and the pipeline does not. (A `guidance`
   * steer sat beside this and was left out for a different reason again: it was
   * a reason to *force* a rewrite rather than evidence of staleness. It is gone
   * — docs/plans/260830o-steer-becomes-the-profile.md.)
   */
  profile?: string;
  /**
   * **The reader's note on how the Illustrated picture should come out**,
   * frozen on the job (`Job.illustrationNote`, src/types.ts) and read by the
   * `illustrated` step alone. Absent: no note, and the brief is asked exactly
   * what it was asked before notes existed.
   *
   * Unlike `profile` it **is** part of that step's stamp — but only as the
   * job's request, never as something that drifts: the step stamps with this,
   * the read sites with the picture's own recorded note. So an unforced press
   * with a new note is not skipped as done, and no painted picture ever goes
   * stale because of one. docs/plans/261002j-illustrated-steering-note.md.
   */
  illustrationNote?: string;
  /**
   * Whether this step should pay to cache the article it is about to send.
   *
   * True when **any other step of this same job** renders the same article the
   * same way and asks the model to think about it at the same effort — which is
   * what `cacheArticleForStep` decides. A cache write costs 1.25x, so marking a
   * prefix nobody reads is a straight loss, and on the ordinary ingest path
   * (which now carries no article stage at all) nobody would.
   *
   * **"Any other", not "a later one".** It said later until 2026-09-03, and that
   * marked the step that writes the entry and never the one that reads it — a
   * request with no `cache_control` performs no lookup, so every batched pair
   * paid the premium and collected nothing. `cacheArticleForStep` has the story.
   *
   * Steps that do not read the whole article ignore this.
   */
  cacheArticle: boolean;
  /**
   * **Which capable model this step's calls go to** — the article's
   * High-powered AI setting, read by `runStep` (src/jobs.ts) from the article
   * row when the step starts. Required, so a step that makes a capable-tier call
   * has to pass it on and cannot quietly run Sonnet on a high-powered article.
   *
   * Per step rather than per job: flipping the switch mid-job moves the
   * *remaining* steps. Plan 260930f decisions 3–5.
   */
  power: ModelPower;
  /**
   * **This job asked to open the article before its structure is built** —
   * `JobStep.headingsFirst` (src/types.ts), handed on by `runStep` and present
   * on the `structure` step of a first import alone. Only `STEPS.structure`
   * reads it, and it does not take it on trust: it also asks the store whether
   * the article has ever been published.
   * docs/plans/261005j-open-the-article-before-structure-and-swap-the-real-tree-in-live.md.
   */
  headingsFirst?: true;
}

/**
 * What a step hands back when it is done: the line to show, and — once the step
 * has been converted — the artefacts it made.
 *
 * **`run` used to return a `string`, and the string is still here as `detail`.**
 * The rest is the seam this whole migration turns on:
 *
 * > A stage stops writing. It returns a product. A short commit afterwards
 * > writes the product, checks it, and finishes the step.
 *
 * On the filesystem store, which was the only one when this shape landed and
 * went on 2026-09-05, that bought nothing — there was no transaction to hold —
 * and that is exactly why the shape landed first, with nothing converted, so
 * the boundary existed before anything depended on it
 * (docs/plans/260827aa-delete-the-importer.md § D1a). Under Postgres it is the
 * difference between a step's artefacts, its postcondition and its completion
 * committing together or one at a time.
 *
 * **`parts` is optional in this type and required in practice.** Every step's
 * `run` returns a `ConvertedProduct`, below, where it is required, and the
 * session refuses a product without it at commit — because a stage that wrote
 * its own files during `run` and returned `{ detail }` alone would write
 * nothing into the draft, pass its postcondition against the artefacts the
 * draft carried forward, and report success. This looser type is what `commit`
 * accepts, so that the refusal is a runtime check as well as a compile-time
 * one. See `checkProduct` in src/store/session.ts.
 *
 * `stamp` is what the store records about this run, passed straight to `write`.
 * It is separate from `parts` because the store keeps it apart from the
 * artefact, on the step's run row. (On the filesystem store, until 2026-09-05,
 * the stamp was a field *inside* the artefact and the argument was checked
 * against it rather than stored.)
 */
export interface StepProduct {
  /** One line about what happened, kept on the finished step and shown to the reader. */
  detail: string;
  /** The artefacts this run made, for the commit to write. The commit refuses a product without them. */
  parts?: ArtifactParts;
  /** What the store should record about this run. */
  stamp?: StepStamp;
}

/**
 * What a **converted** step returns: the same product, with `parts` required.
 *
 * This is finding 3 of the D1a review made static. The runtime guard in
 * `checkProduct` (src/store/session.ts) refuses an absent `parts`, and this is
 * the same refusal at compile time, so a new stage cannot reach the runtime
 * guard by accident.
 *
 * **Every step, with no way round it since 2026-10-07.** There was a list of
 * step names allowed to return no `parts` because they still wrote their own
 * files inside `run` (`LEGACY_UNCONVERTED_STEPS`), and `run`'s return type was
 * conditional on it. It emptied on 2026-08-31, when the last of the thirteen
 * steps was converted (docs/plans/260831b-finish-the-database-move.md § Stage 2),
 * and was kept empty on purpose, on the argument that *an empty list is the
 * strongest the rule has ever been; an absent one is no rule at all*. That
 * argument was about the refusal, and the refusal is what stayed: it is
 * unconditional in the type here and in `checkProduct`. What went is the way
 * to opt out of it, whose last reader was the filesystem session
 * (docs/plans/261007e-seventh-sweep-pipeline-tidy-one-successor-rule-and-the-dead-filesystem-session.md).
 * GPT Sol's rule is unchanged: the unsafe answer must never be the one you get
 * by doing nothing.
 */
export interface ConvertedProduct extends StepProduct {
  parts: ArtifactParts;
}

export interface PipelineStep<N extends StepName = StepName> {
  name: N;
  /** Present tense, naming the actual thing — "Fetching the page", never "Loading". */
  label: string;
  /**
   * **What** this step produces — the kinds of thing it makes
   * (src/store/artifacts.ts), with the `ArtifactStore` deciding where they go.
   *
   * A step counts as done when **all** of them are readable, which is the only
   * safe reading for the two steps that make more than one: `extract` makes the
   * HTML and the metadata, `structure` the tree, the labels and its copy of the
   * blocks. Checking only the first would let a crash between the two writes
   * leave a step that reports itself finished with half its output, and the
   * stage after it would consume the missing half.
   *
   * **For most steps this is still an existence check, not a correctness
   * check** — unless the step supplies `isDone` below. See the honest account of
   * the gap in
   * docs/project/ingest-queue.md#idempotent-is-the-goal-this-is-a-step-towards-it.
   *
   * **An `outputs(ctx): string[]` stood beside it until 2026-09-05**, saying the
   * same list as repository paths, and the pair existed so the swap to kinds
   * could be checked against the old declaration before anything depended on it
   * (docs/plans/260826e-postgres-storage-implementation.md § The order). The
   * paths went with the filesystem store; `produces` is the whole declaration
   * now, and `assertProduced` reads it through the store.
   */
  produces: readonly ArtifactKind[];
  /**
   * Optional: what stamp would this step write if it ran right now?
   *
   * The **currency** half of "is this step done", and the replacement for the
   * three near-identical `…IsCurrent` functions. The store reads the recorded
   * stamp (`stampFor`); this says what it ought to be; `sameStamp` compares
   * them once, in one place, instead of the same three lines living in
   * src/article-thread.ts and src/glossary.ts.
   *
   * `null` means *we cannot tell* — the blocks it would be hashed against are
   * not readable — and that answers not-current. The safe way to be wrong here
   * is a model call; the other way round is a stale artefact served for ever.
   *
   * Adding one to `structure` or `arc` is now four lines rather than a whole
   * function, which is the point. Neither has one yet, and the interface says
   * so out loud rather than letting bare existence look like freshness.
   */
  stamp?(ctx: StepContext, store: ArtifactReads): Promise<StepStamp | null>;
  /**
   * Optional: is this step's artefact not merely present but **current**?
   *
   * Existence is the default because it is all most steps can afford to check.
   * It is also not what "cached" means, and the difference is a
   * [silent success](docs/reusable/silent-success.md) waiting to happen: a
   * `thread.json` describing last week's text is *present*, so the step skips,
   * reports "already done", and the reader gets a thread about an article that
   * has since changed — with a green tick over it.
   *
   * A step that can answer the real question answers it here. `thread` does,
   * by comparing the `sourceHash` it stored against the blocks as they are now, plus
   * its prompt version and model id — which is exactly what
   * architecture.md#storage has always specified for a cached artefact and what
   * nothing had implemented.
   *
   * Kept optional, and kept out of `produces`, on purpose: this is the only
   * place in the interface that can read an artefact's *contents*, so a step
   * that gets it wrong burns a model call every run. Adding one is a deliberate
   * act. `assertProduced` reads `produces` instead, because "did you write it"
   * stays a separate question from "was it worth writing".
   *
   * The thread uses `stamp`, like its generated siblings. `blocks` and
   * `structure` still use this hook to ask questions a provenance stamp cannot
   * answer: whether the HTML would produce the same blocks, and whether the
   * tree is a stand-in.
   */
  isDone?(ctx: StepContext, store: ArtifactReads): Promise<boolean>;
  /**
   * **This step's paid work must not be bought twice by one job.** A later
   * lease window of the same job — after a lapse (`settleExpired`) or the
   * claimant's own deadline (`pauseForDeadline`) — refuses to begin it again
   * and fails it with `PAID_STEP_NOT_REPEATED`, rather than re-running it from
   * the start. A reader's Retry is a new job, and runs it.
   *
   * For work that is dear, cannot be checkpointed and cannot be fetched back
   * once its process has died: `reception`'s web search, 15–20 cents a call. The
   * marker is the job row's `paid_step_begun` (`JobStore.beginPaidStep`), and
   * `runStep` (src/jobs.ts) is the one reader.
   * docs/plans/261009l-a-requeued-job-does-not-buy-the-debate-search-again.md.
   *
   * A step whose purchase comes after a hand-back of its own marks that
   * purchase instead, through `StepContext.beginPaidWork` — `illustrated`'s
   * plates (plan 261009o).
   */
  oncePerJob?: true;
  /**
   * Do the work, and hand back what was done — see `StepProduct`.
   *
   * **It returned the one-line summary as a bare `string` until 2026-08-29.**
   * Now that line is `product.detail` and the product has room for the
   * artefacts as well, so that a converted stage can stop writing and let the
   * commit after it do the writing inside one transaction. Nothing is converted
   * yet: all nine still write their own files and return `{ detail }` alone.
   *
   * **The store is `ArtifactReads`, not the whole store, and it has no default.**
   * Read-only because this half runs *outside* the commit and a write from here
   * would land outside the transaction that is supposed to hold the step
   * together. No default for the reason `stepIsDone` gives at length: a default
   * lets a Postgres caller that forgot it compile cleanly and get a confident
   * answer about the filesystem. Only `blocks` reads it today, because stage 3
   * is the only stage whose *previous output* is an input it cannot do without
   * (docs/project/block-ids.md); the two stages with the same shape, `glossary`
   * and `ideas`, are the next piece of work and this is the seam they take.
   *
   * **`checkpoints` is the third argument and not a field of `ctx`**, and the
   * reason is the same as `store`'s: `ctx` also reaches `stamp` and `isDone`,
   * neither of which may buy anything, and a capability that only the
   * run phase has should only be reachable from the run phase. Two of the
   * thirteen steps use it — `extract`, for a PDF's per-chunk transcriptions, and
   * `structure`, for the nav-label batches — and both hand it straight down to
   * the stage rather than reading it here.
   *
   * **Required, with no default.** A stage handed nothing checkpoints nothing,
   * which is a run that costs money and reports success — so a caller with no
   * article to key on passes `nullCheckpointStore()` and says so out loud.
   * src/store/checkpoints.ts.
   */
  run(
    ctx: StepContext,
    store: ArtifactReads,
    checkpoints: CheckpointStore,
  ): Promise<ConvertedProduct>;
}

/**
 * The `blocks` step's `isDone`: three reads, and the question itself is
 * `blocksAreWhatTheirHtmlProduces` (src/blocks.ts), where the reasoning is.
 * The Metadata page asks the same function (src/store/pg.ts § `case "blocks"`),
 * so the two cannot answer differently about one revision.
 */
async function blocksMatchTheirHtml(ctx: StepContext, store: ArtifactReads): Promise<boolean> {
  const file = await store.read(ctx.slug, "blocks", "blocks");
  const stamped = await store.read(ctx.slug, "blocks", "stampedHtml");
  /* Stage 2's output, named through `BLOCKS_INPUT_HTML` rather than spelled
     again, so this can never end up asking about a different document than the
     one stage 3 consumes. A missing one answers **not current** rather than
     "nothing to compare against": a `blocks` artefact whose input has gone is
     precisely the state this exists to refuse to call finished. */
  const extracted = await store.read(ctx.slug, "extract", BLOCKS_INPUT_HTML);
  return blocksAreWhatTheirHtmlProduces(extracted, stamped, file?.blocks);
}

/**
 * The `structure` step's `isDone`: **a published stand-in tree still needs
 * replacing.** A first import that opened early published a tree cut from the
 * headings, with a finished run row and the right blocks hash — both real, and
 * both copied into the draft of the job that is meant to replace it. Without
 * this that job finds its artefacts present and current, skips, and the real
 * tree never arrives, under a green tick (docs/reusable/silent-success.md).
 * A marked import that has not published yet has finished its structure work:
 * retaining that stand-in lets a handed-back claim resume at assets instead
 * of rebuilding the same tree and consuming its next step's window again.
 *
 * It narrows presence and never widens it (`stepIsDone` asks `has` first). The
 * Metadata page does not ask this function and goes on calling the stand-in
 * current for those seconds, which the plan accepts.
 * docs/plans/261005j-open-the-article-before-structure-and-swap-the-real-tree-in-live.md.
 */
async function structureIsNotAStandIn(ctx: StepContext, store: ArtifactReads): Promise<boolean> {
  if (!awaitingStructure(await store.read(ctx.slug, "structure", "tree"))) return true;
  return ctx.headingsFirst === true && !(await store.hasEarlierBlocks(ctx.slug));
}

/**
 * **Does this step read the article's structure**, so that it must not run on
 * a stand-in tree? By position: every step after `structure` in `STEP_ORDER`,
 * other than `assets`, which reads the blocks alone. A rule rather than a
 * list, so a step added after `structure` is covered without anyone
 * remembering to add it. `runStep` (src/jobs.ts) is what refuses.
 * docs/plans/261005j-open-the-article-before-structure-and-swap-the-real-tree-in-live.md.
 */
export function needsRealStructure(step: StepName): boolean {
  return step !== "assets" && STEP_ORDER.indexOf(step) > STEP_ORDER.indexOf("structure");
}

/**
 * The clause the `structure` step's `detail` carries about where its tree came
 * from, shown on the reader's progress card. Empty for one model answer.
 *
 * Exhaustive over `StructureSource`, and that is the point of it being a
 * function: until 2026-10-05 it was a ternary whose last arm was *every other
 * headings reason*, so a new reason would have told the reader that a section
 * was too long to label when nothing of the kind had happened (GPT Sol, F7 of
 * docs/plans/261005j-open-before-structure-plan-review-sol.md).
 */
export function structureSourceDetail(source: StructureSource): string {
  if (source.by === "model") return "";
  if (source.by === "slices") {
    /* A run that only finished on a second ask says so: one that became
       common would otherwise read as an ordinary success (plan 261005j, 1a).
       The parts by their number, and the root call as "the top line", the
       words `SLICES_FAILED_WORDS` already uses for it. */
    const what = [
      ...(source.secondPass > 0 ? [String(source.secondPass)] : []),
      ...(source.rootAskedTwice ? ["the top line"] : []),
    ];
    const twice = what.length > 0 ? ` (${what.join(" and ")} asked for twice)` : "";
    return `, read in ${source.slices} parts${twice}`;
  }
  switch (source.reason) {
    case "answer-too-long":
      return `, from its headings (too long for one answer; ${SLICES_FAILED_WORDS[source.slicesFailed]})`;
    case "before-structure":
      return ", a first outline (the full structure follows)";
    default: {
      const unreachable: never = source;
      throw new Error(`unhandled structure source: ${JSON.stringify(unreachable)}`);
    }
  }
}

/*
 * `countBlocksIn` and `previousBlockCount` were here until 2026-08-28, and what
 * replaced them is worth a line where they stood.
 *
 * They counted blocks in the two `blocks.json` files on disk, so that the warn
 * in the `blocks` step could tell a first ingest (mint everything, correctly)
 * from a re-run that lost every id. Both halves were about to stop working at
 * once: with the artefacts in Postgres there are no files, the count is 0, and
 * `previousBlocks > 0` — the clause that keeps a first ingest quiet — keeps
 * *every* ingest quiet. The warning would have gone silent at the exact moment
 * it became true, which is docs/reusable/silent-success.md in one line.
 *
 * The replacement is not a better count. It is `previousBlocksFrom` and
 * `assertIdsCarried` in src/blocks.ts: the baseline comes from the store, and
 * losing it throws instead of warning. See
 * docs/plans/260827aa-delete-the-importer.md § Three stages carry identity in a file.
 */

/**
 * Has this step already produced everything it produces, and is what it
 * produced still current?
 *
 * Two questions, asked in that order, and the order matters: the artefacts must
 * be there whatever else is true, so presence runs first and a freshness check
 * only ever narrows the answer. It can never declare a missing artefact fine.
 *
 * **Presence is the store's answer now, and the store parses.** This used to be
 * `access()` over `outputs(ctx)` — pure existence — and that is how a
 * half-written file reported its step finished. A `writeFile` killed midway
 * leaves a file that exists and will not parse; the step skipped, and the stage
 * after it consumed half a JSON document (docs/reusable/silent-success.md).
 * Five steps were exposed and three were not, purely because the three had an
 * `isDone` that happened to parse on its way to asking a different question.
 * tests/pipeline-artifact-store.test.ts is that bug, one case per step.
 *
 * All of them, never any of them — `extract` writes the HTML *and* `meta.json`,
 * and a crash between the two must not report a finished step.
 *
 * **A run that started and never finished is not done, whatever it wrote.**
 * This is asked first and it is not the same question as presence. Per-file
 * atomic renames are not atomicity across a step: `extract` writes two
 * artefacts and `structure` writes three, so a rerun that replaces one of them with a
 * perfectly valid new one and then dies leaves every path present and parsing,
 * describing two generations at once. No amount of looking at the files can
 * tell, which is why the store records the *attempt* as well as the output —
 * `beginStep` / `finishStep`, and `revision_step_runs.status` once this is
 * Postgres. Found by review, 2026-08-26.
 *
 * **The `store` argument is required, and used to have a default.** A default
 * meant a Postgres caller that forgot it compiled cleanly and got a confident
 * answer about the filesystem — the silent-success shape this seam exists to
 * remove, sitting inside the seam. There is no correct value to fall back to,
 * so there is no fallback: src/jobs.ts passes the pipeline's store, and
 * src/api.ts passed its own because the metadata page fell back to the
 * `example/` fixture.
 */
export async function stepIsDone(
  step: PipelineStep,
  ctx: StepContext,
  store: ArtifactReads,
): Promise<boolean> {
  if (await store.interrupted(ctx.slug, step.name)) return false;
  if (!(await store.has(ctx.slug, step.name, step.produces))) return false;
  if (step.stamp) {
    const expected = await step.stamp(ctx, store);
    if (!expected) return false;
    return sameStamp(await store.stampFor(ctx.slug, step.name), expected);
  }
  return step.isDone ? await step.isDone(ctx, store) : true;
}

/*
 * **`inputHashFor` used to live here** — the blocks hash a stamped stage would
 * be written against today, `hashBlocks` over stage 4's `blocks.json` — and it
 * is gone as of 2026-09-06 because its last caller stopped wanting it.
 *
 * That caller was `assets`, and the reason it stopped is worth keeping: a
 * blocks hash covers `id`, `text`, `role` and `treatment` and **not**
 * `block.html` (src/source-hash.ts), so it could not see a PDF figure marker
 * arrive. The step now stamps `assetsInputHash` (src/collect-assets.ts), which
 * hashes what it actually consumes. Everything else stamped through this
 * function had already moved to `articleInputHash` below on 2026-08-31, for a
 * version of the same complaint.
 */

/**
 * The fingerprint an **article-reading** stage would be written against today:
 * the blocks, the tree and the metadata head.
 *
 * The three inputs every prompt in this half of the pipeline actually consumes —
 * `articleFingerprint` in src/source-hash.ts says which fields and why. Used by
 * `glossary`; the thread, `arc`, `ideas` and `sketch` call their own
 * stage's `inputFingerprint`, which is the same function under a name that
 * belongs to the stage.
 *
 * **Until 2026-08-31 those stamped `inputHashFor` above**, so the
 * sections could be re-cut or the extracted title changed and all three went on
 * reporting themselves current. Nothing showed, because the pipeline's artefact
 * reads answer `null` today and the step re-runs regardless — the fault arrives
 * with the reads that make it work. docs/plans/260831b-finish-the-database-move.md
 * § stage 1; docs/reusable/silent-success.md.
 *
 * `null` is *"we cannot tell"* for the blocks and the tree alike. **The metadata
 * is not one of those cases**: every one of these stages tolerates a missing
 * `meta.json` on purpose, so "no meta" is a legitimate input and the fingerprint
 * hashes it as one.
 */
async function articleInputHash(ctx: StepContext, store: ArtifactReads): Promise<string | null> {
  const file = await store.read(ctx.slug, "structure", "blocks");
  const tree = await store.read(ctx.slug, "structure", "tree");
  if (!file?.blocks || !tree) return null;
  const meta = await store.read(ctx.slug, "extract", "meta");
  return articleFingerprint(file.blocks, tree, meta ?? null);
}

/**
 * Did the step that just returned actually write what it says it writes?
 *
 * `produces` is otherwise only a hint about skipping, and a hint is exactly the
 * kind of thing that drifts from the `run()` beside it without anything
 * failing. Checking it as a postcondition turns the list into a claim the step
 * has to keep — a stage that returns happily having written nothing is caught
 * here rather than three stages later, where the symptom is a missing file and
 * no clue about which step should have made it.
 *
 * **Through the store, and the store's rules, since 2026-08-26.** This used to
 * `access()` each path in `outputs`, so a malformed artefact or one over the
 * size ceiling this store can read back passed, and the job was marked done.
 * Asking the store closes that: if the postcondition passes, every artefact the
 * step declares is at least readable.
 *
 * **It still cannot tell that *this run* wrote them.** A forced stage that
 * returns having quietly left one old output untouched passes here, because an
 * old readable artefact reads exactly like a new one — and this does not run
 * `stamp` or `isDone` either, so for `blocks` it does not ask whether the HTML
 * carries the ids. An earlier version of this comment claimed the untouched-old
 * case was caught; a review found it was not. Closing it properly means one
 * validation used both after a run and at the skip decision, which is
 * docs/plans/260826e-postgres-storage-implementation.md § Step 11 half B, stage 5.
 */
export async function assertProduced(
  step: PipelineStep,
  ctx: StepContext,
  store: ArtifactReads,
): Promise<void> {
  const missing: ArtifactKind[] = [];
  for (const kind of step.produces) {
    if ((await store.read(ctx.slug, step.name, kind)) === null) missing.push(kind);
  }
  if (missing.length > 0) {
    throw new Error(`${step.name} finished without writing ${missing.join(" or ")}`);
  }
}

/**
 * Is there an article under this slug at all?
 *
 * **Separate from `urlForSlug` because an uploaded article has no URL**, so
 * asking for one and reading `undefined` as "nothing here" would hand the next
 * upload of a file with the same name the same directory — and every step would
 * find its artefact, skip, and report a row of successes over somebody else's
 * document. The same silent success `freeSlug` was written against, arriving
 * through the one door that function does not watch.
 *
 * ## Why it asks Postgres, since 2026-08-30
 *
 * It used to read `data/<slug>/meta.json` and nothing else. On Vercel that
 * directory is empty on every fresh invocation — `/tmp` is per-instance and
 * was scoped to one job by src/store/data-root.ts (deleted 2026-09-05) — so
 * this answered **"no article exists" for every slug in the library**, and so
 * did `urlForSlug`. What that
 * costs, traced from `freeSlug` (src/jobs.ts) through `onShelfOrInFlight`:
 *
 * 1. `freeSlug` believes the slug is unclaimed and hands it out.
 * 2. The pipeline runs, and is paid for.
 * 3. The job settles, and `publishRevisionIn` (src/store/pg-revisions.ts)
 *    resolves the slug through `ownedSlug`, so it lands on the article that was
 *    **already there**.
 * 4. Different owner ⇒ nothing is found and the publication refuses, at the
 *    end, after the money.
 * 5. **Same owner ⇒ that article's current revision is moved to the document
 *    just fetched**, and every write reports success.
 *
 * Case 5 is silent data loss, and it is what asking the live store fixes. Steps
 * 3–5 were `importArticle` (src/store/import.ts) until that file was deleted on
 * 2026-09-01, and it was worse: it deleted and reinserted the article's reader
 * state as well — comments, chat threads, saved searches, glossary lookups. The
 * importer has gone; the collision it made expensive has not.
 *
 * ## Owner-scoped, deliberately, and what that leaves open
 *
 * The Postgres branch asks for **the current owner's** articles, not for
 * anybody's, via `ownedSlug` (src/store/owned-slug.ts). `slugIsTaken`
 * (src/store/slug-is-taken.ts) is the sanctioned *global* boolean and is not
 * what these want, because of what happens next door: `urlForSlug` returns a
 * URL, so a global version of it would hand the caller **another owner's source
 * URL** while resolving a collision. GPT Sol: *"Do not expose another owner's
 * URL while resolving the collision."*
 *
 * So this closes the **destructive** case — same owner, reader state
 * overwritten. The **wasteful** one it used to leave open, two owners racing
 * for one free slug (case 4 above), went on 2026-08-31 by another route: every
 * new slug ends in a random short id (src/ingest.ts § `slugWithShortId`), so
 * two owners who paste one address are given two slugs and never want the same
 * one. A slug somebody else holds is refused where the article row is created,
 * before any step runs (`lockOrCreateArticle`, src/store/pg-revisions.ts).
 *
 * **Broader than `meta.json` was**, and in the safe direction: this is true as
 * soon as the article row exists, which is before the first revision is
 * published. A slug with a row under it is spoken for, and saying otherwise is
 * the failure this function exists to prevent.
 *
 * **There was a filesystem branch here until 2026-09-05**, reading `meta.json`
 * out of the filesystem store's `data/<slug>`. It is gone with the flag, and
 * with it the one way this function and `contextPaths` could disagree about
 * where `data/` is: they were called one line apart in `slugIsSpokenFor`
 * (src/jobs.ts), and with a data-root override set, one read `meta.json` out of
 * one tree and the other `raw.json` out of another with no way to notice.
 * `contextPaths` itself went the same day — see where it stood, below.
 */
export async function articleExists(slug: string): Promise<boolean> {
  return (await ownedArticle(slug)) !== undefined;
}

/**
 * The current owner's article row for this slug, with its published revision's
 * URL if it has one — one query, so the two functions above cannot disagree.
 *
 * `undefined` means no such article *for this owner*. The URL is `null` for an
 * upload (which has no address) and for an article whose first extraction has
 * not been published yet, and those two are the same answer to the only
 * question `urlForSlug` is asked: there is no address to compare against.
 *
 * **A left join, so an article with no published revision still counts as
 * existing.** An inner join would have made `articleExists` false for a slug
 * whose ingest crashed after the row was created, which is precisely the state
 * where handing the slug out again does damage.
 */
async function ownedArticle(slug: string): Promise<{ url: string | null } | undefined> {
  const rows = await getDb()
    .select({ url: articleRevisions.finalUrl })
    .from(articles)
    .leftJoin(articleRevisions, eq(articleRevisions.id, articles.currentRevisionId))
    .where(ownedSlug(slug))
    .limit(1);
  return rows[0];
}

/**
 * A label for a step, given how this job is getting its document.
 *
 * Only the acquisition step has two of them, and the reason it needs two is
 * that "Fetching the page" is a false statement about an upload — there is
 * nothing to fetch and no page. A reader watching a row that says it is
 * fetching, when the file came off their own disk, learns something untrue
 * about where their document went.
 */
export function stepLabel(name: StepName, upload: boolean): string {
  return name === "fetch" && upload ? "Checking the file" : STEPS[name].label;
}

/**
 * The source URL for a slug. Undefined if there isn't one yet.
 *
 * **The question `freeSlug` actually asks**, through `onShelfOrInFlight`
 * (src/jobs.ts): given a slug somebody wants, what address is already under it,
 * so that `urlKey` can decide whether the two are one article. Answering
 * `undefined` when there *is* an article is what makes the pipeline overwrite
 * it — see `articleExists` above for the whole chain, for why the Postgres
 * branch is owner-scoped, and for the cross-owner case this deliberately does
 * not fix.
 *
 * This is the **published** revision's `final_url`, which is the same column
 * every other reader treats as `Meta.url` (src/store/pg.ts § `metaFrom`). A run
 * still in flight has no published revision and so no answer here; `activeFor`
 * is what covers that, and `onShelfOrInFlight` already asks it second.
 *
 * The `meta.json` branch beside it went with the flag on 2026-09-05.
 */
export async function urlForSlug(slug: string): Promise<string | undefined> {
  return (await ownedArticle(slug))?.url ?? undefined;
}

/*
 * **`contextPaths(slug)` stood here until 2026-09-05.** It returned
 * `data/<slug>` and `output/<slug>.html`, `src/jobs.ts` called it on every step
 * of every job to fill `StepContext.dir` and `htmlFile`, and by the end nothing
 * read the answer: the last consumers were the `outputs` closures, which went
 * with it. Proved before deleting rather than after, by making it return
 * `/nonexistent` and watching ten pipeline, job and session suites — 86 tests —
 * stay green.
 *
 * Nothing replaces it. Where an article's artefacts live is the
 * `ArtifactStore`'s business and no step's, which is the seam
 * docs/project/architecture.md § Stage ownership describes.
 */

/**
 * The URL a step needs, or a clear error rather than a fetch of `undefined`.
 *
 * `ours`, because a retry cannot find a URL that is not there. `retryJob`
 * (src/jobs.ts) copies `old.url` when there is one and `enqueue` otherwise
 * reads `meta.json` — the two places this already looked — so the second
 * attempt asks the same two questions and gets the same two answers.
 *
 * `ours` rather than `blocked`: nothing refused anything, this installation
 * simply has an article with no address recorded for it.
 */
function requireUrl(ctx: StepContext): string {
  if (!ctx.url) {
    throw stageFailure("ours", {
      generic: `No source URL for "${ctx.slug}". Its meta.json has none, and none was given.`,
    });
  }
  return ctx.url;
}

/**
 * **The page cap, enforced in stage 1** — one policy, called from the two places
 * the queue's acquisition step has PDF bytes for the first time.
 *
 * *The queue's*, and the qualifier is load-bearing ⟨Sol, 2026-09-04⟩. It used to
 * be that the stage CLIs did not come through here at all. Half of that is now
 * false and half is still true: `npm run ingest` — which replaced `npm run fetch`
 * on 2026-09-05 and which drives this very queue — is counted like any other
 * ingest, while `npm run eval:pdf-read` still keeps the original before
 * `runPdfExtract` counts anything. That exemption is deliberate: it is the PDF
 * extraction-quality tool, somebody at a keyboard spending their own attention,
 * and it cannot reach a reader's job. So "no PDF reaches storage uncounted" is
 * still a statement about the queue and not about the repo — with one fewer
 * exception than it had.
 *
 * Greg asked for the refusal to arrive in seconds rather than after a job card
 * has been running (docs/plans/260903k-pdf-page-cap-refused-with-no-reason-given.md
 * § Stage 4). It used to happen in stage 2, inside `pass0`.
 *
 * **Why two call sites rather than one shared seam after acquisition.** By the
 * time `acquireUpload` returns it has stored the canonical bytes and settled the
 * upload `verified` — and `verified` is terminal (src/source.ts § `NEXT`), so a
 * refusal on the far side of that line cannot mark the record `rejected` and the
 * reason is lost. That is the race `acquireUpload`'s own `refuse` comment
 * describes. And a fetched `.pdf` address never goes through `acquireUpload` at
 * all, so the upload half alone enforces nothing for half the origins. What is
 * duplicated is one call; the policy is here.
 *
 * **Not `pass0`.** That walks every page calling `getTextContent` — stage 2's
 * work, and 3.7–6.9 s of it on a real 144-page paper. `countPdfPages` reads the
 * page tree and walks away in tens of milliseconds, and shares its comparison
 * with `pass0`'s own guard so the two limits cannot drift
 * (src/pdf.ts § `refuseTooManyPages`).
 *
 * **A file pdf.js says it cannot read is not refused here — and only that.** The
 * cap is a cost gate, not a validity one: a malformed or password-protected PDF
 * fails in `pass0`, in the step whose sentence is about extracting, and forcing
 * it into the step whose sentence is about fetching would tell the reader
 * something untrue about where their document went. `pdfIsUnreadable`
 * (src/pdf.ts) is the whole of that judgement, and its comment carries the one
 * file shape it deliberately does not cover.
 *
 * **Everything else rethrows**, and the first draft of this did not. ⟨Sol,
 * 2026-09-04⟩ A bare `catch {}` around the counter also swallows a failed
 * dynamic import, a worker that would not start, a pdf.js regression and a
 * programmer error — and every one of those would leave the cap silently not
 * gating while the document went to storage. A gate that quietly stops gating
 * is docs/reusable/silent-success.md in its purest form, and the narrow catch is
 * the difference between "this file is not readable" and "the counter is
 * broken".
 *
 * `mark` is how the upload half records the refusal on its own row before the
 * throw unwinds the step. The fetched half has no record to mark.
 *
 * **The whole context rather than the slug**, since 2026-09-04, and the reason
 * is `ctx.signal`: this opens a stranger's file in our own process, and the
 * claimant's self-abort at 740 s is the only bound on how long that may take.
 * The first version took a slug and passed no signal, so the deadline could not
 * reach pdf.js at all ⟨GPT Sol⟩ — see `countPdfPages`.
 */
async function refuseAnOverlongPdf(
  ctx: StepContext,
  bytes: Uint8Array,
  mark?: () => Promise<boolean>,
): Promise<number | null> {
  const slug = ctx.slug;
  let pages: number;
  try {
    pages = await countPdfPages(bytes, ctx.signal);
  } catch (err) {
    if (!pdfIsUnreadable(err)) throw err;
    /* `warn`, not `debug`: production runs at `info`, so a debug line here would
       be exactly the reassuring comment that reports nothing. The class name and
       nothing else — no message, because that is a stranger's file talking
       (docs/project/logging.md). */
    plog.warn(
      { slug, step: "fetch", why: (err as Error).name },
      `page count: ${slug} would not open`,
    );
    /* No count, so nothing to price: `pass0` refuses this file in stage 2
       before any model call, which is what makes one slot safe here. */
    return null;
  }
  try {
    refuseTooManyPages(pages, MAX_PAGES);
    /* **The count goes back** so the caller can price it (plan 261020b): one
       slot per 50 pages, through `priceTheDocument` below. */
    return pages;
  } catch (err) {
    if (!(err instanceof TooManyPages)) throw err;
    /* **Awaited before the throw**, for the reason `acquireUpload`'s `refuse`
       gives at length: a fire-and-forget mark races the unwind, and the state
       machine never reaches the terminal state that stops a pointless re-run.

       **And its answer is read.** `rejectUpload` returns `false` rather than
       throwing when the row will not move, and the one way that happens here is
       a record already `verified` — a first count that failed transiently,
       followed by one that did not. The job still fails with the right sentence;
       what is left behind is a `verified` upload for a document we refuse to
       read, and it is worth being able to find that rather than inferring it.
       ⟨Sol, 2026-09-04⟩ */
    if (mark && !(await mark())) {
      plog.warn(
        { slug, step: "fetch", pages: err.pages },
        `page count: ${slug} is over the cap but its upload record would not move`,
      );
    }
    /* `{ authored }`: `pages` is `doc.numPages` off pdf.js's page tree and the
       limit is our own constant. Two numbers, and the rest is fixed prose. The
       reader's sentence is `pdfTooManyPages`; this one is for the log, and says
       where to go if you are here to tune the cap. */
    throw stageFailure(pdfTooManyPages(err.pages, err.limit), {
      authored:
        `This PDF has ${err.pages} pages and the limit is ${err.limit}. That is a cost cap, ` +
        `not a technical one — see docs/plans/260826c-pdf-ingestion.md.`,
    });
  }
}

/**
 * **The page count of the raw source this fetch is about to replace** — what
 * rule 4 of plan 261020b compares a re-run against. The manifest's own count
 * when it has one; for a manifest written before 2026-10-20, its stored bytes
 * counted with `countPdfPages`. Null for no previous source, or one that was a
 * web page, which counts as one slot either way.
 *
 * **Outside any lock**, by construction: it is called before the reprice opens
 * its transaction, and it reads Storage. A count that cannot be had is null,
 * which makes the comparison fall back to the article's charged rows — the
 * direction that refuses rather than lets through.
 */
async function previousSourcePages(ctx: StepContext, store: ArtifactReads): Promise<number | null> {
  const previous = await store.read(ctx.slug, "fetch", "raw");
  if (previous === null || previous.kind !== "pdf") return null;
  if (previous.pages !== undefined) return previous.pages;
  try {
    return await countPdfPages(await readRawBytes(previous, { slug: ctx.slug }), ctx.signal);
  } catch (err) {
    ctx.signal.throwIfAborted();
    plog.warn(
      { slug: ctx.slug, step: "fetch", why: err instanceof Error ? err.name : typeof err },
      `page count: ${ctx.slug}'s previous source could not be counted`,
    );
    return null;
  }
}

/**
 * **Charge a PDF its slots, once stage 1 has counted it** — one slot per 50
 * pages (plan 261020b) — or refuse it, before the raw is written or an upload
 * promoted, so a refusal leaves nothing paid begun and an upload `claimed`
 * for Retry.
 *
 * Returns the warning the step's stored detail should carry, or null: a PDF
 * over 50 pages, charged against a reservation, says so and carries on
 * (Greg: *"don't block - just let them know"*). An administrator, a minimal
 * paper and a re-run are charged nothing here and are told nothing. Nothing at
 * all happens where no claim is pricing (a command line, a test).
 */
async function priceTheDocument(
  ctx: StepContext,
  store: ArtifactReads,
  pages: number | null,
): Promise<string | null> {
  if (pages === null || !ctx.priceFetchedPdf) return null;
  /* Only a document heavier than one slot can be heavier than what a re-run
     is allowed; one slot needs no previous count, and no Storage read. */
  const previous = slotsForPages(pages) > 1 ? await previousSourcePages(ctx, store) : null;
  const priced = await ctx.priceFetchedPdf(pages, previous);
  switch (priced.kind) {
    case "unpriced":
    case "minimal":
      return null;
    case "priced":
      return priced.slots > 1 ? longPdfUses(priced.pages, priced.slots) : null;
    case "refused": {
      const { refusal } = priced;
      throw stageFailure(
        longPdfQuotaReached({
          pages: priced.pages,
          slots: priced.slots,
          slotsLeft: priced.slotsLeft,
          ...(refusal.shareToMakeRoom === undefined ? {} : { shareToMakeRoom: refusal.shareToMakeRoom }),
        }),
      );
    }
    case "refused-rerun":
      throw stageFailure(pdfGrewOnRerun(priced.pages, priced.slots, priced.paidSlots));
    case "unavailable":
      throw stageFailure(BILLING_NOT_AVAILABLE);
    default: {
      const never: never = priced;
      throw new Error(`unhandled pricing ${JSON.stringify(never)}`);
    }
  }
}

/** The step's detail, with a long PDF's warning after it when there is one. */
function withWarning(detail: string, warning: string | null): string {
  return warning === null ? detail : `${detail}. ${warning}`;
}

/**
 * A text, Markdown or Word upload as the page it becomes, in the shape
 * `decodeHtml` returns — or the upload refused, when the bytes are not the
 * format the name claimed. src/upload-convert.ts.
 */
async function convertedText(
  format: ConvertedFormat,
  bytes: Uint8Array,
  filename: string,
  refuse: () => Promise<never>,
): Promise<{ text: string; encoding: string | null }> {
  const converted = (await convertUpload(format, bytes, filename)) ?? (await refuse());
  return { text: converted.html, encoding: converted.encoding };
}

/**
 * **Stage 1 for a file the reader gave us** — the verification the plan calls
 * `verify-source`, living inside the acquisition step rather than beside it.
 *
 * That placement is the whole point and it was a review finding:
 *
 * > My "write `raw.json` + `raw.pdf` from the blob store" floats outside the
 * > step list, which means it bypasses `beginStep`, `finishStep`, cancellation,
 * > retry and `assertProduced` — the exact machinery built to make interrupted
 * > work visible.
 * >
 * > — docs/plans/260826u-pdf-upload-and-storage.md, on GPT Sol's review
 *
 * So it is `fetch`'s other half. Same step name, same contract, same one output
 * (`raw.json`), and from stage 2 onwards nothing can tell which half ran.
 *
 * ## The order of the checks, and why the bytes move exactly once
 *
 *  1. **`head`** — cheap, and refuses an over-cap object before anything moves.
 *  2. **one `get`**, bounded by the same cap.
 *  3. **What the bytes we hold actually are** — `uploadedDocumentKind`, PDF or
 *     web page or neither. The bucket's MIME allowlist checked the type the
 *     *uploader claimed*; this checks the actual one, and they are different
 *     questions asked of different parties. It was a bare `%PDF-` test until
 *     2026-09-07, when a web page became a legal upload.
 *  4. **our SHA-256 against the browser's**, over that same copy. A mismatch is
 *     a refusal rather than a warning: the thing we are about to spend model
 *     money reading is not the thing the reader chose.
 *
 * Downloading once and doing 3 and 4 over that one copy is not an
 * optimisation — reading the object twice is the sequence content addressing
 * does not cover, because the grant is still live and the second read may not
 * be the bytes the first one verified.
 *
 * ## What it deliberately does not do
 *
 * **It does not delete the staging object.** Measured against the running
 * stack: deleting an object *re-arms* any grant still live over its key, so a
 * tidy-up inside the two-hour TTL races the browser it is cleaning up after and
 * can end with us having checksummed one document and extracted another.
 * Staging litter is swept later, after `SWEEP_GRACE_MS` — see src/source.ts.
 */
async function acquireUpload(
  ctx: StepContext,
  upload: JobUpload,
  /* For the raw source this replaces, which a re-run's price is compared with. */
  reads: ArtifactReads,
): Promise<{ manifest: RawManifest; detail: string }> {
  const record = await readUpload(upload.id);
  if (!record) {
    /* `ours`: the bytes may well be sitting in Storage perfectly intact, and
       there is nothing the reader can do about our having lost the note saying
       they are theirs. */
    throw stageFailure("ours", { generic: `No record of upload ${upload.id}.` });
  }

  /* **Awaited, not fired and forgotten.** The first version was `void
     rejectUpload(...)` followed immediately by a throw, which reads fine and
     races: the throw unwinds the step, the job fails with the right sentence,
     and the record is still `claimed` — so the *reason* an upload was refused
     is lost exactly when somebody comes looking for it, and the state machine
     never reaches the terminal state that stops a pointless re-run. Caught by
     the three refusal tests below, all of which asserted the record and not
     only the message. `Promise<never>`, so every call site has to `await` it
     and the compiler says so. */
  const refuse = async (reason: RejectReason): Promise<never> => {
    await rejectUpload(upload.id, reason);
    const failure = rejectionFailure(reason);
    /* The whole `ReaderFacingFailure`, not its two halves passed separately:
       `rejectionFailure` already wrote the reader a sentence per reason, and
       that sentence is what src/jobs.ts persists. src/job-failure.ts. */
    throw stageFailure(failure);
  };

  const store = blobStore();
  const key = stagingKey(upload.id);
  const info = await store.head(key);
  if (!info) await refuse("missing");
  if ((info as { bytes: number }).bytes > MAX_UPLOAD_BYTES) await refuse("too-big");

  ctx.report(upload.filename);
  const bytes = await store.get(key, { maxBytes: MAX_UPLOAD_BYTES, signal: ctx.signal });
  /* Absent between the `head` and the `get` — a sweep, or somebody with the
     service key. Rare, and it is still "that file never finished arriving" as
     far as the reader is concerned. */
  if (!bytes) await refuse("missing");

  const got = bytes as Uint8Array;

  /* **What is this?** — asked of the bytes, by the same function the URL half
     asks, and that sharing is the whole design of the 2026-09-07 change
     (docs/plans/260907b-upload-an-html-file-and-a-url-for-a-pdf.md). It was
     `looksLikePdf(got)` when a PDF was the only legal upload.

     The rule itself is `uploadedDocumentKind`'s, in src/fetch.ts beside the
     `sniffKind` it is built from — two calls that are two different questions,
     and its header is where they are argued. It is here rather than inline
     because `npm run ingest -- <file>` has to reach the identical answer, and a
     CLI that disagreed with the queue about what a file is would be a bug
     nobody could reproduce through the browser.

     **`??` rather than an `if`**, and it is the type system doing the work
     `refuse`'s `Promise<never>` was built for. An `if (kind === null) await
     refuse(…)` compiles and leaves `kind` still `DocumentKind | null` for the
     next forty lines, so every use of it needs a cast or a second check — and a
     cast here would be a claim that a refusal happened, which is the one thing
     nothing downstream could verify. This way the compiler knows. */
  const format = uploadedFormat(upload.filename, got) ?? (await refuse("not-a-pdf"));

  const sha256 = createHash("sha256").update(got).digest("hex");
  if (sha256 !== record.claimedSha256) await refuse("checksum-mismatch");

  /* **What is stored, as against what arrived.** Text, Markdown and Word are
     turned into a web page below and are a web page from then on — no third
     `DocumentKind`, and nothing after this step can tell them from an uploaded
     `.html` except by the filename on the manifest
     (docs/plans/261011j-upload-text-markdown-and-word-files.md). */
  const kind: DocumentKind = format === "pdf" ? "pdf" : "html";

  /* **After the hash, before the promotion**, and the position is the whole of
     it: three lines further down the record is `verified` and nothing can move
     it again. Not through `refuse` above, because that throws the *static*
     sentence for the reason and the reader wants the page count — the record
     takes the reason, the job takes the number. See `refuseAnOverlongPdf`.

     **Inside the PDF branch since 2026-09-07**, where the fetched half has
     always had it (`if (doc.kind === "pdf")` in the `fetch` step below). It was
     unconditional here only because every upload was a PDF; a web page has no
     pages to count, and `MAX_PAGES` is a statement about what transcription
     costs rather than about how long a document may be. */
  const pages =
    kind === "pdf" ? await refuseAnOverlongPdf(ctx, got, () => rejectUpload(upload.id, "too-many-pages")) : null;
  /* **Priced here, still before the promotion**: a refusal throws with the
     record still `claimed`, so a Retry once the allowance grows can promote it
     (plan 261020b). Not through `refuse`, which would reject the upload for
     ever over something that is not about the file. */
  const warning = await priceTheDocument(ctx, reads, pages);

  /* **The decoded string for a web page, the arrived bytes for a PDF** — the
     rule is `storedDocumentBytes`'s and this calls it rather than restating it,
     because stage 2 does `new TextDecoder().decode(bytes)` with no encoding
     branch on the strength of it. An upload path that stored the bytes it
     received would put a windows-1252 page's curly quotes into the reader's
     prose as replacement characters, with nothing raised and nothing logged.

     `decodeHtml(got, null)` — `null` rather than `claimed` above, and the
     difference is real: that argument is a *transport* encoding label, and a
     filename carries none. Passing `text/html` there would be handing the
     sniffer a charset claim nobody made. So the encoding comes from the BOM,
     then the document's own `<meta charset>`, then windows-1252 — which is what
     a browser does with a file off a disk too.

     **For a converted format the "decoded string" is the converter's page**,
     and a `.docx` mammoth cannot read is refused here with the same sentence as
     any other file whose inside is not what its name says. */
  const decoded =
    format === "pdf"
      ? null
      : format === "html"
        ? decodeHtml(got, null)
        : await convertedText(format, got, upload.filename, () => refuse("not-a-pdf"));

  /* **And the file itself, kept**, because it is the reader's (product-vision.md,
     principle 6) and the page above is only what we made of it. Under the
     arrived bytes' own hash — the `sha256` this manifest records and
     `article_revisions.raw_sha256` stores — with the extension of the format,
     so `raw_filename` and `raw_sha256` are enough to find it again. After the
     conversion, so a file we refuse is not kept; before the page is stored, so
     a page is never stored without its original. */
  if (format !== "pdf" && format !== "html") await storeRawSource(got, format);
  const storedBytes = storedDocumentBytes(
    decoded === null ? { kind: "pdf", bytes: got } : { kind: "html", text: decoded.text },
  );

  /* Promoted to a name that is a statement about its contents, and create-only.
     `already-there` is the dedup hit — two readers with the same paper — and it
     is a success rather than a collision.

     **Through `storeRawSource`, not `putIfAbsent` directly**, and the comment
     here used to end "the bytes at that key are these bytes, by construction,
     because the key is their hash". That is the reasoning `storeRawSource`
     exists to refute: something can be at a canonical name without anybody
     having deleted anything — a crashed write, a bad backfill, anybody with the
     service key — and believing the hit would mark this upload `verified`
     while the canonical object stays corrupt. Uploads were the one path still
     doing it the old way after the helper landed, which is the shape a shared
     helper is supposed to prevent. GPT Sol, 2026-08-27. */
  const { sha256: storedSha256, outcome: promotion } = await storeRawSource(storedBytes, kind);

  /* **Where an uploaded web page says it was saved from**, for an `.html` file
     only: a converted text, Markdown or Word file is a page we made, and its
     "head" is ours. A claim, checked by `savedSource` and never fetched —
     src/saved-from.ts, and `RawManifest.savedFrom` for why it is not `url`. */
  const savedFrom = format === "html" && decoded !== null ? savedFromInHtml(decoded.text) : null;

  const manifest: RawManifest = {
    kind,
    /* A restatement of `kind` rather than a path — nothing writes this file any
       more, and `RawManifest.file`'s own header says why the field stays. */
    file: kind === "pdf" ? "raw.pdf" : "raw.html",
    /* **No URL, and none invented.** `RawManifest` used to require two, which
       is exactly the assumption docs/plans/260826u-pdf-upload-and-storage.md § 5 warned
       would take the time. A `file://` or an `upload://…` here would have read
       as an address to everything downstream — `GET /api/source/:slug`,
       import/export, the metadata page — and none of them would have said
       anything. */
    origin: "upload",
    uploadId: upload.id,
    filename: upload.filename,
    ...(savedFrom === null ? {} : { savedFrom }),
    /* **Ours, not the browser's.** For a fetched document this field is the
       origin's own header verbatim; an upload has none, and the browser's claim
       on the PUT is not a header a server sent. So it records the type of the
       thing we decided it is — which is the same value `storeRawSource` just
       put the object in the bucket under. */
    contentType: CONTENT_TYPE[kind],
    encoding: decoded?.encoding ?? null,
    bytes: got.byteLength,
    sha256,
    /* **The two stored fields, which this path was writing to the bucket and
       then leaving out of the manifest.** `storeRawSource` above returns the
       digest it stored under and it was being discarded, so every uploaded
       document reached the Postgres artefact store naming no object and was
       refused outright (`NoStoredDocument`). Uploads were the one acquisition
       path still doing this after `writeRaw` was fixed — the same shape as the
       `putIfAbsent` bug two comments up, which is what a shared helper is meant
       to prevent. GPT Sol, 2026-08-28.

       For a PDF this equals `sha256` above, because the stored bytes *are* the
       fetched bytes. It is taken from the helper's return anyway rather than
       assumed, since that is the value the object is actually under. **And for
       a web page it genuinely differs**, since 2026-09-07, for exactly the
       reason `writeRaw`'s own comment gives: what we store is the decoded
       string, so anything that arrived in another encoding hashes to something
       else. Two different questions, and this is the one that names the object.
       */
    storedSha256,
    storedBytes: storedBytes.byteLength,
    /* What its slots were priced from — `RawManifest.pages`. */
    ...(pages === null ? {} : { pages }),
    fetchedAt: new Date().toISOString(),
  };

  /* Only from `claimed`. A second run of this step — Retry, or `advanceJob`
     walking the list again over a job whose `raw.json` was written and whose
     later stage failed — finds the upload already `verified`, and re-verifying
     is not a transition. The work above is idempotent and cheap enough to
     repeat; the state machine is the thing that must not be asked to go
     backwards. */
  if (record.status === "claimed") {
    await settleUpload(upload.id, "verified", {
      sha256,
      bytes: got.byteLength,
      slug: ctx.slug,
    });
  }

  const kb = Math.round(got.byteLength / 1024);
  /* Not the filename: it is the reader's own string and can hold anything,
     including the title of something they would not want in a log. The size and
     whether the bytes were already ours are what a person running this server
     actually wants — `deduped` going from false to always-false is how you find
     out the canonical keys have stopped being content hashes. */
  plog.debug(
    { slug: ctx.slug, step: "fetch", origin: "upload", kb, deduped: promotion === "already-there" },
    `upload ${ctx.slug}: ${kb} KB verified`,
  );
  /* **The manifest goes back rather than to `ctx.dir`, exactly as the fetched
     half's does.** The two origins have to end in the same artefact or the seam
     stage 2 onwards depends on is not a seam
     (docs/project/content-extraction.md). This path wrote `raw.pdf` and
     `raw.json` itself until 2026-08-31, which meant the upload branch was still
     the filesystem's while the fetch branch had stopped being — the one shape
     `writeRaw` was refactored to prevent. The bytes are already in the
     content-addressed bucket, under `storedSha256`, put there by
     `storeRawSource` above. */
  return { manifest, detail: withWarning(`${kb} KB`, warning) };
}

/**
 * **The three reasons painting the argument refuses**, as a closed union.
 *
 * It was `refuse(why: string)` until 2026-09-03 — one helper that took a
 * sentence and appended *"Draw the Sketch first…"* — and that shape was wrong
 * twice over. Its three callers mean three different things, so they want three
 * sentences and three codes rather than one; and a free-string factory would
 * let arbitrary text be minted into a **coded** `ReaderFacingFailure`, which is
 * precisely the provenance `authored` in src/monitoring-scrub.ts is told to
 * trust. ⟨Sol, 2026-09-03⟩
 *
 * The map is total over the union, so a fourth reason cannot be added without
 * coming here and writing its sentence — the discipline `RETRYABLE` and
 * `STEP_GAVE_UP` in src/messages.ts already keep.
 *
 * **No `detail`, on purpose.** `stageFailure` then makes `Error.message` the
 * reader's own coded sentence, which is a stronger claim than `{ authored }`
 * rather than a weaker one: the string is a registered message out of
 * src/messages.ts, so Sentry forwards it and the log line says which of the
 * three fired. There is nothing further a diagnostic could add — the slug is
 * already a Sentry tag and a log field.
 */
type IllustrateRefusal = "no-sketch" | "stale-sketch" | "wrong-profile";

const ILLUSTRATE_REFUSAL: Record<IllustrateRefusal, ReaderFacingFailure> = {
  "no-sketch": ILLUSTRATE_NO_SKETCH,
  "stale-sketch": ILLUSTRATE_SKETCH_STALE,
  "wrong-profile": ILLUSTRATE_SKETCH_PROFILE,
};


/**
 * **Where Illustrated's brief waits between two windows of one job** — a
 * checkpoint in `illustrated-brief`.
 *
 * The key is a digest of the job, what the picture is drawn from (the Sketch,
 * the figures and the note, which carries the prompt version) and the model
 * that writes the brief. The job is what keeps a new press, a forced repaint
 * included, from getting the last brief back; the rest keeps a window from
 * reusing a brief for inputs that moved under it (GPT Sol, 261007l plan review).
 *
 * A failed read is no brief, and a failed write answers `false`, which stops
 * the step handing back a brief the next window could not find. Both are
 * `warn`s rather than failures, as every other checkpoint's are.
 */
function briefBank(
  ctx: StepContext,
  jobId: string,
  checkpoints: CheckpointStore,
  sourceHash: string,
): BriefBank {
  const key = createHash("sha256")
    .update(["illustrated-brief/1", jobId, sourceHash, generatorFor(ctx.power)].join("\n"), "utf8")
    .digest("hex");
  return {
    async read() {
      try {
        const found = (await checkpoints.read<{ raw?: unknown }>(ctx.slug, "illustrated-brief", [key])).get(key);
        return typeof found?.raw === "string" ? found.raw : undefined;
      } catch (err) {
        plog.warn({ slug: ctx.slug, step: "illustrated", err }, `illustrated ${ctx.slug}: the banked brief could not be read`);
        return undefined;
      }
    },
    async write(raw) {
      try {
        await checkpoints.write(ctx.slug, "illustrated-brief", key, { raw });
        return true;
      } catch (err) {
        plog.warn({ slug: ctx.slug, step: "illustrated", err }, `illustrated ${ctx.slug}: the brief could not be banked`);
        return false;
      }
    },
  };
}

/**
 * A function declaration rather than a `const`, so that TypeScript narrows
 * after a call to it: `if (!usableSketch(sketch)) refuseToIllustrate(…)` leaves
 * `sketch` usable below, where the arrow it replaced needed a
 * `throw new Error("unreachable")` underneath it to say the same thing.
 */
function refuseToIllustrate(reason: IllustrateRefusal): never {
  throw stageFailure(ILLUSTRATE_REFUSAL[reason]);
}

/** `generateIllustrated`'s `beginPlates`, on the job's once-per-job marker. Plan 261009o. */
function beginIllustratedPlates(
  beginPaidWork: NonNullable<StepContext["beginPaidWork"]>,
): () => Promise<void> {
  return async () => {
    if ((await beginPaidWork("illustrated-plates")) === "begun-before") {
      throw stageFailure(PLATES_NOT_REPEATED);
    }
  };
}

/**
 * **A PDF article's reference list, for the Bibliography stage** — plan 260930i
 * (SPIDERYARN-READING2-6K). Stage 2 does not render a PDF's bibliography, so
 * without this the stage sees `[8]` and nothing to say what it is.
 *
 * Read from the stored document's text layer (`pass0`, pdf.js, no model),
 * through `readRawBytes` as `recoverPdfFigures` reads it, so it is the same
 * bytes the article was made from. **Never fails the step**: a list is an
 * improvement to the answer, not a precondition for one, so every road that
 * finds none says which in `state` — the step's log line carries it — and the
 * stage runs as it did before.
 */
async function pdfReferenceList(
  ctx: StepContext,
  store: ArtifactReads,
): Promise<{
  list: NumberedReferenceList | null;
  state: "no-raw" | "not-pdf" | "scan" | "no-list" | "found" | "unreadable";
  ms: number;
}> {
  const started = Date.now();
  const manifest = await store.read(ctx.slug, "fetch", "raw");
  if (manifest === null) return { list: null, state: "no-raw", ms: Date.now() - started };
  if (manifest.kind !== "pdf") return { list: null, state: "not-pdf", ms: Date.now() - started };
  try {
    ctx.signal?.throwIfAborted();
    const bytes = await readRawBytes(manifest, { slug: ctx.slug });
    ctx.signal?.throwIfAborted();
    const pass = await pass0(bytes, { maxPages: MAX_PAGES });
    ctx.signal?.throwIfAborted();
    /* A scan has no text layer to read a list from (Sol F7). */
    if (pass.isScan) return { list: null, state: "scan", ms: Date.now() - started };
    /* Running headers and footers out first (`pageLines`), so a journal's
       header on every bibliography page is neither inside an entry nor, when
       it says "References", taken for the list's heading (Sol F1). */
    const lines = pass.pages.flatMap((p) => pageLines(pass, p.page));
    const list = referenceListFrom(lines);
    return { list, state: list === null ? "no-list" : "found", ms: Date.now() - started };
  } catch (err) {
    ctx.signal?.throwIfAborted();
    plog.warn(
      {
        slug: ctx.slug,
        step: "bibliography",
        /* A parser error can repeat document text in its message. Log only a
           class (and our own bounded reason), never a stranger's PDF. */
        why:
          err instanceof RawDocumentUnavailable
            ? `${err.name}:${err.reason}`
            : err instanceof Error
              ? err.name
              : typeof err,
      },
      `bibliography ${ctx.slug}: could not read the PDF's reference list; going on without it`,
    );
    return { list: null, state: "unreadable", ms: Date.now() - started };
  }
}

/**
 * **The PDF half of the `assets` step** — or `undefined`, which means this
 * article never had a PDF to look in.
 *
 * **The markers are looked for first, and that order is the whole of one bug.**
 * This asked `manifest?.kind !== "pdf"` and returned *before* it had discovered
 * a marker, so an inconsistent revision — valid markers in the blocks, a raw
 * manifest that is missing or says HTML — produced no `pdfFigures` at all,
 * which is indistinguishable from *there was nothing here to look at*. That is
 * the one distinction this manifest exists to keep. GPT Sol, C-2.
 *
 * It costs nothing to reorder, which is why there was no trade to make: the
 * walk is a regex over each block's html before any parse
 * (src/collect-assets.ts § `MARKER_IN_HTML`), and `assetsInputHash` runs it on
 * every article in the same step anyway. What the ordinary case still never
 * reaches is `getDocument` — three of the seven eval PDFs contain no raster
 * image anywhere and every web article contains no PDF at all.
 *
 * **`undefined` is not an empty run**, and the difference reaches the reader:
 * an absent `pdfFigures` means *there was nothing here to look at*, and a
 * present one with failed entries means *we looked and could not*. Collapsing
 * them is how a feature that has not shipped yet gets reported as one that
 * failed. src/assets.ts § `Assets`. So `undefined` is now reached by exactly one
 * road — no markers — and every other road records what it found.
 *
 * **The bytes come through `readRawBytes`**, which is what stage 2 already uses
 * and which verifies the object against the hash the manifest names — so this
 * cannot read a *different* document than the one whose sha256 every marker's
 * ref folds in. A raw document that has gone missing is recorded against the
 * figures and does not fail the step, because the article's web images are the
 * other half of it and are unaffected.
 *
 * @param deps the reader and locator, injected. The reader defaults to the
 *   real `readRawBytes`; the locator has no default so that a test or another
 *   caller cannot buy a model call by omission. The pipeline passes the real
 *   locator explicitly, and tests pass `null` or a script. Exported with this
 *   function for tests/collect-pdf-figures.test.ts.
 */
export async function recoverPdfFigures(
  ctx: StepContext,
  store: ArtifactReads,
  blocks: Block[],
  deps: {
    readBytes?: typeof readRawBytes;
    /** The located route's model call; explicit so omission can never spend money. */
    locate: FigureLocator | null;
  },
): Promise<PdfFiguresRun | undefined> {
  const markers = pdfFigureMarkersIn(blocks);
  if (markers.length === 0) return undefined;

  /**
   * Every marker, with one reason. The step carries on and stores the web
   * images, of which a PDF has none — so the manifest is empty either way and
   * the article is still readable.
   */
  const allFailed = (reason: PdfFigureFailure): PdfFiguresRun => {
    const at = new Date().toISOString();
    const entries: PdfFigureEntry[] = markers.map((marker) => ({
      ref: marker.ref,
      page: marker.page,
      status: "failed",
      reason,
      at,
    }));
    return {
      entries,
      stored: 0,
      drawn: 0,
      located: 0,
      locateCalls: 0,
      failed: entries.length,
      deduped: 0,
      bytes: 0,
      storageErrors: [],
      elapsedMs: 0,
    };
  };

  const manifest = await store.read(ctx.slug, "fetch", "raw");
  if (manifest?.kind !== "pdf") {
    /* Markers minted against a PDF, and a stage-1 manifest that has no PDF in
       it. Nothing here is retryable and nothing is a fault of ours; the article
       has to be re-fetched. */
    plog.warn(
      { slug: ctx.slug, step: "assets", figures: markers.length, kind: manifest?.kind ?? null },
      `assets ${ctx.slug}: ${markers.length} PDF figure markers and no PDF to look in`,
    );
    return allFailed("no-source");
  }

  let pdf: Uint8Array;
  try {
    pdf = await (deps.readBytes ?? readRawBytes)(manifest, { slug: ctx.slug });
  } catch (err) {
    /**
     * **Two failures, two reasons, and one of them was erasing the other.**
     *
     * Every throw here was recorded `out-of-time` with nothing logged, so a
     * missing object, an object that does not hash to its own name and a
     * Storage outage all reported that our clock had run out — which is the one
     * thing that had not happened, since `readRawBytes` verifies the bytes
     * against the hash and that verification establishes something real. GPT
     * Sol, C-4.
     *
     * `RawDocumentUnavailable` is the discriminator and it is asked by type
     * rather than by message, the rule src/fetch.ts § `overlongObject` already
     * states: its three reasons (`no-object`, `missing`, `corrupt`) all mean the
     * document has to be re-fetched or cleared by hand, and anything else means
     * the bucket is unwell, which is `AssetFailure`'s own reason for keeping
     * `storage` apart from everything transient — the two need different people.
     *
     * **Logged here rather than handed back**, which is the opposite of what
     * src/collect-assets.ts does and for its stated reason: that module is not
     * in src/log.ts's component list, and this one is the caller that owns a
     * `pipeline` logger. Redacted through `describeStorageFailure` all the same,
     * because a message is somebody else's and may hold a URL or a grant.
     */
    const ours = err instanceof RawDocumentUnavailable;
    plog.warn(
      {
        slug: ctx.slug,
        step: "assets",
        figures: markers.length,
        reason: ours ? err.reason : "storage",
        why: describeStorageFailure(err),
      },
      `assets ${ctx.slug}: the PDF behind ${markers.length} figure markers could not be read`,
    );
    return allFailed(ours ? "no-source" : "storage");
  }
  /* Both routes need the captions: the bitmap route attaches a picture only
     where its page prints the caption, and the drawn route is tried only for a
     captioned marker (src/collect-pdf-figures.ts § 4). */
  return collectPdfFigures({
    markers,
    pdf,
    signal: ctx.signal,
    captions: pdfFigureCaptionsIn(blocks),
    /* What the locator asks about a figure the article prints no caption for.
       docs/plans/261019j-uncaptioned-pdf-figures-located-by-their-neighbours.md. */
    neighbours: pdfFigureNeighboursIn(blocks),
    /* The third route, asked only about figures the other two refused —
       Greg, 2026-09-28: "For now let's just do it for figures that fail."
       docs/plans/260924e-a-pdf-figure-paired-to-the-wrong-caption.md § Stage 2. */
    locate: deps.locate,
  });
}

/**
 * The pipeline.
 *
 * Stage numbers here are the ones in architecture.md § Pipeline. The one that
 * looks missing is sanitising, which is not a step of its own: it happens
 * *inside* `blocks`, at the top of `splitIntoBlocks`, so that the stored
 * blocks.json is already safe and no later consumer has to remember. See
 * src/sanitize.ts.
 */
/**
 * **`{ [K in StepName]: PipelineStep<K> }`, not `Record<StepName, PipelineStep>`.**
 * Each entry is bound to its own name. That was what let `run`'s return type
 * depend on the step's name while some steps were exempt from returning
 * `parts`; none is now, and the binding is kept for the callers that narrow
 * on `name`.
 */
/**
 * **The two readers the `metadata` step calls**, in an object so a test can
 * `vi.spyOn` either one and run the real step with no network — the house way
 * of standing in for a model step (`vi.spyOn(STEPS.extract, "run")`), one level
 * down so the step's own reading of the bytes and writing of `meta` is still
 * what runs.
 */
export const metadataReaders = {
  pdf: extractPaperMetadata,
  html: extractHtmlMetadata,
};

/**
 * **Which `Meta` fields the `metadata` step makes, which it fills, and which
 * it keeps from the revision it writes into.** Its `meta` goes through
 * `metaColumns`, which writes every column `?? null`, so a field it left out
 * would be a column it cleared. On a minimal paper's first run there is nothing
 * there; run alone by the administrator on an article `extract` already read,
 * it was how the PDF was read (`recall`, `pagesChecked`, `quality` and the
 * rest), the page's `siteName`, `lang`, `excerpt` and `note`, and any byline,
 * date or DOI this run did not find again. Plan 261009s.
 *
 * - **`made`**: the step always says it. The title pair (`stepTitleTidier`
 *   already holds a pair steady when the raw title repeats) and `source`.
 * - **`filled`**: what this run finds replaces what was there, and what it
 *   does not find leaves what was there — `metadataOverPrevious` says how,
 *   because three of them travel in pairs.
 * - **`kept`**: the step never says it. Those not in `metaColumns` (`url`,
 *   `fetchedAt`, `filename`, `savedFrom`, `rawSha256`, `readingDifficulty`) ride along and
 *   the write ignores them.
 *
 * A `Record` over `keyof Meta`, so a new field does not compile until somebody
 * has said which.
 */
export const METADATA_STEP_FIELDS: Readonly<Record<keyof Meta, "made" | "filled" | "kept">> = {
  slug: "made",
  title: "made",
  titleOriginal: "made",
  source: "made",
  byline: "filled",
  authors: "filled",
  abstract: "filled",
  doi: "filled",
  journal: "filled",
  publishedAt: "filled",
  publishedYear: "filled",
  readingDifficulty: "kept",
  siteName: "kept",
  lang: "kept",
  url: "kept",
  fetchedAt: "kept",
  excerpt: "kept",
  note: "kept",
  filename: "kept",
  savedFrom: "kept",
  rawSha256: "kept",
  method: "kept",
  pages: "kept",
  unverified: "kept",
  recall: "kept",
  pagesChecked: "kept",
  quality: "kept",
};

/**
 * **The `metadata` step's `meta`, laid over the revision's**, by
 * `METADATA_STEP_FIELDS`. Pure, so the rules are tested without a store.
 *
 * The `filled` fields go in three pairs and one single, each as one fact:
 *
 * - **authors and byline** — the run's, unless it found none, or found the
 *   same names in the same order, when what was there stands: `extract` reads
 *   affiliations and a page's own byline, and this step reads neither.
 * - **DOI and journal** — the journal is the registry's word about that DOI, so
 *   the old one stands only beside the same DOI (or no new one).
 * - **the day and the year** — one or the other, by CHECK; the old pair
 *   stands only when the run found neither.
 * - **the abstract** — the run's, else what was there.
 */
export function metadataOverPrevious(previous: Meta | null, made: Meta): Meta {
  if (previous === null) return made;
  const was = <K extends keyof Meta>(...keys: K[]): Partial<Pick<Meta, K>> =>
    Object.fromEntries(keys.filter((k) => previous[k] !== undefined).map((k) => [k, previous[k]])) as Partial<Pick<Meta, K>>;
  const kept = Object.fromEntries(
    Object.entries(previous).filter(([key]) => METADATA_STEP_FIELDS[key as keyof Meta] === "kept"),
  ) as Partial<Meta>;
  const names = (authors: Meta["authors"]) => (authors ?? []).map((a) => a.name).join("\n");
  const people =
    made.authors === undefined || names(made.authors) === names(previous.authors) ? was("authors", "byline") : {};
  /* DOI identity is case-insensitive. Keep the registry facts when the reader
     and the previous extraction copied different capitals from the same DOI. */
  const sameDoi = made.doi === undefined || made.doi.toLowerCase() === previous.doi?.toLowerCase();
  const work = sameDoi ? { ...was("doi"), ...(made.journal === undefined ? was("journal") : {}) } : {};
  const date = made.publishedAt === undefined && made.publishedYear === undefined ? was("publishedAt", "publishedYear") : {};
  const abstract = made.abstract === undefined ? was("abstract") : {};
  return { ...kept, ...made, ...people, ...work, ...date, ...abstract };
}

/**
 * **What tidies an imported title** in `extract` and `metadata`: a small model,
 * with the rule behind it (src/title-tidy-model.ts, plan 261005j). In an
 * object for `metadataReaders`' reason, so a test can `vi.spyOn` it and run
 * the real step with no network.
 */
export const titleTidiers = {
  import: modelTitleTidier(),
};

/**
 * **The tidier one run of `extract` or `metadata` hands its seam**: import's,
 * bound to the step's own cancellation, and **holding a title steady across a
 * re-extraction**.
 *
 * `title` is in the fingerprint of every generated mode
 * (`articleFingerprint`, src/source-hash.ts), and a model does not give the
 * same answer every time: asked twice, it differed on a few titles in a
 * hundred (docs/investigations/261005b-title-tidying-rule-against-a-small-model.md).
 * So when the title arriving is the one the last revision tidied, that
 * revision's pair is kept and no call is made.
 *
 * Only a title that **was** changed is held. One stored as it came is asked
 * about again, because "the model looked and left it" and "imported before
 * there was any tidying" are the same row, and the second should still be
 * tidied when it is next extracted.
 */
function stepTitleTidier(ctx: StepContext, store: ArtifactReads): TitleTidier {
  return async (title, context = {}) => {
    ctx.signal.throwIfAborted();
    const previous = await store.read(ctx.slug, "extract", "meta");
    ctx.signal.throwIfAborted();
    /* `metaColumns` makes the original plain on write too. In particular,
       paper metadata can still contain inline markup before that boundary. */
    if (previous?.titleOriginal !== undefined && previous.titleOriginal === plainTitle(title)) {
      return { title: previous.title, titleOriginal: previous.titleOriginal };
    }
    return await titleTidiers.import(title, { ...context, signal: ctx.signal });
  };
}

/**
 * **`extract`'s `meta`, keeping a minimal paper's abstract and DOI** when it
 * found none of its own. *Read this* re-reads the paper over a draft copied
 * from the minimal revision, and `metaColumns` writes every meta column `??
 * null` — so without this the abstract the reader saw on the shelf would vanish
 * the moment they asked to read the paper. Only those two fields: everything
 * else stage 2 says about the piece is its own, and better.
 *
 * **And, during the minimal-to-full transition, what a registry said about
 * the kept DOI.** An ordinary re-extraction must use fresh evidence: an old
 * publisher date may have been removed. A minimal paper has metadata but no
 * extracted HTML yet, and that is how the transition is recognised.
 */
async function keptPaperMetadata(ctx: StepContext, store: ArtifactReads, next: Meta): Promise<Meta> {
  if (next.abstract !== undefined && next.doi !== undefined) return next;
  const previous = await store.read(ctx.slug, "extract", "meta");
  /* **The DOI is kept as it always was**, on any re-extraction that finds
     none. What a registry said about it is kept only while the paper has never
     been read in full: *Read this* re-reads the same bytes, so the facts are
     still that document's whatever title the fuller reading gives it. */
  const keptDoi =
    next.doi === undefined && previous?.doi && (await store.read(ctx.slug, "extract", "extractedHtml")) === null
      ? previous
      : null;
  return {
    ...next,
    ...(next.abstract === undefined && previous?.abstract ? { abstract: previous.abstract } : {}),
    ...(next.doi === undefined && previous?.doi ? { doi: previous.doi } : {}),
    ...(keptDoi?.journal ? { journal: keptDoi.journal } : {}),
    ...(keptDoi?.publishedAt && next.publishedAt === undefined ? { publishedAt: keptDoi.publishedAt } : {}),
    /* The year, where the registry stated no whole day: the same fact at a
       coarser precision, kept on the same terms. Only while there is no day
       from either side, because an article has one or the other. */
    ...(keptDoi?.publishedYear !== undefined && keptDoi.publishedAt === undefined && next.publishedAt === undefined
      ? { publishedYear: keptDoi.publishedYear }
      : {}),
  };
}

/** The real registry. An object, so a test of a step can hand it a lookup that never leaves the process. */
export const articleRegistryDeps: { lookup: (id: WorkId) => Promise<LookupResult> } = { lookup: lookupWork };

/** The real rating call. An object, like `articleRegistryDeps`, so a test of the step never reaches a model. */
export const readingDifficultyDeps: { rate: typeof rateReadingDifficulty } = { rate: rateReadingDifficulty };

/**
 * **How hard the piece is to read, rated from the blocks stage 3 has just
 * made** (src/reading-difficulty.ts), as the artefact `blocks` writes beside
 * them. Here and not in `extract`, so the rating is always about the text the
 * reader is served: an extract-only revision carries its old blocks forward.
 * Plan 261005j.
 *
 * **It never fails the step.** The call already answers "unrated" for a
 * refusal, its own 15-second deadline and a bad answer. What it throws beyond
 * that (a transport error, a missing key) is caught here too and logged as an
 * error, by class and never by message: an article with flat minutes is a
 * state the reader's card names, and an import that died for want of a
 * reading-time estimate is not. Only the step's own cancellation gets out.
 */
async function ratedReadingDifficulty(ctx: StepContext, blocks: readonly Block[]): Promise<StoredReadingDifficulty> {
  const started = Date.now();
  try {
    const outcome = await readingDifficultyDeps.rate(ratingParagraphs(blocks), { signal: ctx.signal });
    plog.info(
      { slug: ctx.slug, step: "blocks", readingDifficulty: outcome.kind === "rated" ? "rated" : outcome.why, ratingMs: Date.now() - started },
      `blocks ${ctx.slug}: reading difficulty ${outcome.kind === "rated" ? "rated" : `not rated (${outcome.why})`}`,
    );
    if (outcome.kind !== "rated") return { rated: false };
    const { language, ideas, reason, model } = outcome;
    return { rated: true, language, ideas, reason, model, ratedAt: new Date().toISOString() };
  } catch (err) {
    if (ctx.signal.aborted) throw err;
    plog.error(
      { slug: ctx.slug, step: "blocks", errorClass: err instanceof Error ? err.name : typeof err, ratingMs: Date.now() - started },
      `blocks ${ctx.slug}: the reading-difficulty call threw; left unrated`,
    );
    return { rated: false };
  }
}

/**
 * **`meta` with what a registry says about the article itself** — its journal,
 * its DOI and, when the page stated no date, the day it was published
 * (src/article-registry.ts). After the extractor, outside any model call, and
 * it never fails the step: an unreachable registry leaves `meta` as it was.
 */
async function withArticleRegistry(ctx: StepContext, step: "extract" | "metadata", meta: Meta, ownIds: OwnIds): Promise<Meta> {
  const started = Date.now();
  const facts = await withRegistryFacts(meta, ownIds, { lookup: (id) => articleRegistryDeps.lookup(id), signal: ctx.signal });
  /* Counts and the outcome, never a title or an identifier's record. */
  plog.info(
    {
      slug: ctx.slug,
      step,
      registryOutcome: facts.outcome,
      registryCandidates: ownIds.ids.length,
      registryAsked: facts.asked,
      registryJournal: facts.meta.journal !== undefined,
      registryDay: facts.meta.publishedAt !== meta.publishedAt,
      registryYear: facts.meta.publishedYear !== undefined,
      registryMs: Date.now() - started,
    },
    `${step} ${ctx.slug}: registry ${facts.outcome}`,
  );
  return facts.meta;
}

/**
 * **A fetch by address that failed, as the failure the job card shows.**
 * Anything that is not a `FetchFailure` is handed back untouched.
 *
 * `FetchFailure` declares no `readerFailure`, so left alone `readerFailureOf`
 * gives every one of its codes the generic copy and a Retry. Each code has its
 * own sentence and kind instead (src/messages.ts § `fetchFailed`), so a page
 * that is not there is no longer offered a button that asks for it again.
 * `too-large` was the first, on 2026-10-04
 * (docs/plans/261004k-one-size-limit-for-an-upload-and-an-address.md); the rest
 * followed the same day
 * (docs/plans/261004l-four-small-queued-fixes-fetch-failure-sentences-composer-focus-stale-remember-param-marginalia-head-at-the-top.md § A).
 *
 * **The diagnostic is written here and is three things only**: fixed wording,
 * the code, and the status when it is a whole number. It is `{ authored }`, so
 * it reaches Sentry, and that claim would be false if it copied `err.url`,
 * `err.message` or the cause's message: several of the fetcher's messages name
 * the host, and a log of article addresses is a reading history
 * (docs/project/logging.md). The original error is not kept as a `cause`
 * either, for the same reason. What that gives up is the Node error code
 * behind a `connection` failure, which the log used to carry.
 *
 * **A Stop or a deadline arrives here too**, as code `timeout` ("Fetch
 * cancelled."), and is given `timeout`'s sentence like any other. Nobody sees
 * it: `runStep` in src/jobs.ts asks whether its own signal fired before it asks
 * what was thrown, and writes `STEP_STOPPED` or `INTERRUPTED` instead.
 */
function fetchStepFailure(err: unknown): unknown {
  if (!(err instanceof FetchFailure)) return err;
  const failure = fetchFailed(err.code, err.status);
  if (err.code === "too-large") {
    return stageFailure(failure, { authored: `The fetched document is over ${MAX_UPLOAD_BYTES} bytes.` });
  }
  const status = Number.isInteger(err.status) ? `, HTTP ${err.status}` : "";
  return stageFailure(failure, { authored: `The fetch by address failed: ${err.code}${status}.` });
}

/**
 * One address the fetch step may try. A paper source's candidates carry
 * `expect` (src/paper-sources.ts § `PaperCandidate`); an ordinary pasted address
 * is one candidate with none, and is taken as whatever it turns out to be.
 */
export interface FetchCandidate {
  url: string;
  expect?: FetchedDocument["kind"];
  /** For HTML: a string the page must contain to be the paper and not an error page served with a 200. */
  marker?: string;
}

/** `fetchDocument` (src/fetch.ts) as the fetch step calls it. A type so a test or a live check can stand in front of it. */
export type DocumentFetcher = (url: string, options: { signal: AbortSignal }) => Promise<FetchedDocument>;

/** Whether a fetched document is the one its candidate promised. A candidate that promised nothing always is. */
function isWhatItPromised(candidate: FetchCandidate, doc: FetchedDocument): boolean {
  if (candidate.expect === undefined) return true;
  if (doc.kind !== candidate.expect) return false;
  return candidate.marker === undefined || (doc.kind === "html" && doc.text.includes(candidate.marker));
}

/**
 * Whether a failed fetch is the far end saying it has no such document, which
 * is the only failure that moves on to the next candidate. `classifyStatus`
 * (src/fetch.ts) codes a 404 and a 410 alike as `not-found`; the two statuses
 * are named as well so that this does not depend on that staying true.
 */
function saysItIsNotThere(err: unknown): boolean {
  return err instanceof FetchFailure && (err.code === "not-found" || err.status === 404 || err.status === 410);
}

/**
 * **The first of a source's candidates that is there and is what it promised**
 * — the whole of what the fetch step does differently for a paper source.
 * docs/plans/261005l-an-arxiv-link-of-any-shape-imports-the-paper-and-a-source-resolver-other-sources-can-join.md
 * § Caller 2.
 *
 * `fetchDocument` is called once per candidate, exactly as the step always
 * called it, so every defence in src/fetch.ts runs on every one. It is an
 * argument only so a test can count the requests.
 *
 * **Only absence moves on.** A 404 or a 410, or a document of the wrong kind or
 * without its marker, tries the next candidate when there is one. A timeout, a
 * rate limit, a blocked address, an oversized body and everything else is this
 * step's failure, as it is for a pasted address: falling back past those would
 * hide the real cause, and for an HTML candidate would quietly spend money on
 * reading the PDF. Nor does anything move on once the job's signal has fired.
 *
 * **The last candidate must be what it promised too.** A PDF address that
 * served an HTML error page is not stored as the paper. It fails with the
 * sentence for a page that did not arrive in a usable form
 * (src/messages.ts § `fetchFailed`, `http-error` with no status), which is
 * `retry`: such a page is usually a rate limit or a challenge, and the next go
 * can come out differently. The diagnostic is fixed words and the two kinds,
 * never the address.
 *
 * A failure leaves here already mapped by `fetchStepFailure`.
 */
export async function fetchFirstCandidate(
  candidates: readonly FetchCandidate[],
  deps: { signal: AbortSignal; fetchDocument: DocumentFetcher },
): Promise<{ doc: FetchedDocument; candidate: FetchCandidate; tried: number }> {
  for (const [index, candidate] of candidates.entries()) {
    const mayMoveOn = () => index < candidates.length - 1 && !deps.signal.aborted;
    let doc: FetchedDocument;
    try {
      doc = await deps.fetchDocument(candidate.url, { signal: deps.signal });
    } catch (err) {
      if (saysItIsNotThere(err) && mayMoveOn()) continue;
      throw fetchStepFailure(err);
    }
    if (isWhatItPromised(candidate, doc)) return { doc, candidate, tried: index + 1 };
    if (mayMoveOn()) continue;
    throw stageFailure(fetchFailed("http-error", null), {
      authored:
        `The fetched document is not what its source promised: expected ${candidate.expect ?? "anything"}` +
        `${candidate.marker === undefined ? "" : " with its marker"}, got ${doc.kind}.`,
    });
  }
  throw stageFailure("ours", { generic: "The fetch step was given no address to try." });
}

/**
 * **A paper source's fetch, and what its failure is called.** The loop is
 * `fetchFirstCandidate`, unchanged: this decides nothing about which candidate
 * is tried or when it moves on. It adds two things for a failure, and nothing
 * for a success.
 * docs/plans/261005m-a-landing-page-link-imports-the-paper-the-other-paper-sources.md
 * § What a wrong rule costs.
 *
 * **A paper that is not there gets its own sentence.** When the last address
 * asked answered that it has no such document, the failure is
 * `FETCH_PAPER_MISSING` and not `not-found`'s: that one tells the reader to
 * check their address, and the address that is missing is one we worked out
 * and they never saw. The fetcher is wrapped only to learn that, per request,
 * so a 404 from an earlier candidate is forgotten once a later one has
 * answered with anything else.
 *
 * **And a line in the log**, at `warn`: the source's name, how many addresses
 * were asked and the failure's bracketed code. A rule that keeps missing shows
 * up as one source's name repeating. No address is written, here or in the
 * diagnostic: a log of article addresses is a reading history
 * (docs/project/logging.md).
 *
 * A Stop or a deadline passes through untouched and unlogged. It is not the
 * source's failure, and `runStep` in src/jobs.ts writes its own sentence for it.
 *
 * **`held` is a document already fetched, on the way to finding out which
 * paper this is** (`fetchByAddress`). It is answered for the candidate whose
 * address is the one it ended on, in place of asking for those bytes twice.
 * `sameTarget` (src/urls.ts) is the comparison: the same request, differing at
 * most by a fragment. Not `urlKey`, which calls every shape of a paper's link
 * one address, and would hand a PDF to the HTML candidate. It goes back
 * through the loop like any answer, so it is held to its candidate's promise
 * and a wrong kind moves on or fails exactly as a fetched one does. It counts
 * as an address asked, because it was, a moment ago.
 */
async function fetchFromPaperSource(
  paper: ResolvedPaper,
  ctx: { slug: string; signal: AbortSignal },
  deps: { fetchDocument: DocumentFetcher; held?: FetchedDocument },
): Promise<{ doc: FetchedDocument; candidate: FetchCandidate; tried: number }> {
  let asked = 0;
  let lastWasAbsent = false;
  /* A `"jats"` candidate is not fetched as a document: `fetchPaper` sends a
     source that has one to `fetchEuropePmcPaper` instead, so none arrives here. */
  const candidates = paper.candidates.flatMap((c): FetchCandidate[] => (c.expect === "jats" ? [] : [{ ...c, expect: c.expect }]));
  try {
    return await fetchFirstCandidate(candidates, {
      signal: ctx.signal,
      fetchDocument: async (address, options) => {
        asked += 1;
        lastWasAbsent = false;
        if (deps.held !== undefined && sameTarget(address, deps.held.url)) return deps.held;
        try {
          return await deps.fetchDocument(address, options);
        } catch (err) {
          lastWasAbsent = saysItIsNotThere(err);
          throw err;
        }
      },
    });
  } catch (err) {
    if (ctx.signal.aborted) throw err;
    const failure = lastWasAbsent
      ? stageFailure(FETCH_PAPER_MISSING, {
          authored: `No address the paper source gave had the paper: ${paper.source}, ${asked} asked.`,
        })
      : err;
    plog.warn(
      {
        slug: ctx.slug,
        step: "fetch",
        source: paper.source,
        tried: asked,
        code: codeOfMessage(declaredFailure(failure)?.message ?? "") ?? "undeclared",
      },
      `fetch ${ctx.slug}: the paper source's fetch failed`,
    );
    throw failure;
  }
}

/**
 * **What the fetch step fetches for a job's address**, and which paper source
 * it came through, if any.
 *
 * **Resolved here, from the job's own address, and not only at the route**, so
 * a retry, a refresh and a job queued by any other path fetch the paper too.
 * An address no source recognises is one candidate that promises nothing, which
 * is the single `fetchDocument(url)` this always was. See `fetchFirstCandidate`.
 *
 * **The redirect look.** A short link or a DOI names no paper until it has
 * been followed. So when that one fetch ended somewhere other than where it was
 * asked, the address it ended on is put to the registry too, and a paper is
 * then fetched as if that address had been pasted: its candidates, in order,
 * with the document already in hand standing in for whichever of them it is
 * (`fetchFromPaperSource` § `held`). Three limits, each deliberate:
 *
 * - **Only where the fetch ended**, never a hop in the middle.
 * - **Only when it moved.** A document from the address asked is what was
 *   asked for, and that address has already been told it names no paper.
 * - **Nothing new is trusted.** The redirect says which paper, read off its
 *   final address by the patterns a pasted address goes through. What is then
 *   fetched are the registry's own fixed addresses, through the same fetcher.
 *
 * Anything else is kept exactly as it arrived, with the one request it took.
 * docs/plans/261006i-an-article-is-found-by-the-address-it-was-asked-for-and-a-redirect-that-ends-on-a-paper-source-imports-the-paper.md
 * § Stage 2: the redirect look.
 *
 * `fetcher` is an argument only so a test can count the requests and a live
 * check can space them out.
 */
export async function fetchByAddress(
  url: string,
  ctx: { slug: string; signal: AbortSignal },
  fetcher: DocumentFetcher = fetchDocument,
): Promise<Acquired> {
  const named = resolvePaperSource(url);
  if (named !== null) return await fetchPaper(named, ctx, { fetchDocument: fetcher });
  /* **The one address, with its raw outcome kept** (GPT Sol's S2 on plan
     261018j). This was `fetchFirstCandidate([{ url }])`, which maps a failure
     before anything here could see it; with one candidate that promises
     nothing it is exactly this call and `fetchStepFailure`, so nothing changes
     for an address that is not refused. */
  let first: FetchedDocument;
  try {
    first = await fetcher(url, { signal: ctx.signal });
  } catch (err) {
    /* **A site that refused us**: Europe PMC's free copy if there is one, and
       otherwise the same failure, mapped exactly as it always was — the same
       sentence, the Upload button and the bookmarklet. A 404, a timeout and
       every other failure never ask. */
    if (err instanceof FetchFailure && (err.code === "forbidden" || err.code === "unauthorized") && !ctx.signal.aborted) {
      const copy = await europePmcFallback([url, err.url], ctx, "refused");
      if (copy !== null) return copy;
    }
    throw fetchStepFailure(err);
  }
  const paper = sameTarget(first.url, url) ? null : resolvePaperSource(first.url);
  if (paper !== null) return await fetchPaper(paper, ctx, { fetchDocument: fetcher, held: first });
  /* **A bot check served with a 200** — Springer's "Client Challenge" — is a
     refusal too. Asked only of an address that names a paper, so an ordinary
     page is never parsed here; when it is asked, the page is parsed once more
     by stage 2, which stays the refusal. A miss hands back this same object. */
  if (first.kind === "html" && paperIdsInUrls([url, first.url]).length > 0 && isChallengePage(first.text, first.url)) {
    const copy = await europePmcFallback([url, first.url], ctx, "challenge");
    if (copy !== null) return copy;
  }
  return { doc: first, tried: 1, paper: null };
}

/**
 * What `fetchByAddress` acquired: the document, how many addresses it took,
 * and the paper source it came through. The document is either what arrived
 * or, for Europe PMC, the page built from what arrived (src/fetch.ts §
 * `ConvertedHtml`), and the fetch step stores the two through different seams.
 */
export type Acquired = { doc: FetchedDocument | ConvertedHtml; tried: number; paper: ResolvedPaper | null };

/** A paper source's fetch: its candidates in order, or — Europe PMC's one candidate — its XML, converted. */
async function fetchPaper(
  paper: ResolvedPaper,
  ctx: { slug: string; signal: AbortSignal },
  deps: { fetchDocument: DocumentFetcher; held?: FetchedDocument },
): Promise<Acquired> {
  const jats = paper.candidates.find((c) => c.expect === "jats");
  if (jats === undefined) return { ...(await fetchFromPaperSource(paper, ctx, deps)), paper };
  try {
    return { doc: await fetchEuropePmcPaper(paper, jats.url, ctx), tried: 1, paper };
  } catch (err) {
    if (ctx.signal.aborted) throw err;
    plog.warn(
      {
        slug: ctx.slug,
        step: "fetch",
        source: paper.source,
        tried: 1,
        code: codeOfMessage(declaredFailure(err)?.message ?? "") ?? "undeclared",
      },
      `fetch ${ctx.slug}: the paper source's fetch failed`,
    );
    throw err;
  }
}

/**
 * **Europe PMC's full text, as a page.** The XML through its fixed door
 * (src/fetch.ts § `fetchEuropePmc`), converted by src/jats.ts. A 404 is the
 * paper source's missing-paper sentence, as for every source; a conversion
 * refused is a page that did not arrive in a usable form.
 */
async function fetchEuropePmcPaper(
  paper: ResolvedPaper,
  address: string,
  ctx: { signal: AbortSignal },
): Promise<ConvertedHtml> {
  let xml: EuropePmcXml;
  try {
    xml = await fetchEuropePmc(address, "xml", { signal: ctx.signal });
  } catch (err) {
    if (saysItIsNotThere(err)) {
      throw stageFailure(FETCH_PAPER_MISSING, { authored: `Europe PMC had no full text for the paper: ${paper.source}, 1 asked.` });
    }
    throw fetchStepFailure(err);
  }
  let html: string;
  try {
    html = jatsToHtml(xml.text, paper.workId);
  } catch (err) {
    if (!(err instanceof JatsRefused)) throw err;
    throw stageFailure(fetchFailed("http-error", null), {
      authored: `Europe PMC's full text could not be converted: ${err.reason}.`,
    });
  }
  return {
    kind: "html",
    convertedFrom: "jats",
    requestedUrl: address,
    url: paper.canonicalUrl,
    text: html,
    source: { contentType: xml.contentType, bytes: xml.bytes },
    fetchedAt: xml.fetchedAt,
  };
}

/**
 * **A refused paper's free copy**, or `null` — and on `null` the caller's
 * original outcome stands, unchanged. Plan 261018j § Stage 2.
 *
 * The identifiers come off both the pasted address and the one the refusal
 * came from, so a `doi.org` link that ended at a refusing publisher is read by
 * its DOI. Every failure along the way is a miss: the reader is no worse off
 * than before this existed.
 *
 * **Logged, without prose**: the host refused, why (`refused` or `challenge`),
 * which kind of identifier was found, and where it ended. No address and no
 * identifier — a log of which papers a reader tried is a reading history
 * (docs/project/logging.md).
 */
async function europePmcFallback(
  urls: readonly string[],
  ctx: { slug: string; signal: AbortSignal },
  why: "refused" | "challenge",
): Promise<Acquired | null> {
  const host = hostOf(urls[0] ?? "");
  const said =(fields: Record<string, unknown>) =>
    plog.info({ slug: ctx.slug, step: "fetch", host, why, ...fields }, `fetch ${ctx.slug}: Europe PMC fallback`);
  const copy = await findOpenCopy(urls, { signal: ctx.signal });
  if (!copy.found) {
    said({ idKind: copy.idKind, endedAt: copy.endedAt });
    return null;
  }
  const paper = europePmcPaper(copy.pmcid);
  const address = paper?.candidates[0]?.url;
  if (paper === null || address === undefined) {
    said({ idKind: copy.idKind, endedAt: "no-open-copy" });
    return null;
  }
  try {
    const doc = await fetchEuropePmcPaper(paper, address, ctx);
    said({ idKind: copy.idKind, endedAt: "imported" });
    return { doc, tried: 2, paper };
  } catch (err) {
    said({ idKind: copy.idKind, endedAt: "full-text-failed", error: err instanceof Error ? err.name : typeof err });
    return null;
  }
}

/** The hostname of an address, or `""`. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

/** How a paper source is written on the job card. One the table does not know is shown by its registry name. */
const PAPER_SOURCE_LABEL: Readonly<Record<string, string>> = {
  arxiv: "arXiv",
  acl: "ACL Anthology",
  pmlr: "PMLR",
  neurips: "NeurIPS",
  cvf: "CVF",
  jmlr: "JMLR",
  nber: "NBER",
  europepmc: "Europe PMC",
};

/**
 * What the fetch step says it fetched: the size, and for a paper source which
 * of its renderings was used (`1040 KB, arXiv PDF`). An ordinary address gets
 * the size alone, as it always has.
 */
export function fetchDetail(
  kb: number,
  via: { source: string; format: FetchedDocument["kind"] | ConvertedHtml["convertedFrom"] } | null,
): string {
  if (via === null) return `${kb} KB`;
  /* Europe PMC's XML is not a rendering the reader would recognise by its format's name. */
  if (via.format === "jats") return `${kb} KB, ${PAPER_SOURCE_LABEL[via.source] ?? via.source}'s free full text`;
  return `${kb} KB, ${PAPER_SOURCE_LABEL[via.source] ?? via.source} ${via.format === "pdf" ? "PDF" : "HTML"}`;
}

export const STEPS: { [K in StepName]: PipelineStep<K> } = {
  /* Stage 1. Its own step, and its own artefact, so that a failed or wrong
     extraction can be retried without asking the publisher again — and without
     the answer being different because they changed the page in between.

     The work is src/fetch.ts, which is stage 1's own module and does a great
     deal more than a `fetch().then(r => r.text())`: byte caps that count the
     decompressed size, the page's declared encoding rather than an assumed
     UTF-8, PDFs told apart by their bytes, and typed failures. A failed step
     shows the sentence `fetchStepFailure` picks for the failure's code, not
     the fetcher's own message, which can name the host. */
  fetch: {
    name: "fetch",
    label: "Fetching the page",
    /**
     * **The manifest, not the bytes.** `raw.json` is the one file that exists
     * after both kinds of fetch, so it is the one that can mean "this step is
     * done". Listing `raw.html` would make an article that turned out to be a
     * PDF look permanently unfetched, and it would re-fetch on every retry.
     */
    produces: ["raw"],
    async run(ctx, store) {
      /* **The one branch in the whole pipeline that knows where an article came
         from.** An upload has nothing to fetch — the bytes are already ours —
         so this half verifies them and writes the same manifest the other half
         does. See `acquireUpload`, and the label this step shows, which is not
         "Fetching the page" when there is nothing to fetch. */
      if (ctx.upload) {
        const { manifest, detail } = await acquireUpload(ctx, ctx.upload, store);
        return { parts: { raw: manifest }, detail };
      }
      /* **The owner said *replace it anyway***, about a page already fetched and
         stored: that page, and not whatever the site would send now. Priced as
         any re-fetch is, since the job that fetched it paid nothing. */
      if (ctx.replacing) {
        const manifest = ctx.replacing.raw as RawManifest;
        const warning = await priceTheDocument(ctx, store, manifest.pages ?? null);
        return { parts: { raw: manifest }, detail: withWarning("the page already fetched", warning) };
      }
      const url = requireUrl(ctx);
      const host = new URL(url).hostname;
      ctx.report(host);
      /* A paper source's candidates, the one address that was pasted, or the
         paper a pasted link turned out to lead to: `fetchByAddress`. */
      const { doc, tried, paper } = await fetchByAddress(url, ctx);
      const converted = "convertedFrom" in doc ? doc : null;
      const via = paper === null ? null : { source: paper.source, format: converted?.convertedFrom ?? doc.kind };
      /* **Before `writeRaw`**, so a document we will not read does not end up
         in the content-addressed bucket under its own hash. The branch is on
         what stage 1 decided the bytes *are*, never on the address — a `.pdf`
         URL that served a Cloudflare challenge is HTML (docs/project/fetching.md).
         No upload record here, so nothing to mark. */
      const pages =
        !("convertedFrom" in doc) && doc.kind === "pdf" ? await refuseAnOverlongPdf(ctx, doc.bytes) : null;
      /* **Priced before `writeRaw`, too** (plan 261020b): stage 2 cannot run
         without the raw, so nothing paid starts on a document whose slots were
         refused. A web page, Word and Europe PMC's JATS have no count and stay
         one slot. */
      const warning = await priceTheDocument(ctx, store, pages);
      /* **The further pages of a piece spread over several** (plan 261024p §
         Stage 1): only for a web page we fetched as it is. A paper source's page
         and Europe PMC's converted JATS are one document by construction, and an
         upload never reaches here. After the price, so a refused document asks
         nothing; before `writeRaw`, so nothing is stored for a step that stops. */
      const followed =
        paper === null && !("convertedFrom" in doc) && doc.kind === "html"
          ? await followPages(doc, { signal: ctx.signal, fetchDocument })
          : null;
      /* **No directory.** `writeRaw` puts the bytes in the content-addressed
         `sources` bucket and hands back the manifest that names them; where the
         manifest itself goes is this caller's business, and for the queue that
         is the store. */
      /* A page built from what arrived (Europe PMC's JATS) goes through its own
         seam, which stores the page and describes the XML: src/fetch.ts §
         `ConvertedHtml`. */
      const written = "convertedFrom" in doc ? await writeConvertedRaw(doc) : await writeRaw(doc);
      /* Each further page its own object, exactly as page 1 is; page 1 stays
         the manifest's own document, byte for byte. */
      const parts: RawPart[] = [];
      for (const part of followed?.judged === "continues" ? followed.pages : []) {
        const stored = await writeRaw(part);
        parts.push({ url: part.url, storedSha256: stored.storedSha256, storedBytes: stored.storedBytes });
      }
      /* What its slots were priced from — `RawManifest.pages`. */
      const manifest: RawManifest = {
        ...written,
        ...(pages === null ? {} : { pages }),
        ...(parts.length === 0 ? {} : { parts }),
      };
      const kb = Math.round(manifest.bytes / 1024);
      /* The **hostname**, not the URL. A log of full article URLs is a reading
         history, and nothing writes one down: the enqueue line in src/jobs.ts
         deliberately logs the slug and not the url, and says so. (This comment
         used to claim the URL "is already written once when the job is
         enqueued", which was never true — it read as a reason to relax here,
         which is the opposite of what the neighbouring file decided. Found by a
         GPT/Codex review, 2026-08-26.) The host and the size are what you want
         when a page comes back suspiciously small, or when one publisher keeps
         failing. See log.ts's note on `url` not being redacted, and why. */
      /* For a paper source, which source and which of its renderings, and how
         many candidates it took: names from a fixed list and an integer. The
         candidate's address is not logged either. */
      plog.debug(
        { slug: ctx.slug, step: "fetch", host, kb, ...(via === null ? {} : { ...via, tried }) },
        `fetch ${ctx.slug}: ${kb} KB`,
      );
      /* The judge's outcome, in counts and fixed words: never its reason, which
         is a model's sentence about a stranger's page, and never an address. A
         failed call is a `warn`, because the page was imported alone and the
         reader was told nothing. */
      if (followed?.judged === "failed") {
        plog.warn(
          { slug: ctx.slug, step: "fetch", host, error: followed.error },
          `fetch ${ctx.slug}: the multi-page judge failed, so the page is imported alone`,
        );
      } else if (followed?.judged === "continues") {
        plog.info(
          { slug: ctx.slug, step: "fetch", host, picked: followed.picked, kept: parts.length, skipped: followed.skipped },
          `fetch ${ctx.slug}: followed ${parts.length} of ${followed.picked} further pages`,
        );
      }
      const pagesSaid = followed === null ? null : pagesDetail(followed);
      const detail = pagesSaid === null ? fetchDetail(kb, via) : `${fetchDetail(kb, via)}, ${pagesSaid}`;
      return { parts: { raw: manifest }, detail: withWarning(detail, warning) };
    },
  },

  /* **A minimal paper's whole AI work**: title, authors, abstract and DOI off
     the start of the document, in one cheap call — plan 261001m § The metadata
     step. In product traffic it runs only in the job a minimal upload queues,
     `["fetch", "metadata"]`; the verified administrator may also run this one
     stage against a slug, preserving the pipeline's standalone-stage contract
     without opening a free reader path (src/jobs.ts).

     It reads stage 1's stored bytes exactly as `extract` does, and branches on
     what stage 1 decided the bytes **are**, never on the file's name: a PDF's
     first two pages through pdf.js, an HTML page through the same Readability
     and scholarly-meta reader the app already has (src/paper-text.ts), then the
     same gateway job either way. A document with no text gets no call and is
     named after its file. A model failure throws, so the job fails and its
     reservation is released by the ordinary settlement. */
  metadata: {
    name: "metadata",
    label: "Reading the title and abstract",
    produces: ["meta"],
    async run(ctx, store) {
      const manifest = await store.read(ctx.slug, "fetch", "raw");
      if (manifest === null) {
        throw stageFailure("ours", {
          generic: `No fetched document for "${ctx.slug}" — run the fetch step first.`,
        });
      }
      let bytes: Uint8Array;
      try {
        bytes = await readRawBytes(manifest, { slug: ctx.slug });
      } catch (err) {
        /* `extract`'s two sentences, for `extract`'s reasons — see there. */
        if (err instanceof RawDocumentUnavailable) {
          throw stageFailure(
            err.reason === "corrupt" ? SOURCE_DOCUMENT_DAMAGED : SOURCE_DOCUMENT_GONE,
            { authored: err.message },
          );
        }
        throw err;
      }
      const found =
        manifest.kind === "pdf"
          ? await metadataReaders.pdf(bytes, { signal: ctx.signal })
          : await metadataReaders.html(new TextDecoder().decode(bytes), { signal: ctx.signal });
      const paper = { slug: ctx.slug, ...(manifest.filename ? { filename: manifest.filename } : {}), found };
      const made = await withArticleRegistry(
        ctx,
        "metadata",
        paperMeta({
          ...paper,
          kind: manifest.kind,
          /* The abstract is the only prose a minimal paper has, so it is the
             rule's evidence of which title words are acronyms. */
          tidied: await stepTitleTidier(ctx, store)(paperTitle(paper), { body: found.abstract }),
        }),
        /* No candidates but the DOI read off the document's own text, which
           may be a cited work's: the author check stands. */
        { from: "printed", ids: [] },
      );
      const meta = metadataOverPrevious(await store.read(ctx.slug, "extract", "meta"), made);
      /* Counts and the branch, never a word of the paper (docs/project/logging.md). */
      plog.info(
        {
          slug: ctx.slug,
          step: "metadata",
          kind: manifest.kind,
          from: found.from,
          textChars: found.textChars,
          authors: found.authors.length,
          abstract: found.abstract !== null,
          doi: found.doi !== null,
        },
        `metadata ${ctx.slug}: ${found.from}`,
      );
      return { parts: { meta }, detail: meta.title };
    },
  },

  /* Stage 2. Reads what stage 1 wrote rather than re-fetching, which is the
     whole point of splitting the two.

     **Two extractors, one artefact.** A web page goes through Readability; a
     PDF goes through a model that reads its pages. Both write `article.html`
     and `meta.json`, and stage 3 onwards cannot tell which produced them —
     which is the entire design. See docs/plans/260826c-pdf-ingestion.md.

     The branch is on **what stage 1 says it fetched**, never on the URL: a
     `.pdf` address that served a Cloudflare challenge is HTML, an
     `application/octet-stream` that starts `%PDF-` is a PDF, and stage 1
     already looked at the bytes (docs/project/fetching.md). */
  extract: {
    name: "extract",
    label: "Extracting the article",
    produces: ["extractedHtml", "meta"],
    async run(ctx, store, checkpoints) {
      /* **The manifest through the store, and the bytes by content address.**
         Stage 1 no longer leaves anything in `ctx.dir`: it puts the document in
         the `sources` bucket and returns the manifest that names it. So this
         reads the manifest from wherever stage 1's product was committed, and
         `readRawBytes` fetches the object `storedSha256` points at — through
         `blobStore()`, the same selection `writeRaw` wrote through, because
         anything else is a split brain by construction. */
      const manifest = await store.read(ctx.slug, "fetch", "raw");
      if (manifest === null) {
        throw stageFailure("ours", {
          generic: `No fetched document for "${ctx.slug}" — run the fetch step first.`,
        });
      }
      let bytes: Uint8Array;
      /* The further pages stage 1 followed (plan 261024p), read with page 1
         and by the same checks, so a missing or damaged one fails the same
         two ways. */
      let partBytes: Uint8Array[];
      try {
        bytes = await readRawBytes(manifest, { slug: ctx.slug });
        partBytes = await Promise.all((manifest.parts ?? []).map((part) => readPartBytes(part, { slug: ctx.slug })));
      } catch (err) {
        /* **Not one message for all three reasons, and the difference is
           whether the reader can do anything.** Retry never re-runs a step that
           finished, and `fetch` finished, so no reason here is served by the
           button — but that is a fact about the *button*, and the sentence has
           to be about the reader.

           `no-object` and `missing` mean the bytes are not where the manifest
           says. Adding the article again really does fix that: the fetch runs
           afresh and stores them. `SOURCE_DOCUMENT_GONE`, `blocked`.

           `corrupt` — from either constructor — means the bytes *are* there and
           are not the ones the name promises, and **adding the article again
           does not fix it**. The object is content-addressed, so a re-fetch of
           the same document lands on the same name, finds something already
           there, and leaves the bad object alone; both throw sites say so in as
           many words (src/fetch.ts). Telling the reader to try the thing that
           cannot work is the expensive mistake docs/project/copy.md § rule 2
           names, so this is `SOURCE_DOCUMENT_DAMAGED`, `bug`, and the object
           needs clearing here. GPT Sol, reviewing the built stage 1, finding 4.

           **The kind was all the reader got until 2026-09-03**, so they were
           told a step had refused and never what had happened. The diagnostic
           keeps the object key, the hashes and the credential reading either
           way, which is what somebody looking at the store needs and nothing a
           reader can use.

           `{ authored }` around an `err.message`, which src/job-failure.ts
           warns against in general and which is safe here because the class is
           narrowed by `instanceof` and every one of its four constructors is in
           src/fetch.ts: fixed prose around a slug, a content-addressed key,
           byte counts, a local digest, and `credentialsSeen()`, which reports
           only whether two environment variables are *set*. Nothing on that
           list arrived over a wire. `RawDocumentUnavailable`'s own header
           carries the constraint that keeps it true. */
        if (err instanceof RawDocumentUnavailable) {
          throw stageFailure(
            err.reason === "corrupt" ? SOURCE_DOCUMENT_DAMAGED : SOURCE_DOCUMENT_GONE,
            { authored: err.message },
          );
        }
        throw err;
      }

      /* **Only the HTML half needs a URL**, and it needs it as a base for
         relative links rather than as a thing to fetch. A PDF does not: it
         carries no relative hrefs, and an uploaded one has no address at all.
         Asking for one up here — which this did — is what made `requireUrl` the
         first thing an upload hit, three stages after the last thing that could
         have supplied one. */
      if (manifest.kind !== "pdf") {
        /* **And since 2026-09-07 an uploaded *web page* has none either**
           (docs/plans/260907b-upload-an-html-file-and-a-url-for-a-pdf.md). So the
           question is no longer the *kind* but the *origin* — and it is asked
           through `cameFromAnUpload` rather than of `manifest.origin`, because
           that field does not survive the store and this line read it wrongly
           for an afternoon. Its header is the whole story. The answer is
           `null` rather than a placeholder — a `file://` or an `upload://…`
           here would read as an address to `meta.url` and to everything that
           renders it, and not one of them would complain. `requireUrl` is still
           right for a fetched page: that one *must* have an address and a
           missing one is our bug, not the reader's.

           What it costs is stated where a reader can act on it: relative hrefs
           and relative `<img src>` stay relative, so `src/assets.ts` refuses
           them — cleanly, and by a rule it already had. A document carrying its
           own `<base href>` resolves correctly with no help from us, because
           that is what `document.baseURI` is. */
        /* **Named, and read twice**: the same evidence decides whether there is
           a URL to resolve relative links against *and* which of two sentences
           this step refuses with below. They were two independent readings
           until 2026-09-08, and the second one did not exist — so an upload got
           a refusal telling it to go and look at "the address it came from". */
        const origin = cameFromAnUpload(manifest) ? "upload" : "url";
        /* **The address the bytes came from, where the manifest has it**, and
           the job's own only where it does not. They differ whenever stage 1
           was redirected, and whenever it fetched a paper source's rendering
           rather than the address pasted: arXiv's HTML names its figures
           relatively, which is right against `arxiv.org/html/<id>` and wrong
           against the `abs/` address in the job. The manifest's `url` survives
           the store as `final_url`. `runExtract` also writes what it is given
           into `meta.url`, which the store does not keep: `final_url` is the
           one address an article has, and it is this same value.
           docs/plans/261005l-an-arxiv-link-of-any-shape-imports-the-paper-and-a-source-resolver-other-sources-can-join.md
           § Caller 3. */
        const url = origin === "upload" ? null : (manifest.url ?? requireUrl(ctx));
        /* `TextDecoder`, and no encoding branch: `writeRaw` stores the
           *decoded* string for an HTML page, so these bytes are already UTF-8
           whatever the publisher served. The manifest records the original
           encoding so that stays visible. */
        const html = new TextDecoder().decode(bytes);
        const parts = (manifest.parts ?? []).map((part, i) => ({ html: new TextDecoder().decode(partBytes[i]!), url: part.url }));
        try {
          const result = await runExtract({
            html,
            url,
            parts,
            slug: ctx.slug,
            titleTidier: stepTitleTidier(ctx, store),
            /* Any page's authors and affiliations, read off its opening by one
               cheap call and held to its words (plan 261010d). Not called when
               the page's meta tags already give an affiliation. */
            frontMatterAuthors: frontMatterAuthorsReader(ctx),
            /* A paper's title read off its opening, held to its words, when
               its `<title>` is known to be LaTeXML's guess (plan 261017a).
               Not held across re-extraction the way `stepTitleTidier` holds a
               tidy: a title printed on the page is not proof that an earlier
               choice was right (GPT Sol, plan review, P1). */
            titleFromOpening: openingTitleReader(ctx),
          });
          /* **The audit line for the named pre-Readability removers.**
             `removePlatformFurniture` and `removeReaderComments` delete an
             element because of a publisher/platform name, and a delete
             nothing records is a delete nobody can check — so their counts go
             somewhere a person can read them.

             In the log rather than in `detail`, which is persisted with the step
             and rendered on the reader's progress card: `.mw-editsection × 47`
             and `comment-thread containers × 1` are operator numbers, and the
             card is the wrong audience for them. It is also *not* in `Meta`,
             which would be a column
             and a migration for a field stage D has not been built to read yet —
             `ExtractResult.removed` says why.

             Silent when nothing was removed, which is nearly every page: a line
             saying zero on every article is how the one page that matters gets
             lost. Fixed audit keys and integers only; nothing here can carry
             a word of the article. */
          const removals = Object.entries(result.removed);
          if (removals.length > 0) {
            plog.info(
              { slug: ctx.slug, step: "extract", removed: result.removed },
              `extract ${ctx.slug}: removed ${removals.map(([sel, n]) => `${n}× ${sel}`).join(", ")}`,
            );
          }
          /* **The other half of the same audit line** — what stage 2 told
             Readability to keep (src/protect.ts). Silent when nothing was
             stamped, which is 32 of the 35 corpus fixtures, and for the same
             reason: a line saying zero on every article is how the one page
             that matters gets lost. Rule names and integers only. */
          const stamps = Object.entries(result.kept);
          if (stamps.length > 0) {
            plog.info(
              { slug: ctx.slug, step: "extract", kept: result.kept },
              `extract ${ctx.slug}: kept ${stamps.map(([rule, n]) => `${n}× ${rule}`).join(", ")}`,
            );
          }
          const kept = await keptPaperMetadata(ctx, store, result.meta);
          return {
            parts: {
              extractedHtml: result.extractedHtml,
              /* The page's own address and declared DOI: they name this page
                 (src/article-registry.ts § the exception). */
              meta: withAddressDay(
                await withArticleRegistry(ctx, "extract", kept, { from: "page", ids: result.ownIds }),
                /* Last, and only into an article left with no date at all (plan 261024a). */
                result.addressDay,
              ),
            },
            detail: result.meta.title,
          };
        } catch (err) {
          /* **Only this one, and by type since 2026-09-03.** Everything else
             `runExtract` can throw — a full disk, a directory that vanished —
             is ordinary bad luck, and hiding a Retry that would have worked is
             the costlier way to be wrong.

             It was a regex over `err.message` until the day this comment was
             written, which is the shape `blocks` below had already moved off:
             a prose match rots when somebody rewords the sentence, and being
             prefix-only it could not prove that a message it matched was ours
             all the way to the end. `ReadabilityRefused` (src/extract.ts) says
             the same thing in the type system and says it exactly.

             **The diagnostic is fixed here and is deliberately not
             `{ authored }`.** The claim is *I wrote every character of this
             string*, and the string worth logging is the error's own, which
             stage 2 owns and this seam does not — so what travels to Sentry is
             the reader's coded sentence, and the log keeps the library's name.
             ⟨Sol, 2026-09-03⟩ */
          /* **The third typed refusal, and the first one asked about**, though
             the three are disjoint classes and the order here decides nothing:
             the precedence is `runExtract`'s. `blocked` for the reason the two
             below give — Retry would read the same stored copy — and the
             diagnostic names the provider, which the reader's sentence
             deliberately does not. src/challenge-page.ts. */
          if (err instanceof ChallengePage) {
            throw stageFailure(
              documentIsABotCheck(origin),
              `The document stage 1 stored is a bot check (${err.provider}), not the page behind it.`,
            );
          }
          if (err instanceof ReadabilityRefused) {
            throw stageFailure(
              documentHasNoArticle(origin),
              /* "the document stage 1 stored" rather than "the fetched page":
                 this is the log's sentence and it was wrong in the same way the
                 reader's was, for an upload there is nothing fetched. */
              "Readability found no article in the document stage 1 stored.",
            );
          }
          /* **The same shape, one branch along** — and `blocked` for the same
             reason: Retry never re-runs the step that fetched the bytes, so the
             second attempt measures the identical page and refuses it
             identically.

             The count travels on the error rather than in its prose
             (src/read-article.ts § `TooLittleTextToRead`), so the reader's sentence
             can carry the one fact about their page they can check, and the
             diagnostic can keep the library's name for the log. */
          if (err instanceof TooLittleTextToRead) {
            throw stageFailure(
              documentHadTooLittleText(origin, err.chars),
              "Readability returned less than its own threshold of text; the parse it disowned " +
                "is what stage 2 used to publish.",
            );
          }
          throw err;
        }
      }

      /* **The belt: is this PDF priced?** (plan 261020b, R2-F4.) One read-only
         question before transcription, which is where the money is: does the
         job's reservation carry the slots stage 1 counted? A manifest with no
         count was written before 2026-10-20 and is grandfathered; a job with no
         reservation is not asked. No is a fault of ours, failed closed. */
      if (manifest.pages !== undefined && ctx.pdfIsPriced) {
        const priced = await ctx.pdfIsPriced(manifest.pages);
        if (priced === "underpriced") {
          plog.error(
            { slug: ctx.slug, step: "extract", jobId: ctx.jobId, pages: manifest.pages },
            `extract ${ctx.slug}: a ${manifest.pages}-page PDF reached transcription without its slots`,
          );
          throw stageFailure(PDF_NOT_PRICED, {
            authored: `The job's reservation does not cover ${manifest.pages} pages; see plan 261020b.`,
          });
        }
      }

      const result = await runPdfExtract({
        frontMatter: openRouterFrontMatterReader(modelFor("pdf-frontmatter", ctx.power)),
        authors: openRouterAuthorsReader(modelFor("pdf-frontmatter", ctx.power)),
        titleTidier: stepTitleTidier(ctx, store),
        bytes,
        ...(ctx.url ? { url: ctx.url } : {}),
        /* The last rung of the title ladder is the filename, and for an upload
           that is the reader's own — which is very often the best name anybody
           has for a scan. For a fetched PDF it stays the URL's last segment,
           which is what it always was. */
        ...(manifest.filename ? { filename: manifest.filename } : {}),
        /* **The chunk checkpoints, which is what makes a 250-page PDF
           finishable at all** — and the ceiling is 250 rather than 100 since
           2026-09-04 precisely because they work now (src/pdf-read.ts §
           `MAX_PAGES`).

           It was `ctx.dir` until 2026-09-01 — job-scoped `/tmp` on Vercel — and
           a retry is a new job id on a different machine, so every attempt
           started from zero and a long document could fail for ever without
           ever accumulating enough finished chunks to get under the deadline.
           This store is keyed on the article, which survives both.

           **That last sentence was a wish until 2026-09-03**, because a retry
           minted a fresh article as well as a fresh job, so the article was not
           a thing that survived either. `slugForRetry` (src/jobs.ts) is what
           makes it true; the whole story is
           docs/postmortems/260904a-a-retry-minted-a-fresh-name-so-the-checkpoints-could-never-be-found.md.
           docs/plans/260901d-simpler-finish-sol.md § 4. */
        checkpoints,
        slug: ctx.slug,
        signal: ctx.signal,
        /* Aggregated here rather than reported per chunk from inside the stage:
           several chunks finish at once and callbacks racing each other would
           make the progress line jump backwards. src/jobs.ts § describe. */
        onProgress: (done, total, pages) =>
          ctx.report(`${done}/${total} chunks, page${pages.length > 1 ? "s" : ""} ${pages.join("–")}`, {
            done,
            total,
            unit: "chunk",
          }),
      });
      plog.info(
        {
          slug: ctx.slug,
          step: "extract",
          kind: "pdf",
          pages: result.pages,
          chunks: result.chunks,
          records: result.records,
          strippedChars: result.stripped,
          retries: result.retries.length,
          isScan: result.isScan,
          recall: result.recall,
          inputTokens: result.usage.input,
          outputTokens: result.usage.output,
          /* **The front-matter pass's own tokens, beside the transcription's
             rather than added to them.** Two models on two jobs, and this line
             names one of them in `model`; a sum across both would be a number
             whose unit nobody can state (src/models.ts § `Wire`). The money is
             recorded centrally under `pdf-frontmatter` either way — this is so
             the *step's* line stops implying the transcription was the whole
             bill. GPT Sol, 2026-09-05. */
          frontMatterInputTokens: result.frontMatterUsage.input,
          frontMatterOutputTokens: result.frontMatterUsage.output,
          model: result.meta.method,
        },
        `extract ${ctx.slug}: ${result.pages} pages of PDF in ${result.chunks} chunks`,
      );
      const kept = await keptPaperMetadata(ctx, store, result.meta);
      return {
        parts: {
          extractedHtml: result.extractedHtml,
          meta: await withArticleRegistry(ctx, "extract", kept, { from: "printed", ids: ownIdsOfPdf(result.transcript) }),
        },
        detail: result.meta.title,
      };
    },
  },

  /* Stage 3 — and the sanitiser, inside it. */
  blocks: {
    name: "blocks",
    label: "Splitting into blocks",
    /**
     * The JSON **and the HTML**, and `output/<slug>.blocks.json` rather than
     * `data/<slug>/blocks.json`.
     *
     * Two separate points, both easy to get wrong.
     *
     * The HTML, because stage 3 writes the ids back into it — that is what
     * makes `#spya-k3m9qt` an anchor with no JavaScript. Listing only the JSON
     * would let a blocks-only job find its JSON, skip, and leave the HTML
     * without the ids the JSON says are in it.
     *
     * And the JSON beside the HTML, because there are two copies of it and only
     * that one is this step's: stage 4 copies it into the data directory as it
     * writes the tree, so the pair there is guaranteed to be what the tree was
     * built from. Checking the data copy here would mean a finished `blocks`
     * step reporting itself unfinished until `structure` had run too — so a retry
     * would redo stage 3 every time, and `{ steps: ["blocks"] }` could never
     * skip itself.
     */
    /* And the difficulty rating, since 2026-10-05: an artefact of its own
       beside the blocks it is about, so re-splitting the piece always replaces
       it and nothing else can (plan 261005j). */
    produces: ["blocks", "stampedHtml", "readingDifficulty"],
    /* Presence is not enough here, and this is the only step where that is
       true for a reason other than cost — see `blocksMatchTheirHtml`. */
    isDone: (ctx, store) => blocksMatchTheirHtml(ctx, store),
    async run(ctx, store) {
      /*
       * **The store, not a path, and read before the stage runs.**
       *
       * Stage 3 keeps a paragraph's id across a re-extraction by matching this
       * run's blocks against the previous run's — that is the whole reason
       * random ids are survivable (docs/project/block-ids.md). Until 2026-08-28
       * it got the previous run by reading `output/<slug>.blocks.json` inside a
       * `try/catch` whose `catch` said "first run for this article", so the day
       * the artefacts leave the filesystem every article silently becomes a
       * first ingest and every anchor in the database stops naming anything.
       *
       * `previousBlocksFrom` asks the store instead, and refuses rather than
       * minting when a baseline that should be there is not. It reads the
       * block rows `beginDraftIn` copied into this draft from the published
       * revision. (On the filesystem store, until 2026-09-05, it read the same
       * file as before.)
       *
       * **Which HTML this consumes is `BLOCKS_INPUT_HTML` in src/blocks.ts —
       * stage 2's, `extractedHtml`, never stage 3's own `stampedHtml`**, and
       * that became a real choice when the input stopped being a path: on
       * disk, until 2026-09-05, `extractedHtml` and `stampedHtml` were the
       * same file. The reasoning is on the constant.
       */
      const previous = await previousBlocksFrom(store, ctx.slug);
      /* **Stage 2's document, named through the constant rather than spelled
         here**, and this is the read `blocksMatchTheirHtml` above makes its
         judgement against — the two have to be the same document or the guard
         is comparing this run's output with a different run's input. They
         are two columns and this is stage 2's. On the filesystem store, until
         2026-09-05, `extractedHtml` and `stampedHtml` resolved to one file, so
         the same read returned what stage 3 itself last wrote; that difference
         is the whole reason the constant exists
         (src/blocks.ts § `BLOCKS_INPUT_HTML`). */
      const extracted = await store.read(ctx.slug, "extract", BLOCKS_INPUT_HTML);
      if (extracted === null) {
        /* `ours`, not `blocked`: nobody refused us anything, we simply cannot
           find the document stage 2 was supposed to leave.

           **The reader never sees this sentence**, and the last clause of this
           comment said they did — written 2026-08-31, before the seam split
           gave a step two audiences (src/job-failure.ts § Two strings, not
           one). "Run the extract step first" is addressed to whoever is running
           steps by hand, so `{ generic }`: the reader gets `stepGaveUp`'s
           `ours` copy. What that copy withholds is the Retry button, which sits
           oddly beside the claim this comment used to make — that re-running
           `extract` would fix it. If that claim is right the *kind* is wrong,
           and that is a question about the button rather than about the
           sentence, so it is left as it stands rather than changed in passing. */
        throw stageFailure("ours", {
          generic: `No extracted HTML for "${ctx.slug}" — run the extract step first.`,
        });
      }

      let run: BlocksRun;
      /* The title is part of what an owner agrees to: a model can read a
         different one off the same bytes. */
      const title = (await store.read(ctx.slug, "extract", "meta"))?.title ?? "";
      const refusal: { found?: { produced: Block[]; would: AgreedReplacement } } = {};
      try {
        const agreed = ctx.replacing && (ctx.replacing.title === title ? ctx.replacing.agreed : "title-changed");
        run = runBlocks({
          slug: ctx.slug,
          extractedHtml: extracted,
          previous,
          agreed,
          onRefused: (produced, would) => {
            refusal.found = { produced, would };
          },
        });
      } catch (err) {
        /* **Everything changed, and this job can offer it to its owner**
           (`StepContext.onReplaceable`). Without the offer the error stays as it
           is, and the reader gets the general sentence. */
        const { found } = refusal;
        if (err instanceof ReplacementChanged) throw stageFailure(REPLACEMENT_CHANGED);
        if (err instanceof IdsNotCarried && found && ctx.onReplaceable) {
          const words = (blocks: readonly Block[]) => blocks.reduce((n, b) => n + b.words, 0);
          const raw = await store.read(ctx.slug, "fetch", "raw");
          if (raw !== null) {
            ctx.onReplaceable({
              shown: {
                title: headText(plainTitle(title), 200),
                words: words(found.produced),
                oldWords: words(previous ?? []),
                opening: headText(found.produced.slice(0, 40).map((b) => b.text).join(" "), 400),
              },
              copy: { raw, title, agreed: found.would },
            });
            throw stageFailure(ARTICLE_ALL_NEW, { authored: err.message });
          }
        }
        /* **Only this one, and by type rather than by sentence.** Stage 3 read
           the HTML an earlier step wrote and Retry never re-runs a step that
           finished, so the second attempt hands it the identical prose-free
           document and it stops in the identical place — which is what the
           error's own last sentence tells the reader, while an unclassified
           failure was offering them a Retry underneath it. Everything else
           `runBlocks` can throw — a full disk, a directory that vanished — is
           ordinary bad luck, and hiding a Retry that would have worked is the
           costlier way to be wrong (the same argument as `extract` above).

           Any other `IdsNotCarried` is deliberately not here: it is thrown against a
           baseline, so it is the *article* that changed under us, and whether a
           retry can come out differently depends on why. It has never been
           classified and this is not the change that decides it.

           **"which is what the error's own last sentence tells the reader" was
           not true**, and was written in good faith on the day the two
           audiences were split apart. `NoBlocksProduced`'s message goes to the
           log; what a reader saw was `stepGaveUp`'s generic `blocked` copy.
           `articleHadNoText` is now what they get, and it keeps the one useful
           thing that message had to say — the usual causes, and that it is the
           fetch rather than this step that needs looking at. Since 2026-09-08
           it is a *pair*: "the address the article came from" is not something
           an upload has, and this branch is reachable from one.

           `{ authored }`: `NoBlocksProduced` (src/blocks.ts) is fixed prose
           around `slug`, which docs/project/logging.md permits by name and
           `captureFailure` already sends to Sentry as a tag. Its header carries
           the constraint that keeps that true. */
        if (err instanceof NoBlocksProduced) {
          /* **Stage 1's manifest, read here and nowhere else in this step** —
             the same evidence `extract` uses, so the two steps cannot tell one
             reader two different stories about where their document came from.
             It is read *inside the catch* because this is the only line that
             wants it: a step that reads an artefact it needs on one branch in
             a thousand should pay for it on that branch.

             **`"url"` is the fallback, and it is named rather than inherited.**
             A missing or unreadable manifest here means stage 1's product is
             gone, which is a different failure that this catch is not entitled
             to report — so it falls back to the sentence that shipped, which is
             right for every fetched document and was the only one until today.
             Getting the *wording* wrong on a document whose manifest has
             vanished is the smallest thing going wrong at that point.

             Reachable from an uploaded **PDF**: a scan whose only text is a
             publisher record passes stage 2, `renderHtml` (src/pdf-read.ts)
             withholds that record on purpose, and this step is handed a
             document with no prose. ⟨GPT Sol, F24, with the reproduction⟩ */
          const raw = await store.read(ctx.slug, "fetch", "raw").catch(() => null);
          const origin = raw !== null && cameFromAnUpload(raw) ? "upload" : "url";
          throw stageFailure(articleHadNoText(origin), { authored: err.message });
        }
        throw err;
      }
      const previousBlocks = run.previousBlocks;
      const { total, minted, carried, retargeted } = run.stats;

      const fields = {
        slug: ctx.slug,
        step: "blocks",
        total,
        minted,
        carried,
        /* Zero on nearly every article and on every re-run, which is the point:
           a page that links to its own sections is the case where stage 3
           renaming an id used to break something (blocks.ts § retargetAnchors),
           and this is the only place that says it happened. */
        retargeted,
        previousBlocks,
      };
      plog.info(fields, `blocks ${ctx.slug}: ${total} blocks, ${minted} minted, ${carried} kept`);

      /*
       * The one thing in this pipeline that quietly destroys reader data.
       *
       * Block ids are the spine: every comment, and later every note and
       * highlight, is anchored to one (docs/project/block-ids.md). Stage 3 is
       * meant to be idempotent — ids the
       * previous run knew are carried over by matching the block's words, which
       * is what makes a re-extraction survivable. When that works, `minted` is 0
       * or nearly 0 on a re-run.
       *
       * **This used to be a warn here, and it is now a throw in src/blocks.ts.**
       * The warn was right about what to watch and wrong about two things. It
       * counted the previous ids by reading two files, which returns 0 once
       * there are no files — so it went silent at the moment it became true. And
       * a warn lets the step succeed: the reader's anchors are gone either way,
       * and a line in a log nobody is tailing is not a defence.
       *
       * `assertIdsCarried` replaces it, comparing the baseline's **ids** against
       * the output's rather than their counts — two equal totals made of
       * entirely different ids is the failure, not the healthy case — and it
       * refuses before either artefact is written.
       *
       * A *partial* loss — 5 of 139 survive — is just as real and is still not
       * flagged, because any cutoff would be a guess and a guessed alarm gets
       * ignored. `previousBlocks` and `carried` are both in the info
       * line above, so that case is one query away instead.
       */
      /* **`blocksArtefact`, not a bare `{ blocks }`.** Every writer of this
         artefact goes through it — stage 3 here, stage 4 in src/structure.ts, the
         Postgres export — because the stamp it adds is what lets a reader tell
         blocks cleaned by the current sanitiser policy from blocks cleaned by
         nothing. A plain `{ blocks: run.blocks }` compiles, writes, and makes
         every article read back as *predates the sanitiser* for ever. */
      return {
        parts: {
          blocks: blocksArtefact(run.blocks),
          stampedHtml: run.html,
          /* Always written, rated or not: the step returns every kind it
             declares (`checkProduct`, src/store/session.ts), and "unrated"
             clears a rating that was about the blocks this run replaced. */
          readingDifficulty: await ratedReadingDifficulty(ctx, run.blocks),
        },
        detail: `${total} blocks, ${minted} new ids (${carried} kept)`,
      };
    },
  },

  /* Stage 3.5 — the front and back matter: one cheap call over the stored
     blocks, held to them by code, stored as stretches for the reading view to
     fold. **Off DEFAULT_INGEST_STEPS, on purpose**: the publication that
     changed the blocks queues it as a free successor
     (src/store/pg-revisions.ts § `publishRevisionIn`), so the article opens
     without waiting for the call — src/matter-step.ts § Why a successor job.

     **It fails soft**: a refused, failed or timed-out call stores the labels
     rule's stretches alone, with a closed `modelUnavailable` code; a failure
     of the step itself stores `{ status: "unavailable" }`, and the reading
     view falls back to today's byline rule. Either way the step succeeds.
     Cost goes to the `matter` job (src/cost-categories.ts, step-driven).
     docs/plans/261018a-front-and-back-matter-marked-at-import-and-folded-by-default.md. */
  matter: {
    name: "matter",
    label: "Finding the front and back matter",
    produces: ["matter"],
    /**
     * `matterInputHash` of the blocks (review F1) and the step's version, and
     * **no model**: the stored `generator` names its sources, and the model is
     * folded into `MATTER_PROMPT_VERSION` (src/matter-current.ts).
     */
    stamp: async (ctx, store) => {
      const file = await store.read(ctx.slug, "blocks", "blocks");
      if (!file?.blocks) return null;
      return { inputHash: matterInputHash(file.blocks), promptVersion: MATTER_PROMPT_VERSION };
    },
    async run(ctx, store) {
      /* The blocks from their own step, not `readArticle`, which wants the tree
         too: this step reads nothing `structure` makes. No blocks is stored as
         `unavailable` (`no-blocks`) rather than thrown. */
      const file = await store.read(ctx.slug, "blocks", "blocks");
      const blocks = file?.blocks ?? [];
      const meta = await store.read(ctx.slug, "extract", "meta");
      const started = Date.now();
      const { matter, dropped } = await buildMatter({ blocks, meta: meta ?? null }, { signal: ctx.signal });
      const stretches = matter.status === "ok" ? matter.stretches.length : 0;
      const labelsOnly = matter.status === "ok" ? matter.modelUnavailable : undefined;
      const said =
        matter.status === "unavailable"
          ? `unavailable (${matter.reason})`
          : `${stretches} stretches` + (labelsOnly ? `, labels only (${labelsOnly})` : "");
      plog.info(
        {
          slug: ctx.slug,
          step: "matter",
          model: MATTER_MODEL,
          ms: Date.now() - started,
          blocks: blocks.length,
          status: matter.status,
          /* Closed codes, never the model's words. */
          ...(matter.status === "unavailable" ? { reason: matter.reason } : {}),
          ...(labelsOnly ? { modelUnavailable: labelsOnly } : {}),
          stretches,
          /* Counts only. Many drops beside few stretches is the checks refusing
             the model, which nothing on screen would say. */
          dropped,
        },
        `matter ${ctx.slug}: ${said}`,
      );
      return {
        parts: { matter },
        detail:
          matter.status === "ok"
            ? `${stretches} ${stretches === 1 ? "stretch" : "stretches"} to fold`
            : "not found this time; the reading view uses its usual rule",
      };
    },
  },

  /* Stages 4 + 5 — one model call writes the structure and the gists together;
     src/structure.ts says why they are not two passes. */
  structure: {
    name: "structure",
    label: "Building the structure",
    /* `labels.json` is in here as well as the tree, because stage 4 is two model
       passes now and a directory with a tree but no labels is a half-run step,
       not a finished one. src/structure.ts writes the tree last for the same reason. */
    produces: ["tree", "labels", "blocks"],
    /**
     * **No `stamp`, and it is not an oversight — one was written and withdrawn
     * on 2026-08-27.** Read this before adding one.
     *
     * Stage 4 cannot currently tell that stage 3 has run again: `stepIsDone`
     * asks only whether its three artefacts exist. The obvious fix is a stamp
     * hashing stage 3's blocks, and it works — `59e8e3a` had it, with tests.
     *
     * It was reverted because **`structure` re-running silently drops artefacts that
     * are still marked current.** `arc` is joined to the tree by exact
     * block-**range** pair (`buildArcColumn` in src/web/tree.ts), and an entry
     * whose range matches no node is dropped from the reading view without a
     * word. A rebuilt tree may legitimately choose different boundaries, and
     * `arc` never gets the chance to notice: `cascadeForce` (src/jobs.ts) only
     * names steps **already in the job**, so a job of `steps: ["structure"]` does
     * not run `arc` at all — and a stamp that is never consulted is no defence.
     * (This paragraph said *"`arc` has no stamp at all"* when it was written on
     * 2026-08-27, in `414f3f96`. `arc` gained one two days later, in the
     * `StepDefinition` below; the hazard survived the fix, for the reason just
     * given, so the decision here is unchanged and only its reason is.)
     *
     * The tree's own comment in src/web/tree.ts has said as much all along:
     * *"ids are positional and a re-run of `npm run structure` renumbers them"*.
     *
     * **So a stamp here needs consumer invalidation first**, which does not
     * exist: `cascadeForce` is computed once from explicit force flags when the
     * job is created (src/jobs.ts), and cannot hear a step deciding at run time
     * that it is stale. Landing that is part of the transactional runner, not
     * of a stamp.
     *
     * **The Postgres artefact store needs no special case for this**, and an
     * earlier version of this comment said it did. `has` means readable outputs
     * plus a `done` run row, uniformly; with no stamp,
     * `stepIsDone` returns true once `has` does. Teaching
     * storage a private freshness rule for `structure` would put the pipeline's logic
     * in the storage layer *and* walk straight back into the hazard above, by a
     * different door. GPT Sol, 2026-08-28;
     * docs/plans/260828b-artifacts-pg-has-sol.md.
     *
     * **What the runner must still do is record the hash.** Having no expected
     * stamp and recording no input are different things: `finishStepRun` has to
     * be given `hashBlocks(blocks)` for this step, because
     * `reasonsNotToPublish` compares `structure.input_hash` against the stored blocks
     * and refuses the publication when they differ — so a `structure` left carrying
     * `NO_INPUT_HASH` would make every article unpublishable.
     *
     * **The `isDone` below is not that stamp.** It asks nothing about the
     * blocks: only whether the stored tree is the stand-in a first import
     * opened with, which this step has still to replace.
     */
    isDone: (ctx, store) => structureIsNotAStandIn(ctx, store),
    async run(ctx, store, checkpoints) {
      /* **Stage 3's copy, through the store**, which is the same artefact
         `blocksPathFor` used to open by path — `output/<slug>.blocks.json`, not
         the copy this step is about to write into `data/`. Reading the other
         one would build the tree from the blocks the *last* run of this step
         produced. */
      const file = await store.read(ctx.slug, "blocks", "blocks");
      if (!file?.blocks) {
        throw stageFailure("ours", {
          generic: `No blocks for "${ctx.slug}" — run the blocks step first.`,
        });
      }
      /* Read the title for a possible headings fallback: its root needs a name
         and no model is there to write one. The model path ignores it. */
      const meta = await store.read(ctx.slug, "extract", "meta");
      /* **The mark is a request; this is what honours it.** Only an article
         that has never been published opens early: on anything else a reader is
         already looking at a real tree, and replacing it with a stand-in is how
         the earlier attempts lost it. Asked of the store here as well as being
         decided at `enqueue`, so the job that builds the real tree — which runs
         after the first publication, whatever mark it carries — always reaches
         the model.
         docs/plans/261005j-open-the-article-before-structure-and-swap-the-real-tree-in-live.md. */
      const headingsOnly = ctx.headingsFirst === true && !(await store.hasEarlierBlocks(ctx.slug));
      const run = await generateStructure({
        blocks: file.blocks,
        slug: ctx.slug,
        ...(headingsOnly ? { headingsOnly: true as const } : {}),
        ...(meta?.title ? { articleTitle: meta.title } : {}),
        /* Where the **label batches** are kept as they land, one row each, so a
           run that dies eight batches into a book costs one batch rather than
           eight. It was `ctx.dir` until 2026-09-01, which on Vercel is a
           job-scoped `/tmp` the retry never sees. */
        checkpoints,
        onProgress: ctx.report,
        signal: ctx.signal,
        power: ctx.power,
        /* Only the deepening wave reads it, and only to decide whether to start
           another scoped call — see `StepContext.deadlineAt`. With the flag off
           it changes nothing at all. */
        ...(ctx.deadlineAt !== undefined ? { deadlineAt: ctx.deadlineAt } : {}),
        ...(ctx.stepBudgetMs !== undefined ? { stepBudgetMs: ctx.stepBudgetMs } : {}),
        /* Lets the slices ask for another window when they run out of time.
           `generateStructure` then throws `NeedsAnotherWindow` and nothing
           below this line runs: src/another-window.ts. */
        ...(ctx.window !== undefined ? { window: ctx.window } : {}),
      });
      /* `run.elapsedMs`, not a timer around this closure. The stage times the
         model call itself, which is the number that answers "what does a tree
         cost"; a timer out here would fold in reading blocks.json and writing
         two files, and quietly drift as that IO changed. Same for the other two
         model steps. */
      plog.info(
        {
          slug: ctx.slug,
          step: "structure",
          model: run.model,
          /* A model's tree, or the document's own headings and why. Logged at
             every value so the rate of the fallback can be read off the log:
             src/structure.ts § `StructureSource`. */
          source: run.source.by,
          /* Which lease window of the job this ran in: 2 or 3 is a structure
             that needed a hand-back to finish. `null` with no queue. A window
             that ended in a hand-back does not reach this line; it is logged
             in src/structure.ts and by the walk in src/jobs.ts. */
          window: ctx.window?.number ?? null,
          sourceReason: run.source.by === "headings" ? run.source.reason : null,
          /* The slices path: how many, how many re-asked, refilled and asked
             for in a second pass, whether the root was asked for twice, or
             why it gave way to the headings.
             src/structure-slices.ts. */
          slices: run.source.by === "slices" ? run.source : null,
          slicesFailed:
            run.source.by === "headings" && run.source.reason === "answer-too-long" ? run.source.slicesFailed : null,
          /* Three counts, not one, and `strandedSupplement` is the one that
             matters: it is how an operator learns the apparatus was left out of
             the structure on a run that otherwise reports success. */
          supplementNodes: run.supplementNodes,
          supplementBlocks: run.supplementBlocks,
          strandedSupplement: run.strandedSupplement,
          /* What the stage forgave the model, logged at zero as well as above
             it — an operator watching these climb is watching the structure
             prompt drift.

             **`repairedBlocks` and `largestRepair` are new since the tiling
             repair stopped being bounded at one block** (src/structure.ts §
             `planChildRanges`). The count alone used to say everything,
             because every repair was the same size; it now covers both a
             boundary a paragraph out and a section handed forty blocks that
             belonged to its neighbour. The largest is the one that says "go and
             look", and it is not recoverable from the sum. */
          repairedRanges: run.repairedRanges,
          repairedBlocks: run.repairedBlocks,
          largestRepair: run.largestRepair,
          /* **Sections the answer proposed that were not stored.** The only one
             of these that means something was lost rather than moved, and since
             2026-08-31 the only remaining way a tiling fault costs the reader
             anything at all — nothing about the tiling refuses an answer now.
             src/structure.ts § `BuildReport.droppedChildren`. */
          droppedChildren: run.droppedChildren,
          /* **Starts that named no block and did not cost the article.** A
             prompt drifting into naming blocks that do not exist shows up here
             and nowhere else, because a last answer with one still builds.
             src/structure.ts § `BuildReport.unresolvedStarts`. */
          startsDropped: run.startsDropped,
          droppedHeadings: run.droppedHeadings,
          /* **Socratic questions written but not kept.** Nothing on screen
             distinguishes a question the model chose not to write from one
             this stage threw away, so this is the only place a prompt that
             had drifted into writing unusable ones would show up.
             src/structure.ts § `questionFor`. */
          droppedQuestions: run.droppedQuestions,
          /* **Rungs that restated their parent**, spliced away rather than
             stored — two gist columns of identical extent is a duplicated cell
             the reader sees, not a wasted column. Nothing about it moves a
             block, so it is its own figure rather than a repair.
             src/structure.ts § `collapseRestatedRungs`. */
          collapsedRungs: run.collapsedRungs,
          /* **Sub-sections made, and author headings swallowed.** The fourth
             level is optional, so its absence and a prompt that stopped making
             it look the same on screen. src/structure-depth.ts. */
          subsections: run.subsections,
          deepenedSections: run.deepenedSections,
          swallowedHeadings: run.swallowedHeadings,
          /* **`labelsDropped`, `labelBatches`, `labelsResumed` and `labelCalls`
             were here until 2026-09-06** and are on the `labels` step's own log
             line now. Not dropped: a paragraph the model would not label leaves
             no trace in the product at all, so the count has to be logged
             somewhere — it is just that this step no longer asks for a label.
             docs/reusable/silent-success.md. */
          /* **Was the tree bought or replayed?** Until 2026-09-05 this was
             printed only by `src/structure.ts`'s own `main()`, and stage E of
             docs/plans/260903f-delete-the-spideryarn-store-flag-and-the-filesystem-store.md
             deleted that CLI — so taking the deletion whole would have dropped
             the one signal that says which. It belongs here anyway: it is the
             field that says why a forced re-run was cheap, and without it the
             only way to tell is to infer it from a token count, which is what
             evals/deepen/ was reduced to doing. */
          wholeDocumentResumed: run.wholeDocumentResumed,
          /* 2 is an answer that did not become a tree, asked for again —
             src/structure.ts § the re-ask. Logged at 1 too, so a rate can be read.
             On the slices path it counts every request started, including failures and transport retries. */
          wholeDocumentCalls: run.wholeDocumentCalls,
          /* **What the deepening wave did**, and `null` where nobody asked for
             one — which is every article until stage 8 moves the flag
             (src/structure-deepen.ts § `DEEPEN_ENV`). Nested rather than eight
             flat fields, because it is one feature's story and it is read as
             one: how many sections were eligible, how many came back, what the
             verdicts said, and what the wave could not do — a section too large
             to ask about, a call the deadline would not admit, a 429. Every one
             of those leaves a correct article and a shallower tree, which is
             precisely the shape that needs a number rather than a symptom.
             docs/reusable/silent-success.md. */
          deepen: run.deepen,
          deepenFailed: run.deepenFailed,
          /* **Stage 2, the sub-section pass** (src/structure-subsections.ts):
             how many sections were eligible, how many came back, and why the
             rest were skipped. Logged at every value, `null` where it did not
             run. Plan 261101d. */
          subsectionPass: run.subsectionPass,
          subsectionPassFailed: run.subsectionPassFailed,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          cacheReadTokens: run.cacheReadTokens,
          cacheWriteTokens: run.cacheWriteTokens,
          ms: run.elapsedMs,
          blocks: run.blocks,
          sections: run.internal,
        },
        `structure ${ctx.slug}: ${run.internal} sections over ${run.blocks} blocks`,
      );
      /* The drop is said on the progress card too, and only when there is one.
         The log line above is where an operator would look afterwards; this is
         the one moment somebody is already watching, and a paragraph with no
         nav label leaves no other mark on the article. */
      /*
       * **All three artefacts in one `parts`, and only `inputHash` in the stamp.**
       *
       * One map, so the store writes the tree, the labels and stage 4's copy of
       * the blocks together. That is what replaces the write order this stage
       * used to keep by hand — labels, blocks, tree last — which was never the
       * crash-safety property its comments claimed. It held because `stepIsDone`
       * reads *file exists* as *step done* and `writeFile` truncates before it
       * writes. Under one map both halves of that reasoning are gone, and
       * `src/structure.ts` now says so where it used to say the other thing.
       *
       * **`inputHash` and nothing else**, and the reason changed shape on
       * 2026-09-06 without changing the answer.
       *
       * It used to be a *clash*: `STAMP_SOURCE.structure` is `"labels"`, so
       * `assertStampAgrees` compared whatever was passed here against the labels
       * file's own `version` and `generator` — `labels/2` and a model — and a
       * `promptVersion` of `toc/3` beside it threw on every ingest.
       *
       * This step now writes a `PendingLabelsFile`, which carries **neither**
       * field (src/labels.ts), so `assertStampAgrees` has nothing to compare a
       * `promptVersion` against and would no longer throw. It is still
       * `inputHash` alone, and now for a plainer reason: a stamp is the
       * provenance of the artefact it is read off, and this step buys no labels
       * — recording the *tree's* prompt version in a field whose established
       * meaning is the labels prompt would put a second pass's provenance on
       * this one's receipt. `structureVersion` inside the manifest is where the
       * tree's version already lives.
       *
       * `run.inputHash` *is* `parts.labels.sourceHash`, read off the artefact
       * rather than recomputed here.
       *
       * The hash comes back from the stage rather than being `hashBlocks(...)`
       * here, because a second computation of "the blocks hash" is exactly how
       * the two sides of that comparison come to disagree.
       *
       * **There is nothing to clean up, and that is the change of 2026-09-01.**
       * `run.clearCheckpoint` used to be here as a deliberate omission — it threw
       * the whole `labels-progress.json` away, and calling it before the
       * artefacts were stored would have discarded a paid label pass. One row
       * per batch removes the hazard rather than guarding it: there is no
       * whole-file manifest to delete, no `runId` deciding whose it is, and no
       * delete on success at all. Retention is the sweep's
       * (`scripts/checkpoints-sweep.ts`, `sweepPgCheckpoints`), which is where a
       * cache's lifetime belongs. src/store/checkpoints.ts § Retention.
       */
      /**
       * **The deepening clause is reader-scale, and the operator's numbers are
       * deliberately not here.**
       *
       * `detail` is persisted with the step and rendered on the reader's
       * progress card (`src/web/AddArticle.tsx`), so it takes the same shape as
       * the `labelsDropped` clause above: a sentence for the one moment somebody
       * is already watching. `withheld` and `uncheckpointed` are operator
       * telemetry about checkpoint rows — "0 saved for retry, 0 not saved" is
       * noise on a card — and they are in the log line above, which is where
       * `src/jobs.ts` says a step's real numbers belong.
       *
       * **Silent when the flag is off**, because a clause about a feature nobody
       * asked for reads, at zero, as "tried and found nothing" — the distinction
       * `deepen: null` exists to keep. Silent at `targets === 0` for the same
       * reason. A failure is *not* silent: the step succeeds and the reader gets
       * a shallower tree than the article was going to get, and that should not
       * be something only a log knows. ⟨Fable and GPT Sol, 2026-09-05, arbitrating
       * where the counters went when the CLI that printed them was deleted.⟩
       */
      const deepened =
        run.deepenFailed
          ? ", deepening failed (tree kept)"
          : run.deepen && run.deepen.targets > 0
            ? `, ${run.deepen.expanded} of ${run.deepen.targets} sections deepened`
            : "";
      /* Stage 2 on the card: silent when it found nothing to divide, said when it
         divided something or failed, as the deepening clause above is. */
      const divided = run.subsectionPassFailed
        ? ", sub-sections failed (tree kept)"
        : run.subsectionPass && run.subsectionPass.made > 0
          ? `, ${run.subsectionPass.made} divided into sub-sections`
          : "";
      /* **The "N paragraphs unlabelled" clause left with the labels**
         (2026-09-06). It is on `STEPS.labels`'s `detail` now, which is the card
         the reader is watching while a label run is going; saying it here would
         be a sentence about a pass this step did not make, and at this point in
         an ingest **every** paragraph is unlabelled, which is not news. */
      /* The job record is where somebody asks why this article has no gists. */
      const fromHeadings = structureSourceDetail(run.source);
      return {
        parts: run.parts,
        stamp: { inputHash: run.inputHash },
        detail: `${run.internal} sections over ${run.blocks} blocks${fromHeadings}${deepened}${divided}`,
      };
    },
  },

  /**
   * Stage 4b — the per-paragraph navigation labels, and **the reason this whole
   * plan exists.**
   *
   * It was the second half of `structure` until 2026-09-06, and it was
   * 79.5–92% of that step's wall clock: one measured call took 602 s of a 682 s
   * pass, against a claimant deadline of 740 s. So it is its own step, off
   * `DEFAULT_INGEST_STEPS`, bought later by a job nobody is watching.
   * docs/plans/260906a-labels-leave-the-blocking-hierarchy-step.md.
   *
   * **It produces the tree as well as the manifest**, which no other step here
   * does with somebody else's artefact. `mergeLabels` writes the labels onto
   * the leaves, and the merged tree is what the reading view opens — so the two
   * are one write, or they are a tree describing labels that are not in it.
   * `writeArtefacts` refuses a `tree` with no manifest beside it for the
   * mirror-image reason.
   *
   * **A `stamp`, and deliberately no `isDone`.** The receipt is what says
   * whether this step ran — `hasArtefacts` (src/store/artifacts-pg.ts) asks the
   * asking step's own `revision_step_runs` row before it looks at any artefact,
   * so an `isDone` would be a second check of a fact the row already carries.
   * **And the stamp is not the structure-currency check.** That is the receipt
   * *deletion* in `writeArtefacts`: a re-cut tree can only come from a tree
   * write, a tree write always carries a manifest, and a pending manifest
   * deletes this step's row — so a stale tree leaves nothing here to compare
   * against. What the stamp catches is the one case the deletion cannot see, a
   * prompt or a model bump with no `structure` run behind it.
   */
  labels: {
    name: "labels",
    label: "Labelling the paragraphs",
    /**
     * **Both, and the tree is not incidental.** This step reads the tree
     * `structure` cut, merges the labels into its leaves and writes it back, so
     * `tree` is genuinely one of its outputs. It is also what makes
     * `writeArtefacts`'s refusal — a `tree` with no `labels` beside it — a rule
     * every writer of the tree has to keep rather than one step's habit.
     * tests/labels-step-registration.test.ts pins the pair.
     */
    produces: ["labels", "tree"],
    /**
     * The blocks these labels were written against, the prompt that wrote them
     * and the model that ran — the same three `stampOf` reads back off the
     * manifest's `sourceHash`, `version` and `generator`.
     *
     * `null` when the blocks cannot be read, which answers not-current: the
     * safe way to be wrong here is a model call.
     */
    async stamp(ctx, store) {
      const file = await store.read(ctx.slug, "structure", "blocks");
      if (!file?.blocks) return null;
      return {
        inputHash: hashBlocks(file.blocks),
        promptVersion: LABELS_PROMPT_VERSION,
        model: CAPABLE_MODEL,
      };
    },
    async run(ctx, store, checkpoints) {
      /* Stage 4's copy of the blocks, and the tree it cut them into. Both, and
         from the same step, because the batches are cut along the tree's own
         section boundaries — a label's job is to tell its paragraph apart from
         its neighbours, so the model has to see the neighbours. src/labels.ts. */
      const file = await store.read(ctx.slug, "structure", "blocks");
      const structure = await store.read(ctx.slug, "structure", "tree");
      if (!file?.blocks || !structure) {
        throw stageFailure("ours", {
          generic: `No tree for "${ctx.slug}" — run the structure step first.`,
        });
      }
      const run = await generateLabels({
        tree: structure,
        blocks: file.blocks,
        slug: ctx.slug,
        /* **The checkpoint namespace stays `structure-labels`**, and that is the
           one thing this split must not tidy. `batchFingerprint` carries no step
           and no job identity, so every checkpoint row written before today
           survives — but only while the key does not move. Renaming it would
           invalidate every stored row and buy the next run nothing.
           src/store/checkpoints.ts. */
        checkpoints,
        onProgress: ctx.report,
        signal: ctx.signal,
        power: ctx.power,
      });

      /* The artefacts, assembled once, with every check below asked of *this*
         object rather than of the locals it came from — the discipline
         src/structure.ts § `parts` explains at length, for the same reason: a
         tree merged from one set of labels and returned beside another is a pair
         that looks finished and describes two different articles. */
      const parts = { labels: run.file, tree: mergeLabels(structure, run.file.labels) };

      /* **`checkCoverage` moved here from `generateStructure` on 2026-09-06**,
         and this position is the point of it: after the merge, over the tree
         about to be written, and before anything can set `nav_label_status` to
         `ready`. Its two per-batch siblings, `assertEveryBlockLabelled` and
         `assertInsideCoverageFloor`, are inside `generateLabels` and travelled
         with it for free. */
      checkCoverage(parts.labels.labels, parts.tree, file.blocks);

      plog.info(
        {
          slug: ctx.slug,
          step: "labels",
          model: generatorFor(ctx.power),
          /* The one thing this stage forgives with no trace in the product: a
             paragraph the model would not label twice running is a leaf with no
             row, which renders as nothing rather than as an error. Logged at
             zero, so that an article quietly losing ten labels is a line
             somebody can see rather than an absence nobody can.
             src/labels.ts § `droppedBudget`, docs/reusable/silent-success.md. */
          labelsDropped: run.dropped.length,
          /* **What the checkpoints actually bought this run**, at zero as well
             as above it. `generateLabels` logs `{ asked, found }` at its read,
             which is what the store returned; these are what the stage
             *accepted*, and the gap between them is a batch that was stored and
             then rejected as not covering the blocks it was asked about — a
             failure with no other symptom.
             docs/postmortems/260904a-a-retry-minted-a-fresh-name-so-the-checkpoints-could-never-be-found.md. */
          labelBatches: run.batches,
          labelsResumed: run.resumed,
          /* What it actually paid for, beside what it resumed. */
          labelCalls: run.calls,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          cacheReadTokens: run.cacheReadTokens,
          cacheWriteTokens: run.cacheWriteTokens,
          ms: run.elapsedMs,
          blocks: file.blocks.length,
        },
        `labels ${ctx.slug}: ${Object.keys(run.file.labels).length} paragraphs labelled`,
      );

      return {
        parts,
        /* Three values, and all three are read back off the manifest by
           `stampOf`. `inputHash` comes off the artefact rather than being hashed
           again here, for the reason src/structure.ts gives at its own
           `inputHash`: two computations of "the blocks hash" is how the two
           sides of `assertStampAgrees` come to disagree. */
        stamp: {
          inputHash: run.file.sourceHash,
          promptVersion: run.file.version,
          model: run.file.generator,
        },
        /* **The reader-scale sentence, moved here with the pass it is about.**
           It was on `structure`'s `detail` until 2026-09-06, where after the
           split it would have said "every paragraph unlabelled" on every
           ingest. The operator's numbers stay in the log line above, which is
           where src/jobs.ts says a step's real numbers belong. */
        detail:
          `${Object.keys(run.file.labels).length} paragraphs labelled` +
          (run.dropped.length > 0
            ? ` (${run.dropped.length} paragraph${run.dropped.length === 1 ? "" : "s"} unlabelled)`
            : ""),
      };
    },
  },

  /* Stage 4.5 — the article's own images, fetched and kept beside it.
     src/collect-assets.ts does the work; src/assets.ts is its pure half.

     **A step that hosts the article's images**, included in
     DEFAULT_INGEST_STEPS without an extra request: nobody has to
     ask for it, because leaving it undone means every reader's browser
     announces itself to the publisher's CDN once per image, per read. It is
     not free of model calls, as this said until 2026-10-07: for a PDF,
     `recoverPdfFigures` asks a model to locate the figures
     (`openRouterFigureLocator`, logged below as `figuresLocateCalls`).

     It reads stage 4's `blocks.json` rather than the extracted HTML, so it
     fetches exactly the URLs the reader will ask for — and so its freshness is
     a hash of those URLs and of the PDF figure markers beside them. */
  assets: {
    name: "assets",
    label: "Fetching the images",
    produces: ["assets"],
    /* Two values, not three: what this step's inputs hash to, and this step's
       own version. **No model**, so no `generator` on the artefact and no
       `model` here — `sameStamp` compares only the fields the expected stamp
       declares, so naming one nothing writes would make every manifest look
       stale for ever. `ASSETS_VERSION` is the string the artefact carries; it
       is imported rather than spelled again here, because two copies of one
       version string that drift show up as an artefact that never regenerates.

       **Not `inputHashFor`, since 2026-09-06**, and that was a live instance of
       the family the comment on `articleInputHash` above records: `inputHashFor`
       is `hashBlocks`, which canonicalises `id`, `text`, `role` and `treatment`
       and **not** `block.html` (src/source-hash.ts). Adding a PDF figure marker
       to a captioned figure changes the html and nothing else, so a
       carried-forward empty manifest would have gone on reporting itself
       current and this step would never have run against a PDF's figures.
       `assetsInputHash` hashes what the step actually consumes — the image URLs
       in the blocks and the figure refs in the blocks — which is the rule
       `articleFingerprint` states and the three stages named above broke.
       GPT Sol, D1-4. */
    stamp: async (ctx, store) => {
      const file = await store.read(ctx.slug, "structure", "blocks");
      /* `null` is *"we cannot tell"* and answers not-current, exactly as
         `inputHashFor` does — and must not be confused with a hash that fails to
         match. Both answer not-current; only one is a stale artefact. */
      if (!file?.blocks) return null;
      return { inputHash: assetsInputHash(file.blocks), promptVersion: ASSETS_VERSION };
    },
    async run(ctx, store) {
      const file = await store.read(ctx.slug, "structure", "blocks");
      if (!file?.blocks) {
        /* `ours` rather than a fetch failure: nothing was refused, we simply
           cannot find the blocks this step is defined against. */
        throw stageFailure("ours", {
          generic: `No blocks for "${ctx.slug}" — run the structure step first.`,
        });
      }
      const run = await collectAssets({
        blocks: file.blocks,
        signal: ctx.signal,
        onProgress: (done, total) => ctx.report(`${done}/${total} images`, { done, total, unit: "image" }),
      });
      const figures = await recoverPdfFigures(ctx, store, file.blocks, { locate: openRouterFigureLocator });
      /* No URLs and no hostnames. A log of the images in somebody's article is
         a reading history one step removed, and the counts are what an operator
         wants: `deduped` going from sometimes to never is how you find out the
         canonical keys have stopped being content hashes, and `failed` rising
         is how you find out a publisher has started refusing us. */
      plog.info(
        {
          slug: ctx.slug,
          step: "assets",
          images: run.assets.entries.length,
          stored: run.stored,
          failed: run.failed,
          deduped: run.deduped,
          /* How many of the stored ones are a bigger `srcset` candidate rather
             than the `src` — the number the 260911a trial is judged on beside
             `kb`. */
          fromSrcset: run.fromSrcset,
          kb: Math.round(run.bytes / 1024),
          ms: run.elapsedMs,
          /* What actually failed, from `collectAssets`, and only when there
             are any. Redacted and bounded there — no URLs, no tokens — and it
             carries the status, which is what says whether this is about the
             publisher or about us: a `CorruptObject` means something is at a
             canonical name that does not hash to it (src/store/blobs.ts), and
             a `Storage put failed (415)` on every image at once means our own
             bucket's allowlist has drifted. The *name* alone said "Error" to
             both. At most five distinct ones, then `"+N more"`, because the
             message no longer collapses the way a name did.
             src/collect-assets.ts § `describeStorageFailure`. */
          ...(run.storageErrors.length ? { storageErrors: run.storageErrors } : {}),
          /* Only for a PDF, and only counts — a log of which figures of which
             paper a reader has is a reading history one step removed, exactly
             as the image counts above are deliberately not URLs. */
          ...(figures
            ? {
                figures: figures.entries.length,
                figuresStored: figures.stored,
                /* How many of those were drawn from a page rather than decoded
                   from a bitmap — docs/plans/260912a-figure-2-vector-figures-from-a-pdf.md. */
                figuresDrawn: figures.drawn,
                /* …and how many a model located, from how many questions —
                   docs/plans/260924e-a-pdf-figure-paired-to-the-wrong-caption.md. */
                figuresLocated: figures.located,
                figuresLocateCalls: figures.locateCalls,
                figuresMs: figures.elapsedMs,
                ...(figures.storageErrors.length
                  ? { figureStorageErrors: figures.storageErrors }
                  : {}),
              }
            : {}),
        },
        `assets ${ctx.slug}: ${run.stored} stored, ${run.failed} failed`,
      );
      const failed = run.failed ? `, ${run.failed} left hot-linked` : "";
      /* **Spread onto the manifest rather than written by `collectAssets`**, so
         that the two halves of this step stay two functions: one is a network
         and a byte budget for URLs, the other is a PDF and a bucket, and
         neither needs to know the other ran. `pdfFigures` is *absent* rather
         than empty when there is nothing — for a web article, for a PDF whose
         transcription found no figures, and for an article ingested before this
         existed — because all three mean the same thing to the reading view and
         only the presence of a marker makes the field worth reading at all.
         src/assets.ts § `Assets`. */
      const assets: Assets = {
        ...run.assets,
        ...(figures && figures.entries.length ? { pdfFigures: figures.entries } : {}),
        /* **Stopped part-way: kept, and not current.** The reader's Stop can
           land while this, an import's last step, is running, and the queue then
           keeps and publishes what it returns (src/jobs.ts § `transitionAfter`).
           Every image not yet fetched is in `entries` as a failure; with the real
           hash the next ordinary run would skip the step and never fetch them.
           Asked of the signal after both halves have returned, so a Stop during
           either counts. `STOPPED_PART_WAY` in src/collect-assets.ts. */
        ...(ctx.signal.aborted ? { sourceHash: STOPPED_PART_WAY } : {}),
      };
      const drawn = figures?.stored ? `, ${figures.stored} figures recovered` : "";
      return {
        parts: { assets },
        detail: `${run.stored} images stored${failed}${drawn}`,
      };
    },
  },

  /* Stage 5b. */
  arc: {
    name: "arc",
    label: "Writing the arc",
    produces: ["arc"],
    /**
     * **Added 2026-08-29, and it fixes a live bug rather than only enabling the
     * deferral it was written for.**
     *
     * `FORCE_ONLY_WHEN_NAMED` above says of this step: *"it cannot tell whether
     * it is current, so its position is the only signal there is. Give it a
     * freshness check of its own and it belongs here too."* Position was never
     * quite enough — `cascadeForce` (src/jobs.ts) only names steps **already in
     * the job**, so a forced `steps: ["structure"]` has never reached `arc`. The tree
     * is re-cut, `arc.json` still exists, `stepIsDone` sees a file and skips, and
     * the reading view then drops every arc entry whose range no longer matches a
     * node — with no error and no gap, because `TableView` falls back to the root
     * gist. So anyone who has refreshed just the table of contents already has a
     * truncated arc and no way of knowing.
     *
     * **Four inputs, like `ideas`, and for the same reason plus one.** Blocks and
     * tree because section boundaries move without a block changing, and this
     * stage writes one sentence per *part*; `structureHash` also covers titles and
     * gists, which matters because `renderParts` builds the prompt from them.
     * **And the metadata**, which is this step's own addition: `generateArc` hands
     * `meta.json` to `articleText`, which puts `TITLE:`, `BY:` and
     * `PUBLISHED IN:` at the head of the prompt — and those three are stage 2's
     * own reading of the page, so a re-extraction moves them. (An earlier note
     * here cited the reading view's rename instead; that is a shelf override no
     * generator reads. GPT Sol, 2026-08-31.)
     *
     * `null` is "we cannot tell", which the runner must not confuse with a hash
     * that fails to match: both answer not-current, but only one is a stale
     * artefact. Absent metadata is **not** one of those cases — `generateArc`
     * tolerates a missing `meta.json` on purpose, so "no meta" is a legitimate
     * input and `inputFingerprint` hashes it as one.
     */
    stamp: async (ctx, store) => {
      const article = await tryReadArticle(ctx.slug, store);
      if (!article) return null;
      return {
        inputHash: arcFingerprint(article.blocks, article.tree, article.meta),
        promptVersion: ARC_PROMPT_VERSION,
        model: CAPABLE_MODEL,
      };
    },
    async run(ctx, store) {
      const run = await generateArc({
        article: await readArticle(ctx.slug, store),
        onProgress: ctx.report,
        signal: ctx.signal,
        power: ctx.power,
        cacheArticle: ctx.cacheArticle,
        ...(ctx.deadlineAt !== undefined ? { deadlineAt: ctx.deadlineAt } : {}),
      });
      plog.info(
        {
          slug: ctx.slug,
          step: "arc",
          model: run.model,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          cacheReadTokens: run.cacheReadTokens,
          cacheWriteTokens: run.cacheWriteTokens,
          ms: run.elapsedMs,
          blocks: run.blocks,
          parts: run.parts.length,
        },
        `arc ${ctx.slug}: ${run.arc.entries.length} sentences over ${run.parts.length} parts`,
      );
      return {
        parts: { arc: run.arc },
        detail: `${run.arc.entries.length} sentences, one per part`,
      };
    },
  },

  /* Stage 5c — the thread. In this list but not in DEFAULT_INGEST_STEPS: it
     runs when somebody asks for a thread, not on every ingest.

     It knows whether its artefact is *current* rather than merely present: the
     stamp compares the stored `sourceHash` against the blocks the store holds,
     and the prompt version and model id with it. Which is why `thread` is also
     in FORCE_ONLY_WHEN_NAMED: it does not need the positional force-cascade to
     notice that the article moved, and being swept into one would only cost a
     model call for nothing. Read those two notes together; neither is safe on
     its own. */
  thread: {
    name: "thread",
    label: "Writing the thread",
    produces: ["thread"],
    /* Was `threadIsCurrent(ctx.dir)`, which did these same three comparisons by
       hand and read the article's directory rather than the store — deleted in
       D0 (docs/plans/260827aa-delete-the-importer.md). The comparison belongs in one
       place (`sameStamp`); only the three values belong to the stage. */
    stamp: async (ctx, store) => {
      /* The blocks, the tree and the metadata head **with its URL** since
         `tweets/5`, which sends `articleWithIds` — the FAQ's stamp exactly, and
         the same fingerprint `generateArticleThread` stores as `sourceHash`, handed
         the same real, nullable metadata. src/article-thread.ts § `inputFingerprint`. */
      const article = await tryReadArticle(ctx.slug, store);
      if (!article) return null;
      return {
        inputHash: articleThreadFingerprint(article.blocks, article.tree, article.meta),
        promptVersion: ARTICLE_THREAD_PROMPT_VERSION,
        model: CAPABLE_MODEL,
      };
    },
    async run(ctx, store) {
      const run = await generateArticleThread({
        article: await readArticle(ctx.slug, store),
        profile: ctx.profile ?? null,
        onProgress: ctx.report,
        signal: ctx.signal,
        power: ctx.power,
        cacheArticle: ctx.cacheArticle,
      });
      const over = run.over > 0 ? `, ${run.over} over ${run.thread.limit}` : "";
      /* `run.thread.generator` is this stage's model id — it is already stored
         on the thread, because the stamp compares it to decide whether a thread
         needs rewriting. So unlike structure and arc, nothing had to be added to
         src/article-thread.ts to log it. */
      plog.info(
        {
          slug: ctx.slug,
          step: "thread",
          model: run.thread.generator,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          cacheReadTokens: run.cacheReadTokens,
          cacheWriteTokens: run.cacheWriteTokens,
          ms: run.elapsedMs,
          posts: run.thread.posts.length,
          over: run.over,
          /* Counts only. A post that lost every passage still ships; this is
             how anyone finds out the model stopped naming them. */
          droppedIds: run.dropped.unknownIds,
          droppedOverCap: run.dropped.overCap,
          unlinkedPosts: run.dropped.unlinkedPosts,
        },
        `thread ${ctx.slug}: ${run.thread.posts.length} posts${over}`,
      );
      return {
        parts: { thread: run.thread },
        detail: `${run.thread.posts.length} posts${over}`,
      };
    },
  },

  /* Stage 5d — the glossary. In this list but not in DEFAULT_INGEST_STEPS, for
     the same reason `thread` is not: it costs a model call and it is a thing
     somebody asks for.

     The second step with a real `isDone`, and the first whose `run` is not
     idempotent in the ordinary sense: running it again on a *current* glossary
     adds terms rather than rewriting the ones there. That is deliberate and it
     is what "Find more terms" is (docs/project/glossary.md § Finding more), but
     it is also exactly why this step must never be forced by position — see
     FORCE_ONLY_WHEN_NAMED above. Read those two notes together. */
  glossary: {
    name: "glossary",
    label: "Finding the terms",
    produces: ["glossary"],
    /* The first step through the new seam, and the shape the other two follow.
       Three values — the blocks it would be written from, the prompt that would
       write it, the model that would run — where `glossaryIsCurrent` was a
       function doing the same three comparisons by hand. That function was
       deleted on 2026-08-28. This comment used to say it survived "because its
       CLI uses it"; glossary's `main()` never called it, and only its own tests
       did, so the sentence was keeping dead code alive. docs/plans/260828aj-simplification-wave-2.md § 0.5.

       `stamp` rather than `isDone` because the *comparison* belongs in one
       place (`sameStamp`) and only the four values belong to the stage. It is
       glossary that goes first purely because glossary is the one of the three
       that already exports its `PROMPT_VERSION` — see the note on `isDone`. */
    stamp: async (ctx, store) => {
      /* `articleInputHash`, not a blocks-only hash: the skeleton comes from the
         tree and the head from the metadata. See that function. */
      const inputHash = await articleInputHash(ctx, store);
      if (!inputHash) return null;
      return { inputHash, promptVersion: GLOSSARY_PROMPT_VERSION, model: CAPABLE_MODEL };
    },
    async run(ctx, store) {
      /*
       * **The store, not a path, and read before the stage runs.**
       *
       * The glossary's own file does two jobs at once, and landing D takes both
       * away in one move: `existingFor` decides whether this run *appends* to
       * the list — which is what the "Find more terms" button is — and
       * `idsByTerm` lends the list's ids to a rewrite. After D the file read
       * fails on every run and looks like a first pass, so "find more terms"
       * quietly becomes "replace the glossary", `passes` resets to 1, every
       * `?term=` link goes dead and every stored lookup is orphaned. Nothing
       * throws. docs/plans/260827aa-delete-the-importer.md § Three stages carry identity
       * in a file.
       *
       * `previousGlossaryFrom` asks the store instead, and refuses rather than
       * minting when there is a previous glossary it cannot read. A previous
       * glossary whose `sourceHash` no longer matches is *not* that case — the
       * article moved, and starting again is correct — which is the one
       * distinction this stage has that stage 3 does not.
       */
      const previous = await previousGlossaryFrom(store, ctx.slug);
      const run = await generateGlossary({
        article: await readArticle(ctx.slug, store),
        previous,
        profile: ctx.profile ?? null,
        onProgress: ctx.report,
        signal: ctx.signal,
        power: ctx.power,
        cacheArticle: ctx.cacheArticle,
      });
      const total = run.glossary.entries.length;
      plog.info(
        {
          slug: ctx.slug,
          step: "glossary",
          model: run.model,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          cacheReadTokens: run.cacheReadTokens,
          cacheWriteTokens: run.cacheWriteTokens,
          ms: run.elapsedMs,
          terms: total,
          added: run.added,
          pass: run.glossary.passes,
          /* The one number in this line that is a quality signal rather than a
             cost. An entry matching no block is the prompt's alias instruction
             not landing — the model named a term the article does not use in
             those words. It is not an error and must not fail the step, but it
             is the thing to watch when a glossary starts feeling wrong, and it
             is invisible unless it is written down. */
          unmatched: run.unmatched,
          /* **The scores the prompt requires and did not get** — src/glossary.ts
             § `GlossaryScoreDrops`. `*Absent` is the model ignoring an instruction
             that says both are mandatory; `*Rejected` is it answering `"high"`
             where a number belongs. Either one silently costs the panel its
             prioritised order, and this line is the only place it shows.
             Counts, never a term. docs/project/logging.md. */
          difficultyAbsent: run.scores.difficultyAbsent,
          difficultyRejected: run.scores.difficultyRejected,
          centralityAbsent: run.scores.centralityAbsent,
          centralityRejected: run.scores.centralityRejected,
        },
        `glossary ${ctx.slug}: ${total} terms (${run.added} new, pass ${run.glossary.passes})`,
      );
      const added = run.glossary.passes > 1 ? `, ${run.added} new` : "";
      return {
        parts: { glossary: run.glossary },
        detail: `${total} ${total === 1 ? "term" : "terms"}${added}`,
      };
    },
  },
  /**
   * **Stage 5h — the quotes**: the lines worth keeping, in the author's own
   * words. docs/project/quotes.md, docs/plans/260831j-quotes-mode.md.
   *
   * In `STEP_ORDER` but not in `DEFAULT_INGEST_STEPS`, for the reason `thread`
   * established and `glossary`, `ideas` and `sketch` have followed:
   * everything up to `arc` makes the article readable, and everything after it
   * is a thing somebody asks for.
   *
   * A **converted** step, like every step now in this registry:
   * `generateQuotes` writes nothing and this returns the artefact as `parts`.
   * A step that wrote `<dir>/quotes.json` inside `run` worked on the
   * filesystem store (gone 2026-09-05) and cannot work through one that puts
   * the artefact in a Postgres column, which is now the only kind.
   */
  quotes: {
    name: "quotes",
    label: "Choosing the quotes",
    produces: ["quotes"],
    /**
     * Three values, not four — **the profile is deliberately not in here**, and
     * this is the one place `quotes` parts company with `ideas`.
     *
     * For `ideas` the profile is in the stamp because it decides what "assumed"
     * *means*: what a reader has to bring is defined by who they are, so an
     * artefact written for a different profile answers a different question.
     * A profile changes which *lines* are worth keeping here too — but it
     * cannot change what the author wrote, so an older list is a differently
     * chosen selection of the same real sentences rather than an answer to a
     * question nobody asked. That is the glossary's position, and the read path
     * still raises the banner and lets the reader decide.
     */
    stamp: async (ctx, store) => {
      /* `null` is "we cannot tell", which is not the same answer as a hash that
         fails to match. Both mean not-current; only one means stale. The
         metadata is not one of those cases — `generateQuotes` tolerates a
         missing `meta.json` and hashes "no meta" as a legitimate input, which
         is why `tryReadArticle` answers `null` for the other two and not for
         this one. */
      const article = await tryReadArticle(ctx.slug, store);
      if (!article) return null;
      return {
        inputHash: quotesFingerprint(article.blocks, article.tree, article.meta),
        promptVersion: QUOTES_PROMPT_VERSION,
        model: CAPABLE_MODEL,
      };
    },
    async run(ctx, store) {
      /* **The store, not a path.** The previous artefact is the baseline Find
         more extends — its quotes, counters, stamps and ids — when `sourceHash`
         matches. Dropping this read would turn an append back into a replace and
         make every `?quote=` link a reader holds go dead. `previousQuotesFrom`
         refuses when there is an artefact it cannot read, and returns `null`
         quietly when there is none. */
      const previous = await previousQuotesFrom(store, ctx.slug);
      const run = await generateQuotes({
        article: await readArticle(ctx.slug, store),
        previous,
        profile: ctx.profile ?? null,
        onProgress: ctx.report,
        signal: ctx.signal,
        power: ctx.power,
        cacheArticle: ctx.cacheArticle,
      });
      const total = run.quotes.quotes.length;
      /* **This pass, not the list.** On a Find more the artefact is the old
         list plus what this pass added, and `run.dropped` is this pass's alone
         while `run.quotes.discarded` is the whole list's — the log below reads
         the first, because a prompt that has started paraphrasing shows up in
         the pass that did it, not averaged into every pass before. */
      const added = run.quotes.lastAdded ?? total;
      const appended = (run.quotes.passes ?? 1) > 1;
      plog.info(
        {
          slug: ctx.slug,
          step: "quotes",
          added,
          passes: run.quotes.passes ?? 1,
          model: run.model,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          cacheReadTokens: run.cacheReadTokens,
          cacheWriteTokens: run.cacheWriteTokens,
          ms: run.elapsedMs,
          quotes: total,
          /* **`unfound` is the number this stage exists to watch.** It counts
             lines the model offered that are nowhere in the article — the model
             paraphrasing rather than copying, which is the one failure this
             feature may not have, and which is completely invisible from
             outside: a dropped quote looks exactly like a line the model chose
             not to offer. A run that starts returning several is the prompt
             having drifted. docs/reusable/silent-success.md. */
          unfound: run.dropped.unfound,
          wrongLength: run.dropped.wrongLength,
          overlapping: run.dropped.overlapping,
          overCap: run.dropped.overCap,
          malformed: run.dropped.malformed,
          /* **Fields, not quotes** — src/quotes.ts § `QuoteScoreDrops`. Nothing here
             cost anyone a quote; each is a number the model did not give us, or
             gave us wrong. An omission is permitted by this stage's prompt and a
             rejection is not, so they are separate keys. Counts, never a quote.
             docs/project/logging.md. */
          importanceAbsent: run.scores.importanceAbsent,
          importanceRejected: run.scores.importanceRejected,
          strikingAbsent: run.scores.strikingAbsent,
          strikingRejected: run.scores.strikingRejected,
          /* The profile's LENGTH, never the profile — it is the reader's own
             words about themselves. docs/project/logging.md. */
          profileChars: ctx.profile?.length ?? 0,
        },
        appended
          ? `quotes ${ctx.slug}: ${added} more, ${total} in all (${run.dropped.unfound} not found)`
          : `quotes ${ctx.slug}: ${total} quotes (${run.dropped.unfound} not found)`,
      );
      return {
        parts: { quotes: run.quotes },
        detail: appended
          ? `${added} more, ${total} in all`
          : `${total} ${total === 1 ? "quote" : "quotes"}`,
      };
    },
  },
  /* Stage 5f — the ideas. In STEP_ORDER but not in DEFAULT_INGEST_STEPS, for
     the reason `thread` and `glossary` established: everything up to
     `arc` makes the article readable, everything after it is a thing somebody
     asks for.

     **The first step whose stamp has four values rather than three**, and both
     additions close holes the others still have — see the notes below. */
  ideas: {
    name: "ideas",
    label: "Finding the ideas",
    produces: ["ideas"],
    /**
     * Four values, where most stamped steps declare three.
     *
     * **The blocks, the tree AND the metadata** — `articleFingerprint`, which
     * this stage's `inputFingerprint` is. It was the first step to fold the
     * tree in, for a reason that matters more here than anywhere: the prompt
     * shows the model the skeleton *before* the article precisely so that it
     * judges what the argument rests on, so re-cut the sections and that
     * judgment was made against a different question while a blocks-only hash
     * reports no change at all. The metadata joined on 2026-08-31, when all six
     * article-reading stages were completed against one definition.
     *
     * **And the profile.** Every other stage records a `profileHash` and lets
     * the read path put a banner in front of the reader; none of them puts it
     * in the stamp, so nothing regenerates. For a glossary that is a gap you
     * can argue for. Here the profile decides what "assumed" *means* — a
     * physicist reading a physics essay brings everything it assumes — so an
     * artefact written for a different profile is answering a different
     * question, not merely an older one.
     */
    stamp: async (ctx, store) => {
      /* `null` is "we cannot tell", which must not be confused with a hash that
         fails to match. Both answer not-current; only one is a stale artefact.
         The metadata is **not** one of those cases: `generateIdeas` tolerates a
         missing `meta.json` and hashes "no meta" as a legitimate input, which
         is why `tryReadArticle` answers `null` for the other two and not for
         this one. */
      const article = await tryReadArticle(ctx.slug, store);
      if (!article) return null;
      return {
        inputHash: ideasFingerprint(article.blocks, article.tree, article.meta),
        promptVersion: IDEAS_PROMPT_VERSION,
        model: CAPABLE_MODEL,
        profileHash: ctx.profile ? hashProfile(ctx.profile) : null,
      };
    },
    async run(ctx, store) {
      /*
       * **The store, not a path.** The only thing the previous artefact is read
       * for is its ids, and only when `sourceHash` matches — so after landing D
       * this stage would keep working in every visible way while every `?idea=`
       * link a reader holds went dead. `previousIdeasFrom` refuses when there
       * is a previous artefact it cannot read, and returns `null` quietly when
       * there is none.
       */
      const previous = await previousIdeasFrom(store, ctx.slug);
      const run = await generateIdeas({
        article: await readArticle(ctx.slug, store),
        previous,
        profile: ctx.profile ?? null,
        onProgress: ctx.report,
        signal: ctx.signal,
        power: ctx.power,
        cacheArticle: ctx.cacheArticle,
      });
      const total = run.ideas.ideas.length;
      const assumed = run.ideas.ideas.filter((i) => i.provenance === "assumed").length;
      plog.info(
        {
          slug: ctx.slug,
          step: "ideas",
          model: run.model,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          cacheReadTokens: run.cacheReadTokens,
          cacheWriteTokens: run.cacheWriteTokens,
          ms: run.elapsedMs,
          ideas: total,
          assumed,
          /* **The quality signals, and the reason this stage has more of them
             than its neighbours.** The glossary computes its own occurrences,
             so the model cannot be wrong about a block id; here the model names
             the ids, and every one of these counts is a way it was wrong that
             is completely invisible from outside — a dropped occurrence looks
             exactly like a passage the model chose not to name.

             `unanchored` is the one to watch. It counts ideas thrown away for
             having no verifiable passage at all, which is the failure this
             stage is most likely to have: naming a topic instead of finding a
             load-bearing proposition. A run that starts returning several is
             the prompt having drifted, and nothing else would report it.
             docs/reusable/silent-success.md. */
          unanchored: run.dropped.unanchored,
          /* The second one to watch, and it is about honesty rather than
             coverage: an assumed idea that cannot say which step fails without
             it is a block id lending the look of evidence to an unargued
             claim. A run that starts returning several means the prompt has
             drifted off the thing this mode exists to be careful about. */
          unargued: run.dropped.unargued,
          overCap: run.dropped.overCap,
          unknownIds: run.dropped.unknownIds,
          unquoted: run.dropped.unquoted,
          malformed: run.dropped.malformed,
          truncatedOccurrences: run.dropped.truncated,
          /* The profile's LENGTH, never the profile — it is the reader's own
             words about themselves. docs/project/logging.md. */
          profileChars: ctx.profile?.length ?? 0,
        },
        `ideas ${ctx.slug}: ${total} ideas (${assumed} to bring)`,
      );
      return {
        parts: { ideas: run.ideas },
        detail: `${total} ${total === 1 ? "idea" : "ideas"}, ${assumed} to bring`,
      };
    },
  },
  /* Stage 5i — the timeline. In STEP_ORDER but not in DEFAULT_INGEST_STEPS, for
     the reason `thread`, `glossary`, `quotes` and `ideas` established:
     everything up to `arc` makes the article readable, everything after it is a
     thing somebody asks for.

     **The first step whose stamp reads the publication date**, and the only one
     — see its `stamp` below. docs/project/timeline.md,
     docs/plans/260831i-timeline-mode.md. */
  timeline: {
    name: "timeline",
    label: "Reading the dates",
    produces: ["timeline"],
    /**
     * **Three values, and the third is one no other step hashes: the
     * publication date.**
     *
     * `timelineFingerprint` is `datedArticleFingerprint` (src/source-hash.ts),
     * not the `articleFingerprint` four of these stages use and not the
     * `articleWithIdsFingerprint` `ideas` and `sketch` use. It is the blocks,
     * the tree and a metadata head that carries `publishedAt`.
     *
     * The date is **load-bearing here rather than defensive**. It is the
     * reference frame the parser reads a year-less "on July 7" against, and
     * nineteen of the twenty-four temporal expressions on the test article are
     * year-less — so a publisher re-dating a post changes almost every row of
     * this artefact, and not one word of any other. That is exactly why it is in
     * the hash of the stage that names it **and no other**: widening the shared
     * `MetaFingerprint` would have marked five paid artefacts stale over bytes
     * no model ever saw, on the first re-extraction, silently.
     *
     * **And no `profileHash`**, unlike `ideas` and `sketch` — a decision rather
     * than an omission. Who is reading changes what an *idea* is; it does not
     * change when something happened, so there is one fewer reason to
     * regenerate. docs/plans/260831i-timeline-mode.md § Freshness.
     */
    stamp: async (ctx, store) => {
      /* `tryReadArticle`, where `run` below takes `readArticle`, and the
         asymmetry is deliberate. This asks *what stamp would this step write if
         it ran right now*, and an unreadable article means we **cannot tell** —
         which `stepIsDone` turns into "not current, so re-run". That is the safe
         way to be wrong; a throw here is a failed job. `null` is not the same
         answer as a hash that fails to match: both mean not-current, only one
         means stale.

         The metadata is deliberately not one of those cases. `generateTimeline`
         tolerates a missing `meta.json` and hashes "no meta" as a legitimate
         input — it is the state most of the shelf is in, because `publishedAt`
         only arrives on re-extraction — which is why `tryReadArticle` answers
         `null` for the blocks and the tree and not for this. */
      const article = await tryReadArticle(ctx.slug, store);
      if (!article) return null;
      return {
        /* **`article.meta`, `null` and all — never a stub.** `generateTimeline`
           builds `{ title: fallbackHeadTitle(tree) }` for the *prompt* when
           there is no metadata, and hashing that instead would write a
           fingerprint this stamp could never reproduce: every article without
           metadata would report stale for ever, on every run, with nothing red.
           Both sides hash the same value because both read it from the same
           place. src/timeline.ts § `generateTimeline`, which has the note about
           why a green suite is not evidence of this being right. */
        inputHash: timelineFingerprint(article.blocks, article.tree, article.meta),
        promptVersion: TIMELINE_PROMPT_VERSION,
        model: CAPABLE_MODEL,
      };
    },
    async run(ctx, store) {
      /*
       * **The store, not a path**, for the reason `ideas` gives — and with more
       * riding on it. The only thing the previous artefact is read for is its
       * ids, and only when `sourceHash` matches, so a read that quietly answered
       * `null` would keep working in every visible way while every `?event=`
       * link a reader holds went dead. Here the ids cannot be re-derived
       * afterwards either: 26 of 27 survived a regeneration by evidence and only
       * 7 of 26 would have survived by label, measured. `previousTimelineFrom`
       * refuses when there is a previous artefact it cannot read, and returns
       * `null` quietly when there is none.
       */
      const previous = await previousTimelineFrom(store, ctx.slug);
      const run = await generateTimeline({
        article: await readArticle(ctx.slug, store),
        previous,
        onProgress: ctx.report,
        signal: ctx.signal,
        power: ctx.power,
        cacheArticle: ctx.cacheArticle,
      });
      const total = run.timeline.events.length;
      const dated = run.timeline.events.filter((e) => e.dating.kind === "dated").length;
      plog.info(
        {
          slug: ctx.slug,
          step: "timeline",
          model: run.model,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          cacheReadTokens: run.cacheReadTokens,
          cacheWriteTokens: run.cacheWriteTokens,
          ms: run.elapsedMs,
          events: total,
          dated,
          /* **Whether there was a reference frame at all**, as a boolean and
             never the date itself — the date is the publisher's, and this log
             is not where article facts go (docs/project/logging.md). It is the
             single most useful signal here: with no frame every year-less
             expression is refused, so a run of 26 events and 0 dated is correct
             on a frameless article and a broken parser on a framed one, and
             nothing else distinguishes them. */
          framed: run.frame !== null,
          /* The quality signals, in the shape `ideas` established, and every one
             of them is invisible from outside: a dropped event looks exactly
             like a happening the model chose not to name.

             `unanchored` and `datedLabel` are the two to watch. The first is
             this stage naming a theme instead of finding a passage. The second
             is the "never a date of your own" ban relocating from `when` into
             the label as prose — the exact move the glossary's lesson predicts,
             and the one a review already caught here once.

             `noYearFrame` is deliberately not a fault. On a frameless article it
             is every dated expression in the piece, which is the common case and
             not a regression. docs/reusable/silent-success.md. */
          unanchored: run.dropped.unanchored,
          datedLabel: run.dropped.datedLabel,
          unknownIds: run.dropped.unknownIds,
          unquoted: run.dropped.unquoted,
          unparseablePhrase: run.dropped.unparseablePhrase,
          phraseNotInOccurrence: run.dropped.phraseNotInOccurrence,
          noYearFrame: run.dropped.noYearFrame,
          overCap: run.dropped.overCap,
          malformed: run.dropped.malformed,
          /* The only signal that the model has misread the chronology, and it
             changes nothing on screen. A high count on a plainly linear article
             is the stage failing; on this test article, which recounts the same
             three months three times, it may be the stage working. */
          orderConflicts: run.dropped.orderConflicts,
        },
        `timeline ${ctx.slug}: ${total} events (${dated} dated)`,
      );
      return {
        parts: { timeline: run.timeline },
        detail: `${total} ${total === 1 ? "event" : "events"}, ${dated} dated`,
      };
    },
  },
  /* Stage 5j — the quiz. In STEP_ORDER but not in DEFAULT_INGEST_STEPS, for
     the reason `thread`, `glossary`, `quotes`, `ideas` and `timeline`
     established: everything up to `arc` makes the article readable, everything
     after it is a thing somebody asks for.

     **No `previous`, and therefore no `BASELINE` row in
     src/store/artifacts.ts.** `ideas`, `quotes`, `glossary` and `timeline` all
     read their last artefact to lend its ids forward, because a reader holds
     `?idea=` and `?event=` links that must survive a re-run. A quiz question
     has no consumer that outlives its batch — v1 stores no attempts and there
     is no `?quiz=<id>` — so inheritance here would be machinery serving
     nothing, and `readBaseline` throws for a kind with no row precisely so that
     nobody can half-add it. docs/plans/260831al-review-quiz-sub-mode.md.
     A forced re-run therefore mints a fresh `batchId` and every question id
     with it, which is exactly what the mark route's 409 is about. */
  quiz: {
    name: "quiz",
    label: "Writing the questions",
    produces: ["quiz"],
    /**
     * `articleWithIdsFingerprint`, the one `ideas` and `sketch` use — the
     * blocks, the tree and a metadata head that carries `URL:`.
     *
     * The tree is in it for `ideas`' reason: `renderPrompt` shows the model the
     * skeleton before the article, so re-cutting the sections changes the
     * question being asked while every block stays byte-identical.
     *
     * **And no `profileHash`**, unlike `ideas` and `sketch`, although since
     * 2026-09-30 the prompt reads the profile: a reader's goal shapes the path,
     * and changing the goal must not rewrite the quiz behind them — *Write them
     * again* is how a new goal is picked up (Greg, SPIDERYARN-READING2-6Q).
     * src/quiz.ts § The profile.
     */
    stamp: async (ctx, store) => {
      /* `tryReadArticle`, where `run` below takes `readArticle` — the same
         asymmetry every stamped stage here has, and for the same reason: this
         asks *what stamp would this step write if it ran now*, and an
         unreadable article means we cannot tell, which `stepIsDone` turns into
         "not current, so re-run". A throw here would be a failed job. */
      const article = await tryReadArticle(ctx.slug, store);
      if (!article) return null;
      return {
        /* **`article.meta`, `null` and all — never a stub.** `generateQuiz`
           builds `{ title: fallbackHeadTitle(tree) }` for the PROMPT when there
           is no metadata and hands the fingerprint the real value, so both
           sides hash the same thing. Hashing the stub here instead would make
           every article without metadata report stale for ever, on every run,
           with nothing red — src/quiz.ts § `generateQuiz`.
           tests/stage-stamp-agreement.test.ts is what asks this out loud. */
        inputHash: quizFingerprint(article.blocks, article.tree, article.meta),
        promptVersion: QUIZ_PROMPT_VERSION,
        model: CAPABLE_MODEL,
      };
    },
    async run(ctx, store) {
      const run = await generateQuiz({
        article: await readArticle(ctx.slug, store),
        onProgress: ctx.report,
        signal: ctx.signal,
        power: ctx.power,
        cacheArticle: ctx.cacheArticle,
        profile: ctx.profile ?? null,
      });
      const questions = run.quiz.questions;
      plog.info(
        {
          slug: ctx.slug,
          step: "quiz",
          model: run.model,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          cacheReadTokens: run.cacheReadTokens,
          cacheWriteTokens: run.cacheWriteTokens,
          ms: run.elapsedMs,
          questions: questions.length,
          /* The profile's LENGTH, never the profile — it is the reader's own
             words. docs/project/logging.md. */
          profileChars: ctx.profile?.length ?? 0,
          /* **How much of the path leans on what came before, and where it
             broke.** `premised` counts the steps carrying a premise — a
             path with none is a list again, which is the failure the premise
             field exists to prevent. `gaps` is dropped questions that had a
             kept one after them: a hole in the middle of the path rather than
             a shorter path. docs/plans/260930c-quiz-questions-that-build-up-to-the-takeaways.md. */
          premised: questions.filter((q) => q.premise).length,
          gaps: run.dropped.gaps ?? 0,
          /* The quality signals, in the shape `ideas` and `timeline` established
             and for the same reason: every one of them is invisible from
             outside, because a dropped question looks exactly like a question
             the model chose not to ask. `unanchored` is the one to watch — it
             is this stage asking about a theme instead of a passage.

             **Never a question, a reference answer or a quote.** This is a
             count of what was thrown away, not a record of it.
             docs/project/logging.md. */
          unanchored: run.dropped.unanchored,
          unknownIds: run.dropped.unknownIds,
          unquoted: run.dropped.unquoted,
          truncated: run.dropped.truncated,
          overCap: run.dropped.overCap,
          malformed: run.dropped.malformed,
          duplicate: run.dropped.duplicate,
        },
        `quiz ${ctx.slug}: ${questions.length} questions`,
      );
      return {
        parts: { quiz: run.quiz },
        detail: `${questions.length} ${questions.length === 1 ? "question" : "questions"}`,
      };
    },
  },
  /* Stage 5p — the FAQ: the questions a careful reader would put to the piece
     while reading it, and the passages where it responds. Off
     DEFAULT_INGEST_STEPS and in FORCE_ONLY_WHEN_NAMED.
     docs/plans/260916d-faq-mode.md.

     **No baseline read**, unlike `ideas`: ids are minted per run because
     nothing addresses a question yet (Sol F6). */
  faq: {
    name: "faq",
    label: "Finding the questions",
    produces: ["faq"],
    /**
     * `articleWithIdsFingerprint` — the blocks, the tree (the skeleton is in
     * the user message) and the cited head — with the **real, nullable**
     * metadata, which is what `generateFaq` hashes too. **No `profileHash`**:
     * no profile is in the prompt in v1.
     */
    stamp: async (ctx, store) => {
      const article = await tryReadArticle(ctx.slug, store);
      if (!article) return null;
      return {
        inputHash: faqFingerprint(article.blocks, article.tree, article.meta),
        promptVersion: FAQ_PROMPT_VERSION,
        model: CAPABLE_MODEL,
      };
    },
    async run(ctx, store) {
      const run = await generateFaq({
        article: await readArticle(ctx.slug, store),
        onProgress: ctx.report,
        signal: ctx.signal,
        power: ctx.power,
        cacheArticle: ctx.cacheArticle,
      });
      const questions = run.faq.questions;
      const passages = questions.reduce((n, q) => n + q.passages.length, 0);
      plog.info(
        {
          slug: ctx.slug,
          step: "faq",
          model: run.model,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          cacheReadTokens: run.cacheReadTokens,
          cacheWriteTokens: run.cacheWriteTokens,
          maxTokens: run.maxTokens,
          ms: run.elapsedMs,
          words: run.words,
          questions: questions.length,
          passages,
          /* Counts only — never a question or a quote. `unanchored` is the one
             to watch: the model asking about a theme rather than a passage. */
          ...run.dropped,
          /* The two scores the prompt requires, absent or refused — the
             glossary's four counters, src/score-fields.ts. A rise here is the
             prioritised order quietly going away. */
          ...run.scoreDrops,
        },
        `faq ${ctx.slug}: ${questions.length} questions`,
      );
      return {
        parts: { faq: run.faq },
        detail: `${questions.length} ${questions.length === 1 ? "question" : "questions"}`,
      };
    },
  },
  /* Stage 5q — relations: how each paragraph bears on the one before it, one
     word of ten, read by Marginalia for the owner. Off DEFAULT_INGEST_STEPS
     and in FORCE_ONLY_WHEN_NAMED.
     docs/plans/261003f-marginalia-relation-words-and-timeline-events.md.

     **No baseline read**, like `faq`: a relation is keyed by its block's id,
     so a re-run replaces them. */
  relations: {
    name: "relations",
    label: "Reading how the paragraphs connect, and writing a few margin notes",
    produces: ["relations"],
    /** The rendered article prefix and ordered eligible paragraph pairs — the
     * exact dynamic request input `generateRelations` hashes too. No profile. */
    stamp: async (ctx, store) => {
      const article = await tryReadArticle(ctx.slug, store);
      if (!article) return null;
      return {
        inputHash: relationsFingerprint(article.blocks, article.tree, article.meta),
        promptVersion: RELATIONS_PROMPT_VERSION,
        model: CAPABLE_MODEL,
      };
    },
    async run(ctx, store) {
      const run = await generateRelations({
        article: await readArticle(ctx.slug, store),
        onProgress: ctx.report,
        signal: ctx.signal,
        power: ctx.power,
        cacheArticle: ctx.cacheArticle,
      });
      const answered = Object.keys(run.relations.relations).length;
      plog.info(
        {
          slug: ctx.slug,
          step: "relations",
          model: run.model,
          /* False when the article had fewer than two paragraphs and no model
             was called; the token counts are then all zero. */
          called: run.called,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          cacheReadTokens: run.cacheReadTokens,
          cacheWriteTokens: run.cacheWriteTokens,
          maxTokens: run.maxTokens,
          ms: run.elapsedMs,
          paragraphs: run.paragraphs,
          answered,
          /* Counts only — never a word of the article. `missing` is the one to
             watch: paragraphs the model was asked about and skipped. */
          ...run.dropped,
        },
        `relations ${ctx.slug}: ${answered} of ${run.paragraphs} paragraphs`,
      );
      return {
        parts: { relations: run.relations },
        detail: `${answered} ${answered === 1 ? "paragraph" : "paragraphs"}`,
      };
    },
  },
  /* Stage 5s — Explanations: the places a reader would get stuck, each with
     the missing piece. Off DEFAULT_INGEST_STEPS and AUTO_MODE_STEPS, and in
     FORCE_ONLY_WHEN_NAMED.
     docs/plans/261028c-explanations-of-confusing-passages-and-sources-feeding-the-margin.md.

     **It reads its previous list**, as `quotes` does, since plan 261029e: a
     forced run on a current list for the same profile is *Find more*, and
     appends (src/explanations.ts § `existingFor`). Ids need no inheriting —
     an item's id is a hash of its block and words. */
  explanations: {
    name: "explanations",
    label: "Finding the places a reader might get stuck",
    produces: ["explanations"],
    /**
     * The exact rendered article and ceiling the request sends — the tree is
     * only the absent-metadata title fallback — **and the profile**, as
     * `ideas`: who is reading decides what is confusing, so an artefact
     * written for a different profile answers a different question.
     */
    stamp: async (ctx, store) => {
      const article = await tryReadArticle(ctx.slug, store);
      if (!article) return null;
      return {
        inputHash: explanationsFingerprint(article.blocks, article.tree, article.meta),
        promptVersion: EXPLANATIONS_PROMPT_VERSION,
        model: CAPABLE_MODEL,
        profileHash: ctx.profile ? hashProfile(ctx.profile) : null,
      };
    },
    async run(ctx, store) {
      /* **The store, not a path.** The previous list is what *Find more*
         extends; `previousExplanationsFrom` refuses one it cannot read rather
         than treating it as none, and is null quietly when there is none. */
      const previous = await previousExplanationsFrom(store, ctx.slug);
      const run = await generateExplanations({
        article: await readArticle(ctx.slug, store),
        previous,
        profile: ctx.profile ?? null,
        onProgress: ctx.report,
        signal: ctx.signal,
        power: ctx.power,
        cacheArticle: ctx.cacheArticle,
      });
      const total = run.explanations.explanations.length;
      const added = run.explanations.lastAdded ?? total;
      const passes = run.explanations.passes ?? 1;
      const appended = passes > 1;
      plog.info(
        {
          slug: ctx.slug,
          step: "explanations",
          model: run.model,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          cacheReadTokens: run.cacheReadTokens,
          cacheWriteTokens: run.cacheWriteTokens,
          maxTokens: run.maxTokens,
          ms: run.elapsedMs,
          paragraphs: run.paragraphs,
          explanations: total,
          added,
          passes,
          profiled: run.explanations.profileHash !== null,
          /* **This pass's counts**, not the list's: the artefact's `dropped`
             is cumulative (Sol F6), and a prompt that has drifted shows in
             the pass that did it. Counts only — never a word of the article
             or of an explanation. `ambiguous` and `unquoted` are the ones to
             watch: the model pointing at words it cannot quote once. */
          ...run.dropped,
          /* Fields, not explanations — src/score-fields.ts. Both scores are
             required, so any `*Absent` is the model disobeying. */
          ...run.scores,
        },
        appended
          ? `explanations ${ctx.slug}: ${added} more, ${total} in all`
          : `explanations ${ctx.slug}: ${total}`,
      );
      return {
        parts: { explanations: run.explanations },
        detail: appended
          ? `${added} more, ${total} in all`
          : `${total} ${total === 1 ? "explanation" : "explanations"}`,
      };
    },
  },
  /* Stage 5r — Simple: a plain-words orientation, a sub-mode of Summary. Off
     DEFAULT_INGEST_STEPS and in FORCE_ONLY_WHEN_NAMED; run by a press on the
     plain-words controls, or on Metadata.
     docs/plans/260930i-simple-summaries-eli15-sub-mode.md.

     **No baseline read**, like `faq`: nothing addresses a paragraph, so a
     re-run replaces them. */
  simple: {
    name: "simple",
    label: "Writing it in plain words",
    produces: ["simple"],
    /**
     * The exact body-only article rendering the request sends, with the
     * **real, nullable** metadata, which is what `generateSimpleSummary`
     * hashes too. **The profile is not in it**: the request reads
     * `ctx.profile` and the artefact records its `profileHash`, but a changed
     * profile makes nothing stale — the quiz's rule; `profileChanged` on the
     * owner's GET is how the reader hears of it. So `inputFingerprint` hashes
     * the profile-free user message, which is all this can compute.
     * docs/plans/261001b-summary-controls-in-one-row-and-two-plain-words-levels-shaped-by-profile-and-goal.md.
     *
     * **The prompt version and model expected are the stored summary's own,
     * when one is stored.** So an unforced run never rewrites a summary because
     * the prompt or model has moved on since; it still rewrites when the
     * article moved, and a forced run never asks. Without this every bump of
     * `SIMPLE_PROMPT_VERSION` made each stored summary eligible for a rewrite
     * by any unforced job that names `simple`, and the add page's *Generate
     * the main modes* queues one (GPT Sol's review of plan 261004f stage 2,
     * S1). *Outdated* is asked elsewhere, against the current version:
     * src/store/pg.ts, the owner's GET and Metadata's row.
     *
     * `stampFor` answers from the artefact through the shared shape check, so
     * a row no read would accept has no version here and is written again;
     * `stepIsDone` has already said no to it at `has`.
     */
    stamp: async (ctx, store) => {
      const article = await tryReadArticle(ctx.slug, store);
      if (!article) return null;
      const stored = await store.stampFor(ctx.slug, "simple");
      return {
        inputHash: simpleFingerprint(article.blocks, article.tree, article.meta, stored?.promptVersion),
        promptVersion: stored?.promptVersion ?? SIMPLE_PROMPT_VERSION,
        model: stored?.model ?? CAPABLE_MODEL,
      };
    },
    async run(ctx, store) {
      const run = await generateSimpleSummary({
        article: await readArticle(ctx.slug, store),
        onProgress: ctx.report,
        /* Brief is final long before Fuller, so the reader is shown it while
           Fuller is written. Nothing is stored by this (`StepContext.preview`). */
        onLevel: (level, paragraphs) => {
          if (level === "brief") ctx.preview({ kind: "simple-brief", paragraphs });
        },
        signal: ctx.signal,
        /* Opus for every article, not the article's setting: `ALWAYS_HIGH_POWER`. */
        power: powerFor("simple", ctx.power),
        cacheArticle: ctx.cacheArticle,
        profile: ctx.profile ?? null,
      });
      /* Paragraphs per level, Brief then Fuller: "2/5". */
      const counts = SIMPLE_LEVELS.map((level) => run.simpleSummary.levels[level].length).join("/");
      const words = SIMPLE_LEVELS.map((level) => run.words[level]).join("/");
      plog.info(
        {
          slug: ctx.slug,
          step: "simple",
          model: run.model,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          cacheReadTokens: run.cacheReadTokens,
          cacheWriteTokens: run.cacheWriteTokens,
          maxTokens: run.maxTokens,
          ms: run.elapsedMs,
          blocks: run.blocks,
          paragraphs: counts,
          words,
          /* Two, or more when a level was asked twice (`LEVEL_ATTEMPTS`). A rise
             here is a prompt that has started missing its own limits. */
          calls: run.calls,
          /* The profile's LENGTH, never the profile — it is the reader's own
             words about themselves. */
          profileChars: ctx.profile?.length ?? 0,
          /* Counts only — never the prose. `unanchored` and `unknownIds` are
             the ones to watch: a paragraph the piece does not back. */
          ...run.dropped,
          /* The fidelity guard (plan 261001i): its calls and chat-wire tokens,
             kept apart from the writer's, and each level's outcome as
             "passed/flagged/unchecked", Brief then Fuller. Never the
             checker's reasons, which quote the article's claims. */
          checkCalls: run.checkCalls,
          checkInputTokens: run.checkInputTokens,
          checkOutputTokens: run.checkOutputTokens,
          ...(run.simpleSummary.check
            ? { checks: SIMPLE_LEVELS.map((level) => run.simpleSummary.check?.levels[level].result).join("/") }
            : {}),
        },
        `simple ${ctx.slug}: ${counts} paragraphs, ${words} words`,
      );
      return {
        parts: { simple: run.simpleSummary },
        detail: `${counts} paragraphs`,
      };
    },
  },
  /**
   * **The picture a model draws of the argument** — docs/project/diagram.md
   * § Sketch, docs/plans/260830j-sketch-diagram.md.
   *
   * **The first converted step in this pipeline, and for a while the only one.**
   * It returns `parts` and writes no file of its own. That is not a flourish —
   * a step that writes `<dir>/sketch.json` inside `run` worked on the
   * filesystem store (gone 2026-09-05) and cannot work through one that puts
   * the artefact in a Postgres column, which is now the only kind,
   * and `PipelineStep`'s types make the safe answer the one you get by doing
   * nothing. Every other article-reading stage followed it on 2026-08-31, and
   * the stages that acquire and cut the article rather than read it — `fetch`,
   * `extract`, `blocks` and `structure` — converted the same day, so
   * no step is exempt any more
   * (docs/plans/260831b-finish-the-database-move.md § Stage 2).
   */
  sketch: {
    name: "sketch",
    label: "Drawing the argument",
    produces: ["sketch"],
    /**
     * The blocks, the tree, the prompt, the model and the reader — all five.
     *
     * The same shape `ideas` uses two steps up and for the same two reasons.
     * **The tree as well as the blocks**, because the prompt shows the model
     * the outline before the article, so re-cutting the sections changes the
     * question with every block byte-identical. **And the profile**, because it
     * changes what the picture is *for*: a reader who has said they want the
     * evidence and not the history wants a different arrangement of the same
     * article, not a differently-worded one.
     */
    stamp: async (ctx, store) => {
      /* `null` is "we cannot tell", which is not the same answer as a hash that
         fails to match. Both mean not-current; only one means stale. The
         metadata is not one of those cases — `generateSketch` tolerates a
         missing `meta.json`, which is why `tryReadArticle` answers `null` for
         the other two and not for this one. */
      const article = await tryReadArticle(ctx.slug, store);
      if (!article) return null;
      return {
        inputHash: sketchFingerprint(article.blocks, article.tree, article.meta),
        promptVersion: SKETCH_PROMPT_VERSION,
        model: CAPABLE_MODEL,
        profileHash: ctx.profile ? hashProfile(ctx.profile) : null,
      };
    },
    async run(ctx, store) {
      const run = await generateSketch({
        article: await readArticle(ctx.slug, store),
        profile: ctx.profile ?? null,
        onProgress: ctx.report,
        signal: ctx.signal,
        power: ctx.power,
        cacheArticle: ctx.cacheArticle,
      });
      const s = run.score;
      plog.info(
        {
          slug: ctx.slug,
          step: "sketch",
          model: run.model,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          cacheReadTokens: run.cacheReadTokens,
          cacheWriteTokens: run.cacheWriteTokens,
          ms: run.elapsedMs,
          scenes: s.scenes,
          nodes: s.nodes,
          linked: s.linked,
          /* **The four quality signals, and this stage needs them more than any
             other.** Everything else here produces prose, which a reader can
             judge by reading. This produces geometry, and every way it goes
             wrong is invisible: `flow` under 1 is a picture that stops running
             down the page with the article, `widestGap` is how much of the
             piece nothing points into, `overlap` is boxes drawn on top of each
             other, and `overflowing` is text cut to fit. None of them is an
             error and none may fail the step — `accept` has already refused
             anything that is not a picture at all — but a run where they start
             drifting is a prompt that has stopped working, and that is
             completely invisible from outside. The scene itself is never
             logged: its node text is the article's own argument in the model's
             words. docs/project/logging.md. */
          flow: s.flow,
          widestGap: Number(s.reach.toFixed(3)),
          overlap: Number(s.overlap.toFixed(3)),
          overflowing: s.overflowing,
          faults: run.report.faults.length,
          written: run.report.written,
          profileChars: ctx.profile?.length ?? 0,
        },
        `sketch ${ctx.slug}: ${s.nodes} nodes over ${s.scenes} scenes, flow ${s.flow?.toFixed(2) ?? "n/a"}`,
      );
      return {
        parts: { sketch: run.sketch },
        detail: `${run.sketch.title} — ${s.nodes} nodes, ${s.scenes} scenes`,
      };
    },
  },
  /**
   * **The same argument painted** — docs/project/diagram.md § Illustrated,
   * docs/plans/260903c-illustrated-diagram-sub-mode.md.
   *
   * **The only step here whose input is another step's artefact**, which brings
   * two obligations nothing else in this table has.
   *
   * ## 1. It refuses to run without a current Sketch, and does not fetch one
   *
   * `useStepJob` posts `steps: [step]` and pipeline order does **not** pull
   * prerequisites in, so an Illustrated run on an article whose Sketch is
   * absent, stale, or drawn for a different profile would either crash or —
   * worse — quietly paint an argument the reader is not looking at.
   *
   * So `run` refuses, through `refuseToIllustrate` above — one of three
   * sentences naming the Sketch chip, all `blocked`. A retry skips the steps
   * that finished and would find the identical missing Sketch, so offering the
   * button would be a lie; `blocked` rather than the `ours` it carried until
   * 2026-09-03 because nothing here is misconfigured and the reader's way out
   * is a press away. See § the steps that know why they stopped in
   * src/messages.ts.
   *
   * **The client may name both steps, and since 2026-09-03 it does.** This
   * paragraph used to say *"not `enqueue(["sketch", "illustrated"])`, which is
   * the tempting version and is worse — it turns one press into a hidden $0.20
   * charge and a three-minute wait that nothing warned about"*. Greg asked for
   * the one press anyway, and the objection was to the **hiding** rather than to
   * the chain: `IllustratedView`'s refusal branches now offer it with both
   * prices and both waits on the button before it is pressed
   * (docs/project/diagram.md § Illustrated).
   *
   * **Nothing changes on this side of the seam.** The step still refuses rather
   * than pulling its own prerequisite in; what makes the chain safe is that
   * `STEP_ORDER` sequences one job and `stepIsDone` decides whether the Sketch
   * half runs at all — so a stale Sketch is re-drawn and a current one is
   * adopted, without this step knowing who asked.
   *
   * ## 2. Its fingerprint is the Sketch, not the article
   *
   * src/illustrated.ts § `inputFingerprint` has the reasoning. The consequence
   * for this table is that `stamp` reads the *sketch* rather than the article:
   * a forced Sketch redraw changes the scene with every article byte identical,
   * and an article-shaped stamp would leave a stale illustration reporting
   * itself current.
   *
   * **And `profileHash` is inherited from the Sketch**, not taken from
   * `ctx.profile`. A picture drawn for a reader's profile must not quietly
   * become an impersonal one because they cleared their box between the two
   * presses — and the comparison has to be against what the illustration will
   * *be* stamped with, which is what `generateIllustrated` is handed.
   */
  illustrated: {
    name: "illustrated",
    label: "Painting the argument",
    produces: ["illustrated"],
    /**
     * The Sketch, this stage's prompt, and the model that writes the brief.
     *
     * **No blocks, no tree, no metadata**, unlike every other stamp here, and
     * that is the whole point rather than an omission: what this was drawn from
     * is the scene. The article reaches the comparison one hop away — change it
     * and the Sketch goes stale, redraw the Sketch and this hash moves.
     *
     * `null` when there is no usable Sketch, which is "we cannot tell" and
     * therefore not-current — the same answer `tryReadArticle` gives its
     * neighbours, and it makes the step run, which is where the refusal is.
     *
     * **And the paper's stored figures, when it has any** — the manifest's
     * entries, not the blocks, for the reason `figuresFingerprint` gives
     * (src/illustrated-figures.ts). An article with none stamps exactly what it
     * stamped before figures were an input.
     */
    stamp: async (ctx, store) => {
      const sketch = await store.read(ctx.slug, "sketch", "sketch");
      if (!usableSketch(sketch)) return null;
      const assets = await store.read(ctx.slug, "assets", "assets");
      return {
        /* **The job's note**, the same value `run` below records and
           fingerprints with — so a finished noted run is done for a second
           press with the same note, and not for one with a different note. */
        inputHash: illustratedFingerprint(
          sketch,
          undefined,
          figuresFingerprint(assets),
          ctx.illustrationNote ?? "",
        ),
        promptVersion: ILLUSTRATED_PROMPT_VERSION,
        model: CAPABLE_MODEL,
        /* **The Sketch's, never `ctx.profile`.** The stamp has to predict what
           the artefact will carry, and `run` below hands `generateIllustrated`
           the Sketch's profile. Taking the reader's current one here would mark
           every illustration stale the moment they edited their profile box,
           and re-drawing it would then stamp the Sketch's anyway — a stage that
           never reports itself done and pays $0.30 an open to find out. */
        ...(sketch.profileHash === undefined ? {} : { profileHash: sketch.profileHash }),
      };
    },
    async run(ctx, store, checkpoints) {
      const sketch = await store.read(ctx.slug, "sketch", "sketch");
      if (!usableSketch(sketch)) refuseToIllustrate("no-sketch");

      const article = await readArticle(ctx.slug, store);
      /* **A stale Sketch is refused rather than painted, and the reason is the
         reader's money.** `loadIllustrated` reports `stale` when the Sketch has
         gone stale as well as when the plates have (src/store/pg.ts), so a
         picture painted from a superseded scene is **born stale**: $0.30 and
         three minutes for something the panel labels out of date the moment it
         lands. This is the whole of what the plan means by refusing rather than
         quietly illustrating an argument the reader is not looking at.

         It is checked here and NOT in `stamp`, which is the difference between
         *would we paint this again* and *may we paint it now*. A finished
         illustration whose Sketch has since drifted stays `done`, so nothing
         re-runs on its own and this sentence only ever appears when somebody
         actually asked. `stamp` is untouched. */
      if (sketchIsStale(sketch, article.blocks, article.tree, article.meta ?? null)) {
        refuseToIllustrate("stale-sketch");
      }
      /* **And a Sketch drawn for somebody else's profile.** Without this the
         panel loops: the picture inherits the Sketch's `profileHash`, the route
         answers `profileChanged: true` against the reader's current profile,
         the panel offers to paint again, and the next paint inherits the same
         hash and reports the same thing — one press of a $0.30 button per
         circuit, for ever. `profileIsStale` is the three-state rule
         (src/profile.ts): a reader who has since cleared theirs is *not* a
         mismatch; a Sketch drawn when they had none, once they have one, is
         (since 2026-10-05), and the sketch step's own stamp already called
         that Sketch not current, so the panel's one press redraws it first. */
      if (profileIsStale(sketch.profileHash, ctx.profile ? hashProfile(ctx.profile) : null)) {
        refuseToIllustrate("wrong-profile");
      }

      /* **The article's own figures, as ingredients** — Greg, 2026-09-30:
         "make sure we feed in the figures from the paper". A missing manifest
         and a manifest with no stored pictures are both *no figures*, which is
         the plate this step drew before paper figures became an input; a
         figure whose bytes will not load is left out rather than failing the run
         (src/illustrated-figures.ts). The figures are in the fingerprint,
         through `figuresFingerprint`, so a paper whose figures arrive later
         reads stale.

         **`blobStore()`, not `postgresBlobStore()`**, for the reason
         src/fetch.ts § *Why `blobStore()`* gives and `sendArticleAsset`
         repeats: the figures were written through `storeRawSource`'s default,
         which is `blobStore()`, so reading them through anything else would be
         a split brain by construction. What it cannot do is tell "the bucket
         is missing" from "these figures are missing", so a paper that has
         stored figures and could load none of them is a warning below rather
         than a quiet figureless plate. */
      const assets = await store.read(ctx.slug, "assets", "assets");
      const blobs = blobStore();
      const figureSurvey = await loadArticleFigures(article.blocks, assets, (sha256, ext) =>
        blobs.get(canonicalKey(sha256, ext), {
          maxBytes: MAX_FIGURE_BYTES,
          ...(ctx.signal ? { signal: ctx.signal } : {}),
        }),
      );
      if (figureSurvey.stored > 0 && figureSurvey.skipped.unreadable === figureSurvey.stored) {
        plog.warn(
          { slug: ctx.slug, step: "illustrated", figuresStored: figureSurvey.stored },
          `illustrated ${ctx.slug}: none of the paper's ${figureSurvey.stored} stored figure(s) could be read — painting without them`,
        );
      }

      /* What this picture is drawn from, the same value `stamp` above computes
         and the artefact is stamped with below. */
      const sourceHash = illustratedFingerprint(
        sketch,
        undefined,
        figuresFingerprint(assets),
        ctx.illustrationNote ?? "",
      );

      const run = await generateIllustrated({
        article,
        sketch,
        /* **`null`, and not `ctx.profile`, and the honest reading is that the
           personalisation is already in the scene.** The Sketch was drawn for a
           profile; this stage paints that scene, so the picture inherits the
           personalisation transitively and the artefact records whose it was —
           `profileHash`, set from the Sketch a few lines down and compared by
           `stamp` above.

           Handing the *brief* prompt `ctx.profile` as well was considered and
           not done: the stamp has to name one profile, and two sources for it
           (the reader's now, the Sketch's then) is a field that means different
           things on different runs. If the register a brief chooses should
           depend on the reader as well as on the scene, that is a product
           decision with a stamp question attached, not a parameter to add
           here. Plan § Profile, and who may see it. */
        profile: null,
        onProgress: ctx.report,
        signal: ctx.signal,
        power: ctx.power,
        cacheArticle: ctx.cacheArticle,
        figures: figureSurvey.figures,
        ...(ctx.illustrationNote ? { note: ctx.illustrationNote } : {}),
        /* **No request outruns the claim.** The brief and the plates each start
           only with room for their own clock, and the brief waits in a
           checkpoint when the plates must go to the next window.
           docs/plans/261007l-illustrated-fits-a-claim-and-a-late-stop-says-so.md. */
        ...(ctx.deadlineAt !== undefined ? { deadlineAt: ctx.deadlineAt } : {}),
        ...(ctx.jobId ? { bank: briefBank(ctx, ctx.jobId, checkpoints, sourceHash) } : {}),
        /* **The plates are bought once per job.** A window that died with them
           out has lost them — they are stored only once the set is back — and
           the requeue would hand the banked brief to a window that buys them
           all again. Marked here rather than as `oncePerJob`, because the
           step's own hand-back after the brief is a second window too.
           docs/plans/261009o-a-requeued-job-does-not-buy-the-illustrated-plates-again.md. */
        ...(ctx.beginPaidWork ? { beginPlates: beginIllustratedPlates(ctx.beginPaidWork) } : {}),
      });

      /* **Written here rather than in `generateIllustrated`**, which writes
         nothing on purpose (its header says why): the hash of the Sketch is a
         store-shaped fact, and a stage that stamped itself could not be
         re-rendered from a saved brief by the eval. */
      run.illustrated.sourceHash = sourceHash;
      /* A legacy Sketch's unknown provenance stays unknown. Turning absence
         into null would make a permitted painting immediately profile-changed. */
      if (sketch.profileHash === undefined) delete run.illustrated.profileHash;
      else run.illustrated.profileHash = sketch.profileHash;
      /* The note this was painted with, from the same `ctx` value the two
         hashes above and in `stamp` use — `isStale` reads it back. */
      if (ctx.illustrationNote) run.illustrated.note = ctx.illustrationNote;
      else delete run.illustrated.note;

      /* **The bytes, one plate at a time, and a failure here is that plate's
         alone.** The blob store is content-addressed and create-only, so a run
         that stores two plates and then fails leaves two orphans — accepted,
         and no sweep is built (src/illustrated-image.ts § Orphans). Throwing
         the whole run away instead would discard pictures already paid for. */
      let stored = 0;
      const settled: IllustratedPlate[] = [];
      for (const [i, plate] of run.illustrated.plates.entries()) {
        const draw = run.draws[i];
        if (!draw?.image) {
          settled.push(plate);
          continue;
        }
        try {
          const image = await storePlateImage({
            image: draw.image,
            ...(draw.mediaType ? { mediaType: draw.mediaType } : {}),
          });
          stored += 1;
          settled.push(plateDrawn(plate, image));
        } catch (err) {
          /* **A store failure is that plate's alone**, and it reads to the panel
             exactly like a failed image call: this plate has no picture.
             `plateFailed` is what builds that state — the three states are a
             union and neither field can be assigned. */
          settled.push(plateFailed(plate, err instanceof Error ? err.message : String(err)));
        }
      }
      run.illustrated.plates = settled;

      /* **Stopped between plates: no product.** Check after storage so the
         bytes already paid for are kept as blobs, as before, even though the
         draft is discarded and the last good painting stays.
         docs/plans/261007f-stop-during-the-last-step-keeps-and-publishes.md.

         Since 2026-10-07 `cancelled` means the reader's signal fired and
         nothing else: a provider's own timeout is that plate's failure and the
         set is whole (src/illustrated.ts § `drawPlates`). So this always
         throws for a cancelled set; a whole set follows the runner's usual
         rule for a Stop that lands after the step returned its product.
         docs/plans/261007l-illustrated-fits-a-claim-and-a-late-stop-says-so.md. */
      if (run.cancelled) ctx.signal.throwIfAborted();

      plog.info(
        {
          slug: ctx.slug,
          step: "illustrated",
          model: run.model,
          imageModel: run.imageModel,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          cacheReadTokens: run.cacheReadTokens,
          cacheWriteTokens: run.cacheWriteTokens,
          briefMs: run.briefMs,
          ms: run.elapsedMs,
          plates: run.illustrated.plates.length,
          stored,
          /* The two numbers that say whether the prompt has drifted off the
             article — `faults` rising is the signal the plan names. Never the
             vignettes themselves: `quote` is the article's own prose and
             `depicts` is a model's description of it. docs/project/logging.md. */
          faults: run.report.faults.length,
          written: run.report.written,
          kept: run.report.kept,
          /* Counts only — never a caption, which is the article's prose. */
          figuresStored: figureSurvey.stored,
          figuresOffered: figureSurvey.figures.length,
          figuresSkipped: figureSurvey.skipped,
          figuresDrawn: run.draws.reduce((n, d) => n + d.figures, 0),
          /* The note's LENGTH, never the note — it is the reader's own words. */
          noteChars: ctx.illustrationNote?.length ?? 0,
        },
        `illustrated ${ctx.slug}: ${stored} of ${run.illustrated.plates.length} plate(s) drawn`,
      );

      const missing = run.illustrated.plates.length - stored;
      return {
        parts: { illustrated: run.illustrated },
        detail:
          `${stored} plate(s) painted` + (missing > 0 ? `, ${missing} failed` : "") +
          ` — ${run.illustrated.style}`,
      };
    },
  },
  /**
   * Stage 5t — **a route through the Quotes, at three depths.**
   * docs/plans/260928a-trajectory-mode-skim-a-paper-at-increasing-depth.md.
   *
   * **A step whose input is other steps' artefacts**, like `illustrated`, and
   * it takes on that step's two obligations:
   *
   * 1. **It refuses without Quotes, and does not fetch them — nor the Ideas.**
   *    The client names them in one job (`precededBy: ["quotes", "ideas"]`
   *    when either is missing or stale); `STEP_ORDER` puts both first, and
   *    `stepIsDone` decides whether each half runs at all. Unlike
   *    `illustrated`, it does not refuse *stale* Quotes: a quote on a paragraph
   *    that has gone is simply not offered (`usableQuotes`). Without Ideas it
   *    plans on the quotes alone (plan 260928a § Stage 6).
   * 2. **Its fingerprint is what the prompt renders, not the article** —
   *    `skimInputHash` over `skimInput`: the offered quotes, the
   *    Ideas they carry, the top-level outline and the offered figures.
   *    `stamp` and `run` build
   *    the same input from the same reads, so *Find more* adding a quote, or
   *    the Ideas being regenerated or arriving, makes the route not-current
   *    without anybody forcing it (Sol F68).
   *
   * **And the profile is the reader's own, in the stamp** — like `ideas`, and
   * unlike `illustrated`, which inherits the Sketch's. The route is exactly the
   * thing a profile should change, and none → some counts: `sameStamp` compares
   * a recorded `null` against an expected hash as a mismatch, which is the
   * stricter rule the plan asks for (src/skim.ts § `routeProfileIsStale`).
   */
  skim: {
    name: "skim",
    label: "Planning the route",
    produces: ["skim"],
    stamp: async (ctx, store) => {
      const quotes = await store.read(ctx.slug, "quotes", "quotes");
      /* `null` is "we cannot tell", which makes the step run — and running is
         where the refusal is, as `illustrated`'s stamp does for a Sketch. */
      if (!quotes || !Array.isArray(quotes.quotes) || quotes.quotes.length === 0) return null;
      const article = await tryReadArticle(ctx.slug, store);
      if (!article) return null;
      const ideas = await store.read(ctx.slug, "ideas", "ideas");
      const input = skimInput({ quotes, blocks: article.blocks, tree: article.tree, ideas });
      if (input.offered.length === 0) return null;
      return {
        inputHash: skimInputHash(input),
        promptVersion: SKIM_PROMPT_VERSION,
        model: CAPABLE_MODEL,
        profileHash: ctx.profile ? hashProfile(ctx.profile) : null,
      };
    },
    async run(ctx, store) {
      const quotes = await store.read(ctx.slug, "quotes", "quotes");
      /* The tree and blocks for section paths, the outline, Idea associations
         and figures. Only quotes and figure captions go to the model, not the
         prose around them. `readArticle` refuses loudly when they are missing. */
      const article = await readArticle(ctx.slug, store);
      const ideas = await store.read(ctx.slug, "ideas", "ideas");
      const input = skimInput({ quotes, blocks: article.blocks, tree: article.tree, ideas });
      if (!quotes || input.offered.length === 0) {
        if (input.abstractQuoteIds.length > 0) {
          throw stageFailure(SKIM_ONLY_ABSTRACT_QUOTES);
        }
        throw stageFailure(SKIM_NO_QUOTES);
      }

      const run = await generateSkim({
        slug: ctx.slug,
        input,
        profile: ctx.profile ?? null,
        onProgress: ctx.report,
        signal: ctx.signal,
        power: ctx.power,
      });
      const [gist, more, most] = run.skim.visible;
      plog.info(
        {
          slug: ctx.slug,
          step: "skim",
          model: run.model,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          maxTokens: run.maxTokens,
          ms: run.elapsedMs,
          offered: run.offered,
          gist,
          more,
          most,
          /* Counts only — never a quote or a role. `unknownQuote` is the one to
             watch: the model inventing an id. `overCap` says the targets and
             the caps disagree with what the model wanted. */
          ...run.dropped,
          /* How many Ideas it was given (`null`: none at all), and each part
             of the prompt's size — lengths, never the text. */
          ideas: run.ideas,
          ideasChars: run.promptChars.ideas,
          outlineChars: run.promptChars.outline,
          quotesChars: run.promptChars.quotes,
          /* Figures offered and chosen (`skim/14`, plan 261017d); their drops ride in `dropped`. */
          figuresOffered: run.figuresOffered,
          figureStops: run.skim.figures?.length ?? 0,
          figuresChars: run.promptChars.figures,
          promptChars: run.promptChars.total,
          /* The profile's LENGTH, never the profile. docs/project/logging.md. */
          profileChars: ctx.profile?.length ?? 0,
        },
        `skim ${ctx.slug}: ${gist}/${more}/${most} stops over ${run.offered} quotes`,
      );
      return {
        parts: { skim: run.skim },
        detail: `${most} ${most === 1 ? "stop" : "stops"} over ${run.offered} quotes`,
      };
    },
  },
  /* Stage 5n — Reception. In STEP_ORDER but not in DEFAULT_INGEST_STEPS, and in
     FORCE_ONLY_WHEN_NAMED, for the reasons every mode step after `arc` has plus
     one none of them has: **what this step returns is not in the article**. It
     reads the blocks, the tree and the metadata, and it comes back with pages
     off the open web, so re-fetching the article is no reason at all to buy the
     search again.

     **It is not an `ArticleStage`** — no row in `STAGE_EFFORT` or
     `ARTICLE_RENDERER`, and `sharesArticleCache` therefore answers false for it,
     which is both the safe answer and the true one: it is on chat/completions
     and shares no Anthropic cached prefix with anything.
     docs/plans/260905f-debate-mode-what-the-web-says-about-this-piece.md. */
  reception: {
    name: "reception",
    label: "Asking the web",
    produces: ["reception"],
    /* The Reception search is bought from the provider and cannot be fetched
       back if this window dies with it in flight, so a requeue does not buy it
       again: plan 261009l. */
    oncePerJob: true,
    /**
     * `articleWithIdsFingerprint`, the one `ideas`, `sketch` and `quiz` use —
     * the blocks, the tree and a metadata head that carries `URL:`.
     *
     * The URL is doing more here than printing at the top of a prompt: pass A
     * asks the *web* about that address, and it is what every returned citation
     * is compared against to keep the article out of its own Reception list. An article
     * that moved is a different search.
     *
     * **Not the dated fingerprint**, unlike `timeline`: no publication date
     * appears in either prompt, so hashing one would spend up to $0.27 every
     * time a publisher re-dated a post. And **no `profileHash`**, like
     * `timeline` and `quiz`: who is reading does not change what the web said.
     */
    stamp: async (ctx, store) => {
      /* `tryReadArticle`, where `run` below takes `readArticle` — the same
         asymmetry every stamped stage here has, and for the same reason. */
      const article = await tryReadArticle(ctx.slug, store);
      if (!article) return null;
      return {
        /* **`article.meta`, `null` and all — never a stub**, for the reason
           `quiz` and `timeline` state above: `generateReception` hands the
           fingerprint the real value, and hashing a stub head here would make every article without metadata report stale for
           ever with nothing red. */
        inputHash: receptionFingerprint(article.blocks, article.tree, article.meta),
        promptVersion: RECEPTION_PROMPT_VERSION,
        /* `modelFor("reception")` rather than `CAPABLE_MODEL`, and it is the only
           row here that differs: this step is on the chat wire, where
           `SPIDERYARN_RECEPTION_MODEL` can override the model — and a stamp that
           named the default while the override wrote the artefact would report
           every run stale. src/models.ts § `resolveModel`. */
        model: modelFor("reception", ctx.power),
      };
    },
    async run(ctx, store) {
      const run = await generateReception({
        article: await readArticle(ctx.slug, store),
        onProgress: ctx.report,
        signal: ctx.signal,
        power: ctx.power,
      });
      /* Stage 6 of plan 261001a: a source whose address carries a DOI or arXiv
         id gets the registry's authors and year, when its title agrees.
         After the search and outside the stamp; it never fails the step. */
      const registryStarted = Date.now();
      const registered = await attachReceptionRegistry(run.reception, receptionRegistryDeps);
      const registryMs = Date.now() - registryStarted;
      run.reception = registered.reception;
      /* Reception only since `debate/7`: `claims` is stored `not-run`, so it
         has no counts to log (src/types.ts § `ReceptionClaims`). */
      const { direct } = run.reception;
      plog.info(
        {
          slug: ctx.slug,
          step: "reception",
          model: run.model,
          ms: run.elapsedMs,
          /* **The alarm, and the only place a runaway shows up outside the
             `ai_calls` ledger.** No request parameter caps spend here: Stage 0b
             watched a cap of four results cost thirty-six searches. A run
             logging 36 is a prompt that has drifted toward thoroughness. */
          webSearches: run.webSearches,
          /* Per group, never summed. Counts and hostnames only — never a URL, never
             an extract, never a quotation. docs/project/logging.md. */
          directReturned: direct.counts.returnedSources,
          directReported: direct.counts.reportedRows,
          directKept: direct.counts.keptRows,
          directOverCap: direct.counts.omittedOverCap,
          /* `directnessUnverified` is the one to watch and it is *expected* to
             be large: it is the rule that a page in group one must name this
             article, and most pages a search returns do not. A run where it is
             zero and `directKept` is high on an obscure article is the rule
             failing open, not the web being kind. */
          directLost: direct.counts.lost,
          /* The optional synthesis call's outcome, so a `failed` is visible in the logs
             rather than only as a missing box on screen (plan 260930j). */
          registryIdentified: registered.counts.identified,
          registryFound: registered.counts.found,
          registryDisagreed: registered.counts.disagreed,
          registryNotFound: registered.counts.notFound,
          registryUnavailable: registered.counts.unavailable,
          registryOverBudget: registered.counts.overBudget,
          registryMs,
          synthesis: run.reception.synthesis?.kind ?? null,
          themes: run.reception.synthesis?.kind === "made" ? run.reception.synthesis.themes.length : null,
          keySources: run.reception.synthesis?.kind === "made" ? run.reception.synthesis.key.length : null,
        },
        `reception ${ctx.slug}: ${direct.counts.keptRows} direct`,
      );
      return {
        parts: { reception: run.reception },
        detail: `${direct.counts.keptRows} about this piece`,
      };
    },
  },
  /* The claims list: the claims the article rests on that someone outside
     could argue with, for the Claims sub-mode to pick from. Off
     DEFAULT_INGEST_STEPS and in FORCE_ONLY_WHEN_NAMED; made by a press on
     Claims. docs/plans/261008i-debate-claims-picked-by-the-reader.md § 2.

     **No baseline read**, like `faq`: ids are minted per run. Nothing stored
     names a listed claim's id yet; the checks of the plan's § 3 will, and
     they are drawn only under the list they were made from. */
  "sources-claims": {
    name: "sources-claims",
    label: "Listing its claims",
    produces: ["sources-claims"],
    /**
     * Its exact rendered body and cited head, with the **real, nullable**
     * metadata and the tree only as a fallback title. This is what
     * `generateSourcesClaims` hashes too. **No `profileHash`**.
     */
    stamp: async (ctx, store) => {
      const article = await tryReadArticle(ctx.slug, store);
      if (!article) return null;
      return {
        inputHash: sourcesClaimsFingerprint(article.blocks, article.tree, article.meta),
        promptVersion: SOURCES_CLAIMS_PROMPT_VERSION,
        model: CAPABLE_MODEL,
      };
    },
    async run(ctx, store) {
      const run = await generateSourcesClaims({
        article: await readArticle(ctx.slug, store),
        onProgress: ctx.report,
        signal: ctx.signal,
        power: ctx.power,
        cacheArticle: ctx.cacheArticle,
      });
      const claims = run.claimList.claims.length;
      plog.info(
        {
          slug: ctx.slug,
          step: "sources-claims",
          model: run.model,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          cacheReadTokens: run.cacheReadTokens,
          cacheWriteTokens: run.cacheWriteTokens,
          maxTokens: run.maxTokens,
          ms: run.elapsedMs,
          claims,
          /* Counts only — never a claim or a quote. `unquoted` is the one to
             watch: the model paraphrasing where it was told to copy. */
          ...run.dropped,
        },
        `sources-claims ${ctx.slug}: ${claims} claims`,
      );
      return {
        parts: { "sources-claims": run.claimList },
        detail: `${claims} ${claims === 1 ? "claim" : "claims"}`,
      };
    },
  },
  /* Stage 5o — the bibliography (the `citations` step until 2026-10-09, plan
     261009w): every work the piece cites, where, and a link
     the article itself gave. Off DEFAULT_INGEST_STEPS like every stage after
     `arc`. docs/plans/260911g-citations-mode.md. */
  bibliography: {
    name: "bibliography",
    label: "Finding what it cites",
    produces: ["bibliography"],
    /**
     * The blocks (every one — the notes and the bibliography are this stage's
     * input), the tree and the **cited** head, which prints a `URL:` line.
     * No `profileHash`: relevance from the reader's profile is deferred.
     */
    stamp: async (ctx, store) => {
      const article = await tryReadArticle(ctx.slug, store);
      if (!article) return null;
      return {
        inputHash: bibliographyFingerprint(article.blocks, article.tree, article.meta),
        promptVersion: BIBLIOGRAPHY_PROMPT_VERSION,
        /* The model that writes it — Haiku at both powers since `citations/8`
           (plan 261101c, GPT Sol's plan review 1). `CAPABLE_MODEL` here would
           call every Haiku list not current. Same as src/store/pg.ts. */
        model: modelFor("bibliography", ctx.power),
      };
    },
    async run(ctx, store) {
      /* The store, not a path — the ids are what stage 3's web lookups are
         keyed on, so a read that quietly answered `null` would orphan every
         one of them. `previousBibliographyFrom` refuses an unreadable baseline. */
      const previous = await previousBibliographyFrom(store, ctx.slug);
      const referenceList = await pdfReferenceList(ctx, store);
      const run = await generateBibliography({
        article: await readArticle(ctx.slug, store),
        previous,
        referenceList: referenceList.list,
        onProgress: ctx.report,
        signal: ctx.signal,
        power: ctx.power,
        cacheArticle: ctx.cacheArticle,
      });
      /* Stage 5 of plan 261001a: each DOI or arXiv row looked up, its record
         kept only where the titles agree. After the list is built, so it is in
         neither the stamp nor the prompt; it never fails the step. */
      const registryStarted = Date.now();
      const registered = await attachCitationRegistry(run.bibliography, citationRegistryDeps);
      const registryMs = Date.now() - registryStarted;
      run.bibliography = registered.bibliography;
      const rows = run.bibliography.citations;
      const linkFrom = { doi: 0, arxiv: 0, article: 0, search: 0, web: 0 };
      for (const c of rows) linkFrom[c.linkFrom]++;
      const linked = rows.length - linkFrom.search - linkFrom.web;
      plog.info(
        {
          slug: ctx.slug,
          step: "bibliography",
          model: run.model,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          cacheReadTokens: run.cacheReadTokens,
          cacheWriteTokens: run.cacheWriteTokens,
          maxTokens: run.maxTokens,
          answerTokens: run.answerTokens,
          ms: run.elapsedMs,
          works: rows.length,
          capped: run.bibliography.capped,
          /* Which rule gave each link. `search` is the one to watch: a run
             where it is nearly everything on an article full of DOIs is the
             derivation failing, and nothing on screen would say so. */
          linkDoi: linkFrom.doi,
          linkArxiv: linkFrom.arxiv,
          linkArticle: linkFrom.article,
          linkSearch: linkFrom.search,
          /* **The coverage witness** — the article's notes and bibliography
             entries against how many the list reached. A silent under-return
             on a long bibliography shows up here and nowhere else. */
          notes: run.coverage.notes,
          notesReached: run.coverage.notesReached,
          references: run.coverage.references,
          referencesReached: run.coverage.referencesReached,
          /* The author–year witness (plan 261027b): what the body cites, and
             how many of those rows code had to add because the model did not
             list them. A high share filled is the model under-returning. */
          authorYear: run.coverage.authorYear,
          authorYearFilled: run.coverage.authorYearFilled,
          /* **The reference-list witness** (plan 260930i): a PDF whose list
             was not found (`referenceList: "no-list"`) or whose entries
             were found and none kept (`entries: 0` over a long list) is the
             6K complaint coming back, and nothing on screen would say which. */
          referenceList: referenceList.state,
          referenceListEntries: referenceList.list?.entries.size ?? 0,
          referenceListMs: referenceList.ms,
          entries: rows.filter((c) => c.entry !== undefined).length,
          /* The registry witness: `registryUnavailable` near `registryAsked`
             is the lookup failing, which nothing on screen would say. */
          registryIdentified: registered.counts.identified,
          registryAsked: registered.counts.asked,
          registryFound: registered.counts.found,
          /* Found rows carrying Crossref's citation count (plan 261005i).
             Zero beside a `registryFound` full of DOIs is the count not
             arriving, and the rows would simply show none. */
          registryCounted: registered.counts.counted,
          registryConflict: registered.counts.conflict,
          registryNotFound: registered.counts.notFound,
          registryUnavailable: registered.counts.unavailable,
          registryUnconfirmed: registered.counts.unconfirmed,
          registryOverCap: registered.counts.overCap,
          registryOverBudget: registered.counts.overBudget,
          registryMs,
          ...run.drops,
          ...run.scores,
        },
        `bibliography ${ctx.slug}: ${rows.length} works (${linked} linked from the article)`,
      );
      return {
        parts: { bibliography: run.bibliography },
        detail: `${rows.length} ${rows.length === 1 ? "work" : "works"}, ${linked} linked`,
      };
    },
  },
  /* Stage 5p — a note on each cited work, from its abstract alone (plan 261017h
     stage 3). Queued by the publication of a Bibliography; see the factory. */
  "citation-blurbs": citationBlurbsStep(),
  /* Where the piece sits in the literature — the owner's press in Sources ›
     Investigate (plan 261024o). See the factory. */
  situate: situateStep(),
  /* The sources digest — the owner's press in Sources › Digest (plan
     261030b). See the factory. */
  "sources-digest": sourcesDigestStep(),
  /* Stage 5q — cross-references: a phrase in one block linked to the block that
     shows it in detail. Off DEFAULT_INGEST_STEPS and in FORCE_ONLY_WHEN_NAMED;
     queued after import by the add page's box, or by a press on Metadata.
     docs/plans/260930f-cross-reference-links-between-blocks-with-a-rich-hover-preview.md.

     **No baseline read**, like `faq`: nothing addresses a link, so a re-run
     replaces the list. */
  crossrefs: {
    name: "crossrefs",
    /* *Linking the article to itself* until 2026-10-24, which a reader could
       not parse (spya-rvj2p7); now the name Metadata's AI processing gives it. */
    label: "Adding cross-references",
    produces: ["crossrefs"],
    /**
     * The exact body-only article rendering and top-level skeleton the request
     * sends, with the **real, nullable** metadata, which is what
     * `generateCrossrefs` hashes too. No `profileHash`.
     */
    stamp: async (ctx, store) => {
      const article = await tryReadArticle(ctx.slug, store);
      if (!article) return null;
      return {
        inputHash: crossrefsFingerprint(article.blocks, article.tree, article.meta),
        promptVersion: CROSSREFS_PROMPT_VERSION,
        model: CAPABLE_MODEL,
      };
    },
    async run(ctx, store) {
      const run = await generateCrossrefs({
        article: await readArticle(ctx.slug, store),
        onProgress: ctx.report,
        signal: ctx.signal,
        cacheArticle: ctx.cacheArticle,
        power: ctx.power,
      });
      const links = run.crossrefs.links;
      plog.info(
        {
          slug: ctx.slug,
          step: "crossrefs",
          model: run.model,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          cacheReadTokens: run.cacheReadTokens,
          cacheWriteTokens: run.cacheWriteTokens,
          maxTokens: run.maxTokens,
          ms: run.elapsedMs,
          blocks: run.blocks,
          links: links.length,
          /* Counts only — never a phrase. `unquoted` and `ambiguous` are the
             ones to watch: the model paraphrasing, or picking words the prose
             could not place. */
          ...run.dropped,
        },
        `crossrefs ${ctx.slug}: ${links.length} links`,
      );
      return {
        parts: { crossrefs: run.crossrefs },
        detail: `${links.length} ${links.length === 1 ? "link" : "links"}`,
      };
    },
  },
};

/** What the `situate` step is handed: the stage's seams, and the allowance it takes before them. */
export interface SituateStepDeps extends SituateDeps {
  allowance: Pick<FetchAllowanceStore, "take" | "finish">;
}

/** The reader's sentence for each way the stage stops before its read. */
const SITUATE_REFUSALS: Record<SituateRefused["why"], ReaderFacingFailure> = {
  "too-few-queries": SITUATE_TOO_FEW_SEARCHES,
  "no-claim-queries": SITUATE_TOO_FEW_SEARCHES,
  "searches-failed": SITUATE_SEARCHES_FAILED,
  "claims-not-found": SITUATE_CLAIMS_NOT_FOUND,
  "shortlist-empty": SITUATE_SHORTLIST_EMPTY,
};

/** And for each way the allowance refuses. */
const SITUATE_ALLOWANCE_REFUSALS: Record<Exclude<AllowanceTaken["kind"], "allowed">, ReaderFacingFailure> = {
  concurrency: SITUATE_BUSY,
  rate: SITUATE_LIMITED,
  global: SITUATE_RESTING,
};

/**
 * **The `situate` step** — where the piece sits in the literature: a planned
 * set of web searches, the later works that cite it, a Haiku triage of all of
 * it, and one read of the shortlist beside the whole article, every claim
 * checked in code (src/situate.ts, plans 261024o and 261025h). A factory so a test can hand it a fake allowance, fake searches and
 * fake citers and still run the step the pipeline runs.
 *
 * **The allowance is taken here, inside the step, before any paid call** (GPT
 * Sol's S5): the press, a command-bar re-run, Metadata and
 * `/api/jobs/:id/retry` all arrive at this line. `oncePerJob`, so a requeued
 * window of the same job does not buy the searches twice; the allowance's
 * lease covers the whole step, and is freed however it ends.
 *
 * **The stamp** is the article the read is sent (`inputFingerprint`), the
 * prompt version, the capable model and the reader's profile — Skim's shape,
 * because the read ranks for the reader. A dossier whose findings were checked
 * against another publication year is not current either (`checkedYearMoved`).
 * The searches are not in it: the web moves on its own, and only a press
 * (forced, `FORCE_ONLY_WHEN_NAMED`) asks it again.
 *
 * It reads the Bibliography and the notes on cited works when they are there
 * and never makes them: without them the plan has no list of the works it leans
 * on, and the read no cited works' own words, and both say so in the artefact.
 */
export function situateStep(deps?: () => Promise<SituateStepDeps>): PipelineStep<"situate"> {
  const depsFor =
    deps ??
    (async (): Promise<SituateStepDeps> => ({
      /* The adapter itself, already guarded at its export, rather than
         src/store/index.ts's name for it: index.ts reaches this module through
         src/store/pg.ts, and even a lazy `import()` of it closes that loop for
         `npm run cycles` (docs/postmortems/261024m-import-cycles-closed-by-a-new-caller.md). */
      allowance: pgFetchAllowanceStore,
      search: openRouterJson,
      citers: (identity) => situateCiters(identity),
      now: () => new Date(),
    }));
  return {
    name: "situate",
    label: "Searching the literature",
    produces: ["situate"],
    /* The searches and the read are bought from the provider and cannot be
       fetched back if this window dies with them in flight: plan 261009l's
       rule, as `reception` keeps it. */
    oncePerJob: true,
    stamp: async (ctx, store) => {
      const article = await tryReadArticle(ctx.slug, store);
      if (!article) return null;
      /* **The one stamp names one model, and the dossier has three calls.**
         `model` below is the capable model the plan and the read run on; the
         triage is pinned to another (plan 261025h stage 3), which no stamp
         field can carry. So a stored dossier whose calls `phasesOutdated`
         calls old is not done, whatever the stamp says — the metadata page's
         `isCurrent` arm asks the same (src/store/pg.ts). */
      const stored = await store.read(ctx.slug, "situate", "situate");
      if (stored && situatePhasesOutdated(stored)) return null;
      /* Nor can it carry the year the findings were checked against. */
      if (stored && situateCheckedYearMoved(stored, article.meta)) return null;
      return {
        /* The real, nullable meta, as `generateSituate` hashes it. */
        inputHash: situateFingerprint(article.blocks, article.tree, article.meta),
        promptVersion: SITUATE_PROMPT_VERSION,
        model: CAPABLE_MODEL,
        profileHash: ctx.profile ? hashProfile(ctx.profile) : null,
      };
    },
    async run(ctx, store) {
      const article = await readArticle(ctx.slug, store);
      const bibliography = await store.read(ctx.slug, "bibliography", "bibliography");
      const blurbs = await store.read(ctx.slug, "citation-blurbs", "citation-blurbs");
      const d = await depsFor();

      const taken = await d.allowance.take("situate", SITUATE_RATE_POLICY);
      if (taken.kind !== "allowed") {
        plog.warn({ slug: ctx.slug, step: "situate", why: taken.kind }, `situate ${ctx.slug}: allowance spent`);
        throw stageFailure(SITUATE_ALLOWANCE_REFUSALS[taken.kind], { authored: `situate allowance: ${taken.kind}` });
      }
      let run: SituateRun;
      try {
        run = await generateSituate(
          {
            article,
            bibliography,
            blurbs,
            profile: ctx.profile ?? null,
            power: ctx.power,
            signal: ctx.signal,
            onProgress: ctx.report,
          },
          d,
        );
      } catch (err) {
        /* The stage's own refusals carry counts only, written here: authored. */
        if (err instanceof SituateRefused) throw stageFailure(SITUATE_REFUSALS[err.why], { authored: err.message });
        throw err;
      } finally {
        try {
          await d.allowance.finish(taken.id);
        } catch {
          /* The lease runs out on its own. */
        }
      }

      const { situate } = run;
      const outcomes = { failed: 0, "no-search": 0, empty: 0, found: 0 };
      for (const q of situate.searched.queries) outcomes[q.outcome]++;
      /* Counts, timings and the model only — never a query, a URL, a quote or
         anything the model wrote (docs/project/logging.md). `sourceUnquoted`
         is the one to watch: a model quoting a page it did not read. */
      plog.info(
        {
          slug: ctx.slug,
          step: "situate",
          model: run.model,
          outcome: situate.outcome,
          kind: situate.kind,
          angle: situate.angle,
          queries: situate.searched.queries.length,
          searchFailed: outcomes.failed,
          searchNoSearch: outcomes["no-search"],
          searchEmpty: outcomes.empty,
          searchFound: outcomes.found,
          pages: situate.searched.pages,
          citers: situate.searched.citers,
          citersSkipped: situate.searched.citersSkipped ?? null,
          cited: situate.searched.cited,
          findings: situate.findings.length,
          questions: situate.questions.length,
          ...situate.counts,
          triageModel: situate.phases?.triage?.model ?? null,
          triageCandidates: situate.phases?.triage?.candidates ?? null,
          shortlisted: situate.phases?.triage?.shortlisted ?? null,
          planMs: run.planMs,
          searchMs: run.searchMs,
          triageMs: run.triageMs,
          readMs: run.readMs,
          ms: situate.elapsedMs,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          cacheReadTokens: run.cacheReadTokens,
          cacheWriteTokens: run.cacheWriteTokens,
          /* The profile's LENGTH, never the profile. */
          profileChars: ctx.profile?.length ?? 0,
        },
        `situate ${ctx.slug}: ${situate.findings.length} findings from ${situate.searched.pages} pages`,
      );
      const n = situate.findings.length;
      return {
        parts: { situate },
        detail:
          situate.outcome === "nothing-found"
            ? `${situate.searched.queries.length} searches, nothing found`
            : `${n} ${n === 1 ? "finding" : "findings"} from ${situate.searched.pages} pages`,
      };
    },
  };
}

/** What the `sources-digest` step is handed: the stage's seams, and the allowance it takes before them. */
export interface SourcesDigestStepDeps extends SourcesDigestDeps {
  allowance: Pick<FetchAllowanceStore, "take" | "finish">;
}

/** The reader's sentence for each way the stage stops before its writer. */
const SOURCES_DIGEST_REFUSALS: Record<SourcesDigestRefused["why"], ReaderFacingFailure> = {
  "too-few-leads": SOURCES_DIGEST_TOO_FEW_LEADS,
  "searches-failed": SOURCES_DIGEST_SEARCHES_FAILED,
  "readers-failed": SOURCES_DIGEST_READERS_FAILED,
};

/** And for each way the allowance refuses. */
const SOURCES_DIGEST_ALLOWANCE_REFUSALS: Record<Exclude<AllowanceTaken["kind"], "allowed">, ReaderFacingFailure> = {
  concurrency: SOURCES_DIGEST_BUSY,
  rate: SOURCES_DIGEST_LIMITED,
  global: SOURCES_DIGEST_RESTING,
};

/**
 * **The `sources-digest` step** — a planner's leads, their searches, a Haiku
 * reader per lead and one Opus writer over the readers' checked reports
 * (src/sources-digest.ts, plan 261030b). `situateStep`'s shape exactly: a
 * factory so a test can hand it a fake allowance, fake searches and fake
 * citers and still run the step the pipeline runs.
 *
 * **The allowance is taken here, inside the step, before any paid call**: the
 * press, a command-bar re-run, Metadata and `/api/jobs/:id/retry` all arrive at
 * this line. `oncePerJob`, so a requeued window of the same job does not buy
 * the searches twice; the lease covers the whole step's budget, and is freed
 * however it ends.
 *
 * **The stamp** is the article the calls are sent (`inputFingerprint`), the
 * prompt version, the capable model and the reader's profile (the writer is
 * given it). The searches are not in it: only a press (forced,
 * `FORCE_ONLY_WHEN_NAMED`) asks the web again.
 *
 * It reads the Bibliography when it is there and never makes it.
 */
export function sourcesDigestStep(deps?: () => Promise<SourcesDigestStepDeps>): PipelineStep<"sources-digest"> {
  const depsFor =
    deps ??
    (async (): Promise<SourcesDigestStepDeps> => ({
      /* The adapter itself, not src/store/index.ts's name for it, for
         `situateStep`'s reason (an import cycle). */
      allowance: pgFetchAllowanceStore,
      search: openRouterJson,
      citers: (identity) => situateCiters(identity),
      now: () => new Date(),
    }));
  return {
    name: "sources-digest",
    label: "Writing the sources digest",
    produces: ["sources-digest"],
    /* The searches and the calls are bought and cannot be fetched back if
       this window dies with them in flight: plan 261009l's rule. */
    oncePerJob: true,
    stamp: async (ctx, store) => {
      const article = await tryReadArticle(ctx.slug, store);
      if (!article) return null;
      /* The one stamp names one model and the digest has three; a stored
         digest whose calls `phasesOutdated` calls old is not done, as the
         metadata page's `isCurrent` arm also asks (src/store/pg.ts). */
      const stored = await store.read(ctx.slug, "sources-digest", "sources-digest");
      if (stored && sourcesDigestPhasesOutdated(stored)) return null;
      return {
        inputHash: sourcesDigestFingerprint(article.blocks, article.tree, article.meta),
        promptVersion: SOURCES_DIGEST_PROMPT_VERSION,
        model: CAPABLE_MODEL,
        profileHash: ctx.profile ? hashProfile(ctx.profile) : null,
      };
    },
    async run(ctx, store) {
      const article = await readArticle(ctx.slug, store);
      const bibliography = await store.read(ctx.slug, "bibliography", "bibliography");
      const d = await depsFor();

      const taken = await d.allowance.take("sources-digest", SOURCES_DIGEST_RATE_POLICY);
      if (taken.kind !== "allowed") {
        plog.warn(
          { slug: ctx.slug, step: "sources-digest", why: taken.kind },
          `sources-digest ${ctx.slug}: allowance spent`,
        );
        throw stageFailure(SOURCES_DIGEST_ALLOWANCE_REFUSALS[taken.kind], {
          authored: `sources-digest allowance: ${taken.kind}`,
        });
      }
      let run: SourcesDigestRun;
      try {
        run = await generateSourcesDigest(
          {
            article,
            bibliography,
            profile: ctx.profile ?? null,
            power: ctx.power,
            signal: ctx.signal,
            onProgress: ctx.report,
          },
          d,
        );
      } catch (err) {
        /* The stage's own refusals carry counts only, written here: authored. */
        if (err instanceof SourcesDigestRefused) {
          throw stageFailure(SOURCES_DIGEST_REFUSALS[err.why], { authored: err.message });
        }
        throw err;
      } finally {
        try {
          await d.allowance.finish(taken.id);
        } catch {
          /* The lease runs out on its own. */
        }
      }

      const digest = run.sourcesDigest;
      const searches = [...digest.leads.flatMap((l) => l.searches), ...(digest.pieceSearch ? [digest.pieceSearch] : [])];
      const outcomes = { failed: 0, "no-search": 0, empty: 0, found: 0 };
      for (const s of searches) outcomes[s.outcome]++;
      const paragraphs = Object.values(digest.sections).reduce((n, section) => n + section.length, 0);
      /* Counts, timings and the model only — never a query, a URL, a quote or
         anything a model wrote (docs/project/logging.md). `quotesUnchecked`
         is the one to watch: a reader quoting a page it did not read. */
      plog.info(
        {
          slug: ctx.slug,
          step: "sources-digest",
          model: run.model,
          outcome: digest.outcome,
          leads: digest.leads.length,
          searchFailed: outcomes.failed,
          searchNoSearch: outcomes["no-search"],
          searchEmpty: outcomes.empty,
          searchFound: outcomes.found,
          citers: digest.citers,
          citersSkipped: digest.citersSkipped ?? null,
          reports: digest.reports.length,
          evidence: digest.evidence.length,
          paragraphs,
          ...digest.counts,
          readModel: digest.phases.read,
          writeModel: digest.phases.write,
          planMs: run.planMs,
          searchMs: run.searchMs,
          readMs: run.readMs,
          writeMs: run.writeMs,
          ms: digest.elapsedMs,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          cacheReadTokens: run.cacheReadTokens,
          cacheWriteTokens: run.cacheWriteTokens,
          /* The profile's LENGTH, never the profile. */
          profileChars: ctx.profile?.length ?? 0,
        },
        `sources-digest ${ctx.slug}: ${paragraphs} paragraphs from ${digest.reports.length} reports`,
      );
      return {
        parts: { "sources-digest": digest },
        detail:
          digest.outcome === "nothing-found"
            ? `${searches.length} searches, nothing found`
            : `${paragraphs} ${paragraphs === 1 ? "paragraph" : "paragraphs"} from ${digest.reports.length} ${digest.reports.length === 1 ? "report" : "reports"}`,
      };
    },
  };
}

/**
 * **The `citation-blurbs` step** — a short note on each work the Bibliography
 * lists, from that work's abstract alone (src/citation-blurbs.ts, plan 261017h
 * stage 3). A factory so a test can hand it fake registries and a fake model
 * and still run the step the pipeline runs; `STEPS` builds it with the real
 * ones.
 *
 * **It refuses rather than pulls** when there is no Bibliography, as
 * `illustrated` does without a Sketch: it never makes the list itself.
 *
 * **The stamp (G1)** is the identity hash of every row in list order with the
 * validation version, the prompt version and the model — read back off the
 * artefact's root `sourceHash`, `version` and `generator`. A run that left any
 * row transient stamps `:partial` (G2), and a registry "nothing" older than a
 * week makes the expected hash `:recheck` (G9), so either way the next
 * publication or press runs it again and a finished one skips. **Which
 * optional sources the keys switch on is in the stamp too** (plan 261018o,
 * R3): a key added makes the step not current, and a stored registry
 * "nothing" made without it is asked again.
 *
 * **A forced run asks everything again; an unforced one keeps what is still
 * true** (`StepContext.forced`).
 */
export function citationBlurbsStep(
  deps?: () => Promise<CitationBlurbsDeps>,
): PipelineStep<"citation-blurbs"> {
  const depsFor =
    deps ??
    (async (): Promise<CitationBlurbsDeps> => ({
      evidence: await citationEvidenceDeps(),
      model: citationBlurbsModelDeps(plog.child({ step: "citation-blurbs" })),
    }));
  /* The policy the run would use: a test's injected sources, else the environment's now. */
  const policyNow = async (): Promise<string> =>
    sourcePolicy(deps ? (await deps()).evidence.sources : optionalSources());
  return {
    name: "citation-blurbs",
    label: "Writing a note on each cited work",
    produces: ["citation-blurbs"],
    stamp: async (ctx, store) => {
      const bibliography = await store.read(ctx.slug, "bibliography", "bibliography");
      if (!bibliography) return null;
      const stored = await store.read(ctx.slug, "citation-blurbs", "citation-blurbs");
      return {
        inputHash: citationBlurbsExpectedHash(bibliography.citations, stored, Date.now(), await policyNow()),
        promptVersion: CITATION_BLURBS_PROMPT_VERSION,
        model: CITATION_BLURBS_MODEL,
      };
    },
    async run(ctx, store) {
      const bibliography = await store.read(ctx.slug, "bibliography", "bibliography");
      if (!bibliography) throw stageFailure(CITATION_BLURBS_NO_BIBLIOGRAPHY);
      const previous = await store.read(ctx.slug, "citation-blurbs", "citation-blurbs");
      const meta = await store.read(ctx.slug, "extract", "meta");
      const d = await depsFor();
      const forced = ctx.forced === true;
      const run = await generateCitationBlurbs(
        {
          slug: ctx.slug,
          bibliography,
          previous,
          titleSearch: importedFromAPublicAddress(meta),
          force: forced,
        },
        { signal: ctx.signal, ...(ctx.deadlineAt !== undefined ? { deadlineAt: ctx.deadlineAt } : {}) },
        d,
      );
      const notes = run.counts.blurb ?? 0;
      /* Counts only — never a title, an abstract or a note. `transient:*` near
         `rows` is the registries or the model failing, which nothing on screen
         would say; `failed-check:not-supported` is the check refusing notes. */
      plog.info(
        { slug: ctx.slug, step: "citation-blurbs", forced, partial: run.partial, ms: run.blurbs.elapsedMs, ...run.counts },
        `citation-blurbs ${ctx.slug}: ${notes} ${notes === 1 ? "note" : "notes"} on ${bibliography.citations.length} works`,
      );
      return {
        parts: { "citation-blurbs": run.blurbs },
        detail: `${notes} ${notes === 1 ? "note" : "notes"} on ${bibliography.citations.length} works${run.partial ? ", some to try again" : ""}`,
      };
    },
  };
}

/**
 * Is this a Sketch there is any point illustrating?
 *
 * **An empty scene list counts as no sketch**, the same rule `loadSketch`,
 * `sketchIsCurrent` and `readSketchFile` all keep: a column or a file can hold
 * `{"scenes": []}` from an import or a hand edit, and painting it would spend
 * $0.30 on a picture of nothing.
 */
function usableSketch(sketch: Sketch | null): sketch is Sketch {
  return sketch !== null && Array.isArray(sketch.scenes) && sketch.scenes.length > 0;
}

/**
 * Validate a step name that arrived over HTTP.
 *
 * `STEP_ORDER.includes`, not `value in STEPS`. The `in` operator walks the
 * prototype chain, so `"constructor"` and `"toString"` are both "in" any object
 * — they would pass this check, and then `STEPS["constructor"]` hands the runner
 * `Object` instead of a step. The failure surfaces as a property of undefined,
 * several layers from the request that caused it. Covered by tests/jobs.test.ts.
 */
export function isStepName(value: unknown): value is StepName {
  return typeof value === "string" && (STEP_ORDER as readonly string[]).includes(value);
}

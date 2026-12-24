/**
 * The Postgres schema, as TypeScript.
 *
 * Written ahead of the storage contracts (step 3 of
 * docs/plans/260825f-postgres-migration.md) because it is the artefact everything else
 * is judged against. **These tables are live for both reads and writes**: src/store/pg.ts
 * serves the reading view and the library out of them, src/store/pg-comments.ts
 * writes to them, and a pipeline job commits its steps straight into a draft
 * revision here instead of writing `data/<slug>/*.json` — there is no importer
 * keeping the two in step any more (docs/project/database.md).
 * docs/plans/260826e-postgres-storage-implementation.md tracks the rest of the cutover.
 *
 * Two rules that outrank convenience, both from docs/project/block-ids.md:
 *
 * 1. **A block id is an identity; a block's text is a revision.** That is why
 *    `blockIdentities` exists separately from `revisionBlocks`, and why a row
 *    is never deleted from it. A re-extraction that drops a paragraph must not
 *    destroy the reader's question about it — src/web/comment-nav.ts keeps such
 *    comments deliberately, and an earlier draft of this schema would have made
 *    that impossible.
 * 2. **Block ids are unique only WITHIN an article.** Every key that touches one
 *    is composite on `(articleId, blockId)`. A global unique index starts
 *    rejecting valid rows at roughly a hundred articles; a global upsert
 *    silently overwrites one article's paragraph with another's. Nobody may
 *    "tidy" these into single-column keys.
 *
 * What is deliberately NOT here, and lives in a `drizzle-kit generate --custom`
 * migration instead:
 *
 * - **Foreign keys into `auth.users`.** Declaring Supabase's table here would
 *   invite migration generation to treat an Auth-owned object as ours to manage
 *   — and dropping it is not a mistake we would get to undo. `ownerId` is a
 *   plain `uuid not null`; the FK is added by hand.
 * - **Roles and grants.** The `spideryarn` schema is never exposed through the
 *   Data API; a dedicated least-privilege runtime role is.
 *
 * Drizzle's snapshot does not know about that companion migration, so a future
 * generated migration that drops and recreates one of these tables can lose the
 * Auth FK silently. The guard is tests/db-schema.test.ts, which queries
 * `pg_constraint` and asserts the FKs are still there. See
 * docs/plans/260825f-postgres-migration.md#the-client-drizzle-for-data-supabase-for-auth.
 */

import { sql, type SQL } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  customType,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  smallint,
  text,
  uniqueIndex,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { ID_PATTERN, ID_PREFIX } from "../ids.js";
import type { Assets } from "../assets.js";
/* Referee mode's stored result shape. It lives in src/referee-criteria.ts
   rather than src/types.ts because the validator that guarantees it is in the
   same file, and the two are one decision — see that file's header. */
import type { RefereeResult } from "../referee-criteria.js";
/* Referee mode's second sub-mode, and the same reasoning as the line above: the
   shape and the validator that guarantees it live together in
   src/referee-promises.ts. */
import type { PaperPromise } from "../referee-promises.js";
import type { HiddenJudgment } from "../referee-hidden-check-types.js";
import type { Sketch } from "../sketch-scene.js";
import type { Illustrated } from "../illustrated-plate.js";
import type { LabelsFile } from "../labels.js";
import type { Candidate } from "../shelf-terms/extract.js";
import type {
  Author,
  Block,
  BlockKind,
  Bibliography,
  CitationBlurbs,
  Situate,
  SourcesDigest,
  Arc,
  Citation,
  Reception,
  SourcesClaimCheckCounts,
  SourcesClaimCheckResult,
  SourcesClaimCheckTarget,
  Faq,
  Relations,
  Explanations,
  SourcesClaimList,
  CitationBlurbSentence,
  Crossrefs,
  Matter,
  SimpleSummary,
  Skim,
  FeedbackDiagnosticsPayload,
  Glossary,
  Ideas,
  JobReset,
  JobStep,
  NavLabelStatus,
  PaperPassage,
  Quiz,
  QuizVerdict,
  Quotes,
  SearchHit,
  Timeline,
  ToolRun,
  AnswerEffort,
  MessageModality,
  Tree,
  TweetThread,
} from "../types.js";

export const spideryarn = pgSchema("spideryarn");

/**
 * Drizzle 0.45 has no `bytea` column type — checked, not assumed. The plan said
 * it did, on a review's say-so.
 */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

/**
 * Postgres's own full-text type. Drizzle has no `tsvector` either.
 *
 * Typed as `string` because that is what `pg` hands back, and because **nothing
 * in TypeScript should ever read this column**. It exists to be matched against
 * with `@@` and ranked with `ts_rank_cd` inside SQL; selecting it would ship a
 * lexeme dump to the client. See src/store/pg-shelf.ts.
 */
const tsvector = customType<{ data: string; driverData: string }>({
  dataType: () => "tsvector",
});

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

/**
 * The id format, as a database constraint — **taken from `ID_PATTERN` rather
 * than written out again.**
 *
 * The first version of this file hand-copied the regex and got it wrong in
 * three ways: it accepted a digit as the first character, and it accepted `1`
 * anywhere. Both are ids `mintId()` can never produce (`1` is not in the
 * alphabet, and the first character is always a letter so the id is a valid CSS
 * selector without escaping). A CHECK that is too permissive is the worst kind
 * — it passes every test written against real ids and silently admits garbage
 * from anywhere else.
 *
 * Postgres's `~` is POSIX, and `ID_PATTERN` uses only literal character lists
 * and a bounded repeat, which mean the same thing in both flavours.
 *
 * Named for Spideryarn ids in general, not blocks: `src/jobs.ts` mints job ids
 * with the same `mintId()`, so the same constraint applies to them. Two tables
 * sharing one constant is correct here precisely because they share one minter.
 */
const SPIDERYARN_ID_REGEX = ID_PATTERN.source;

/* ------------------------------------------------------------- articles -- */

/**
 * One article, for as long as it exists. `slug` is globally unique because it
 * is the URL contract (`/read/<slug>`), unlike block ids.
 *
 * `currentRevisionId` is an ordinary nullable FK, added in the custom migration
 * because it points at a table declared below this one. It is deliberately NOT
 * deferrable: creation is insert article, insert revision, update pointer, and
 * no intermediate state violates anything. See
 * docs/plans/260825f-postgres-migration.md#the-deferrable-fk-we-talked-ourselves-out-of.
 */
export const articles = spideryarn.table("articles", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** `auth.users(id)`. FK in the custom migration — see the header. */
  ownerId: uuid("owner_id").notNull(),
  slug: text("slug").notNull().unique(),
  /**
   * **The stable handle the slug is only a copy of.**
   *
   * > Yes, let's add a short id — and actually then we could in future allow
   * > users to rename the slug, and redirect/find it from the short id. So make
   * > sure it's globally unique. I'm fine with adding that to all slugs.
   * >
   * > — Greg, 2026-08-31
   *
   * A `spya-k3m9qt` from src/ids.ts, the same shape as a block id, minted with
   * the slug and repeated on the end of it (src/ingest.ts §
   * `slugWithShortId`). Two articles can therefore never want the same name,
   * which is what deleted `freeSlug`'s collision ladder and the whole of
   * `freeUploadSlug`.
   *
   * **A column and not a substring of the slug**, and that is the second half
   * of the decision rather than tidiness: a slug the reader has renamed no
   * longer contains an id, and this is what the rename would redirect through.
   * `slugForShortId` (src/store/find-article.ts) is the lookup; the rename
   * itself is not built.
   *
   * **Nullable, and nothing backfills it.** Every article added before
   * 2026-08-31 keeps the slug it has and has no id — so a lookup by short id
   * is a lookup that can miss, deliberately. Unique because Greg asked for
   * globally unique, and NULLs are distinct in Postgres, so the older rows do
   * not collide with each other. docs/plans/260831b-finish-the-database-move.md
   * § Stage 3 item 0.
   */
  shortId: text("short_id").unique(),
  currentRevisionId: uuid("current_revision_id"),
  createdAt: createdAt(),

  /**
   * **This article is the shipped demo, not something a reader added.**
   *
   * `example/` is a checked-in fixture that the filesystem reader served as an
   * ordinary article, and at cutover it has to
   * exist in Postgres or a fresh clone opens onto an empty shelf. Greg's call
   * on 2026-08-26 was that it **goes in, marked as one** — so the flag is a
   * column rather than a slug the code special-cases, because "is this the
   * demo" is a fact about the row and a hardcoded `slug === "example"` is a
   * fact about a string that anybody may later rename.
   *
   * Not null with a default, so every existing row and every future insert
   * answers the question. Step 13 (docs/plans/260826e-postgres-storage-implementation.md)
   * is what sets it true for exactly one article.
   */
  fixture: boolean("fixture").notNull().default(false),

  /* ---- shelf state: what the reader has done to the card. src/shelf.ts ----
     Columns here rather than a table of their own, because there is exactly one
     row per article and it is per-owner state on a table that already carries
     `owner_id`. A join for five scalars would be ceremony.

     All five are on `articles` and NOT on `article_revisions`, and that is the
     load-bearing part: a revision is one extraction, and re-extracting an
     article must not un-archive it, forget the reader's title, reset the
     count or forget why they are reading it. Reader state outlives revisions —
     the same rule `block_identities` exists to enforce for block ids. */

  /** Set means it is off the shelf. Never a delete; Greg chose archive + Undo. */
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  /**
   * The reader's own title, overriding whatever stage 2 extracted.
   *
   * An override rather than an edit of `article_revisions.title`, because that
   * one is rewritten by every re-extraction — so a rename stored there would be
   * silently undone weeks later. src/shelf.ts has the long version.
   */
  titleOverride: text("title_override"),
  opens: integer("opens").notNull().default(0),
  lastOpenedAt: timestamp("last_opened_at", { withTimezone: true }),
  /**
   * "Why you're reading this one" — the per-article half of
   * docs/plans/260826t-reader-profile.md. The global half ("about you", true on every
   * article) is `reader_profiles` below, keyed by owner rather than by
   * article, because it is not this article's state to lose.
   */
  purpose: text("purpose"),
  /**
   * **The Skim notice the reader sent away** — *"This route was planned before
   * your profile said what it says now"*, dismissed with its ×. Greg,
   * 2026-10-09 (`spya-ud2w92`): *"there should be a way to dismiss it if I
   * decide that I actually don't care and I don't want to plan it again."*
   *
   * The key is `<route generatedAt> <profile hash or "none">`
   * (src/skim.ts § `profileNoticeKey`), so the dismissal holds for that route
   * under that profile only: a re-plan or a further profile change brings the
   * notice back. Columns here rather than a table for the shelf columns'
   * reason — one per article, the owner's state. `_at` is when, set again on
   * every dismiss. docs/plans/261009i-skim-profile-notice-can-be-dismissed.md.
   */
  skimProfileNoticeDismissedFor: text("skim_profile_notice_dismissed_for"),
  skimProfileNoticeDismissedAt: timestamp("skim_profile_notice_dismissed_at", { withTimezone: true }),

  /* ---- sharing: may a stranger read this? docs/plans/260827ai-public-read-only-access.md --

     On `articles` rather than on `article_revisions`, and that is a decision
     rather than the nearest column: sharing is about the *document*, not about
     one extraction of it, so a re-extraction must not silently share or
     silently unshare anything. Same rule as the five shelf columns above.

     On `articles` rather than on the shelf PATCH, too. `PATCH /api/library/:slug`
     edits the relationship between a reader and a document; visibility is a
     property of the work. Stage 3 of the plan splits along exactly that line,
     so putting them together now would mean moving the API twice. */

  /**
   * `private` or `public`, and **never `published`**.
   *
   * `article_revisions.status` already has a value called `published` and it
   * means *the pipeline finished*, not *anybody may read this*. Two meanings of
   * one word, two tables apart, is how a mistake gets made at three in the
   * morning — so this column and its values are spelled differently on purpose.
   *
   * `not null default 'private'` plus the CHECK below is fail-closed twice
   * over: a `NULL` cannot be stored, and even if one somehow existed,
   * `visibility = 'public'` would not match it. GPT Sol confirmed that shape,
   * 2026-08-28.
   */
  visibility: text("visibility").notNull().default("private"),
  /**
   * When it was last switched on, or null while it is private.
   *
   * **Not an audit log**, and it cannot be made into one: cleared on unshare it
   * loses the history, kept on unshare it no longer says whether the document
   * is public now. `article_visibility_changes` below is the honest version,
   * and this column is the cheap answer to "how long has this been up" that a
   * card can print without a join.
   */
  publicAt: timestamp("public_at", { withTimezone: true }),

  /**
   * **The private link's key, or null while there is none** —
   * docs/plans/261005e-share-an-article-with-some-people-a-private-link-first.md.
   *
   * Anybody who sends this value with the slug may read the article as a
   * visitor reads a public one (src/store/link-shared-slug.ts). It is a second
   * way in beside `visibility`, not a third value of it: a link-shared article
   * is a private article with a key on it, so the public shelf, the showcase
   * and billing, which all read `visibility`, never see one.
   *
   * 128 bits from `crypto.randomBytes`, base64url, so 22 characters; the CHECK
   * below holds the shape, which is what makes an empty key unable to match
   * anything. **Stored in the clear**, so the owner can copy the link again
   * later; the plan weighs that against keeping only a hash. Unique, so one key
   * can never open two articles.
   *
   * **A secret, and one route gives it out**: the owner's
   * `GET /api/article/:slug/share-link` (src/store/pg-share-link.ts). No other
   * read may select it, and tests/share-link-token-stays-home.test.ts holds
   * that. It is never logged and never written to the audit table.
   */
  shareToken: text("share_token").unique(),
  /** When the current key was made. Null exactly when `share_token` is. */
  shareTokenAt: timestamp("share_token_at", { withTimezone: true }),

  /**
   * **High-powered AI: when it was switched on, or null for off** —
   * docs/plans/260930f-high-powered-ai-per-article.md. While set, and while the
   * owner is an administrator (`articlePower` in src/models.ts), this article's
   * capable-tier calls go to Opus instead of Sonnet.
   *
   * On `articles` for the reason `visibility` is: it is a property of the work,
   * not of one extraction, so a re-extraction must not switch it off. Nothing
   * that clones an article copies it (checked 2026-09-30: the only `insert into
   * articles` paths are a fresh ingest and the seed scripts, neither of which
   * carries it). A timestamp rather than a boolean — the house shape for a
   * switch, and it says *when* for free.
   */
  highPowerSince: timestamp("high_power_since", { withTimezone: true }),
  /**
   * **The latest change the reader made to this article's own settings**: its
   * title (`title_override`), its `purpose`, archiving or un-archiving it, and
   * High-powered AI going on or off. Null means none since 2026-10-03, when we
   * started keeping it.
   *
   * It exists for the changes that leave nothing behind: a rename has no clock
   * at all, un-archiving nulls `archived_at`, and switching High-powered AI off
   * nulls `high_power_since`. Those columns keep their meanings exactly.
   *
   * **Not "the row changed".** An open (`last_opened_at`) — unless it put an
   * archived article back, which is un-archiving (plan 261030f) — a visibility change
   * (`article_visibility_changes`), a publish (`public_at`) and the pipeline's
   * own writes each have their own time and do not move this one. Stored, not
   * shown — docs/plans/261003j-store-when-it-happened-timestamp-audit.md.
   */
  updatedAt: timestamp("updated_at", { withTimezone: true }),
  /**
   * **How much of the pipeline this article has had: `'minimal'` or `'full'`.**
   *
   * A *minimal* paper is a file added in a batch with only its title, authors,
   * abstract and DOI read (the `metadata` step), and no blocks and no tree —
   * docs/plans/261001m-bulk-import-of-many-papers-a-stepping-stone.md § The thin
   * article. It is on the shelf, it costs a hundredth of an article, and every
   * free path into AI work refuses it (`NotProcessed`, src/not-processed.ts), so
   * adding a thousand at 0.01 and re-running each one free is not a way round the
   * allowance.
   *
   * On `articles` for the reason `visibility` is: it is a property of the work.
   * A minimal job creates the row as `'minimal'` (`lockOrCreateArticle`), and the
   * one publication that lands a tree on it sets `'full'` in the same
   * transaction that charges *Read this* (src/store/pg-session.ts). Nothing ever
   * sets it back.
   */
  processing: text("processing").notNull().default("full"),

  /**
   * **The address the reader pasted to make this article**, when that was an
   * address at all. Null for an upload, and for every article made before
   * 2026-10-06.
   *
   * It is a different fact from the revision's two addresses. `final_url` is
   * where the bytes came from, and `requested_url` is what the fetch step asked
   * for, which for a paper is an address we derived. A short link or a DOI that
   * ends on a paper has the paper's address in both, so without this the link
   * the reader actually holds would find nothing on a second paste, and they
   * would import and pay for the same paper again.
   *
   * **Written once**, by the one line that creates the row
   * (`lockOrCreateArticle`, src/store/pg-revisions.ts), which also fills a null
   * on a row that has never published. Nothing changes it after that. It is on
   * `articles` rather than on the revision because a revision is rewritten by
   * every fetch, and a refresh's address is the article's `final_url`.
   *
   * **Read by one thing on purpose**: `slugForUrlKey`
   * (src/store/find-article.ts), and only for an article that is a paper. It is
   * the owner's own pasted string and can carry a token in its query, so it
   * stays off every public and shared read. The owner's export keeps it
   * (`article.json`). No index: the lookup compares `urlKey`s in JavaScript.
   *
   * docs/plans/261006i-an-article-is-found-by-the-address-it-was-asked-for-and-a-redirect-that-ends-on-a-paper-source-imports-the-paper.md
   */
  askedUrl: text("asked_url"),
}, (t) => [
  /** The two states, and a third would be a row every guard reads as full. */
  check("articles_processing", sql`${t.processing} in ('minimal','full')`),
  /**
   * Two spellings, and a third is a row every public read silently ignores.
   *
   * The predicate is `visibility = 'public'` (src/store/public-slug.ts), so a
   * typo fails closed — which is the safe direction and also the one nobody
   * notices. The CHECK is what makes it loud instead.
   */
  check("articles_visibility", sql`${t.visibility} in ('private','public')`),
  /**
   * **A key is 22 base64url characters or it is not there.** The lookup is
   * `share_token = ?`, and this is what makes it fail closed for an empty or a
   * short key even if a caller forgot to check one: no stored value can equal
   * it. src/share-key.ts holds the same shape for the request's side.
   */
  check("articles_share_token_shape", sql`${t.shareToken} is null or ${t.shareToken} ~ '^[A-Za-z0-9_-]{22}$'`),
  /** The key and its time are set together and cleared together. */
  check("articles_share_token_pair", sql`(${t.shareToken} is null) = (${t.shareTokenAt} is null)`),
  /**
   * **The shelf's own index, and what makes `limit 200` a bound on work rather
   * than only on rows.**
   *
   * `publicLibraryQuery` (src/store/public-library.ts) is the one query on this
   * table that anybody can run without signing in, and it asks for
   * `visibility = 'public'` ordered by `public_at desc nulls last, slug`. With
   * no index matching that, Postgres filters and **sorts the whole public corpus
   * before applying the limit** — so the ceiling bounds what comes back and not
   * what it cost, on an endpoint with no rate limit and no session. GPT Sol's
   * finding 3 on stage 3a, 2026-09-04.
   *
   * **Partial, on `visibility = 'public'`**, which is the shape that earns its
   * keep here: almost every row in this table is private and will stay private,
   * so a full index would be mostly entries no reader can ever reach, paid for
   * on every write. The predicate is written the same way the query writes it,
   * because a partial index is only used when the planner can prove the query's
   * clause implies the index's.
   *
   * The columns are the `order by`, in its order and its direction — including
   * `nulls last`, which is not the default under `desc` and which the query
   * spells out for its own reasons. Getting either wrong yields an index the
   * planner will not use for the sort, which is the failure that looks like
   * success. `slug` is there because the ordering is deliberately total.
   */
  index("articles_public_listing")
    .on(t.publicAt.desc().nullsLast(), t.slug.asc())
    .where(sql`${t.visibility} = 'public'`),
]);

/**
 * **Who shared this, when, and had they said they were entitled to.**
 *
 * Append-only. One row per *actual transition* — asking to publish an article
 * that is already public writes nothing, because "Alice pressed the button
 * again" is not a fact about the document's history.
 *
 * Landed with the switch itself rather than deferred, on GPT Sol's advice
 * (2026-08-28): the migration and the transaction were being written anyway,
 * and the alternative — `visibility_changed_at` plus `visibility_changed_by` —
 * preserves only the latest act. That is useful operational evidence and it is
 * not history, so it would not be an audit substitute.
 *
 * What it is for is in
 * docs/plans/260827ai-public-read-only-access.md § Rights and takedown: serving a third
 * party's full text from our origin is reproduction, and if a complaint ever
 * arrives the question is *who turned this on, when, and did they confirm they
 * had the right*. `public_at` alone cannot answer it.
 *
 * **`on delete set null`, and NOT the cascade every other child of `articles`
 * has.** That is the one place this table is deliberately unlike its siblings,
 * and it was wrong here for a day.
 *
 * It shipped as `on delete cascade` on 2026-08-28 with the reasoning that a log
 * row naming an article nobody holds any more answers nothing anybody would
 * ask. GPT Sol's finding 2 the same day put it the other way round, and it is
 * right: the log's whole purpose is the complaint that arrives **after** a
 * document is taken down, and cascade erases the record at exactly the moment
 * somebody needs it. *"Who shared this, when, and had they said they were
 * entitled to"* is a question about an article we no longer have.
 *
 * The comment also rested on a claim that was false at the time — *"nothing
 * deletes an article today"*. `src/store/import.ts` deleted orphaned articles,
 * so this was a live loss rather than a choice about a hypothetical path. That
 * importer went on 2026-09-01, and nothing in `src/`, `scripts/` or `api/`
 * deletes an article now — only tests do — so the claim is true again. It
 * changes nothing here: the decision rests on what the log is *for*, not on the
 * current count of deleters, and the next path that removes an article should
 * not have to remember this table.
 *
 * So `article_id` is nullable and the reference clears on delete. Everything
 * that makes the row *evidence* survives without it: the slug that was shared,
 * who shared it, the transition, whether they confirmed the right to, and when.
 * The FK is kept rather than dropped so that a row pointing at a live article
 * still cannot point at a missing one.
 */
export const articleVisibilityChanges = spideryarn.table(
  "article_visibility_changes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /**
     * **Nullable, because the row outlives the article.** See the header: the
     * takedown question is asked about documents we no longer serve, so a log
     * that vanishes with the article answers it in exactly the case it exists
     * for. Null means the article has been deleted, and `slug` below is then
     * the only name the row has.
     */
    articleId: uuid("article_id").references(() => articles.id, { onDelete: "set null" }),
    /**
     * The slug as it stood at the moment of the act.
     *
     * A second copy of something `articles.slug` already holds, deliberately: a
     * log line has to be readable on its own, and the URL that was shared is
     * the thing a complaint will name. `articles.slug` is what the article is
     * called *now* — and after a deletion there is no `articles` row at all, so
     * this is the only name left. **Not null**, unlike `article_id`, for that
     * reason: a row with neither is not evidence of anything.
     */
    slug: text("slug").notNull(),
    /** Who pressed it. The owner, because only the owner can — src/routes.ts. */
    actorOwnerId: uuid("actor_owner_id").notNull(),
    fromVisibility: text("from_visibility").notNull(),
    toVisibility: text("to_visibility").notNull(),
    /**
     * Did they confirm they had the right to share it?
     *
     * True only on a publish that carried `rightsConfirmed: true`, which is the
     * only kind of publish the endpoint accepts. False on every unpublish, and
     * that is honest rather than a gap: nobody is asked to confirm anything to
     * take something down.
     */
    rightsConfirmed: boolean("rights_confirmed").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("article_visibility_changes_from", sql`${t.fromVisibility} in ('private','public')`),
    check("article_visibility_changes_to", sql`${t.toVisibility} in ('private','public')`),
    /** Transitions only. A row saying private → private records nothing. */
    check("article_visibility_changes_moved", sql`${t.fromVisibility} <> ${t.toVisibility}`),
    /** The only question anybody asks of it: this article's history, in order. */
    index("article_visibility_changes_article_at").on(t.articleId, t.at),
  ],
);

/**
 * **Who made a private link for this article, who turned it off, and when.**
 *
 * Append-only, and the sibling of `article_visibility_changes` above for the
 * same reason: a private link republishes a third party's text to some people,
 * so a complaint asks *who turned this on, when, and did they confirm they had
 * the right*. Its own table because that one's CHECKs require a move between
 * `private` and `public`, and a link is neither.
 * docs/plans/261005e-share-an-article-with-some-people-a-private-link-first.md.
 *
 * **The key is not here, and must never be.** A log is read by more people and
 * kept for longer than the row it describes; what it records is the act.
 *
 * `created` is written every time a key is made, including when one replaces
 * a key that was already on: the old key stops working in the same statement,
 * so one row says both. `turned-off` is written only when there was a key to
 * turn off, so the table is a history and not a count of button presses.
 *
 * `article_id` is nullable with `on delete set null`, and `slug` is a copy,
 * for the reasons `article_visibility_changes` gives at length: the row has to
 * outlive the article it is about.
 */
export const articleShareLinkEvents = spideryarn.table(
  "article_share_link_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    articleId: uuid("article_id").references(() => articles.id, { onDelete: "set null" }),
    /** The slug as it stood at the moment of the act. */
    slug: text("slug").notNull(),
    /** Who pressed it. The owner, because only the owner can. */
    actorOwnerId: uuid("actor_owner_id").notNull(),
    event: text("event").$type<"created" | "turned-off">().notNull(),
    /** True on every `created`, false on every `turned-off`; the CHECK holds it. */
    rightsConfirmed: boolean("rights_confirmed").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("article_share_link_events_event", sql`${t.event} in ('created','turned-off')`),
    /**
     * A link is made only by somebody who ticked the rights box, and nobody is
     * asked to confirm anything to turn one off. So the column is not free: a
     * `created` row without it, or a `turned-off` row with it, records a
     * confirmation that did not happen that way.
     */
    check("article_share_link_events_rights", sql`(${t.event} = 'created') = ${t.rightsConfirmed}`),
    index("article_share_link_events_article_at").on(t.articleId, t.createdAt),
  ],
);

/**
 * **Who opened a private link, among the signed-in** — one row per article
 * and account, with how many times and when first and last. Greg, 2026-10-20
 * (reply `spya-xug3kf` to q-agbc89): *"I'm interested to know and store which
 * users open which articles."* Seen only by the administrator
 * (`GET /api/admin/articles/:slug/access`); the owner is not shown it.
 *
 * Written by `POST /api/private-link-opens/:slug?key=`, from the visitor's
 * page, only when the key matches and the article is private
 * (src/store/pg-private-link-openers.ts). Never reachable from the public
 * namespace: tests/public-imports.test.ts forbids this table there.
 *
 * Both keys cascade: a record of an open is worth nothing once the article or
 * the account is gone. `reader_id`'s key to `auth.users` is by hand in the
 * migration, as every owner key. Not exported with the article — the openers
 * are not the owner's to take away — and kept with the article on a transfer.
 * docs/plans/261021d-admin-sees-a-private-link-s-owner-and-who-opened-it.md.
 */
export const privateLinkOpeners = spideryarn.table(
  "private_link_openers",
  {
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    /** `auth.users(id)`, ON DELETE CASCADE, by hand in the migration. */
    readerId: uuid("reader_id").notNull(),
    opens: integer("opens").notNull().default(1),
    firstOpenedAt: timestamp("first_opened_at", { withTimezone: true }).notNull().defaultNow(),
    lastOpenedAt: timestamp("last_opened_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.readerId] }),
    check("private_link_openers_opens", sql`${t.opens} >= 1`),
  ],
);

/**
 * **How often a private link was opened by somebody signed out** — one row per
 * article, a count and when first and last. The other half of Greg's 2C: the
 * signed-out cannot be told apart, so they are counted, not recorded.
 *
 * The one table the public namespace may write
 * (`POST /api/public/private-link-opened/:slug?key=`,
 * src/store/private-link-signed-out-opens.ts). Anybody holding the link can
 * call that, so the count is **approximate and inflatable**: the upsert adds
 * at most one per article per two seconds and saturates rather than
 * overflowing. docs/project/security-risks.md § R31.
 */
export const privateLinkSignedOutOpens = spideryarn.table(
  "private_link_signed_out_opens",
  {
    articleId: uuid("article_id")
      .primaryKey()
      .references(() => articles.id, { onDelete: "cascade" }),
    opens: integer("opens").notNull().default(1),
    firstOpenedAt: timestamp("first_opened_at", { withTimezone: true }).notNull().defaultNow(),
    lastOpenedAt: timestamp("last_opened_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("private_link_signed_out_opens_opens", sql`${t.opens} >= 1`)],
);

/**
 * **The reader's own tags on an article** — one row per (article, tag).
 *
 * Reader state, so keyed on `articles` and not on a revision: a re-extraction
 * must not untag anything (the shelf-state block on `articles` says why). No
 * `owner_id`, because ownership comes through the article (src/owner.ts), and
 * it cascades with the article because a tag on nothing means nothing.
 *
 * **Stored lowercase, so the tag is its own identity** and the primary key is
 * all the uniqueness there is: no second spelling of one tag to race over.
 * src/tags.ts § `normaliseTag` is the same rule in TypeScript and runs first;
 * the CHECK holds it for any writer that skips it. Plan
 * docs/plans/261003d-your-own-tags-on-articles-on-the-shelf-and-the-metadata-page.md.
 *
 * A table rather than a `text[]` on `articles`: a per-element check and "every
 * tag this reader uses, with counts" are a constraint and a `group by` here,
 * and an `unnest` with no constraint there.
 */
export const articleTags = spideryarn.table(
  "article_tags",
  {
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    tag: text("tag").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.tag] }),
    /**
     * src/tags.ts § `normaliseTag`: trimmed, lowercase, no comma, no control.
     * The length is `TAG_MAX_LENGTH`'s to hold; 600 here only catches a runaway
     * and keeps the key under btree's ~2,704-byte entry limit even at four
     * bytes a character (docs/project/sql.md § "Except a size limit").
     */
    check(
      "article_tags_spelling",
      sql`char_length(${t.tag}) between 1 and 600 and ${t.tag} = btrim(${t.tag}) and ${t.tag} = lower(${t.tag}) and ${t.tag} !~ '[,[:cntrl:]]' and ${t.tag} !~ '\\s\\s'`,
    ),
  ],
);

/**
 * One extraction of one article. **Immutable in its text** once published.
 *
 * The pipeline builds a *draft* and publishes it in one step, so a reader sees
 * either the previous published revision or the complete new one and never a
 * mixture. src/store/pg-revisions.ts is that lifecycle:
 * `beginRevision` / `publishRevision` / `failRevision`.
 *
 * ## Why "in its text" and not simply "immutable"
 *
 * **Every pipeline job writes its steps into one draft and publishes that draft
 * once.** A job opens a draft (`openOrBeginJobDraft` → `beginDraftIn`, in
 * src/store/pg-revisions.ts), every step of that job writes into *that draft's*
 * row, and a `done` ending publishes it (`publishRevisionIn`, called from
 * src/store/pg-session.ts). `structure`, `arc`, `tweets` and `glossary` take
 * exactly that path, the same as `fetch`, `extract` and `blocks`.
 *
 * **One draft per job, not one per step**, and that distinction is the whole
 * reason `openOrBeginJobDraft` exists rather than `beginRevision`: `advanceJob`
 * runs one step per HTTP request, so a draft minted per step would throw away
 * what the previous step wrote. Its own comment tells that story.
 *
 * What the property is *for* is the sentence below it: a failed re-extraction
 * must not overwrite a good article in place. That is about the **text**, and
 * what earns "in its text" rather than plain "immutable" is exactly one thing:
 * the glossary delete below, which nulls one column of a row that is already
 * published. Nothing else in this table writes a published revision.
 * Publication is the row's *last* change as a draft — `publishRevisionIn` sets
 * `status` and the library scalars and moves `articles.current_revision_id` in
 * one transaction — and `failRevisionIn`'s `UPDATE` names `status = 'draft'` in
 * its `WHERE`, so a published row is out of its reach too.
 *
 * ### This comment said the opposite until 2026-09-03, and two readers believed it
 *
 * It read: *"`hierarchy`, `arc`, `tweets` and `glossary` write their own column
 * onto the revision that is already published, in one `UPDATE`."* True when it
 * was written (docs/plans/260826e § *A new revision only when the text
 * changes*), false from the D1b work onwards, and nothing kept it in step. It
 * then contradicted its own last paragraph, which said `hierarchy` was *not* one
 * of them — and it was still not enough for anybody to check. What made it
 * expensive is that it was cited as a *reason* elsewhere:
 * docs/plans/260903e-glossary-delete-in-postgres.md built its first version on
 * this sentence and had to be sent back. CLAUDE.md § *One source of truth* is
 * about exactly this: a restatement of a fact that lives in the code, going
 * wrong by waiting.
 *
 * docs/project/database.md had it right the whole time — *"A `done` ending
 * publishes the draft"* — so the correction was one file away.
 *
 * **The first replacement was wrong too**, which is worth recording next to the
 * original: it said *"every step mints a revision"* and that a published row's
 * bookkeeping *"still moves after publication"*. Neither is true — one draft
 * serves a whole job, and after publication nothing moves a published row's
 * `status`. GPT Sol caught it on the built code, one review after catching the
 * sentence it replaced.
 *
 * ### The one deliberate exception, which is a reader's and not the pipeline's
 *
 * `pgGlossaryStore.deleteGlossary` (src/store/pg-glossary.ts) **does** update a
 * published revision in place: one `UPDATE` setting `glossary` to NULL, for the
 * glossary panel's *Start again*. Minting a revision to *remove* one JSONB value
 * would copy every `revision_blocks` row of the article to buy nothing a reader
 * could see, and `publishRevision` refuses a revision with no tree and no
 * blocks — so a delete-by-revision would have to carry the whole article forward
 * in order to null one column.
 *
 * It is one method, its own file says so at length, and the price of the
 * exception is written down there too: because the pointer does not move, a
 * draft opened before the delete would publish the copied glossary back over the
 * top, so the delete refuses with a 409 while a live job holds one.
 */
export const articleRevisions = spideryarn.table(
  "article_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    status: text("status").notNull(),

    /**
     * **The revision this one was copied from** — written once, when the draft
     * is minted, and never changed afterwards.
     *
     * `beginDraftIn` copies whichever revision is current at that moment
     * (src/store/pg-revisions.ts), and this column is that value. It is the
     * lineage a publication is checked against: `publishRevisionIn` refuses to
     * move `articles.current_revision_id` off anything but the revision the
     * draft actually saw, so a job that ran for minutes cannot bury a
     * publication that landed while it ran. The check is in the publication
     * primitive rather than in one of its callers, since 2026-09-01 — GPT Sol,
     * finding 1 of docs/plans/260901d-stage3-code-review-sol.md.
     *
     * **It exists because reading the article's current revision instead is not
     * the same question.** A job runs one step per HTTP request and reopens its
     * draft on the next claim, so a draft can be minutes old by the time it
     * publishes; asking the article what it is serving *now* answers with
     * whatever landed in the meantime, which is exactly the value the guard is
     * supposed to catch. It has to be recorded on the row at mint time or it is
     * not recoverable at all. GPT Sol, 2026-08-31, finding 1 of
     * docs/plans/260831b-stage3-items3and4-review-sol.md.
     *
     * **Null means copied from nothing** — an article's first draft — and it is
     * also what a revision minted before 2026-09-01 carries, which the guard
     * then reads as a base that does not match and refuses. Fail-closed is the
     * right direction for a draft whose lineage nobody recorded.
     *
     * `mint` in `REVISION_CARRY_POLICY`, and that classification is the
     * dangerous half of this column: carried, every draft would inherit its
     * parent's base and the guard would compare the wrong pair for ever.
     *
     * `on delete set null` rather than cascade, for the same reason
     * `jobs.draft_revision_id` has it: losing the base must not take the
     * revision with it, and a lineage that has gone reads as "unknown, refuse"
     * rather than as a licence.
     */
    basedOnRevisionId: uuid("based_on_revision_id").references(
      (): AnyPgColumn => articleRevisions.id,
      { onDelete: "set null" },
    ),

    // The identity of the piece, as this extraction saw it — `Meta` in src/types.ts.
    title: text("title"),
    /**
     * **`Meta.titleOriginal`: the title as it arrived, when import tidied it**
     * (`tidyTitle`, src/title-tidy.ts) — `THE ORDER OF TIME` beside a `title`
     * of `The Order of Time`. Null whenever tidying changed nothing, and on
     * everything imported before 2026-10-05. Kept so the tidying can be undone:
     * the Metadata page offers it back as the reader's own title.
     * docs/plans/261005g-tidy-an-imported-title-and-keep-the-original.md.
     */
    titleOriginal: text("title_original"),
    byline: text("byline"),
    /**
     * **`Meta.authors` — each author's name and affiliations, in the page's
     * order.** JSONB rather than a column or a child table, and sql.md asks for
     * the sentence: it is an ordered display list that only means anything on
     * this revision, nothing filters, sorts or joins on it, and the shelf's
     * "other articles by" search reads `byline`, which stays a column. A child
     * table would also need copying forward by hand where a column is carried
     * by `REVISION_CARRY_POLICY` for free. The day we want an author index
     * across articles, that is a table. Null = we do not know the list, which
     * is every revision written before 2026-09-29 and every page whose byline
     * came only from Readability.
     * docs/plans/260929d-authors-and-affiliations-at-import-shown-and-linked.md.
     */
    authors: jsonb("authors").$type<Author[]>(),
    siteName: text("site_name"),
    lang: text("lang"),
    excerpt: text("excerpt"),
    /**
     * **`Meta.publishedAt` — `text`, not `timestamp`, and that is the whole
     * decision.**
     *
     * The publisher's own ISO string, verbatim, in the publisher's own frame.
     * `timestamp with time zone` is the obvious choice and it is wrong here:
     * Postgres would normalise it to UTC, and 8pm on 31 December in New York
     * comes back as 1 January. **The calendar day is the entire content of this
     * field** — it is the reference frame the timeline reads a year-less "on
     * July 7" against — so a column that can move it by one is a column that
     * silently mis-dates a row. Same rule as src/timeline-time.ts, which never
     * builds a `Date` for the same reason.
     *
     * `fetched_at` above is a real `timestamp` because it is an instant we
     * recorded; this is a claim somebody else published. The two look alike and
     * are not the same kind of fact — docs/plans/260831i-timeline-mode.md
     * § There is no publication date until stage 2 is taught to keep one.
     *
     * Null on every revision written before 2026-08-31, and it stays null until
     * that article is re-extracted.
     */
    publishedAt: text("published_at"),
    /** `Meta.note`. Real articles carry one — the noema article's meta.json does. */
    note: text("note"),
    /**
     * **`Meta.abstract` and `Meta.doi`: what the `metadata` step read off a
     * minimal paper's first pages** — the paper's own claims, through a cheap
     * model, never checked against anything (plan 261001m § The metadata step).
     * Null on everything else. Carried forward with the rest of `meta`, and kept
     * by `extract` when it re-reads the paper for *Read this* and finds none.
     */
    abstract: text("abstract"),
    doi: text("doi"),
    /**
     * **`Meta.journal`: where the registry says the piece appeared** — Crossref's
     * `container-title` (or DataCite's) for the article's own DOI, kept only
     * when the registry's title is the article's (src/article-registry.ts).
     * Since then a full PDF and a web page may have a `doi` too, and
     * `published_at` may be the registry's day. Null on everything imported
     * before 2026-10-04, and whenever no identifier was found or agreed.
     */
    journal: text("journal"),
    /**
     * **`Meta.publishedYear`: the year alone**, for a paper whose registry
     * record states no whole day (an older print paper, a DataCite record).
     * A second column rather than a year in `published_at`, because every
     * reader of that one wants a whole day and a made-up 1 January would be a
     * date nobody stated. **A row has one or the other, never both**
     * (`article_revisions_published_day_or_year`), so the two cannot disagree.
     * Null on everything imported before 2026-10-04.
     * docs/plans/261004h-year-only-publication-dates-journal-and-date-for-visitors-and-the-registry-backfill.md.
     */
    publishedYear: integer("published_year"),

    /**
     * Stage 1's real output. `requestedUrl` and `finalUrl` differ whenever a
     * fetch redirected, and only `finalUrl` resolves relative links correctly.
     */
    requestedUrl: text("requested_url"),
    finalUrl: text("final_url"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }),

    /**
     * The origin's own `Content-Type` header, kept beside the encoding for the
     * reason docs/project/fetching.md gives: the encoding cannot be re-derived
     * later.
     *
     * **`raw_bytes` used to sit above this**, a `bytea` holding the entire
     * fetched document. It was dropped on 2026-09-01
     * (docs/plans/260831b-finish-the-database-move.md § *Stage 4*): the document
     * is a content-addressed object in the `sources` bucket now, named by
     * `raw_source_sha256`/`raw_source_kind` below, and every article in the
     * corpus had been refetched through that reference first.
     */
    rawContentType: text("raw_content_type"),
    rawEncoding: text("raw_encoding"),
    /**
     * SHA-256 of the fetched bytes. Null for everything fetched before
     * `raw.json` existed, and null in a *backfilled* manifest — where only the
     * decoded string survives, and hashing that would answer a different
     * question convincingly. docs/project/fetching.md § `RawManifest`.
     */
    rawSha256: text("raw_sha256"),
    /**
     * **How many bytes the origin sent** — `RawManifest.bytes`, and not the size
     * of anything we kept.
     *
     * A column rather than `length(raw_bytes)`, because `raw_bytes` was dropped
     * on 2026-09-01 and this number had to outlive it — which it now has.
     * `raw_sources.bytes` is not a substitute: that describes the
     * object at `raw_source_sha256`, which for any page that was not already
     * UTF-8 is a *different byte string* — `writeRaw` stores the decoded text,
     * so the stored size and the network size differ for exactly the reason the
     * two hashes do. GPT Sol, 2026-08-28, reviewing that plan.
     *
     * Null for every revision written before this existed, and for one whose
     * manifest never recorded it.
     */
    rawByteCount: integer("raw_byte_count"),
    /**
     * **How many pages the stored PDF has, as stage 1 counted it** —
     * `RawManifest.pages`. A fact about the raw source, owned by the raw write
     * and carried with it, which is what lets a re-run that fetches again
     * compare against the document it replaces, and stage 2 ask whether a long
     * PDF was priced (plan 261020b, rule 4 and the assertion).
     *
     * **Not `pages` below**, which is stage 2's metadata about the
     * transcription. Null for anything that is not a PDF and for every
     * revision written before 2026-10-20 — the grandfathered case.
     */
    rawPages: integer("raw_pages"),
    /**
     * **The reader's own name for an uploaded file** — `RawManifest.filename`.
     *
     * Not `RawManifest.file`, which is `raw.html` or `raw.pdf` and is derived
     * from the kind rather than stored. This is the name the file had on the
     * reader's disk, and it is the name an uploaded PDF should download as, so
     * it is reader-facing and there is nowhere else for it: `origin` is
     * derivable from the two URLs being null and `uploadId` is already on
     * `jobs.upload_id`, but this is homeless.
     * docs/plans/260827aa-delete-the-importer.md § The raw provenance has nowhere to go.
     *
     * Null for a fetched document, which never had one.
     */
    rawFilename: text("raw_filename"),
    /**
     * **Where an uploaded page says it was saved from** — `RawManifest.savedFrom`,
     * read out of the file's own `<meta name="spideryarn-saved-from">`, which
     * the "Save for Spideryarn" bookmarklet writes (src/web/save-page-bookmarklet.ts).
     *
     * **A claim from a file, not an address we fetched**, and that is why it is
     * a column of its own rather than `final_url`. It is never fetched, never
     * the base stage 2 resolves against, never what Refresh fetches, and never
     * scopes stage 4.5's images or link previews. It is shown ("Saved from
     * <host>", through `savedSource`, and through `publicSourceUrl` for a
     * visitor) and matched against a later paste on the uploader's own shelf
     * only (src/store/find-article.ts). docs/project/security-risks.md has the
     * entry; docs/plans/261018j-a-refused-paper-read-from-europe-pmc-and-a-saved-page-keeps-its-address.md § Stage 3.
     *
     * On the revision because the claim belongs to the bytes: a force-extract
     * carries it (src/store/pg-revisions.ts § carry policy), a new upload
     * replaces it. Null for everything fetched and every other upload.
     */
    savedFromUrl: text("saved_from_url"),

    /**
     * **Which object in the `sources` bucket this revision's document is.**
     *
     * Two columns rather than one because a key needs the media kind as well as
     * the digest — `canonicalKey(sha, kind)` in src/source.ts — and there is no
     * way to recover the kind from `raw_content_type`, which is *the server's
     * claim*: src/fetch.ts is blunt that a PDF served as `application/octet-stream`
     * is still a PDF and a challenge page served as `application/pdf` is still
     * HTML.
     *
     * **Both or neither**, enforced by `article_revisions_raw_source_both`
     * below, because two nullable columns forming one pointer is a half-pointer
     * waiting to happen — one set and the other null names an object that
     * cannot be addressed, and nothing would say so.
     *
     * Null is a real answer and means **we do not hold the source document**:
     * an article imported before we kept them. It is told apart from *we tried
     * and failed* by `revision_step_runs` — a revision with a successful `fetch`
     * run in its lineage must carry this reference.
     *
     * **That rule is intent, not a guard. Nothing enforces it today**, and this
     * comment said `publishRevision` did until 2026-08-27, which was simply
     * untrue: that function checks blocks, the tree, `checkTree` and the `structure`
     * run, and has never looked at these two columns.
     *
     * **They are written now**: src/store/artifacts-pg.ts § `writeRaw` sets
     * both when a `fetch` step's source document is stored, and a draft carries
     * them forward from the revision it is based on (src/store/pg-revisions.ts,
     * `rawSourceSha256: "carry"`). (This comment said *"Nothing writes them
     * yet"* until 2026-10-07, which had been untrue since the live write path
     * landed.) **The implication is still not checked.** `reasonsNotToPublish`
     * does not read these columns, so a revision with a successful `fetch` and
     * no reference would publish; the writer is what keeps that from happening.
     *
     * Writing it down as a fact was the same mistake as the comment in
     * src/store/pg.ts that claimed the ToC guard checked what it did not —
     * docs/postmortems/260827d-toc-status-never-checked.md, found the same day.
     * docs/plans/260827aa-delete-the-importer.md § The publication gate has the
     * truth table the check would need, including the failed-fetch case this
     * sentence omits.
     *
     * Note this is **not** `raw_sha256` above. That one is the hash of what the
     * network sent; this is the hash of what we stored, and for HTML in any
     * encoding but UTF-8 those differ, because `writeRaw` stores the decoded
     * string.
     */
    rawSourceSha256: text("raw_source_sha256"),
    rawSourceKind: text("raw_source_kind"),

    /**
     * **How this revision was extracted, when the answer is not "Readability".**
     *
     * All seven are null for a web page and that is the common case — they exist
     * because a PDF is read by a *model*, and a reader is owed the difference.
     * docs/plans/260826c-pdf-ingestion.md.
     *
     * `recall` and `pagesChecked` belong together and must be read together: a
     * mean over one page of seventeen is arithmetically fine and means nothing,
     * which is why a scan records no recall at all rather than the 1.0 its one
     * checkable page would otherwise average to.
     */
    source: text("source"),
    extractMethod: text("extract_method"),
    pages: integer("pages"),
    /**
     * A scan: no text layer existed, so nothing checked the transcription.
     * Deliberately not `verified` with a false value — two machines agreeing
     * would still not be verification, and "verified" is the word a reader
     * would rely on.
     */
    unverified: boolean("unverified"),
    recall: doublePrecision("recall"),
    pagesChecked: integer("pages_checked"),
    /**
     * `Meta.quality`: what the transcription checker complained about, in its
     * own words. Null means **no complaints stored**, which is two facts: the
     * checker found nothing (the common case), or the revision predates this
     * column (2026-10-09), when the complaints were computed and dropped at
     * the store's door because nothing here named them. Never `{}` and never
     * a null element (`article_revisions_quality_nonempty`), so "none" has one
     * spelling. docs/plans/261009n-pdf-quality-warnings-not-stored.md.
     */
    quality: text("quality").array(),

    extractedHtml: text("extracted_html"),
    /** Post-sanitiser, post-id-stamping. docs/project/security.md — stage 3 owns this. */
    stampedHtml: text("stamped_html"),

    /**
     * Generated wholesale, validated wholesale, replaced wholesale, and no
     * feature owns a tree-node row — so it stays a document. Node ids are
     * regenerated every run and must never become foreign keys.
     * Drizzle does not validate JSONB at runtime: parse at the boundary.
     */
    tree: jsonb("tree").$type<Tree>(),
    /**
     * The WHOLE `Arc`, not just its entries — `version`, `generator` and `slug`
     * travel with it. Storing the entries alone loses the provenance that says
     * which generator wrote them.
     */
    arc: jsonb("arc").$type<Arc>(),
    /**
     * The WHOLE `TweetThread`. Storing `Tweet[]` alone would drop `sourceHash`,
     * and `sourceHash` is the entire reason this feature can say a thread
     * describes an older version of the article — the thing the original
     * version could never answer. It would also drop `limit`, which is what
     * `chars` was counted against. Not a tidy-up: a functional break.
     */
    tweets: jsonb("tweets").$type<TweetThread>(),
    /**
     * The WHOLE `Glossary`, for the same reason as the two above, plus one of
     * its own: `passes` and `elapsedMs` accumulate across calls, so a column
     * holding `GlossaryEntry[]` alone would lose the record of how many model
     * calls built the list — and the "Find more terms" button would have
     * nothing to show for itself.
     *
     * **A document, not an `entries` table**, and that is a real decision
     * rather than the lazy one. Entries are generated wholesale, deduplicated
     * against each other wholesale (src/glossary.ts § `dedupe`), and their
     * `blocks` are recomputed from the current text on every write. A row per
     * entry would invite a foreign key from some future feature onto an id that
     * only survives because dedup happens to preserve it. If a reader ever
     * edits or annotates one, that is the day this becomes a table — and the
     * day entry ids become a promise rather than an implementation detail.
     */
    glossary: jsonb("glossary").$type<Glossary>(),

    /**
     * The propositions a reader has to hold — `Ideas`, stage 5f.
     *
     * The WHOLE artefact, like the four above, and here the reason is the
     * `occurrences`: each one is a block id plus the verbatim quote the model
     * pointed at, validated against `revision_blocks` at generation time. A
     * column holding `Idea[]` without `sourceHash` and `profileHash` could not
     * answer either of the two questions the panel has to ask before drawing
     * anything — has the article moved under these, and were they written for
     * the reader who is looking at them.
     *
     * **No foreign key from an occurrence's `blockId` to `revision_blocks`**,
     * deliberately, and the same argument the glossary makes about entry ids
     * applies from the other end: a re-extraction may drop a paragraph, and an
     * idea that named it should degrade to *"we can no longer find this in the
     * article"* rather than take a delete with it or block one.
     */
    ideas: jsonb("ideas").$type<Ideas>(),

    /**
     * The lines worth keeping, in the article's own words — `Quotes`,
     * src/types.ts, written by the `quotes` step. docs/project/quotes.md.
     *
     * The WHOLE artefact, like its neighbours, and here `sourceHash` earns its
     * place twice over. Every quote carries a `blockId` **we** found rather than
     * one the model named, and it carries `text` that was verified to be in the
     * article at write time — so a re-extraction can invalidate a row in two
     * ways at once: the block may be gone, and the words may no longer be in the
     * piece. A column holding `quotes` without the hash could not answer either
     * question, and the panel would go on offering the author's supposed
     * sentences over an article that no longer contains them.
     *
     * **No foreign key from a quote's `blockId` to `revision_blocks`**, on the
     * same argument the glossary, the ideas and the sketch make: a dropped
     * paragraph should cost that quote its jump rather than take a delete with
     * it or block one.
     */
    quotes: jsonb("quotes").$type<Quotes>(),

    /**
     * When the piece says things happened, in what order, and how sure it is —
     * `Timeline`, src/types.ts, written by the `timeline` step.
     * docs/project/timeline.md.
     *
     * The WHOLE artefact, like its neighbours, and here `sourceHash` is doing
     * something none of theirs does: it covers the **publication date** as well
     * as the blocks and the tree (`datedArticleFingerprint`, src/source-hash.ts,
     * and this is the only stage that uses it). The date is the reference frame
     * for nineteen of the twenty-four temporal expressions on the test article,
     * so a publisher re-dating a post changes almost every row in this column
     * and not one word in any other. A column holding `events` without the hash
     * could not answer whether the dates in it were read against the date the
     * article now claims.
     *
     * **No `profileHash`, unlike `ideas` and `sketch`** — and that is a decision
     * rather than a gap. Who is reading changes what an *idea* is; it does not
     * change when something happened.
     *
     * **No foreign key from an occurrence's `blockId` to `revision_blocks`**, on
     * the same argument the glossary, the ideas, the quotes and the sketch make:
     * a dropped paragraph should cost that event its jump rather than take a
     * delete with it or block one.
     */
    timeline: jsonb("timeline").$type<Timeline>(),

    /**
     * The questions the piece can ask you back — `Quiz`, src/types.ts, written
     * by the `quiz` step. docs/plans/260831al-review-quiz-sub-mode.md.
     *
     * The WHOLE artefact, like its neighbours, and here two of its fields are
     * doing work no other column's do. `sourceHash` is
     * `articleWithIdsFingerprint` — the blocks, the tree and a metadata head —
     * so the panel can ask whether the article has moved underneath the
     * questions. And **`batchId`**, which is what a mark binds to: between a
     * reader seeing a question and pressing Answer, a forced regeneration can
     * replace every reference answer in this column while the shape of the
     * document stays exactly the same. `POST /api/quiz/:slug/mark` answers 409
     * on a mismatch rather than marking one batch's answer against another's
     * reference, which is a failure nothing else here would notice.
     *
     * **No `profileHash`, like `timeline` and unlike `ideas` and `sketch`** — a
     * decision rather than a gap, and a cheap one to reverse, because
     * `profileHash` is a field on the JSON rather than a column.
     *
     * **The reader's answers are not in here; they are rows in
     * `quiz_attempts`** (below, since drizzle/20261005032955_quiz_attempts.sql),
     * keyed by this document's `batchId` and a question's id, with the question
     * copied onto the row so an answer survives a regeneration. v1 stored no
     * answers at all (docs/plans/260831al-review-quiz-sub-mode.md § Attempts are
     * not stored), and this comment went on saying so after that changed.
     *
     * **No foreign key from an evidence `blockId` to `revision_blocks`**, on
     * the same argument the glossary, the ideas, the quotes, the timeline and
     * the sketch make: a dropped paragraph should cost that question its jump
     * rather than take a delete with it or block one.
     */
    quiz: jsonb("quiz").$type<Quiz>(),

    /**
     * The questions a careful reader would put to the piece, and the passages
     * where it responds — `Faq`, src/types.ts, written by the `faq` step.
     * docs/plans/260916d-faq-mode.md.
     *
     * The WHOLE artefact, like its neighbours. `sourceHash` is
     * `articleWithIdsFingerprint` over the blocks, the tree and the cited head.
     * No `profileHash`. No foreign key from a passage's `blockId` to
     * `revision_blocks`, on the argument its neighbours make.
     */
    faq: jsonb("faq").$type<Faq>(),

    /**
     * How each paragraph bears on the one before it — `Relations`,
     * src/types.ts, written by the `relations` step.
     * docs/plans/261003f-marginalia-relation-words-and-timeline-events.md.
     *
     * The WHOLE artefact, like its neighbours; `sourceHash` is FAQ's
     * fingerprint. **Owner only**: it is in no public projection.
     */
    relations: jsonb("relations").$type<Relations>(),

    /**
     * The places a reader would get stuck, each with the missing piece —
     * `Explanations`, src/types.ts, written by the `explanations` step.
     * docs/plans/261028c-explanations-of-confusing-passages-and-sources-feeding-the-margin.md.
     *
     * The WHOLE artefact, like its neighbours; `sourceHash` covers the exact
     * rendered body, cited head and ceiling, while `profileHash` records the
     * reader it was written for. **Owner only**: it is in no public projection.
     */
    explanations: jsonb("explanations").$type<Explanations>(),

    /**
     * Links between the article's own blocks — `Crossrefs`, src/types.ts,
     * written by the `crossrefs` step.
     * docs/plans/260930f-cross-reference-links-between-blocks-with-a-rich-hover-preview.md.
     *
     * The WHOLE artefact, like its neighbours. `sourceHash` covers the exact
     * body-only article rendering and top-level skeleton the request sends.
     * No `profileHash`, and no foreign key from a link's two block ids to
     * `revision_blocks`, on the argument its neighbours make.
     */
    crossrefs: jsonb("crossrefs").$type<Crossrefs>(),

    /**
     * An article's front and back matter, as stretches of blocks to fold —
     * `Matter`, src/types.ts, written by the `matter` step (src/matter-step.ts).
     * docs/plans/261018a-front-and-back-matter-marked-at-import-and-folded-by-default.md.
     *
     * The WHOLE artefact, like its neighbours. A failed call stores the free
     * labels rule's stretches alone (`modelUnavailable` says why), and a
     * failure of the step itself `{ status: "unavailable" }`, rather than null
     * (review F2).
     * `sourceHash` is `matterInputHash` over the blocks it read, and both article
     * reads withhold the stretches unless it equals the current blocks'
     * (src/matter-current.ts § `matterForReader`). The public DTO is the listed
     * defence: it publishes only each current stretch's `{from, to, kinds}`. No
     * foreign key from a stretch's ids to `revision_blocks`, on the argument its
     * neighbours make.
     */
    matter: jsonb("matter").$type<Matter>(),

    /**
     * Simple: a plain-words orientation to the piece — `SimpleSummary`,
     * src/types.ts, written by the `simple` step.
     * docs/plans/260930i-simple-summaries-eli15-sub-mode.md.
     *
     * The WHOLE artefact, like its neighbours. `sourceHash` covers the exact
     * body-only article rendering the request sends. No `profileHash`, and no
     * foreign key from a paragraph's block ids to `revision_blocks`, on the
     * argument its neighbours make.
     */
    simpleSummary: jsonb("simple_summary").$type<SimpleSummary>(),

    /**
     * A route through the Quotes, at three depths — `Skim`, src/types.ts,
     * written by the `skim` step.
     * docs/plans/260928a-trajectory-mode-skim-a-paper-at-increasing-depth.md.
     *
     * The WHOLE artefact, like its neighbours. **It holds quote ids and no
     * block ids**: a stop reaches its passage through the quote in the `quotes`
     * column beside it. `sourceHash` is the quotes hash, and `profileHash` is in
     * the stamp.
     *
     * The column was `trajectory` until 2026-10-01, when the mode became Skim
     * (drizzle/20261001224759_skim.sql renames it in place).
     */
    skim: jsonb("skim").$type<Skim>(),

    /**
     * The picture a model drew of the argument — `Sketch`,
     * src/sketch-scene.ts, written by the `sketch` step.
     * docs/project/diagram.md § Sketch.
     *
     * The WHOLE artefact, like the six above, and here the reason is sharper
     * than for any of them: **a scene is a set of coordinates that only means
     * anything against the article it was drawn for.** Every node may carry a
     * `block`, and a re-extraction moves every block id — so a column holding
     * `scenes` without `sourceHash` and `profileHash` could not answer whether
     * the picture is still about this text, and the panel would go on drawing a
     * confident diagram whose clicks land nowhere. The source hash covers the
     * **tree** as well as the blocks, because the prompt shows the model the
     * outline: re-cut the sections and the question changes with every block
     * byte-identical (src/ideas.ts § inputFingerprint has the reasoning).
     *
     * **No foreign key from a node's `block` to `revision_blocks`**, on the
     * same argument the glossary and the ideas make: a dropped paragraph should
     * cost that node its click, which is what `readSketch` does, rather than
     * take the picture down with it or block the delete.
     */
    sketch: jsonb("sketch").$type<Sketch>(),

    /**
     * The same argument painted — `Illustrated`, src/illustrated-plate.ts,
     * written by the `illustrated` step. docs/project/diagram.md § Illustrated.
     *
     * **The brief and where the pictures are, never the pictures.** A plate
     * holds a sha256, an extension and the dimensions; the bytes are
     * content-addressed objects in the `sources` bucket at
     * `sha256/<hash>.jpeg`, the same place the article's own figures go, put
     * there by `storePlateImage` (src/illustrated-image.ts). Base64 here would
     * be about 200 KB a plate dragged along by every read of this revision that
     * named the column — the same call `assets` makes below.
     *
     * **`sourceHash` here is a hash of the SKETCH, not of the article**, which
     * is the one thing about this column that will surprise somebody. A forced
     * Sketch redraw changes the scene with every article byte identical, so an
     * article-shaped fingerprint would call a stale illustration current
     * (src/illustrated.ts § the header). And **`profileHash` is inherited from
     * the Sketch** rather than taken from the reader's current profile: a
     * personalised picture must not quietly become an impersonal one.
     *
     * **No foreign key from a vignette's `block` to `revision_blocks`**, on the
     * same argument the glossary, the ideas and the sketch make: a dropped
     * paragraph should cost that vignette its jump rather than take the picture
     * down with it or block the delete. `readIllustrated` drops what it cannot
     * resolve, in the browser as well as on the server.
     */
    illustrated: jsonb("illustrated").$type<Illustrated>(),

    /**
     * What the rest of the web says about this piece — `Reception`,
     * src/types.ts, written by the `reception` step.
     * docs/plans/260905f-debate-mode-what-the-web-says-about-this-piece.md.
     *
     * **The only artefact column here holding text this app did not make and
     * did not fetch**, and that is the one thing about it to know. Every row
     * carries quoted passages of a stranger's web page, returned by
     * OpenRouter's server-side search and capped at
     * `MAX_EVIDENCE_EXCERPT` (8,000 characters) before they reach memory. They
     * are stored so a reader can check the claim being made about that page,
     * they are rendered as text and never as markup, and every URL in here is
     * re-judged by `publicCitationUrl` at the public boundary rather than
     * trusted because it is stored.
     *
     * The WHOLE artefact, like its neighbours, and `sourceHash` is
     * `articleWithIdsFingerprint` — the blocks, the tree and the cited head —
     * because pass B shows the model the article with its block ids on it. A
     * column holding the rows without the hash could not answer whether the
     * claims those rows answer are still in the piece.
     *
     * **`searchedAt` is not staleness and must not be read as it.** It is when
     * the search ran, it crosses both DTOs deliberately, and a visitor opening a
     * year-old shared article is owed the date without the artefact declaring
     * itself invalid. `stale` continues to mean the article changed.
     *
     * **No `profileHash`**, like `timeline` and `quiz`: who is reading does not
     * change what the web said.
     *
     * **No foreign key from a claim row's `blockId` to `revision_blocks`**, on
     * the same argument the glossary, the ideas, the quotes, the timeline, the
     * quiz and the sketch make: a dropped paragraph should cost that row its
     * jump rather than take a delete with it or block one.
     *
     * The column was `debate` until 2026-10-09 (plan 261009w), and the old one
     * is still here below, kept equal to this one by a trigger.
     */
    reception: jsonb("reception").$type<Reception>(),

    /**
     * **Retired: nothing reads or writes this.** Reception's column before plan
     * 261009w renamed it to `reception` above, by expand and contract, exactly
     * as `legacyCitations` below: the migration
     * `drizzle/20261010…_reception_expand.sql` added the new column, copied this
     * one into it, and widened the trigger `article_revisions_mirror_renamed` to
     * keep the two equal whichever one a write names.
     *
     * Declared only so `drizzle-kit generate` does not propose dropping it
     * before its time. Excluded from whole-row reads (`ACTIVE_REVISION_COLUMNS`),
     * from the export bundle, and from the revision carry (the trigger fills
     * it). **Dropped by the contract migration, plan 261009w's queue item**,
     * with this declaration.
     */
    legacyDebate: jsonb("debate").$type<Reception>(),

    /**
     * The article's claims, listed for Sources › Claims to pick from —
     * `SourcesClaimList`, src/types.ts, written by the `sources-claims` step.
     * docs/plans/261008i-debate-claims-picked-by-the-reader.md § 2.
     *
     * The WHOLE artefact, like its neighbours; `sourceHash` covers its rendered
     * body and cited head. **Public**, read-only, through `PUBLIC_PROJECTIONS`: model
     * output about the article, which mode.md makes a visitor's by default.
     * A column of its own rather than a field inside `reception`, because the
     * two are made by different presses and go stale on different clocks.
     *
     * The column was `debate_claims` until 2026-10-09 (plan 261009w), and the
     * old one is still here below, kept equal to this one by a trigger.
     */
    sourcesClaims: jsonb("sources_claims").$type<SourcesClaimList>(),

    /**
     * **Retired: nothing reads or writes this.** The claims list's column
     * before plan 261009w renamed it to `sources_claims` above, by expand and
     * contract, as `legacyDebate` above. Declared only so `drizzle-kit
     * generate` does not propose dropping it; excluded from whole-row reads,
     * the export bundle and the revision carry. **Dropped by the contract
     * migration, plan 261009w's queue item**, with this declaration.
     */
    legacyDebateClaims: jsonb("debate_claims").$type<SourcesClaimList>(),

    /**
     * Every work the piece cites — `Bibliography`, src/types.ts, written by the
     * `bibliography` step. docs/plans/260911g-citations-mode.md.
     *
     * The WHOLE artefact, like its neighbours. `sourceHash` is
     * `articleWithIdsFingerprint` over every block (the notes and the
     * bibliography included), the tree and the cited head. No `profileHash`.
     * No foreign key from a place's `blockId` to `revision_blocks`, on the
     * argument its neighbours make.
     *
     * The column was `citations` until 2026-10-09 (plan 261009w), and the old
     * one is still here below, kept equal to this one by a trigger.
     */
    bibliography: jsonb("bibliography").$type<Bibliography>(),

    /**
     * A short note on each cited work, from its abstract alone —
     * `CitationBlurbs`, src/types.ts, written by the `citation-blurbs` step
     * (src/citation-blurbs.ts). Plan 261017h stage 3.
     *
     * The WHOLE artefact, like its neighbours, with entries keyed by the
     * Bibliography's row ids and each carrying that row's identity
     * fingerprint, so a reader attaches a note only to the row it was written
     * for. `sourceHash` hashes those identities, not the list's own hash, so a
     * list made again with the same works keeps its notes. **No abstract is
     * stored here**, only its hash and the quotes a note rests on; the abstracts
     * are in `bibliographic_records`. No foreign key, on the argument its
     * neighbours make.
     */
    citationBlurbs: jsonb("citation_blurbs").$type<CitationBlurbs>(),

    /**
     * Where the piece sits in the literature — `Situate`, src/types.ts,
     * written by the `situate` step (src/situate.ts). Plan 261024o.
     *
     * **Owner only**: no public projection reads it and no visitor DTO carries
     * it. Every source in it is the search's URL and title and a quote found in
     * that source's own text; the model's words are the notes, the overview and
     * the questions. The search queries are stored too, because the panel says
     * what was searched. No foreign key, on its neighbours' argument.
     */
    situate: jsonb("situate").$type<Situate>(),

    /**
     * The sources digest — `SourcesDigest`, src/types.ts, written by the
     * `sources-digest` step (src/sources-digest.ts). Plan 261030b.
     *
     * **Owner only**, as `situate`: no public projection reads it and no
     * visitor DTO carries it. It keeps the leads, each search's outcome, each
     * reader's report with its checked quotes, and only the quoted spans of
     * the pages — never their whole extracts. No foreign key, on its
     * neighbours' argument.
     */
    sourcesDigest: jsonb("sources_digest").$type<SourcesDigest>(),

    /**
     * **Retired: nothing reads or writes this.** Bibliography's column before
     * plan 261009w renamed it to `bibliography` above, by expand and contract:
     * the migration `drizzle/20261009…_bibliography_expand.sql` added the new
     * column, copied this one into it, and put a trigger
     * (`article_revisions_mirror_renamed`) on the table that keeps the two
     * equal whichever one a write names. That is what lets the pre-rename code,
     * which still says `citations`, run against the new schema for the minutes
     * of the deploy without losing a write in either direction.
     *
     * Declared only so `drizzle-kit generate` does not propose dropping it
     * before its time. Excluded from whole-row reads (`ACTIVE_REVISION_COLUMNS`
     * in src/store/revision-columns.ts), from the export bundle, and from the
     * revision carry (the trigger fills it). **Dropped by the contract
     * migration, plan 261009w's queue item**, with this declaration.
     */
    legacyCitations: jsonb("citations").$type<Bibliography>(),

    /**
     * The article's own images, and what became of each — `Assets`,
     * src/assets.ts, written by the `assets` step.
     *
     * **The manifest, never the bytes.** Each stored image is a
     * content-addressed object in the `sources` bucket at `sha256/<hash>.<ext>`,
     * written through `storeRawSource`, and this column is the list saying
     * which of those objects are this article's. That is what replaces the
     * per-article folder Greg pictured: content addressing dedups a publisher's
     * logo across forty articles, and a name that IS the hash of its contents
     * can always be re-checked against them.
     * docs/plans/260829b-hosting-the-articles-images.md § Where the bytes go.
     *
     * **No foreign key to `raw_sources`, and no row there either**, which is
     * the decision most likely to be undone by somebody tidying. That table
     * exists so a revision can point at *the document* it was made from, and
     * its `kind` CHECK is `in ('pdf','html')`. An image is not the document: it
     * has no revision pointing at it, no `raw_sources_kind` value, and nothing
     * to certify. The manifest IS the record. Objects nothing references are
     * kept on purpose — there is no sweeper to race — so orphaned image bytes
     * are a known, accepted cost.
     *
     * The WHOLE artefact, like the five above. `sourceHash` is the blocks it
     * was built from and `version` is the code that built it, and dropping
     * either would leave the step unable to say whether the article has moved
     * underneath its images. Three states, not two: a `failed` entry, a
     * `stored` entry, and **no column at all**, which means this step never ran
     * on this article and the reader must hot-link exactly as before.
     */
    assets: jsonb("assets").$type<Assets>(),

    /**
     * The tree's navigation labels — `LabelsFile`, stage 4's second model pass.
     *
     * **Not a `nav_label` column on `revision_blocks`, even though the key
     * would fit.** That would give stage 4b write access to stage 3's rows, and
     * a re-run of labels would mutate rows that are otherwise immutable once
     * the revision is published.
     *
     * **Two steps write this column, and each has its own row in
     * `revisionStepRuns`** (src/pipeline.ts § `STEPS`): `structure` produces
     * the tree with a pending manifest, and `labels`, a step of its own since
     * 2026-09-06, produces the labels and merges them into the tree
     * (docs/plans/260906a-labels-leave-the-blocking-hierarchy-step.md). Until
     * 2026-10-07 this said the manifest was one of `structure`'s outputs only
     * and that `labels` was *"deliberately NOT a step name of its own"*, which
     * was true before that plan; `revision_step_runs_step` below has admitted
     * the name since.
     */
    labels: jsonb("labels").$type<LabelsFile>(),

    /**
     * **Where this revision's paragraph nav labels are** — `NavLabelStatus` in
     * src/types.ts, one of `pending` / `ready` / `failed`.
     *
     * **It sits among the artefact columns and is not one of them**: it holds a
     * lifecycle rather than a thing, which on this table only `status` above
     * does, and `status` is about the revision where this is about one artefact
     * inside it. It exists because absence on `TreeNode.navLabel` already means
     * something else. A leaf with no label is
     * a caption or a pull-quote, deliberately unlabelled and legal since the
     * tree was written; *not written yet* is a different claim and had nowhere
     * to live. src/structure.ts asked for it by name — deferring the labels
     * "needs a state that says 'still arriving' rather than an absence that says
     * nothing".
     *
     * **A column rather than a field on `tree` or on `labels`**, and that is
     * GPT Sol's F6 rather than a preference: a labels run that fails has to mark
     * **the revision the reader is actually looking at**, which is the published
     * one — its own candidate tree is thrown away, and a terminal job's history
     * is not permanent. So the state has to be reachable and writable
     * independently of whatever draft was in flight, exactly as
     * `pgGlossaryStore.deleteGlossary` reaches the published revision (see the
     * `glossary` note above for the price that exception pays).
     *
     * **`not null default 'ready'`, and the default is a true statement about
     * every existing row**: they have their labels, because until stage 2 of
     * docs/plans/260906a-labels-leave-the-blocking-hierarchy-step.md the
     * `structure` step could not finish without producing them. So the migration
     * backfills nothing and there is no null to read as a fourth state.
     *
     * **`carry` in `REVISION_CARRY_POLICY`**, beside `tree` and `labels`: a
     * `{ steps: ["blocks"] }` job copies those two forward, and a status that
     * did not travel with them would say `ready` about labels the draft had not
     * inherited — or, worse, `pending` for ever about labels that are right
     * there.
     *
     * The CHECK is the guard the type cannot be: `text` with a two-word typo in
     * it compiles, and the client's `switch` would then fall to whichever arm it
     * happens to have. Drizzle does not validate a `$type` at runtime.
     */
    navLabelStatus: text("nav_label_status")
      .$type<NavLabelStatus>()
      .notNull()
      .default("ready"),

    /**
     * The library's scalars, computed once here instead of by a directory walk
     * per request — the discipline `LibraryEntry` was already written to.
     */
    wordCount: integer("word_count"),
    blockCount: integer("block_count"),
    partCount: integer("part_count"),
    sectionCount: integer("section_count"),
    rootGist: text("root_gist"),

    /**
     * **How hard the piece is to read, as a model judged it at import** — the
     * `readingDifficulty` artefact (`StoredReadingDifficulty`, src/types.ts),
     * taken apart. Language and ideas are each 1 to 5; the reading-time
     * estimate is multiplied by what they stand for (src/reading-time.ts).
     *
     * **All five null, or all five set** (`…_reading_difficulty_all_or_none`).
     * Null is "not rated": every revision from before 2026-10-05, and any
     * whose rating call failed. The minutes are then the flat rate.
     *
     * Columns rather than one JSON document because the shelf's query reads
     * the two levels for every card (docs/project/sql.md). Written by the
     * `blocks` step and by nothing else, so the rating is always about the
     * blocks beside it; it is not one of `meta`'s columns, because a `meta`
     * write clears every column it owns.
     * docs/plans/261005j-reading-time-knows-difficulty-a-model-rates-language-and-ideas-at-import.md.
     */
    readingLanguage: smallint("reading_language"),
    readingIdeas: smallint("reading_ideas"),
    /** The model's one sentence saying why. Shown to readers, in the model's face. */
    readingDifficultyReason: text("reading_difficulty_reason"),
    /** Which model rated it. For us and the export; never sent to a screen. */
    readingDifficultyModel: text("reading_difficulty_model"),
    /** When the rating was made. A later revision that carries it keeps this time. */
    readingDifficultyRatedAt: timestamp("reading_difficulty_rated_at", { withTimezone: true }),

    createdAt: createdAt(),
  },
  (t) => [
    check("article_revisions_status", sql`${t.status} in ('draft','published','failed')`),
    check("article_revisions_raw_pages", sql`${t.rawPages} is null or ${t.rawPages} > 0`),
    /* The five levels of `DifficultyLevel` (src/reading-time.ts). A null level
       is NULL here and passes, which is wanted: most rows are unrated. */
    check("article_revisions_reading_language", sql`${t.readingLanguage} between 1 and 5`),
    check("article_revisions_reading_ideas", sql`${t.readingIdeas} between 1 and 5`),
    /* A rating with a level and no sentence, or a sentence and no model, is a
       value the stored type cannot express. */
    check(
      "article_revisions_reading_difficulty_all_or_none",
      sql`num_nonnulls(${t.readingLanguage}, ${t.readingIdeas}, ${t.readingDifficultyReason}, ${t.readingDifficultyModel}, ${t.readingDifficultyRatedAt}) in (0, 5)`,
    ),
    check("article_revisions_authors_array", sql`jsonb_typeof(${t.authors}) = 'array'`),
    /* The bounds `publishedYearOf` (src/types.ts) reads by. A null year is
       NULL here and passes, which is wanted: most rows have none. */
    check("article_revisions_published_year", sql`${t.publishedYear} between 1000 and 2999`),
    /* **A day or a year, never both.** Written with `is null` on both sides so
       it is never NULL itself: a CHECK refuses only false. */
    check(
      "article_revisions_published_day_or_year",
      sql`${t.publishedAt} is null or ${t.publishedYear} is null`,
    ),
    /* No complaints is NULL, never an empty list, and no complaint is NULL:
       `metaColumns` writes null for none, and this refuses any other writer
       that would give "none" a second spelling. Plan 261009n. */
    check(
      "article_revisions_quality_nonempty",
      sql`${t.quality} is null or (cardinality(${t.quality}) > 0 and array_position(${t.quality}, null) is null)`,
    ),
    /**
     * The three of `NavLabelStatus`, and **this literal is hand-kept** — the
     * same standing hazard `revision_step_runs_step` has, which has drifted
     * twice and has `tests/db-step-constraint.test.ts` watching it.
     * `drizzle-kit generate` does see a CHECK's expression (edit this literal
     * and it writes the DROP and the ADD), but it reads this file and not the
     * union: a fourth member added in src/types.ts alone would compile, leave
     * nothing to migrate, and then be rejected at the UPDATE with a `23514
     * check_violation` naming none of this. `tests/nav-label-status.test.ts`
     * compares the two.
     */
    check(
      "article_revisions_nav_label_status",
      sql`${t.navLabelStatus} in ('pending','ready','failed')`,
    ),
    /** Lets children key on (article_id, revision_id) and inherit the article. */
    unique("article_revisions_article_id_id").on(t.articleId, t.id),
    /**
     * The half-pointer guard. `(a is null) = (b is null)` rather than two
     * separate rules, so it reads as the one fact it is — and it is the same
     * shape as `jobs_upload_both_or_neither`, which exists for the same reason
     * one field of a pair going missing produces a value the TypeScript type
     * cannot express.
     */
    check(
      "article_revisions_raw_source_both",
      sql`(${t.rawSourceSha256} is null) = (${t.rawSourceKind} is null)`,
    ),
    /**
     * No `onDelete`, because nothing ever deletes a `raw_sources` row — see
     * that table on why there is no lifecycle. If that ever changes, this is
     * the line that has to be revisited first.
     */
    foreignKey({
      name: "article_revisions_raw_source_fk",
      columns: [t.rawSourceSha256, t.rawSourceKind],
      foreignColumns: [rawSources.sha256, rawSources.kind],
    }),
    /**
     * **"Is this file already on your shelf?"** — the duplicate check a minimal
     * upload asks under the owner's billing lock (src/minimal-paper.ts). It
     * joins from the hash to the article and filters on the owner, so the hash
     * leads. Partial, because most rows before 2026-08-27 carry no hash.
     */
    index("article_revisions_raw_sha256")
      .on(t.rawSha256, t.articleId)
      .where(sql`${t.rawSha256} is not null`),
  ],
);

/* --------------------------------------------------------------- blocks -- */

/**
 * THE SPINE. A block id, once minted, is never deleted from this table.
 *
 * Everything the reader creates — comments, and later highlights and notes —
 * points here rather than at the current revision's rows, which is what lets a
 * paragraph disappear from the article without the question about it
 * disappearing too.
 */
export const blockIdentities = spideryarn.table(
  "block_identities",
  {
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    blockId: text("block_id").notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.blockId] }),
    check("block_identities_id_format", sql`${t.blockId} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX}'`)}`),
  ],
);

/**
 * A block's content as one revision saw it. `Block` in src/types.ts.
 *
 * `ordinal` IS document order and is written explicitly from the array index —
 * never inferred from insertion order, a sequence, or anything that could be
 * reordered on the way in. Block ids are random and carry no position
 * (docs/project/block-ids.md#why-random-and-not-sequential), so if this column
 * is wrong there is nothing to recover the order from.
 */
export const revisionBlocks = spideryarn.table(
  "revision_blocks",
  {
    articleId: uuid("article_id").notNull(),
    revisionId: uuid("revision_id").notNull(),
    blockId: text("block_id").notNull(),
    ordinal: integer("ordinal").notNull(),
    tag: text("tag").notNull(),
    /**
     * `$type` here and on `role` and `treatment` below **validates nothing**:
     * it tells the compiler what the three CHECKs at the foot of this table
     * (`revision_blocks_kind`, `_role`, `_treatment`) already guarantee, so
     * readers need no cast. Widen a union and its CHECK together —
     * tests/revision-block-columns-are-typed.test.ts compares the two lists.
     */
    kind: text("kind").$type<BlockKind>().notNull(),
    /** Heading depth 1–6, on headings only. */
    level: smallint("level"),
    text: text("text").notNull(),
    words: integer("words").notNull(),
    html: text("html").notNull(),
    /** False for media, rules and code — blocks with no prose to summarise. */
    gistable: boolean("gistable").notNull(),
    note: text("note"),

    /**
     * What this text is, and how the argument machinery must treat it — two
     * orthogonal closed axes, `Block.role` and `Block.treatment` in
     * src/types.ts. Null on both means ordinary article content.
     *
     * Only `'footnote'` is written today. The other four are in the constraint
     * because a stored role means *this revision classifies this content as X*,
     * and narrowing the set now would make widening it a migration
     * (docs/plans/260828o-footnotes-stage345-upfront-sol.md, decision 2).
     */
    role: text("role").$type<NonNullable<Block["role"]>>(),
    treatment: text("treatment").$type<NonNullable<Block["treatment"]>>(),
    /**
     * Which note this block belongs to. **A note is a range of blocks**, so
     * this is many-rows-to-one-value and deliberately not a key of anything: it
     * is minted by stage 2 from the note's own text (src/notes.ts) and is
     * unique only within a revision. No CHECK — its shape is stage 2's to
     * decide, and `NOTE_ID_PATTERN` is where stage 3 enforces it.
     */
    noteId: text("note_id"),
    /**
     * **The authored box this block sits inside** — `Block.context` in
     * src/types.ts, recognised at stage 2 before Readability deletes the markup
     * that says so.
     *
     * Two columns rather than a membership table, and the reason is that
     * nothing can produce the case a table would buy: stage 2 collapses a
     * callout inside a callout into one, so a block has at most one context by
     * construction. This is also the path `role`, `treatment` and `note_id`
     * already cut, and a second way to say "this block belongs to an authored
     * group" is exactly what the work that added these was avoiding. When a
     * second context type has to co-exist with the first, this becomes
     * `revision_block_contexts` — with a real case to design against.
     * docs/plans/260831af-carrying-markup-facts-past-readability.md.
     *
     * **Not an address.** Comments, URLs and the tree address block ids, which
     * are permanent (docs/project/block-ids.md). This is revision-local, and it
     * is stable across re-runs only so a diff shows real changes.
     */
    contextId: text("context_id"),
    contextType: text("context_type"),

    /**
     * The block's prose, as Postgres's full-text type — the home page's search box.
     *
     * **Per block, not per article**, and that is the design rather than an
     * accident of where there was room. The whole point of the library search is
     * that a hit deep-links to the paragraph (`/read/<slug>?at=<blockId>`), and a
     * `tsvector` over the whole article can tell you only which article. Ranking
     * follows the same logic: `ts_rank_cd` over one paragraph is a statement
     * about that paragraph, which is what the result list shows.
     *
     * **Generated, not written.** A column the pipeline had to remember to fill
     * is a column that is empty for exactly the article somebody just re-ran —
     * and an empty `tsvector` matches nothing, silently, which is the shape of
     * bug this repo keeps writing postmortems about. `stored` rather than
     * `virtual` because it is indexed, and Postgres will only index a stored one.
     *
     * `'english'` is hardcoded here, matching `to_tsquery`'s configuration in
     * src/store/pg-shelf.ts. The two must agree: a vector built with one
     * configuration and queried with another silently matches almost nothing.
     * `article_revisions.lang` exists and is deliberately NOT consulted — a
     * generated column may only reference its own row.
     */
    fts: tsvector("fts").generatedAlwaysAs(
      (): SQL => sql`to_tsvector('english', coalesce(${revisionBlocks.text}, ''))`,
    ),
  },
  (t) => [
    primaryKey({ columns: [t.revisionId, t.blockId] }),
    /** GIN, because this column is queried with `@@` and never selected. */
    index("revision_blocks_fts").using("gin", t.fts),
    /**
     * Serves `revision_blocks_identity_fk` below, and nothing else. Deleting an
     * article cascades to every one of its `block_identities` rows, and for
     * each one Postgres asks whether a `revision_blocks` row still names
     * `(article_id, block_id)`. The primary key leads on `revision_id`, so
     * without this that question read the whole primary-key index once per
     * block id: measured 2026-10-07 on a 141-block article in a 233,000-row
     * table, 3.2 to 3.8 s of a 3.2 to 3.9 s delete, and 6 ms of about 50 ms with it
     * (docs/plans/261007c-seventh-sweep-schema-declare-and-enforce-what-the-data-already-satisfies.md
     * § Stage 1).
     */
    index("revision_blocks_article_block").on(t.articleId, t.blockId),
    unique("revision_blocks_revision_ordinal").on(t.revisionId, t.ordinal),
    check("revision_blocks_ordinal", sql`${t.ordinal} >= 0`),
    /**
     * `callout` joined the list on 2026-08-31 (migration 0033). Widening a
     * CHECK is the safe direction — every row that satisfied the old one still
     * satisfies this — but it has to land *before* an article extracted by the
     * new stage 2 is published. Blocks are written in one batched statement
     * inside a transaction (src/store/artifacts-pg.ts), so
     * the failure is loud and total: the statement is refused and the whole
     * revision rolls back. It does not leave half an article. `npm run deploy`
     * migrates before it pushes code, which is the right order.
     * docs/plans/260831ae-callouts-the-box-the-author-drew.md.
     */
    check(
      "revision_blocks_kind",
      sql`${t.kind} in ('heading','text','quote','callout','code','media','caption','other')`,
    ),
    /**
     * The two closed axes, nullable — so `is null or in (…)`, where `kind`
     * above is `notNull` and needs no null arm. A bare `in` would be satisfied
     * by null anyway (`null in (…)` is null, not false, and a CHECK passes on
     * null), so writing the null arm out is documentation rather than logic.
     */
    /**
     * The context columns agree with each other, and the type is closed.
     *
     * Both-or-neither is the constraint worth having: a `context_id` with no
     * type is a group nothing can draw, and a type with no id is a claim with
     * no members. Postgres enforces it for every writer, including the
     * backfill somebody runs at midnight.
     */
    check(
      "revision_blocks_context",
      sql`(${t.contextId} is null) = (${t.contextType} is null)`,
    ),
    check("revision_blocks_context_type", sql`${t.contextType} is null or ${t.contextType} in ('callout')`),
    check(
      "revision_blocks_role",
      sql`${t.role} is null or ${t.role} in ('footnote','reference','acknowledgment','credit','appendix')`,
    ),
    check(
      "revision_blocks_treatment",
      sql`${t.treatment} is null or ${t.treatment} in ('supplement')`,
    ),
    /**
     * A block cannot be attached to a revision of a different article: the
     * article id travels in both keys and has to agree.
     */
    foreignKey({
      name: "revision_blocks_revision_fk",
      columns: [t.articleId, t.revisionId],
      foreignColumns: [articleRevisions.articleId, articleRevisions.id],
    }).onDelete("cascade"),
    /**
     * No cascade, and no `restrict` either. An identity is deleted only when
     * its whole article is, and then this is checked at the end of the
     * statement, by which time the block rows have gone with their revision
     * (docs/project/database.md § `restrict` and `no action`); the index
     * `revision_blocks_article_block` above is what makes that check cheap.
     * Otherwise it fires on an insert naming an id that was never minted. That
     * is a real bug (stage 3 re-minting instead of carrying ids forward) and it
     * should fail loudly rather than insert.
     */
    foreignKey({
      name: "revision_blocks_identity_fk",
      columns: [t.articleId, t.blockId],
      foreignColumns: [blockIdentities.articleId, blockIdentities.blockId],
    }),
  ],
);

/* -------------------------------------------------- shelf filter terms -- */

/**
 * **Step 1 of the shelf's filter terms, stored: one revision's candidate
 * phrases, per extractor version.** docs/plans/260928a-shelf-facet-terms.md
 * § Storage; the extractor is src/shelf-terms/extract.ts and the fill is
 * src/store/pg-shelf-terms.ts.
 *
 * - **Keyed on `(revision_id, extractor_version)`**, so a version bump writes a
 *   new row beside the old one instead of conflicting with it, and two
 *   deployments of different versions can fill side by side (Sol F1).
 *   `on conflict do nothing` makes two concurrent fills of one row harmless —
 *   the function is deterministic, so both would have written the same thing.
 * - **Keyed on the revision** because a published revision's blocks never
 *   change (`article_revisions` above). Old revisions are kept on purpose, so
 *   the fill deletes an article's rows for any revision that is no longer its
 *   current one (Sol F8) — otherwise this grows by a row per job ever run.
 * - **`candidates` is JSONB, and argues for itself** under docs/project/sql.md
 *   § Columns, not JSON: the array is always read whole and never filtered,
 *   joined, sorted or constrained inside Postgres. Everything that is — the
 *   revision, the article, the version — is a column. And one row means a fill
 *   is one insert, so "processed" cannot be committed without its candidates.
 * - **The composite foreign key** makes a row whose article and revision
 *   disagree impossible, as `revision_blocks` does (Sol F10); deleting the
 *   article or the revision takes the row with it.
 * - **No `owner_id`**: ownership is inherited through the article, like
 *   `reading_time`. Every read starts from the reader's own current revisions,
 *   which is the whole of the isolation argument (the plan § The route).
 */
export const revisionPhraseRuns = spideryarn.table(
  "revision_phrase_runs",
  {
    revisionId: uuid("revision_id").notNull(),
    articleId: uuid("article_id").notNull(),
    extractorVersion: smallint("extractor_version").notNull(),
    /** Counted prose words, unweighted — the density threshold's denominator. */
    words: integer("words").notNull(),
    /** sha256 of the counted text — exact-duplicate grouping (Sol F9). */
    textHash: text("text_hash").notNull(),
    /** Null, or why there are no candidates: `SkipReason` in src/shelf-terms/extract.ts. */
    skipped: text("skipped"),
    /** `Candidate[]`, ranked, at most ~200; empty when skipped. */
    candidates: jsonb("candidates").$type<Candidate[]>().notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.revisionId, t.extractorVersion] }),
    /** For the fill's "delete this article's superseded rows". */
    index("revision_phrase_runs_article").on(t.articleId),
    check("revision_phrase_runs_skipped", sql`${t.skipped} is null or ${t.skipped} in ('not-english','no-text')`),
    check("revision_phrase_runs_words", sql`${t.words} >= 0`),
    check("revision_phrase_runs_version", sql`${t.extractorVersion} >= 1`),
    check("revision_phrase_runs_candidates_array", sql`jsonb_typeof(${t.candidates}) = 'array'`),
    foreignKey({
      name: "revision_phrase_runs_revision_fk",
      columns: [t.articleId, t.revisionId],
      foreignColumns: [articleRevisions.articleId, articleRevisions.id],
    }).onDelete("cascade"),
  ],
);

/**
 * **A model's scores for one reader's candidate topics, per scope** —
 * docs/plans/260929c-shelf-topics-chosen-by-a-model.md § Stage 2; written by
 * src/shelf-topics.ts through src/store/pg-shelf-terms.ts.
 *
 * - **Keyed on `(owner_id, scope)`**: one row for the shelf proper
 *   (`active`) and one for active + archived (`all`). The route reads it on
 *   every topic request and feeds `scores` to the chooser.
 * - **`input_hash` says what the scores were computed from** — sha256 of the
 *   model, the prompt version and the exact messages (`inputHash` in
 *   src/shelf-terms/model-scores.ts). A mismatch is a stale row: still used,
 *   and refreshed once the shelf's candidates are complete.
 * - **The claim is three columns and a lease**, not a status: `claim_id`
 *   fences the write (only the claimant's answer lands), `claim_hash` is the
 *   input it was taken for, `claimed_until` bounds a claimant that died.
 * - **`failures` and `retry_after` are the backoff**: a failed refresh pushes
 *   the next one out, so a broken provider costs one call per window rather
 *   than one per shelf load. Reset by a success.
 * - **`scores` is JSONB** under docs/project/sql.md § Columns, not JSON: a
 *   key → 0–3 map, always read and written whole, never queried inside.
 * - **A cache**, so the owner key is ON DELETE CASCADE, like `link_summaries`
 *   (the custom migration beside this one's). Dropping every row costs one
 *   model call per shelf.
 */
export const shelfTopicScores = spideryarn.table(
  "shelf_topic_scores",
  {
    /** `auth.users(id)`. FK in the custom migration, as with every `owner_id`. */
    ownerId: uuid("owner_id").notNull(),
    /** `active` or `all` — `?archived=1` is `all`. */
    scope: text("scope").notNull(),
    /** Null until the first success; set with the four below it, or none of them. */
    inputHash: text("input_hash"),
    model: text("model"),
    promptVersion: integer("prompt_version"),
    /** candidate key → 0–3. */
    scores: jsonb("scores").$type<Record<string, number>>(),
    computedAt: timestamp("computed_at", { withTimezone: true }),
    claimId: uuid("claim_id"),
    claimHash: text("claim_hash"),
    claimedUntil: timestamp("claimed_until", { withTimezone: true }),
    failures: integer("failures").notNull().default(0),
    retryAfter: timestamp("retry_after", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.scope] }),
    check("shelf_topic_scores_scope", sql`${t.scope} in ('active','all')`),
    check("shelf_topic_scores_failures", sql`${t.failures} >= 0`),
    check(
      "shelf_topic_scores_result",
      sql`num_nonnulls(${t.inputHash}, ${t.model}, ${t.promptVersion}, ${t.scores}, ${t.computedAt}) in (0, 5)`,
    ),
    check(
      "shelf_topic_scores_scores_object",
      sql`${t.scores} is null or jsonb_typeof(${t.scores}) = 'object'`,
    ),
    check("shelf_topic_scores_claim", sql`num_nonnulls(${t.claimId}, ${t.claimHash}, ${t.claimedUntil}) in (0, 3)`),
  ],
);

/**
 * **The model's topic set for one reader's whole shelf** — the topics it named
 * and which article sits under which — docs/plans/261003f-shelf-topics-named-by-a-model-as-concepts-not-phrases.md;
 * written through src/store/pg-shelf-terms.ts (`readTopicSet` and its
 * neighbours).
 *
 * - **One row per owner**, no scope: the set covers active and archived
 *   together, and the shelf proper is a filter over it.
 * - **Two writes land in it.** A *re-think* replaces the whole result group
 *   and stamps `rethought_at`; a *filing* merges new articles into `members`
 *   and stamps `filed_at`. There is no input hash: what is stale is decided by
 *   the caller from `members` against the shelf.
 * - **The claim is two columns and a lease**, as on `shelf_topic_scores` minus
 *   its hash: `claim_id` fences the write, `claimed_until` bounds a claimant
 *   that died.
 * - **`failures` and `retry_after` are the backoff**, the same schedule as the
 *   scores'. Reset by a success.
 * - **`topics` and `members` are JSONB on purpose**, under docs/project/sql.md
 *   § Columns, not JSON: a small tree and a map, produced by one model call,
 *   read and written whole, never filtered, joined or indexed into. The checks
 *   below hold their outer shape and refuse an empty successful tree.
 * - **A cache of a model call**, so the owner key is ON DELETE CASCADE, like
 *   `shelf_topic_scores` (appended by hand to this table's migration).
 *   Dropping every row costs one re-think per shelf.
 */
export const shelfTopicSets = spideryarn.table(
  "shelf_topic_sets",
  {
    /** `auth.users(id)`. FK appended to the migration by hand, as with every `owner_id`. */
    ownerId: uuid("owner_id").primaryKey(),
    /** Null until the first re-think succeeds; set with the seven below it, or none of them. */
    model: text("model"),
    promptVersion: integer("prompt_version"),
    /**
     * sha256 hex of the reader's normalised profile as the re-think was shown
     * it, or `''` for a reader with none — a string either way, so it sits in
     * the result group. The profile is model input: a differing hash is what
     * lets a profile edit trigger a re-think.
     */
    profileHash: text("profile_hash"),
    /**
     * `StoredTopic[]` (src/store/contracts.ts). **JSON, not a table**: a small
     * tree the model returns whole and a re-think replaces whole; nothing
     * queries into it.
     */
    topics: jsonb("topics").$type<{ id: string; key: string; label: string; parent: string | null; depth: number }[]>(),
    /**
     * `articles.id` → topic ids; an empty list means "seen, placed nowhere".
     * **JSON, not a table**: read whole on every topic request and merged whole
     * by a filing (`members || $new`); never joined to `articles`, so a deleted
     * article's key simply stops being looked up.
     */
    members: jsonb("members").$type<Record<string, string[]>>(),
    /** How many distinct works the re-think read. */
    works: integer("works"),
    /** How many of them it placed in no topic. */
    unplaced: integer("unplaced"),
    /** When the stored topics were last chosen afresh. */
    rethoughtAt: timestamp("rethought_at", { withTimezone: true }),
    /** When articles were last filed into the stored topics; null straight after a re-think. */
    filedAt: timestamp("filed_at", { withTimezone: true }),
    claimId: uuid("claim_id"),
    claimedUntil: timestamp("claimed_until", { withTimezone: true }),
    failures: integer("failures").notNull().default(0),
    retryAfter: timestamp("retry_after", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("shelf_topic_sets_failures", sql`${t.failures} >= 0`),
    check(
      "shelf_topic_sets_result",
      sql`num_nonnulls(${t.model}, ${t.promptVersion}, ${t.profileHash}, ${t.topics}, ${t.members}, ${t.works}, ${t.unplaced}, ${t.rethoughtAt}) in (0, 8)`,
    ),
    /* A filing only ever follows a re-think. */
    check("shelf_topic_sets_filed", sql`${t.filedAt} is null or ${t.rethoughtAt} is not null`),
    check("shelf_topic_sets_topics_array", sql`${t.topics} is null or jsonb_typeof(${t.topics}) = 'array'`),
    /* A successful re-think always has at least one usable top-level topic.
       Do not let an empty array masquerade as a current model answer. CASE
       avoids calling jsonb_array_length on a malformed non-array value. */
    check(
      "shelf_topic_sets_topics_nonempty",
      sql`case when ${t.topics} is null then true when jsonb_typeof(${t.topics}) = 'array' then jsonb_array_length(${t.topics}) > 0 else false end`,
    ),
    check("shelf_topic_sets_members_object", sql`${t.members} is null or jsonb_typeof(${t.members}) = 'object'`),
    check("shelf_topic_sets_counts", sql`(${t.works} is null or ${t.works} >= 0) and (${t.unplaced} is null or ${t.unplaced} >= 0)`),
    check("shelf_topic_sets_claim", sql`num_nonnulls(${t.claimId}, ${t.claimedUntil}) in (0, 2)`),
  ],
);

/* ----------------------------------------------------- referee criteria -- */

/**
 * **One criterion a peer reviewer is judging a paper against, and what came
 * back when it was run over the piece.**
 *
 * Reader state, article-scoped, `(article_id, id)` — the same shape as
 * comments, chat threads and searches, for the same reasons.
 *
 * **It sits here, above `comments`, because `comments` references it.** The
 * natural home is beside `search_runs`, which it is modelled on almost column
 * for column; a table's definition has to precede anything whose foreign key
 * names it, and the referee's own mark lives on a comment. See
 * `comments.criterion_id` below for why the mark is a comment rather than a
 * table of its own.
 *
 * ## It is not `search_runs` with a column added
 *
 * The plan for this said `search_runs` "has the right shape already". GPT Sol's
 * review, finding 6, showed it does not: no criterion kind, no poles, no
 * citations, no scale — and, the one that would have broken first,
 * `SearchHit.confidence` is a 0–100 *match strength* whose validator clamps
 * negatives to zero (`validateHits`, src/search.ts). A signed valence pushed
 * through that field does not arrive wrong, it arrives as `0`, and every
 * negative judgement the referee asked for is gone with nothing to see.
 *
 * So there are two numbers in this feature and they are never one field.
 * `results` carries the model's `confidence` (0–100) and, on a `diverging`
 * criterion, its `valence` (−100…+100); `comments.valence` carries the
 * *referee's own* placement. All three are separate on purpose, and
 * src/referee-criteria.ts is where the rules are written down and tested.
 *
 * **`results` stays JSONB**, for the reason `search_runs.hits` gives in full: it
 * is one model call's wholesale output, generated together, replaced together,
 * never edited one at a time, and the only key splitting it would buy is one
 * onto `block_identities` that we specifically do not want. The poles and the
 * scale are *columns*, because docs/project/sql.md says the default is a column
 * and a blob has to argue for itself — and a pole is a short string the database
 * can constrain.
 */
export const refereeCriteria = spideryarn.table(
  "referee_criteria",
  {
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    id: text("id").notNull(),
    /** `auth.users(id)`. FK in the custom migration, like every other owner key. */
    ownerId: uuid("owner_id").notNull(),
    /**
     * **What sort of question this is** — `single`, `diverging` or `literature`.
     *
     * A discriminator rather than a flag, because the three differ in what a
     * *result* carries: `diverging` adds a signed valence, `literature` adds
     * citations and a search count. `REFEREE_CRITERION_KINDS` in
     * src/referee-criteria.ts is the same list, and the check below is what
     * makes it true for every writer rather than only for the ones that went
     * through that TypeScript.
     */
    kind: text("kind").notNull(),
    /** What the reader typed, in their own words. **Never logged** — it is prose. */
    criterion: text("criterion").notNull(),
    /**
     * **What the two ends of a `diverging` criterion mean, in the referee's own
     * words.** `pole_against` is −100 and prints as "counts against";
     * `pole_favour` is +100 and prints as "counts for".
     *
     * Null on the other two kinds, and the check below makes that both-or-
     * neither: a diverging criterion with one pole has a signed number pointing
     * at nothing, and the panel could not print the direction in words — which
     * docs/project/colour-scales.md requires, because colour may never be the
     * only carrier of a good/bad judgement.
     */
    poleAgainst: text("pole_against"),
    poleFavour: text("pole_favour"),
    /**
     * **Which diverging ramp this criterion is drawn with**, `rg` or `br`, and
     * **`rg` — red ↔ green — is the default on purpose.**
     *
     * docs/project/colour-scales.md calls `--div-*` (blue ↔ red) "the one to
     * use", because red–green confusion is what colour blindness overwhelmingly
     * is. The same page permits `--div-rg-*` under one stated condition: *use it
     * where the reader already knows which end is which from something other
     * than the colour — a printed number, a label, a position.* Referee mode
     * meets that condition by construction — every row prints the rank, the
     * signed number, the direction in words, and the referee's own mark beside
     * the model's — and Greg asked for red ↔ green three times.
     *
     * **If the panel ever stops printing the direction in words, this default
     * stops being permitted.** That is the condition, and it is written here as
     * well as on `DivergingScale` (src/referee-criteria.ts) so that a change to
     * one has somewhere to find the other.
     *
     * The check is deliberately narrow rather than open, unlike
     * `search_runs.colour`: this is a name for a stylesheet block that either
     * exists or does not, and an unrecognised one would draw nothing at all.
     */
    scale: text("scale"),
    /** Written before the model is called, so a crash leaves a visible unfinished run. */
    status: text("status").notNull(),
    /**
     * The passages this criterion turned up — a `RefereeResult[]`, discriminated
     * by `kind`, validated by `validateResults` in src/referee-criteria.ts. Every
     * one is anchored by `blockId` + `quote` (+ `start` as a disambiguator only),
     * which is the contract in docs/project/block-ids.md.
     */
    results: jsonb("results").$type<RefereeResult[]>().notNull().default([]),
    model: text("model"),
    error: text("error"),
    createdAt: createdAt(),
    /**
     * **The article this run was answered against** — `hashBlocks`,
     * src/source-hash.ts. Same field, same function and same word for it as
     * `search_runs`, the glossary and the summaries carry, and null counts as
     * stale for the same reason: not knowing is not the same as knowing it is
     * fine.
     */
    sourceHash: text("source_hash"),
    /**
     * **Which attempt is in flight, so a second server cannot kill it.** The
     * full argument is on `search_runs.attempt_id` and is not repeated; the
     * short version is that an in-process `Set` of running work is wrong the
     * moment two processes share a database, which on Vercel is the ordinary
     * shape rather than an edge case.
     */
    attemptId: text("attempt_id"),
    attemptStartedAt: timestamp("attempt_started_at", { withTimezone: true }),
    /**
     * **The palette slot the reader picked** — null means "whichever one the
     * hash gives it". The same column, the same loose bound and the same
     * reasoning as `search_runs.colour`: the database does not know what colour
     * a slot is, so a value past the end of the palette is ignored by
     * `assignSlots` and the row falls back to its automatic hue.
     *
     * This is the *categorical* colour that says **which criterion** a mark in
     * the prose came from. It is not `scale`, which says which way a valence
     * runs. Sol's finding 7 is that those two must not be the same channel.
     */
    colour: integer("colour"),
    /**
     * When the reader last picked or cleared `colour`. Null means never, or
     * before 2026-10-03. Nothing else moves it, and a recolour moves nothing
     * else. Stored, not shown (plan 261003j).
     */
    colourAt: timestamp("colour_at", { withTimezone: true }),
    /**
     * **When the latest attempt ended**: the results landed, the call failed,
     * or the sweep declared it abandoned. Null while `pending` — every path
     * back to `pending` nulls it — and on a row finished before 2026-10-03.
     *
     * Written only inside the attempt-fenced `finish` and by the sweep, so a
     * stale attempt's late answer cannot move it. `attempt_started_at` cannot
     * stand in: it is nulled at the same moment. Stored, not shown.
     */
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.id] }),
    check("referee_criteria_id_format", sql`${t.id} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX}'`)}`),
    check("referee_criteria_kind", sql`${t.kind} in ('single','diverging','literature')`),
    check("referee_criteria_status", sql`${t.status} in ('pending','done','error')`),
    check(
      "referee_criteria_colour",
      sql`${t.colour} is null or (${t.colour} >= 0 and ${t.colour} < 64)`,
    ),
    /* Poles and scale are exactly the diverging kind's, and all three arrive or
       none of them does. Half a diverging criterion is one that cannot be drawn
       and cannot be described in words, and it would reach the panel looking
       fine.

       **Counted, not compared.** Until 2026-10-07 this was `(kind =
       'diverging') = (all three are not null)`, which says the first half and
       not the second: on a kind with no ends both sides are false as soon as
       ONE of the three is null, so one or two stray fields passed. No row had
       any at the 2026-10-07 check (0 of 10 in production, 0 of 11 locally);
       `configToRow` nulls all three, and `configFromRow` would have dropped
       them unread. */
    check(
      "referee_criteria_diverging_shape",
      sql`num_nonnulls(${t.poleAgainst}, ${t.poleFavour}, ${t.scale}) = case when ${t.kind} = 'diverging' then 3 else 0 end`,
    ),
    check("referee_criteria_scale", sql`${t.scale} is null or ${t.scale} in ('rg','br')`),
    /* An attempt is both columns or neither — see `search_runs_attempt_both`.
       Half of one is a run that either cannot be swept (no age) or cannot be
       finished (no id), and both fail by leaving `pending` on screen for ever. */
    check(
      "referee_criteria_attempt_both",
      sql`(${t.attemptId} is null) = (${t.attemptStartedAt} is null)`,
    ),
  ],
);

/* ------------------------------------------------------ referee promises -- */

/**
 * **The promises a paper makes about itself, and where it takes each one up** —
 * Referee mode's second sub-mode, Promises (called Claims until 2026-10-11; the
 * table was `referee_claims`, and a view of that name stands over this one
 * until plan 261011g's contract drops it). `PromisesRun` in src/referee-promises.ts is the
 * shape; src/store/pg-referee-promises.ts is the store.
 *
 * ## One row per article, and the primary key says so
 *
 * `referee_criteria` beside it is keyed `(article_id, id)` because a referee
 * writes several criteria. This one is keyed on `article_id` **alone**: a
 * referee asks the paper what *it* claims exactly once, so running it again
 * replaces the row rather than adding one. There is no minted id, no cap and no
 * three-condition retry rule, because there is nothing to collide with — the
 * answer a second run overwrites was about the same paper.
 *
 * That is not a shape to tidy into line with its neighbour. A surrogate id here
 * would let two runs exist, and then something would have to decide which one
 * the panel shows, which is the decision the single key removes.
 *
 * ## Why this table exists at all, having been argued against
 *
 * It was deliberately *not* built on 2026-08-31, and the reasoning is worth the
 * two sentences: a promises run is an article-derived reusable artefact, so its
 * right long-term home is a **pipeline artefact** — a `StepName`, an
 * `ArtifactKind` and an `article_revisions` column — rather than a bespoke table
 * beside the criteria. That is still true, and this table is still an interim.
 *
 * What changed on 2026-09-01 is the *other* half of the argument. The reason not
 * to build it then was that src/store/export.ts was being rewritten in another
 * session, so a table could only have landed without an `ARTICLE_TABLE_COVERAGE`
 * entry — which is exactly the accident this repo carries a postmortem for, a
 * day of `db:export` silently dropping every `referee_criteria` row. That file
 * is settled, so the table lands *with* its coverage entry and its behavioural
 * fixture. Against it stood a sub-mode that returned 501 for every operation in
 * the only configuration that deploys.
 *
 * ## `promises` is JSONB for the reason `referee_criteria.results` is
 *
 * One model call's wholesale output, written together and never edited a row at
 * a time. docs/project/sql.md's default is a column, and this is the case that
 * argues itself out: the passages under a claim are read as a unit, replaced as
 * a unit, and nothing ever queries across them.
 */
export const refereePromises = spideryarn.table(
  "referee_promises",
  {
    /** The key, on its own. See the header: one run per article. */
    articleId: uuid("article_id")
      .primaryKey()
      .references(() => articles.id, { onDelete: "cascade" }),
    /** `auth.users(id)`. FK in the migration by hand, like every other owner key. */
    ownerId: uuid("owner_id").notNull(),
    /** Written before the model is called, so a crash leaves a visible unfinished run. */
    status: text("status").notNull(),
    /**
     * The promises and their passages — a `PaperPromise[]`, validated by `validatePromises`
     * in src/referee-promises.ts. Every claim and every passage under it is
     * anchored by `blockId` + `quote` (+ `start` as a disambiguator only), which
     * is the contract in docs/project/block-ids.md.
     */
    promises: jsonb("promises").$type<PaperPromise[]>().notNull().default([]),
    model: text("model"),
    /**
     * **How many promises `MAX_PROMISES` cut off the end of this run** — `PromisesRun.
     * promisesOmitted`, and a column rather than a field inside `promises` because
     * it is a fact about the run and not about any promise in it.
     *
     * Nullable, and null means *not recorded* rather than *none omitted*. Those
     * are genuinely different, and the panel's fallback copy depends on telling
     * one from a truthful zero. The route writes it on every successful run
     * (src/routes.ts § `runRefereePromises`, from `outcome.dropped.truncated`), so
     * null now means a run stored before it did, a run that failed, or one
     * still pending; `begin` nulls it.
     */
    promisesOmitted: integer("promises_omitted"),
    /**
     * Whatever the call threw. **Never logged** — a provider that echoes the
     * request back would put the paper's own prose in here, which is the trap
     * src/searches.ts § `finishRun` sets out and which three files have now had
     * to write down.
     */
    error: text("error"),
    /**
     * When this run *started*, and it is also the sweep's clock.
     *
     * `begin` sets it and `finish` never touches it, so the age of a `pending`
     * row is how long that attempt has been in flight. `referee_criteria` needs
     * a separate `attempt_started_at` because a criterion outlives its attempts;
     * here a second run **is** a new row's worth of state written over the old
     * one, so there is exactly one clock and no way for the two to disagree.
     * src/store/pg-referee-promises.ts § `sweep`.
     */
    createdAt: createdAt(),
    /**
     * **The article this run was answered against** — `hashBlocks`,
     * src/source-hash.ts. Same field, same function and same word as
     * `search_runs` and `referee_criteria`, and null counts as stale for the
     * same reason: not knowing is not the same as knowing it is fine.
     */
    sourceHash: text("source_hash"),
    /**
     * **Which run is in flight, so an older run's answer cannot land on a newer
     * one.** `begin` writes a fresh token, `finish` must present it and clears
     * it, and the sweep clears it. Two tabs running Promises at once used to have
     * the slower answer overwrite the faster — sweep 5, X4,
     * docs/plans/261003h-referee-answers-are-not-lost-or-overwritten.md.
     *
     * One column where `referee_criteria` has two: `created_at` above is already
     * this table's sweep clock, so there is no `attempt_started_at` and no
     * both-or-neither check. `text`, like `search_runs` and `referee_criteria`.
     */
    attemptId: text("attempt_id"),
    /**
     * **When this run ended**: the promises landed, the call failed, or the sweep
     * declared it abandoned. Null while `pending` — `begin` nulls it, on a first
     * run and a re-run alike — and on a row finished before 2026-10-03.
     *
     * Written only inside the attempt-fenced `finish` and by the sweep.
     * `created_at` above stays the run's *start*. Stored, not shown (plan
     * 261003j).
     */
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    check("referee_promises_status", sql`${t.status} in ('pending','done','error')`),
    /* **Promises are empty unless the run is done.** A `pending` or `error` row
       carrying promises is yesterday's answer under today's spinner, or under a
       failure.

       Three things keep an ordinary write clear of it, and
       tests/store-pg-referee-promises.test.ts holds each: `begin` writes `[]` on
       the insert and in the upsert, in the same statement that moves the
       status; `finish` and the sweep match only a `pending` row, which is
       therefore empty; and an `error` finish cannot carry promises, because
       `PromisesFinish` (src/store/contracts.ts) types them as the empty tuple.

       **This was written in 2026-09 and taken out again**, because the
       filesystem store could not refuse the same row and a constraint only one
       of two stores keeps turns a shrug on a laptop into a 500 on Vercel. That
       store was deleted on 2026-09-05; the CHECK came back on 2026-10-07 with
       0 of 4 production rows against it.

       `jsonb_array_length` raises on a value that is not an array, which is a
       refusal too, with a less helpful name. The column is `not null default
       '[]'` and every writer hands it an array. */
    check(
      "referee_promises_empty_unless_done",
      sql`${t.status} = 'done' or jsonb_array_length(${t.promises}) = 0`,
    ),
  ],
);

/* ------------------------------------------------- sources claim checks -- */

/**
 * **A reader's claim check in Sources › Claims** — the claims they ticked and
 * the one they typed, searched on the open web in one call. `SourcesClaimCheck`
 * in src/types.ts is the shape; src/store/pg-sources-claim-checks.ts is the
 * store; docs/plans/261008i-debate-claims-picked-by-the-reader.md § 3 is the
 * design.
 *
 * ## Keyed `(article_id, id)`: a check is an event, not a slot
 *
 * Unlike `referee_promises`, a second check does not replace the first. Each
 * press is one row, and the panel draws every finished check's rows under the
 * claims they answered, so Dig further adds to a claim rather than overwriting
 * it.
 *
 * ## One pending check per article, held by Postgres
 *
 * `debate_claim_checks_one_pending` is a **partial unique index** on
 * `article_id` where `status = 'pending'`, and the route's reservation *is*
 * the insert, before any allowance or model call. Two tabs pressing Check at
 * once get one search and one 409 — a read-then-insert would let both through
 * (GPT Sol's F2 on the plan).
 *
 * ## The attempt, and the lease
 *
 * `attempt_id` is written by the insert and presented by `finish`, which lands
 * only on a `pending` row carrying it; the sweep clears it. `created_at` is
 * the lease's clock: a `pending` row older than the call's deadline plus a
 * margin is one whose process died, and the next GET marks it `error` so it
 * cannot hold the index for ever (src/store/pg-sources-claim-checks.ts §
 * `CHECK_ORPHAN_GRACE_MS`).
 *
 * ## `targets`, `results` and `counts` are JSONB, for `referee_promises`' reason
 *
 * One call's wholesale output, written together, read as a unit, never edited
 * a row at a time, and never queried across: docs/project/sql.md's exception,
 * argued the way `referee_promises.promises` argues it.
 *
 * ## Renamed from `debate_claim_checks`, and why its constraints were not
 *
 * The table was `debate_claim_checks` until 2026-10-09 (plan 261009w, GPT
 * Sol's F3). The expand migration renamed the table and left a view of the
 * old name over it (`CREATE VIEW debate_claim_checks AS SELECT * FROM
 * sources_claim_checks`), which the code deployed before the rename reads and
 * writes through for the minutes of the deploy. **Every constraint and index
 * below keeps its `debate_claim_checks_*` name**, written out as a literal so
 * that `drizzle-kit generate` does not derive a new one from the table's name
 * and propose renaming it: the old store recognises the one-pending violation
 * by the index's literal name (src/store/pg-sources-claim-checks.ts accepts
 * either). The contract migration renames them, drops the view, and these
 * literals follow.
 */
export const sourcesClaimChecks = spideryarn.table(
  "sources_claim_checks",
  {
    articleId: uuid("article_id").notNull(),
    /** `mintId()`, unique within its article. */
    id: text("id").notNull(),
    /** `auth.users(id)`. FK in the migration by hand, like every other owner key. */
    ownerId: uuid("owner_id").notNull(),
    /** Written `pending` before the model is called, so a crash leaves a visible unfinished check. */
    status: text("status").notNull(),
    /** Which call may finish this row. Set while `pending`, null after. */
    attemptId: text("attempt_id"),
    /** `SourcesClaimList.sourceHash` of the list it was pressed on. Checks are drawn under that list. */
    listSourceHash: text("list_source_hash").notNull(),
    /** `CHECK_PROMPT_VERSION` in src/reception.ts when it was asked. */
    promptVersion: text("prompt_version").notNull(),
    /** Dig further on one claim: the prompt carried the addresses it already had. */
    digFurther: boolean("dig_further").notNull().default(false),
    /** What was searched for — built by the server from stored ids. */
    targets: jsonb("targets").$type<SourcesClaimCheckTarget[]>().notNull(),
    /** One per target once `done`; `[]` otherwise. */
    results: jsonb("results").$type<SourcesClaimCheckResult[]>().notNull().default([]),
    /** What the reading dropped and why. Null until `done`. */
    counts: jsonb("counts").$type<SourcesClaimCheckCounts>(),
    /** The provider's own search count — the spend alarm. Null until `done`. */
    webSearches: integer("web_searches"),
    model: text("model"),
    /** The reader's sentence for a failed check. **Never logged** — referee_promises' reason. */
    error: text("error"),
    /** When it was pressed, and the lease's clock. */
    createdAt: createdAt(),
    /** When the answer landed, the call failed, or the sweep gave up on it. */
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ name: "debate_claim_checks_article_id_id_pk", columns: [t.articleId, t.id] }),
    /* `.references()` would name this after the table; the old name is kept
       until the contract, as above. */
    foreignKey({
      name: "debate_claim_checks_article_id_articles_id_fk",
      columns: [t.articleId],
      foreignColumns: [articles.id],
    }).onDelete("cascade"),
    check("debate_claim_checks_id_format", sql`${t.id} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX}'`)}`),
    check("debate_claim_checks_status", sql`${t.status} in ('pending','done','error')`),
    /* A pending row is the one with an attempt; nothing else has one. */
    check(
      "debate_claim_checks_attempt_while_pending",
      sql`(${t.status} = 'pending') = (${t.attemptId} is not null)`,
    ),
    /* Results only on a finished answer, as `referee_promises_empty_unless_done`. */
    check(
      "debate_claim_checks_results_only_done",
      sql`${t.status} = 'done' or jsonb_array_length(${t.results}) = 0`,
    ),
    uniqueIndex("debate_claim_checks_one_pending")
      .on(t.articleId)
      .where(sql`${t.status} = 'pending'`),
  ],
);

/**
 * **Hidden text's Opus check: the last finished answer, one per article** —
 * docs/plans/261009a-save-hidden-text-opinions.md. Until 2026-10-09 the answer
 * was thrown away on reload and a second press paid again; Greg asked for it
 * kept (report spya-gqq38u, and docs/project/database.md § AI output we paid
 * for is kept).
 *
 * `referee_promises`' shape with less in it: **no status, no attempt, no error**,
 * because only a finished, validated answer is ever written, as one upsert. A
 * failed or abandoned run leaves the last good answer where it was.
 *
 * **No source hash either.** Each judgment carries the inputs it was made from
 * (`CheckedInputs`, src/scan-groups.ts) and the panel shows it only beside a
 * row equal to them, so an answer about an older scan reads *not checked*
 * rather than as current.
 */
export const refereeHiddenChecks = spideryarn.table(
  "referee_hidden_checks",
  {
    /** The key, on its own: one check per article, and a new one replaces it. */
    articleId: uuid("article_id")
      .primaryKey()
      .references(() => articles.id, { onDelete: "cascade" }),
    /** `auth.users(id)`. FK in the migration by hand, like every other owner key. */
    ownerId: uuid("owner_id").notNull(),
    /**
     * The accepted judgments, validated by `validateJudgments`
     * (src/referee-hidden-check.ts) before they get here. JSONB for the reason
     * `referee_promises.promises` is: one call's output, written and replaced whole,
     * never queried across. **The reasons are model text that may quote a
     * manuscript's hidden words: never logged.**
     */
    judgments: jsonb("judgments").$type<HiddenJudgment[]>().notNull(),
    /** `HiddenCheckResult.unanswered`. */
    unanswered: integer("unanswered").notNull(),
    /** `HiddenCheckResult.notSent`, counted in `unanswered` too. */
    notSent: integer("not_sent").notNull(),
    /** The model that answered, as the gateway reported it. */
    model: text("model").notNull(),
    /** When the referee pressed the button. */
    createdAt: createdAt(),
    /** When the answer arrived and was validated. Shown as the check's date. */
    finishedAt: timestamp("finished_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    check(
      "referee_hidden_checks_counts",
      sql`${t.unanswered} >= 0 and ${t.notSent} >= 0 and ${t.notSent} <= ${t.unanswered}`,
    ),
    check("referee_hidden_checks_judgments_array", sql`jsonb_typeof(${t.judgments}) = 'array'`),
  ],
);

/* ------------------------------------------------------------- comments -- */

/**
 * A reader's question about a stretch of prose, and the model's answer.
 *
 * Anchored to the block IDENTITY, not to the current revision's rows. A
 * selection anchor is `blockId` plus the exact `quote`; `start` only picks
 * between repeats of the same words inside one block. A whole-block bookmark
 * has the `blockId` and neither of the other two. An offset alone would drift
 * silently the moment the paragraph changed.
 *
 * `id` is client-minted so that creating one is idempotent on retry.
 * `attemptId` and `leaseExpiresAt` replace the in-process `answering` Set in
 * src/routes.ts, which cannot survive more than one server process.
 */
export const comments = spideryarn.table(
  "comments",
  {
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    id: text("id").notNull(),
    /** `auth.users(id)`. FK in the custom migration. */
    ownerId: uuid("owner_id").notNull(),
    blockId: text("block_id").notNull(),
    /**
     * The words the comment is about, and where in the block they sat. **Both
     * null on a whole-block bookmark** — the reader bookmarked the paragraph
     * from the gutter rather than selecting words in it (2026-09-12,
     * `CommentAnchor` in src/types.ts). `comments_anchor_pair` keeps them null
     * together; `comments_whole_block_is_free` keeps such a row a bookmark.
     */
    quote: text("quote"),
    start: integer("start"),
    /**
     * The reader's own words. Null on a bare bookmark and on every explanation
     * made before 2026-08-28. `comments_body_nonempty` below is what keeps
     * "wrote nothing" from having two spellings.
     */
    body: text("body"),
    /** Set when the body is edited, and only then. Null means never edited. */
    updatedAt: timestamp("updated_at", { withTimezone: true }),
    /**
     * The conversation this comment started. **No foreign key, on purpose** —
     * see docs/plans/260828a-comments-and-bookmarks.md § There is deliberately no
     * foreign key. The short version: the link is advisory, a deleted thread
     * leaves a comment that is still the reader's mark, and a constraint
     * Postgres can keep and the filesystem store (gone 2026-09-05) could not
     * was exactly what tests/store-parity.test.ts existed to catch.
     */
    threadId: text("thread_id"),
    status: text("status").notNull(),
    answer: text("answer"),
    citations: jsonb("citations").$type<Citation[]>(),
    /** How many web searches the model chose to run. 0 means it was sure. */
    searches: integer("searches"),
    model: text("model"),
    error: text("error"),
    /** Fences every write, so a stale attempt cannot overwrite a newer answer. */
    attemptId: uuid("attempt_id"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    createdAt: createdAt(),

    /**
     * **Which referee criterion this note is answering** — null on an ordinary
     * reading note, which is every comment written before 2026-08-31.
     *
     * Added for Referee mode (docs/plans/260831an-referee-mode-for-peer-reviewers.md).
     * The referee's own mark **is a comment**: their words, anchored to a
     * passage, in a table that already has the anchoring discipline, the
     * gutter, the API and the export. A second store would mean two places to
     * write about one passage, and Mirror would have to read both.
     *
     * It also answers, better than a boolean would, the question of how to tell
     * a review comment from a reading note: **a comment with a criterion is a
     * review comment, one without is a reading note.** The distinction falls
     * out of the data rather than being a separate switch nothing keeps in step.
     */
    criterionId: text("criterion_id"),

    /**
     * **The referee's own placement of this passage on that criterion's scale**,
     * −100…+100, or null if they wrote prose and did not score it.
     *
     * **This is not the model's valence and must never be reconciled with it.**
     * The model's lives on a `DivergingResult` in `referee_criteria.results`;
     * this one is the person's. The whole value is in the gap between them —
     * a passage the referee put at +70 and the model at −40 is a disagreement
     * about the paper, and it is the row worth opening. Averaging them, or
     * letting a write of one touch the other, deletes exactly that. See
     * `valenceGap` in src/referee-criteria.ts.
     *
     * Signed, and the check below says so, because the failure this whole
     * feature was designed around is a signed number travelling through a
     * field that clamps negatives to zero (`validateHits`, src/search.ts).
     */
    valence: integer("valence"),

    /**
     * **The highlight's colour**, by name — or null, which is every comment
     * made before 2026-10-03 and every one made without picking a colour, and
     * which draws today's underline. A highlight is a comment with a colour,
     * not a second kind of object (docs/plans/261003e-span-highlights-with-a-colour.md).
     * Stored by name rather than hex so the palette can be retuned without a
     * migration; the names are `HIGHLIGHT_COLOURS` in src/types.ts.
     */
    colour: text("colour"),
    /**
     * When the reader last recoloured this highlight or took its colour away.
     * Null means never recoloured (a colour picked at creation is timed by
     * `created_at`), or before 2026-10-03. **Not `updated_at`**, which means
     * "the words were edited" and which a recolour must not move. Stored, not
     * shown (plan 261003j).
     */
    colourAt: timestamp("colour_at", { withTimezone: true }),
    /**
     * **When the model's latest answer ended**: it landed, it failed, or the
     * sweep declared the attempt abandoned. Null on a comment nobody asked the
     * model about (`status = 'none'`), while `pending` — `beginAnswer` nulls it,
     * because a new attempt has not finished — and on an answer from before
     * 2026-10-03.
     *
     * Written only inside the attempt-fenced `patch` and by `sweepPending`, so
     * a stale attempt's late write cannot move it. Stored, not shown.
     */
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    /**
     * **Major or minor — the reviewer's own sort of their own note**, or null,
     * which is every note nobody has sorted. Written only by `patchSeverity`,
     * never by `create`, and never by a model: Referee › Notes lists the
     * reviewer's notes under these two headings and copies them out in their
     * words (docs/plans/261011f-referee-outline-your-notes-sorted-major-and-minor.md).
     * `SEVERITIES` in src/types.ts names the same two.
     */
    severity: text("severity"),
    /**
     * When the reviewer last sorted or un-sorted this note. Null means never.
     * **Not `updated_at`**, which means "the words were edited". Stored, not
     * shown.
     */
    severityAt: timestamp("severity_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.id] }),
    /** The closed vocabulary, written out by hand like `comments_colour`. */
    check("comments_severity", sql`${t.severity} is null or ${t.severity} in ('major','minor')`),
    /**
     * `none` is every comment made from 2026-08-28: the reader marked a passage
     * and no model call was ever attempted. The other three keep their meaning,
     * and `sweepOrphaned` in src/routes.ts still filters on exactly `pending`,
     * so a bookmark is invisible to it without that function changing at all.
     */
    check("comments_status", sql`${t.status} in ('none','pending','done','error')`),
    check("comments_start", sql`${t.start} >= 0`),
    /**
     * A quote and its offset are one anchor: both, or — on a whole-block
     * bookmark — neither. Half of one draws a mark in the wrong place, which
     * reads as a styling glitch rather than as bad data (`ChatAnchor`'s note).
     */
    check("comments_anchor_pair", sql`(${t.quote} is null) = (${t.start} is null)`),
    /**
     * A whole-block row is only ever a bookmark. The legacy answer path, its
     * sweep and `linkThread` all read the quote, and `status = 'none'` is what
     * keeps every one of them away from a row that has none.
     */
    check("comments_whole_block_is_free", sql`${t.quote} is not null or ${t.status} = 'none'`),
    /**
     * An empty body is a different value to no body, and the client cannot be
     * trusted to keep that straight across two stores and an archive
     * round-trip. `exactOptionalPropertyTypes` makes `""` and absent different
     * shapes in TypeScript; this makes them impossible in the database.
     */
    check("comments_body_nonempty", sql`${t.body} is null or length(btrim(${t.body})) > 0`),
    /** The closed vocabulary, written out by hand like `comments_status`. */
    check(
      "comments_colour",
      sql`${t.colour} is null or ${t.colour} in ('yellow','green','blue','pink')`,
    ),
    /**
     * A colour needs words to paint. A whole-block row has none, and inline
     * drawing skips it, so a coloured one would be a "highlight" that shows
     * nothing (plan 261003e, review S4).
     */
    check("comments_colour_needs_quote", sql`${t.colour} is null or ${t.quote} is not null`),
    /**
     * Points at the IDENTITY. This is the whole design: the block's text can
     * vanish in a re-extraction and this row survives, because identities are
     * never deleted. src/web/comment-nav.ts already sorts such a comment to the
     * end rather than dropping it — "it is still the reader's question".
     */
    foreignKey({
      name: "comments_identity_fk",
      columns: [t.articleId, t.blockId],
      foreignColumns: [blockIdentities.articleId, blockIdentities.blockId],
    }),
    /**
     * A placement needs something to be a placement *on*. A `valence` with no
     * `criterion_id` is a number against nothing, and the one thing it could
     * plausibly be taken for later — "how the reader feels about this passage in
     * general" — is a feature nobody has asked for and would be a second meaning
     * for one column.
     *
     * The other direction is allowed: a criterion with no valence is a referee
     * who wrote a sentence about the criterion and did not score it, which is
     * the ordinary case.
     */
    check(
      "comments_valence_needs_criterion",
      sql`${t.valence} is null or ${t.criterionId} is not null`,
    ),
    check(
      "comments_valence_range",
      sql`${t.valence} is null or (${t.valence} >= -100 and ${t.valence} <= 100)`,
    ),
    check(
      "comments_criterion_id_format",
      sql`${t.criterionId} is null or ${t.criterionId} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX}'`)}`,
    ),
    /**
     * **`no action`, not `cascade` and not `restrict`** — and the difference
     * between the last two is the whole reason this comment exists.
     *
     * `cascade` is wrong on its face: deleting a criterion would delete the
     * referee's own sentences about the paper, which are theirs and are not
     * derived from anything.
     *
     * `restrict` says the right thing — you cannot delete a criterion people
     * have written against — but says it too early. It is checked row by row as
     * a delete cascades, so deleting the *article* (which cascades into both
     * this table and `referee_criteria`, in an order Postgres does not promise)
     * could hit this constraint while the comment rows are still there and
     * refuse a delete that is entirely legitimate.
     *
     * `no action` is the same rule checked at the end of the statement instead.
     * Deleting a criterion on its own still fails, loudly, with rows to point
     * at; deleting the article succeeds, because by then neither row exists.
     * Verified against the local database rather than reasoned about, and the
     * check is in tests/db-schema.test.ts. It is the same choice
     * `revision_blocks_identity_fk` above makes, for a related reason.
     */
    foreignKey({
      name: "comments_criterion_fk",
      columns: [t.articleId, t.criterionId],
      foreignColumns: [refereeCriteria.articleId, refereeCriteria.id],
    }),
  ],
);

/* -------------------------------------------------------------- uploads -- */

/**
 * **One upload attempt, written down** — from the grant we mint to the bytes we
 * verified, or the reason we would not take them. `UploadRecord` in
 * src/upload-records.ts, and the state machine it moves through is
 * `canTransition` in src/source.ts, which knows nothing about where a record is
 * kept and is what makes this a change of adapter rather than of rules.
 *
 * **Why it is here now.** It was on the filesystem beside `data/_jobs/`, on the
 * stated principle that an upload record is queue state and should live where
 * its neighbours live. The queue is moving, so it moves — and the reason both
 * had to is the same one: minting the grant and queueing the job are *two*
 * HTTP requests, and on a serverless host they may not run on the same machine.
 *
 * ## The two halves of what we know, and only one of them is believed
 *
 * `claimed_bytes` and `claimed_sha256` are **what the browser said**. They are
 * recorded so a mismatch can be reported — "the file that arrived is not the
 * file you chose" is a useful sentence — and are never treated as identity.
 * `sha256` and `bytes` without the prefix are ours, computed over what actually
 * landed, and exist only once `verified`. Nobody may tidy the pair into one
 * column: a claimed hash taken as identity would let anyone who knows a hash
 * claim somebody else's document, which is the sharpest thing either review of
 * the upload design found.
 */
export const uploads = spideryarn.table(
  "uploads",
  {
    /** A UUID **we** minted. Never the client's — src/upload-records.ts § `isUploadId`. */
    id: uuid("id").primaryKey(),
    /** `auth.users(id)`. FK in the custom migration — see the header. */
    ownerId: uuid("owner_id").notNull(),
    /** Cleaned by `cleanFilename`. Display only; nothing derives a storage key from it. */
    filename: text("filename").notNull(),
    claimedBytes: integer("claimed_bytes").notNull(),
    claimedSha256: text("claimed_sha256").notNull(),
    status: text("status").notNull(),
    mintedAt: timestamp("minted_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * When the grant stops working — **the token's clock, not this row's.**
     * A record's creation time can precede the token's `iat`, so a sweep
     * counting from `minted_at` counts from the wrong clock and can delete an
     * object while a grant over its key is still live — which *re-arms* that
     * grant. Storing what the issuer told us removes the arithmetic.
     */
    grantExpiresAt: timestamp("grant_expires_at", { withTimezone: true }).notNull(),
    /** Ours, over the bytes we read. Present only once `verified`. */
    sha256: text("sha256"),
    /**
     * **`integer`, not `bigint`.** `node-pg` returns `int8` as a *string*,
     * because in general it does not fit a JS number — so a `bigint` column
     * hands `52428800` back as `"52428800"` and every comparison downstream
     * starts quietly lying. The cap is 50 MB and `integer` holds 2 GB.
     */
    bytes: integer("bytes"),
    /** `RejectReason`. Present only once `rejected`. */
    reason: text("reason"),
    /** The article it became, once one exists. */
    slug: text("slug"),
  },
  (t) => [
    /**
     * **Five, not four.** `UploadStatus` in src/source.ts carries `expired` as
     * well, and a draft of this table listed four — which would have passed
     * every test and every migration and failed at the first expiry with a
     * constraint violation nobody could read. tests/db-schema.test.ts asserts
     * this list against the type's own `NEXT` keys, so a sixth status fails on
     * a laptop rather than in production.
     */
    check(
      "uploads_status",
      sql`${t.status} in ('pending','claimed','verified','rejected','expired')`,
    ),
    /** `MAX_UPLOAD_BYTES` in src/uploads.ts. Written out because a check cannot import. */
    check("uploads_claimed_bytes", sql`${t.claimedBytes} > 0 and ${t.claimedBytes} <= 52428800`),
    check("uploads_claimed_sha256", sql`${t.claimedSha256} ~ '^[0-9a-f]{64}$'`),
    check("uploads_sha256", sql`${t.sha256} is null or ${t.sha256} ~ '^[0-9a-f]{64}$'`),
    /**
     * The two terminal states carry their evidence, or they are not those
     * states. `verified` with no hash and `rejected` with no reason are things
     * the TypeScript type cannot express and this table could.
     */
    check(
      "uploads_verified_has_evidence",
      sql`${t.status} <> 'verified' or (${t.sha256} is not null and ${t.bytes} is not null)`,
    ),
    check("uploads_rejected_has_reason", sql`${t.status} <> 'rejected' or ${t.reason} is not null`),
    index("uploads_owner_minted").on(t.ownerId, t.mintedAt.desc()),
    /** The second half of the duplicate check: this owner's other uploads of these bytes. */
    index("uploads_owner_claimed_sha256").on(t.ownerId, t.claimedSha256),
  ],
);

/* ----------------------------------------------------------------- jobs -- */

/**
 * One run of some steps against one article. `Job` in src/types.ts.
 *
 * **`id` is `text`, not `uuid`.** src/jobs.ts mints job ids with the same
 * `mintId()` as blocks, so they are `spya-` ids. Typing this `uuid` would break
 * every existing id on import.
 *
 * Worth knowing: jobs call bare `mintId()` where blocks call
 * `mintUniqueId(taken)`, so a job-id collision today silently overwrites a
 * file. A primary key turns that into an error for free.
 */
export const jobs = spideryarn.table(
  "jobs",
  {
    id: text("id").primaryKey(),
    /** `auth.users(id)`. FK in the custom migration. */
    ownerId: uuid("owner_id").notNull(),
    slug: text("slug").notNull(),
    url: text("url"),
    title: text("title"),
    /** Ordered, and small. The UI renders these directly. */
    steps: jsonb("steps").$type<JobStep[]>().notNull(),
    status: text("status").notNull(),
    error: text("error"),
    /** Stop was pressed and the abort has not landed yet. */
    cancelling: boolean("cancelling").notNull().default(false),
    /**
     * **When the reader last pressed Stop and the request was accepted** —
     * `requestCancel`, on both branches: a queued or abandoned job cancelled on
     * the spot, and a running one flagged `cancelling` for its claimant. Null
     * means nobody has, or before 2026-10-03.
     *
     * A past request, not the attempt's end: `finished_at` is when the job
     * settled, which for a running job is later and need not even be
     * `cancelled`. So it is **not cleared** when `cancelling` is, and a refused
     * request (the job was already terminal, or is somebody else's) does not
     * write it. Stored, not shown (plan 261003j).
     */
    cancelRequestedAt: timestamp("cancel_requested_at", { withTimezone: true }),
    /**
     * Fences every write against a worker whose lease expired mid-model-call.
     * Such a worker cannot be stopped, so it must be stopped from *writing*.
     */
    attemptId: uuid("attempt_id"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),

    /**
     * **The unpublished revision this job is filling in**, or null when it does
     * not own one.
     *
     * Nothing related a job to a revision before this column, and the absence
     * was not a gap in the record — it made two designs undecidable. "Carry
     * forward from this job's previous draft" had nothing to resolve, and
     * "the latest draft for this slug" would have picked up *another* job's
     * draft and resurrected exactly what copying-from-published exists to
     * prevent. GPT Sol's review of the step 11 design, 2026-08-26:
     * docs/plans/260826e-postgres-storage-implementation.md § What the review found.
     *
     * It is the anchor for the browser-driven advance endpoint too
     * (docs/plans/260826q-job-queue-rethink.md): one request runs one step, and the
     * only way the next request knows where to write is this column.
     *
     * `on delete set null` rather than cascade — a draft swept away by
     * retention must not take the job record with it, and a job whose draft has
     * gone is a job with no draft, which is a state the lifecycle already
     * handles. Cleared when the draft is published or failed, so a non-null
     * value always names something still in flight.
     */
    draftRevisionId: uuid("draft_revision_id").references(() => articleRevisions.id, {
      onDelete: "set null",
    }),

    /**
     * **The reader profile this job was queued with**, or null for none.
     *
     * On `Job` since the profile work and with no column until 2026-08-27, which
     * is a gap of exactly the kind `guidance`'s comment two fields up describes:
     * the profile rides in every prompt this job's steps send, so a job resumed
     * on another instance without it runs the plain prompt, stamps the artefact
     * as unprofiled, and reports success. Found by putting the type beside the
     * table rather than by reading either — which is the only way this kind of
     * gap is ever found. docs/project/reader-profile.md.
     */
    profile: text("profile"),

    /**
     * **The reader's Illustrated steering note**, or null for none (every job
     * but a noted paint). `Job.illustrationNote`, src/types.ts: on the row for
     * the reason `profile` above is — a job resumed elsewhere without it would
     * paint plainly and report success. Part of `work_key` when present.
     * docs/plans/261002j-illustrated-steering-note.md.
     */
    illustrationNote: text("illustration_note"),

    /**
     * **The added Skim brief this job plans a route for** (`skim_briefs.id`),
     * or null for every other job, the default route's included.
     * `Job.skimBrief`, src/types.ts: on the row for `illustration_note`'s
     * reason — a job resumed elsewhere without it would plan the default
     * route and write it over the revision's. Part of `work_key` when present.
     * No foreign key: a brief deleted mid-run is a completion that writes
     * nothing, not a job that cannot be stored.
     * docs/plans/261027d-several-skim-briefs-per-article-and-a-picker-between-them.md.
     */
    skimBrief: text("skim_brief"),

    /**
     * **This job is a reset**, and what to make again once it publishes — or
     * null, which is every other job.
     *
     * `{ regenerate: StepName[]; profile?: string }` (`JobReset`,
     * src/types.ts). Read from this row, under the lock each transaction
     * already takes on it, in the two places that act on it: minting the
     * draft drops the extras' columns and step runs
     * (`openOrBeginJobDraft`), and publishing queues one job per
     * `regenerate` step (`publishRevisionIn`). Nothing threads it through the
     * session, so there is no second copy to disagree (Sol F7).
     *
     * **Immutable, like `work_key`** — it is part of that key when present, and
     * `retryJob` copies it onto the new job so a retried reset still resets.
     * docs/plans/260928a-reset-and-regenerate-article.md.
     */
    reset: jsonb("reset").$type<JobReset>(),

    /**
     * What kind of failure stopped it — and therefore **whether the card offers
     * Retry** (`jobWorthRetrying`, src/job-failure.ts).
     *
     * No check constraint listing the kinds, deliberately. `FailureKind` is a
     * closed union in src/messages.ts and it grows; a constraint here would turn
     * the next kind added to the type into a write that fails in production
     * rather than a test that fails on a laptop. Null means nobody said, and
     * that offers the retry — docs/postmortems/260826a-toc-max-tokens.md.
     */
    failureKind: text("failure_kind"),

    /**
     * **When the reader pressed Dismiss on this job's card**, or null.
     *
     * Dismiss used to delete the row. Since 2026-10-02 it stamps this instead
     * and every reader-facing lookup treats a stamped row as gone, so to the
     * reader it is gone exactly as before. The row stays because a failed import's
     * *Report this* names the job by id, and an id whose record Dismiss
     * deleted traces nothing. `trimFinished` still retires it with the rest;
     * an import's ending outlives that in `import_records` below (2026-10-08).
     *
     * **Also stamped on a failure the same work later made good**, since
     * 2026-12-24 — src/store/pg-jobs.ts § `retireMadeGoodIn`.
     */
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }),

    /**
     * The upload this job's document came off, when it came off a reader's disk.
     *
     * **Two columns rather than one jsonb `JobUpload`**, because the id is a
     * foreign key and a blob cannot be one. They move together or not at all —
     * `jobs_upload_both_or_neither` below is what makes that true rather than
     * intended, since `on delete set null` would otherwise leave a filename with
     * no id, which is a `JobUpload` the TypeScript type cannot express.
     *
     * `set null` rather than cascade, for the same reason `draft_revision_id`
     * has it: a swept upload must not take the job record with it.
     */
    uploadId: uuid("upload_id").references(() => uploads.id, { onDelete: "set null" }),
    uploadFilename: text("upload_filename"),

    /**
     * **What makes two requests the same work**, so that two instances cannot
     * each accept one Add click and pay for it twice.
     *
     * A hash over the canonical ordered `{step, force}` list plus
     * `profile` — the same comparison `sameWork` in src/jobs.ts makes today over
     * an in-memory Map, which is exactly what stops working the moment there is
     * a second instance. Immutable: a job's identity cannot change under a
     * partial unique index without the index becoming decorative.
     */
    workKey: text("work_key").notNull(),

    /**
     * **This request minted the slug rather than adopting one**, and so is the
     * one holding the name until it is over.
     *
     * Narrower than "arrived with a URL", which is what a draft of this called
     * it. `enqueue` fills `url` from `meta.json` for a late step, so
     * `{slug, steps:["ideas"]}` on an article already on the shelf carries a URL
     * exactly as a paste does — and that request is *naming* an article, not
     * claiming a name. The fact is known in one place only, at slug allocation:
     * `freeSlug` either hands back the slug something already holds for this URL
     * (adopted) or `slugWithShortId(slug)` (minted). An upload always mints,
     * there being no address that could make two uploads one article.
     *
     * Recovering it later — from `url`, from `upload`, from the shape of the
     * slug string — is the guess this column exists to avoid. GPT Sol,
     * 2026-09-02, docs/plans/260902e-a-per-article-job-queue-that-appends-and-modes-that-start-themselves.md § 1b.
     *
     * Defaulted `false` so that a row written by anything that has not been
     * taught about it reserves nothing, which is the direction that can only
     * ever fail to block a name rather than wrongly block one.
     */
    reservesName: boolean("reserves_name").notNull().default(false),

    /**
     * **How many times this job has been given back to the queue after its
     * claimant stopped answering or cooperatively paused at its deadline.**
     * The budget's counter; it also crosses the wire as `Job.requeues`.
     *
     * `settleExpired` (src/store/pg-jobs.ts) used to end every lapsed claim
     * `error`, so a deploy landing during an ingest — or a step that overran its
     * lease — cost the reader their job and sent them to the Retry button. It
     * now requeues an uncancelled job with budget left on **this same row**,
     * which is what the filesystem store's `sweepStopped` had done on restart, and
     * what keeps the slug, the article and therefore the article's checkpoints —
     * and, since 2026-09-04, the **draft** as well, without which the block ids
     * those checkpoints are keyed on move and reaching them is not the same as
     * being able to use them (src/store/pg-jobs.ts § the requeue's
     * `draftRevisionId`).
     *
     * **A counter rather than a flag, because without one it never stops.** A
     * job that overruns every lease would requeue for ever, buying model calls
     * nobody is waiting for. The budget is the caller's — `REQUEUE_BUDGET` in
     * src/jobs.ts, beside `LEASE_MS` — and enforcing it is the store's, the same
     * division `leaseMs` and `maxRunning` already have.
     *
     * **On the row, not in memory**, because the claimant that overran and the
     * process that sweeps it are routinely different machines. Nothing resets
     * it: a job is one attempt-with-resumptions, and pressing Retry makes a
     * *new* job with a fresh budget — so the reader is the outer loop, which is
     * deliberate.
     *
     * Defaulted `0` so that every row written before this column existed has a
     * full budget, which is the harmless direction: it can only offer a resume
     * that would not otherwise have happened.
     */
    requeues: integer("requeues").notNull().default(0),

    /**
     * **The paid purchase this job has begun, and when** (`PaidPurchase`,
     * `JobStore.beginPaidStep`). Usually the whole `oncePerJob` step; for
     * Illustrated it is the plates inside the step, after its deliberate
     * hand-back. Written before the purchase starts and never cleared: finished
     * work is skipped before the marker is read, and unfinished paid work must
     * not be bought again by a later window of the same job. Per job, so a
     * reader's Retry — a new row — starts clean. Plans 261009l and 261009o.
     */
    paidStepBegun: text("paid_step_begun"),
    paidStepBegunAt: timestamp("paid_step_begun_at", { withTimezone: true }),

    /**
     * **`urlKey(url)`** (src/ingest.ts), persisted so that `jobs_active_source`
     * can be an index rather than a comparison in TypeScript.
     *
     * Null for an upload, and for any request that arrived without an address —
     * and `jobs_active_source` is partial on `reserves_name`, so those rows are
     * outside it. That is right: two uploads of one file are two documents.
     *
     * Not the URL itself. `http://x.test/p` and `https://x.test/p/` are one
     * address, and only the normalised form makes them one row.
     */
    urlKey: text("url_key"),

    /**
     * **The quota slot this job is spending, or null if it is spending none.**
     *
     * Set by the authenticated new-ingest route and written by *this row's own
     * INSERT*, which is the entire point: the job and its provenance become
     * true in one statement, so there is no moment where a job exists and
     * nothing knows to charge for it. Every other shape was broken — see
     * `ingest_events` § *Provenance lives on the job*.
     *
     * Null for everything that must not be charged: pipeline work from the CLI,
     * a re-run of one step on an article already ingested, seeding. Those
     * settle nothing, because there is nothing to settle, and no flag anywhere
     * had to be remembered to make that true.
     *
     * **A foreign key, and composite on purpose** — see
     * `jobs_ingest_event_fk` in the custom migration. An earlier version of
     * this comment said a foreign key would be wrong because jobs are
     * reader-deletable and "a cascade in either direction would be wrong". That
     * was simply mistaken: the default is `NO ACTION`, nothing cascades, and
     * deleting a job never touches the reservation it was spending. GPT Sol,
     * 2026-09-02.
     *
     * It references `(id, owner_id)` rather than `id` alone, so a job cannot
     * spend **another owner's** reservation — a property no amount of
     * application code can promise as cheaply.
     */
    ingestEventId: uuid("ingest_event_id"),

    createdAt: createdAt(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    check(
      "jobs_status",
      sql`${t.status} in ('queued','running','done','error','cancelled')`,
    ),
    check("jobs_id_format", sql`${t.id} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX}'`)}`),
    /**
     * A running job must carry the fencing token and lease that make it safe to
     * write. Without this the token is optional — and an attempt with a NULL
     * `attempt_id` fences nothing while looking exactly like one that does,
     * because every `where attempt_id = $1` then matches no rows. That reads as
     * "somebody else got there first" rather than as a bug.
     */
    check(
      "jobs_running_is_fenced",
      sql`${t.status} <> 'running' or (${t.attemptId} is not null and ${t.leaseExpiresAt} is not null)`,
    ),
    /*
     * **`jobs_only_one_running` was here, and it is gone on purpose.**
     *
     * It was `uniqueIndex(...).on(sql`(true)`).where(status = 'running')` — at
     * most one running row in the whole table, across every owner. A unique
     * index on a constant cannot express *at most N*, and N is what this is now:
     * `queue_state` is locked `FOR UPDATE` and the running rows are counted
     * inside that lock — src/store/pg-jobs.ts § `claim`. Which is what
     * `queue_state`'s own comment below has claimed since it was written, and
     * was not true until 2026-08-30: nothing locked it and the index carried the
     * whole guarantee.
     *
     * **So the backstop really is gone, and that is the cost.** Drop the index
     * and forget the counted check and nothing fails — `violatesConstraint(err,
     * "jobs_only_one_running")` simply never fires and every claim succeeds. The
     * parity suite's cap case is what stands between that and a green run;
     * docs/reusable/silent-success.md is why it is written to be seen red.
     *
     * The per-article rule is a different question. It kept an index of its own,
     * `jobs_one_running_per_slug`, until 2026-09-29, and that went the same way
     * for a different reason — see its note below.
     */
    /**
     * A draft has exactly one owner, enforced rather than assumed.
     *
     * Two jobs pointing at one draft is the state in which "publish what I
     * built" publishes somebody else's work, and it would arise from an
     * ordinary bug — a retry that copies the old job's row, a rescue that
     * forgets to clear the pointer. Partial, because null means "owns no
     * draft" and any number of jobs may be in that state.
     */
    uniqueIndex("jobs_draft_revision_unique")
      .on(t.draftRevisionId)
      .where(sql`${t.draftRevisionId} is not null`),

    /** A `JobUpload` has both fields or the job has none. See `uploadId`. */
    check(
      "jobs_upload_both_or_neither",
      sql`(${t.uploadId} is null) = (${t.uploadFilename} is null)`,
    ),

    /**
     * **`cancelling` belongs to a running job and to nothing else.**
     *
     * Stop on a *queued* job settles it terminal in the same statement, because
     * nobody is inside it to notice a flag; Stop on a *running* one sets this
     * and waits for the claimant. Every transition that leaves `running`
     * clears it. So a `queued` row carrying `cancelling` is a state the
     * cancellation API cannot produce — and one nothing could clear either: it
     * would sit outside `jobs_active_work` (which excludes cancelling rows, so
     * no request would ever de-duplicate onto it) while still blocking its
     * article's line as a predecessor, for ever.
     *
     * Raised by GPT Sol as *"consider a check that `cancelling` implies
     * `running`"*, 2026-09-02, and taken: the alternative is a comment asking
     * every future transition to remember.
     */
    check(
      "jobs_cancelling_is_running",
      sql`not ${t.cancelling} or ${t.status} = 'running'`,
    ),

    /*
     * **`jobs_one_running_per_slug` was here, and it is gone on purpose** —
     * 2026-09-29, docs/plans/260929c-modes-generate-in-parallel-on-one-article.md.
     *
     * It was `uniqueIndex(...).on(slug).where(status = 'running')`: at most one
     * job actually running per article, global on `slug` because
     * `articles.slug` is. It was built for the filesystem store, which wrote
     * every artefact into one shared `data/<slug>/` directory with no job
     * scoping, so two claimants on one article overwrote each other's output
     * outright; that store was deleted 2026-09-05. Since then every job writes
     * its own draft revision, and what an article's line still has to prevent
     * is narrower: two jobs making the same column, or one reading what the
     * other is making. Mode jobs that do neither now run side by side
     * (`mayOverlap`, src/sharing-steps.ts), and a unique index cannot say
     * *unless compatible*.
     *
     * **So the rule is the locked read, as the global cap's became** —
     * `blockedByAnother` in src/store/pg-jobs.ts § `claim`, inside the
     * `queue_state` lock every claimant takes. It always was the mechanism; the
     * index was the backstop, and `claimIn`'s `catch` on its name was written
     * down as unreachable. Both went together. The parity suite's
     * one-article cases are what stand between a broken read and a green run.
     */

    /**
     * **Name reservation**: at most one active job may be *claiming* a slug.
     *
     * The half of `jobs_active_slug` that closed the check-then-use race, kept
     * exactly. Global on `slug` because `articles.slug` is — the URL contract,
     * so two owners can build toward one name — and
     * partial on `reserves_name` so that the many jobs merely *naming* an
     * existing article do not reserve anything and can therefore queue up
     * behind one another.
     *
     * **`cancelling` rows are still covered here**, deliberately, where
     * `jobs_active_work` excludes them: a stopped-but-still-running job's
     * claimant is inside it, so its name is not free until it is terminal.
     */
    uniqueIndex("jobs_reserved_slug")
      .on(t.slug)
      .where(sql`${t.status} in ('queued','running') and ${t.reservesName}`),

    /**
     * **De-duplication**: one active job per owner, article and piece of work.
     *
     * **This is the index the comment above `jobs_active_slug` said had been
     * dropped as "strictly subsumed", and the comment was right at the time.**
     * Any pair of rows violating `(owner_id, slug, work_key)` violated
     * `(owner_id, slug)` too while that covered `queued`. Relaxing it to allow a
     * line per article is exactly what un-subsumes this one, so it comes back —
     * and it is not decoration: without it a double-click on *Find quotes*
     * makes two jobs and pays for two model calls.
     *
     * **Owner-scoped**, unlike the two above. De-duplication is a fact about one
     * person's request; the article is not.
     *
     * **`cancelling` rows are excluded.** A request that de-duplicated onto a
     * job the reader has just stopped would vanish into a job that is about to
     * end, and the reader would watch a card that never does what they asked.
     * GPT Sol, 2026-09-02.
     */
    uniqueIndex("jobs_active_work")
      .on(t.ownerId, t.slug, t.workKey)
      .where(sql`${t.status} in ('queued','running') and not ${t.cancelling}`),

    /**
     * **One active mint per address**, which closes a race no other index here
     * catches.
     *
     * Two pastes of one URL at the same instant: both call `slugAlreadyHolding`,
     * both find nothing, and `freeSlug` mints `paper-a3f9k1` and `paper-x7d2m4`.
     * Every other key above contains the slug, so neither insert conflicts with
     * anything, and the reader gets two articles for one address and pays twice.
     * That is not a regression — `jobs_active_slug` did not catch it either,
     * for the same reason — but it is four lines to close. The loser re-reads,
     * finds this row, and **adopts its slug**, which is what `freeSlug` would
     * have done had it been able to see the other request.
     *
     * **Owner-scoped**, because *"if it was previously uploaded by a different
     * user, then reuse the source object, but add a new per-user article
     * object"* — Greg, 2026-08-26. And partial on `reserves_name`, so a late
     * step that happens to carry the article's URL is outside it.
     *
     * `url_key` is null for an upload, and a null is never equal to anything in
     * a unique index, so uploads are outside it too — which is right: two
     * uploads of one file are two documents.
     */
    uniqueIndex("jobs_active_source")
      .on(t.ownerId, t.urlKey)
      .where(sql`${t.status} in ('queued','running') and ${t.reservesName}`),

    /**
     * **The predecessor scan**, and it is the only index here that is not a
     * guarantee.
     *
     * `claim` asks whether any *older* active row exists for this slug, ordered
     * by `(created_at, id)` — or any running one — and refuses unless the two
     * may overlap (src/sharing-steps.ts). Nothing above serves that query: the
     * one unique index left on `slug` alone is partial on `reserves_name`, and
     * `jobs_queued_idx` (drizzle/0001) leads on
     * `created_at` rather than on the slug. The scan runs **inside** the
     * `queue_state` lock every claimant takes, so a sequential scan there would
     * serialise the whole account behind it.
     */
    index("jobs_slug_order")
      .on(t.slug, t.createdAt, t.id)
      .where(sql`${t.status} in ('queued','running')`),
    /**
     * **One job per quota slot, enforced rather than intended.**
     *
     * A slot buys one ingest. Without this, two jobs carrying one
     * `ingest_event_id` would each be able to settle it, and the failure is
     * silent in the direction that costs money: the second publication finds
     * the row already `succeeded_at` and charges nothing. Unique rather than a
     * plain index so that the mistake is a constraint violation at the insert,
     * where somebody is looking.
     *
     * Partial, because null means "spends no quota" and there are a great many
     * of those — every CLI run and every step re-run.
     */
    uniqueIndex("jobs_ingest_event_unique")
      .on(t.ingestEventId)
      .where(sql`${t.ingestEventId} is not null`),
    /**
     * **The three below were made by hand in drizzle/0001_auth_fks_and_guards.sql
     * and were in the database, and not in this file, until 2026-10-07.**
     * Declaring them ran no SQL
     * (drizzle/20261007012654_declare_migration_only_indexes_and_checks.sql is
     * empty on purpose); it means a reader of this table learns its queue is
     * indexed, and a table regenerated from this file keeps them.
     * tests/db-schema.test.ts holds each by definition.
     *
     * The queued rows, oldest first. Made when claiming scanned for the oldest
     * queued job; a claim names its job by id now, and the planner still reads
     * the small queued subset through this (1,869 scans in production between
     * 2026-08-20 and 2026-10-06; which query, nobody has looked). Partial,
     * because finished rows accumulate and are never what a question about the
     * queue is asking for.
     */
    index("jobs_queued_idx")
      .on(t.createdAt)
      .where(sql`${t.status} = 'queued'`),
    /** The running rows by lease: the rescue sweep looks for the ones whose lease has expired. */
    index("jobs_lease_idx")
      .on(t.leaseExpiresAt)
      .where(sql`${t.status} = 'running'`),
    /**
     * The job list, newest first (src/store/pg-jobs.ts § `list`).
     *
     * **`.nullsFirst()` is the declaration being true, not a preference.** The
     * hand-written SQL said `"created_at" DESC`, and a bare `DESC` in Postgres
     * is `NULLS FIRST`. Drizzle's `.desc()` alone writes `DESC NULLS LAST`,
     * which is a different index: declared that way, a database rebuilt from
     * this file would not match the one that exists, and a plain `order by
     * created_at desc` could not walk it. The same goes for
     * `chat_threads_article_updated_idx` and `search_runs_article_created_idx`.
     * (An index drizzle generated itself from a `.desc()`, such as
     * `uploads_owner_minted`, really is `NULLS LAST` in the database.)
     */
    index("jobs_owner_created_idx").on(t.ownerId, t.createdAt.desc().nullsFirst()),
  ],
);

/**
 * **One row for every import that ended, kept** — the record a developer reads
 * to debug a production import after the fact. Greg, 2026-10-08
 * (spya-f9c9pe): *"let's just make sure that we are making it possible for the
 * dev agent to access, find, debug whatever it needs to solve problems from
 * production after the fact."* Plan
 * docs/plans/261008j-a-failed-import-report-carries-the-address-and-a-record-of-every-import.md.
 *
 * A `jobs` row holds all of this already, and does not last: `trimFinished`
 * keeps fifty finished jobs per owner. Keeping the job row itself instead was
 * the simpler option, and it is passed over because other code reads a job
 * row as "something is still attached here" (the draft sweep, the
 * never-published tidy), so keeping it would pin the leftovers of every failed
 * import for ever. Nothing reads this table but a person.
 *
 * **Written by a trigger, `jobs_record_import`**, never by the application —
 * four code paths move a job into a terminal status and only two pass through
 * `noteEnded` (drizzle/20261008212426_import_records.sql). The trigger is a
 * narrowly qualified security-definer so a missing runtime-role grant on this
 * auxiliary table cannot stop the job's own ending; PUBLIC cannot execute the
 * function. An import is a job whose steps include `fetch`, as `isImportJob`
 * (src/job-state.ts) says. One row is the **first** terminal ending of one job
 * id; Retry makes a new job and so a new row.
 *
 * **Never trimmed. Deleted with the article** — `deleteTerminalJobs`
 * (src/store/pg-shelf.ts) takes the owner's rows for the slug with its jobs.
 * One that never became an article stays until the account goes (the owner
 * key cascades), which is what /privacy says.
 */
export const importRecords = spideryarn.table(
  "import_records",
  {
    /** The job's id. No foreign key: the job row is trimmed and this outlives it. */
    jobId: text("job_id").primaryKey(),
    /** `auth.users(id)`, ON DELETE CASCADE — an erased account takes its records. FK in the migration. */
    ownerId: uuid("owner_id").notNull(),
    /**
     * The article's address when it ran. Slugs are not renamed today; if that
     * arrives, this is one more table it has to reach.
     */
    slug: text("slug").notNull(),
    status: text("status").notNull(),
    failureKind: text("failure_kind"),
    /** The first step whose status was `error` — the column to filter on. */
    failedStep: text("failed_step"),
    /** That step's error sentence, else the job's own. */
    error: text("error"),
    url: text("url"),
    uploadId: uuid("upload_id").references(() => uploads.id, { onDelete: "set null" }),
    uploadFilename: text("upload_filename"),
    /**
     * With `owner_id`, FK into `ingest_events (id, owner_id)` as
     * `jobs_ingest_event_fk`, ON DELETE SET NULL on this column only.
     */
    ingestEventId: uuid("ingest_event_id"),
    /**
     * Every step's name, status, error and times, as the job had them. JSON
     * because it is the job's own shape, read whole by a person and never
     * filtered on; the field anyone filters on is `failed_step`, above.
     */
    steps: jsonb("steps").$type<JobStep[]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    /** When the trigger wrote this row. */
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("import_records_status", sql`${t.status} in ('done','error','cancelled')`),
    index("import_records_finished_idx").on(t.finishedAt.desc()),
    index("import_records_owner_slug_idx").on(t.ownerId, t.slug),
  ],
);

/**
 * One row, ever, and **it is a lock, not a record**. Every transition of a job
 * into `running` takes this row `FOR UPDATE NOWAIT` first
 * (src/store/pg-jobs.ts § `claim`), so claimants are decided one at a time.
 * Inside the lock `claim` counts the `running` rows in `jobs` and refuses at
 * the cap its caller passes (`maxRunning`); compatible jobs may run side by
 * side up to it. A missing row is a refusal, not a free pass.
 *
 * It was made when the rule was one job at a time, because `SELECT ... FOR
 * UPDATE SKIP LOCKED LIMIT 1` does not give that: it lets two workers claim
 * two *different* queued jobs. This comment went on saying *"the singleton row
 * is the guarantee"* of concurrency one until 2026-10-07; the row serialises
 * the decision and the count is the cap.
 *
 * **It had a `running_job_id` until 2026-10-07**, a foreign key to `jobs` that
 * nothing ever read or wrote; Greg approved dropping it that day
 * (docs/plans/261007g-keep-the-generate-button-and-drop-the-unused-queue-column.md
 * § 2). `updated_at` has not moved since the row was seeded: no claim updates
 * it either.
 */
export const queueState = spideryarn.table(
  "queue_state",
  {
    /** Always 1. The check is what makes "singleton" a fact rather than a habit. */
    id: smallint("id").primaryKey().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("queue_state_singleton", sql`${t.id} = 1`)],
);
// The CHECK above says "no more than one row", NOT "exactly one row", and the
// dangerous case is the missing one: every claimant then locks nothing and
// believes it holds the queue. Postgres cannot express "this table always has a
// row" as a constraint, so the guard is a delete trigger in
// drizzle/0001_auth_fks_and_guards.sql, alongside the row being seeded there.

/* ------------------------------------------------------- step currency -- */

/**
 * Whether a pipeline step's output is CURRENT, not merely present.
 *
 * This table is what `stepIsDone` in src/pipeline.ts asks, in order: was the
 * step interrupted (`status`), are all its artefacts there, and does the stamp
 * stored here equal the one the step would write today (or, for a step with no
 * stamp, its own `isDone`). When this table was designed that function was an
 * `access()` existence check on a file, "it is there, therefore it is done,
 * whatever it was generated from", and carrying that across as "column is
 * non-null" would have carried the bug across too. The filesystem went on
 * 2026-09-05.
 *
 * `inputHash` fingerprints what that step consumes: see each step's `stamp`
 * in src/pipeline.ts. Article-reading steps include the blocks, tree and
 * metadata; assets and other steps have their own inputs. `hashBlocks` in
 * src/source-hash.ts includes ids and text, and role/treatment where present,
 * with framing for ambiguous delimiters. Fingerprinting inputs rather than
 * output bytes is what lets the stamp detect an output that has gone stale.
 */
export const revisionStepRuns = spideryarn.table(
  "revision_step_runs",
  {
    revisionId: uuid("revision_id")
      .notNull()
      .references(() => articleRevisions.id, { onDelete: "cascade" }),
    stepName: text("step_name").notNull(),
    inputHash: text("input_hash").notNull(),
    /** Bump to invalidate every cached output of a step whose code changed. */
    implementationVersion: text("implementation_version").notNull(),
    promptVersion: text("prompt_version"),
    model: text("model"),
    status: text("status").notNull(),
    /**
     * When the run began. Without it a crashed `running` row has no timestamp
     * to judge it by, so "still going" and "died an hour ago" look identical.
     */
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    /**
     * Which claim on the job wrote this row — the same token as
     * `jobs.attempt_id` (src/store/jobs.ts, `mintAttempt`).
     *
     * **Nullable, and it has to be.** Two kinds of run legitimately have no
     * attempt: every row that already exists, and every run started from a CLI
     * rather than from a job, which is most of what a developer does. So a null
     * here means "nobody claimed this", not "we lost the token" — and the fence
     * that reads it must treat those as the same refusal, since a step run that
     * cannot prove who wrote it cannot prove it was not somebody stale.
     *
     * `uuid`, not `text`, to match `jobs.attempt_id`. The two type as `string`
     * on the TypeScript side either way, so a mismatch here would compile,
     * read correctly, and fail with 22P02 on the first real advance —
     * docs/reusable/silent-success.md, and it has already happened once on
     * exactly this token.
     */
    attemptId: uuid("attempt_id"),
  },
  (t) => [
    primaryKey({ columns: [t.revisionId, t.stepName] }),
    check(
      "revision_step_runs_step",
      /**
       * Every name in `StepName` (src/types.ts). `'summary'` was one until
       * 2026-08-31 and came out with stage 5e
       * (docs/plans/260831s-gist-only-summaries.md) — and taking a name *out* is the
       * direction with a trap in it: Postgres validates a re-added CHECK
       * against the rows already in the table, so the migration has to delete
       * the `summary` step runs before it narrows the constraint. It does, in
       * that order.
       *
       * **`labels` IS here, since 2026-09-06**, and this sentence used to say
       * the opposite: *"`labels` is deliberately NOT here. `labels.json` is one
       * of the `hierarchy` step's OUTPUTS rather than a step of its own."* It
       * became a step of its own with
       * docs/plans/260906a-labels-leave-the-blocking-hierarchy-step.md — the
       * label pass was 79.5–92% of stage 4's wall clock, past what the job lease
       * allows — so it now has a `revision_step_runs` row like every other step,
       * and `drizzle/20260906…_labels_step.sql` is the migration that widened
       * this CHECK to admit it.
       */
      /* **This list is `STEP_ORDER` and it has drifted twice.** `sketch` was added
         to the database by a hand-written drizzle/0031 and never got back into
         this literal. `drizzle-kit generate` does see a CHECK's expression now
         (edit a literal and it writes the DROP and the ADD:
         drizzle/20261007010230_referee_criteria_shape_all_or_none.sql is one it
         wrote unaided), but it reads this file and not `STEP_ORDER`, so the
         literal is still a second copy kept by hand.
         `tests/db-step-constraint.test.ts` compares the last `ADD CONSTRAINT`
         in the migrations against `STEP_ORDER` in both directions, which is
         what makes there not be a third drift.

         **`'citations'`, `'debate'` and `'debate-claims'` are not steps any
         more** and are still listed, on purpose: plan 261009w renamed them
         `bibliography`, `reception` and `sources-claims` by expand and
         contract, so through the deploy both spellings' rows exist, a trigger
         mirroring each write onto the other. The contract migration deletes
         the old rows and narrows this; the test names the allowance. */
      sql`${t.stepName} in ('fetch','metadata','extract','blocks','matter','structure','labels','assets','arc','tweets','glossary','quotes','skim','ideas','timeline','quiz','faq','relations','explanations','sketch','illustrated','debate','reception','debate-claims','sources-claims','citations','bibliography','citation-blurbs','situate','sources-digest','crossrefs','simple')`,
    ),
    check(
      "revision_step_runs_status",
      sql`${t.status} in ('running','done','error')`,
    ),
  ],
);

/* --------------------------------------------------------- raw sources -- */

/**
 * **What is in the `sources` bucket, as far as we know.**
 *
 * One row per distinct raw document, named by the hash of the bytes we actually
 * stored — which is not always the hash of the bytes we were *sent*, and that
 * distinction is the whole reason this table exists rather than a column.
 * `article_revisions.raw_sha256` stays what the network gave us;
 * `raw_sources.sha256` is what is at the key. For a PDF and for a UTF-8 page
 * they are equal. For anything else they are not, because `writeRaw` stores the
 * decoded string (src/fetch.ts says so in its own comment).
 *
 * ## No lifecycle, on purpose
 *
 * Two cross-family reviews argued for a state machine here — `uploading`, a
 * lease, `retire_after`, a `deleting` tombstone — and every part of it existed
 * to make deletion safe. Greg's answer to "how long may an object outlive its
 * last reference" was *"maybe keep them indefinitely (at least for now)"*, and
 * that removes the question rather than answering it: an object nothing
 * references is a **kept** object, not a leak, so there is no sweeper to race
 * and nothing to recover from. docs/plans/260827o-raw-bytes-in-storage.md.
 *
 * What survived is verification, which was never about deletion:
 * `storeRawSource` (src/store/blobs.ts) reads back and hashes a dedup hit
 * rather than believing it, so `verified_at` is `not null` here — a row exists
 * only once the bytes at that key have been shown to be those bytes.
 *
 * **Rows are never deleted**, so there is no `on delete` anywhere pointing at
 * this table, and `article_revisions` may reference it freely.
 */
export const rawSources = spideryarn.table(
  "raw_sources",
  {
    sha256: text("sha256").notNull(),
    kind: text("kind").notNull(),
    /**
     * `integer`, not `bigint` — the same trap `uploads.bytes` documents: node-pg
     * hands back `int8` as a *string*, so arithmetic on it silently
     * concatenates. Objects are capped at 50 MiB, four hundred times under the
     * `int4` ceiling.
     */
    bytes: integer("bytes").notNull(),
    contentType: text("content_type").notNull(),
    /** When the bytes at this key were last shown to hash to it. Never null. */
    verifiedAt: timestamp("verified_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.sha256, t.kind] }),
    /**
     * The format check that `canonicalKey` already enforces in TypeScript
     * (src/source.ts, `SHA256_RE`). Here too, because the column is half of a
     * key that gets rendered into an object name: a row that is not a digest
     * would name an object that cannot exist, and would do it silently.
     */
    check("raw_sources_sha256_format", sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    check("raw_sources_kind", sql`${t.kind} in ('pdf','html')`),
  ],
);

/**
 * **The further pages of a piece spread over several**, in reading order — the
 * pages stage 1 followed from the first one (src/follow-pages.ts, plan
 * docs/plans/261024p-a-multi-page-article-imports-from-its-first-page.md).
 *
 * Page 1 is not here: it stays the revision's own `raw_source_sha256`, byte for
 * byte, so every reader of the source that does not know about parts reads
 * page 1, which is what it read before. Each further page is its own
 * content-addressed object, stored exactly as page 1 is, with its own `<head>`
 * and its own address; a stitched document lost each later page's `<style>`
 * (GPT Sol's plan review, F2). No row: a single page, which is most of them.
 *
 * Nothing in a page can forge a row. They exist only as rows we wrote, from the
 * links the model picked by id, after `fetchDocument` and the same-site check.
 */
export const articleRevisionParts = spideryarn.table(
  "article_revision_parts",
  {
    revisionId: uuid("revision_id")
      .notNull()
      .references(() => articleRevisions.id, { onDelete: "cascade" }),
    /** 1 for the first page after page 1, in the judge's order. */
    ordinal: integer("ordinal").notNull(),
    /** Where the page's fetch ended, after redirects: the base its links resolve against. */
    url: text("url").notNull(),
    rawSourceSha256: text("raw_source_sha256").notNull(),
    rawSourceKind: text("raw_source_kind").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.revisionId, t.ordinal] }),
    check("article_revision_parts_ordinal", sql`${t.ordinal} >= 1`),
    /* Only a web page is followed, so only a web page is a part. */
    check("article_revision_parts_kind", sql`${t.rawSourceKind} = 'html'`),
    check("article_revision_parts_url", sql`${t.url} ~ '^https?://'`),
    /** No `onDelete`, for the reason `article_revisions_raw_source_fk` gives. */
    foreignKey({
      name: "article_revision_parts_raw_source_fk",
      columns: [t.rawSourceSha256, t.rawSourceKind],
      foreignColumns: [rawSources.sha256, rawSources.kind],
    }),
  ],
);

/* --------------------------------------------------- realtime sessions -- */

/**
 * **One row per live conversation this server issued a token for** — the parent
 * a live session's `ai_calls` rows hang off, and the only thing that can say a
 * session reported *nothing*.
 *
 * ## Why a session row exists at all, when the money is on `ai_calls`
 *
 * Because live conversation is metered from the **browser**. The audio is a
 * WebRTC connection from the reader's tab straight to OpenAI (src/live.ts says
 * why at length), so this process never sees a byte of it and never receives a
 * response body to read a token count out of. What arrives instead is a report,
 * posted back by the tab as each turn finishes.
 *
 * A report that never arrives is the ordinary case, not an attack: the reader
 * ends a conversation by shutting the laptop. Without this table that session is
 * simply **absent** — no row, no gap, and a total that looks healthy while being
 * short by an unknown amount. That is
 * docs/reusable/silent-success.md exactly, and it is the same move
 * `unscopedCalls()` already makes for calls with no collector open.
 *
 * So the row is written **when the client secret is minted**, in this order:
 * OpenAI mints the secret, we insert here, and only then does the token reach
 * the browser. If the insert fails the token is never released — a usable token
 * with no journal row is spend nothing can ever see.
 *
 * ## Issued is not connected, and the column names say so
 *
 * `issued_at` is a token handed out. It is **not** a conversation: a reader can
 * press the button, change their mind, and never open the data channel. A
 * denominator built on issued sessions would understate the cost of a real
 * conversation by however many of those there are. `connected_at` is the
 * separate, cheap, authenticated event the browser posts when the channel opens
 * — and a usage report backfills it too, because the event can itself be lost.
 *
 * ## `accepts_until` is stored, not computed
 *
 * The window a report is accepted in is a **server-owned** deadline, and it is
 * emphatically not the ephemeral client secret's expiry — that admits the
 * browser to one connection and is about ten minutes (`TOKEN_SECONDS` in
 * src/live.ts), while a conversation may run for twenty. Using the wrong clock
 * would silently drop the reports from the longest, most expensive sessions,
 * which are precisely the ones this whole job exists to measure.
 *
 * It is a column rather than `issued_at + a constant` because the constant will
 * change — the browser's own cap is a number in a React hook — and a stored
 * deadline means an old row keeps the rule it was issued under instead of
 * silently acquiring today's.
 *
 * **Rows are never deleted**, like `ai_calls`: `on delete restrict` on the
 * owner, so removing an account is a decision somebody has to take deliberately
 * rather than something that quietly erases billing history.
 */
export const realtimeSessions = spideryarn.table(
  "realtime_sessions",
  {
    /**
     * Ours, minted before OpenAI is asked for anything, so the id exists even
     * for a session that fails to start — the same reasoning as `ai_calls.id`.
     */
    id: uuid("id").primaryKey(),
    ownerId: uuid("owner_id").notNull(),
    /**
     * `on delete set null` and a slug beside it, exactly as `ai_calls` does:
     * the id is the convenience and the slug is the historical fact a later
     * delete cannot revoke.
     */
    articleId: uuid("article_id").references(() => articles.id, { onDelete: "set null" }),
    articleSlug: text("article_slug"),
    /**
     * Which conversation this was spoken into. Text rather than a foreign key,
     * for the reason `ai_calls.job_id` gives: a thread the reader deletes must
     * not be able to take a billing row's context with it.
     */
    threadId: text("thread_id"),
    /**
     * The realtime model **as OpenAI created it**, not as we asked. They agree
     * only when the request was honoured, and `mintLiveToken` reads the created
     * session precisely so this column can be the answer rather than the
     * question.
     */
    model: text("model").notNull(),
    /** `gpt-live-transcribe` — a second model on a second rate card. src/live.ts. */
    transcriptionModel: text("transcription_model"),
    /**
     * **GPT-Live only: the text model that answers behind the voice**
     * (`GPT_LIVE_BACKEND_MODEL` in src/live.ts). Null on a Realtime session,
     * where one model does both. It is the rate card a `backend` usage report is
     * priced on, and it comes from this row for the reason `model` does: a
     * report that could name its own model could name the cheap one.
     */
    backendModel: text("backend_model"),
    /**
     * **GPT-Live only: OpenAI's own id for the session** (`live_…`), written
     * once its create call has answered. Null on a Realtime session — the
     * browser opens that one and this server never learns its id — and null on
     * a GPT-Live row whose create failed. It is what a later reconciliation
     * against OpenAI's records would join on.
     */
    providerSessionId: text("provider_session_id"),
    /**
     * **GPT-Live only: the highest cumulative voice-seconds figure this server
     * has billed for** — a high-water mark. GPT-Live reports seconds as a
     * running total, so each report is priced as the difference from this, and
     * a repeat or an older report adds nothing. Read, advanced and paired with
     * its `ai_calls` row under one row lock
     * (`advanceVoiceSeconds` in src/store/realtime-sessions-pg.ts). Zero on
     * every Realtime session.
     */
    voiceSecondsReported: integer("voice_seconds_reported").notNull().default(0),
    /** When the client secret was minted. A token handed out, not a conversation. */
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull(),
    /** The last instant a usage report for this session is accepted. See above. */
    acceptsUntil: timestamp("accepts_until", { withTimezone: true }).notNull(),
    /** When the data channel actually opened, or null if it never did. */
    connectedAt: timestamp("connected_at", { withTimezone: true }),
    /** When the browser said it was over. Best-effort: a closed tab says nothing. */
    closedAt: timestamp("closed_at", { withTimezone: true }),
    /**
     * Why it ended, in the browser's own vocabulary — `hung_up`, `idle`,
     * `session_cap`, `error`. Free text rather than an allowed-values CHECK,
     * because the list belongs to a React hook this stage may not edit and a
     * constraint that lags it would refuse a true report.
     */
    closeReason: text("close_reason"),
    createdAt: createdAt(),
  },
  (t) => [
    /** "What has this reader been talking to, and when" — the per-owner question. */
    index("realtime_sessions_owner_issued").on(t.ownerId, t.issuedAt.desc()),
    /**
     * **The deadline must be after the issue**, or the session was born unable
     * to accept a single report and nobody would find out until the reports
     * started bouncing. A constraint rather than a comment, per
     * docs/project/sql.md: it holds for the migration that backfills this
     * column in three months as well as for the one caller today.
     */
    check("realtime_sessions_window", sql`${t.acceptsUntil} > ${t.issuedAt}`),
    /** A channel cannot have opened before the token that admits it was minted. */
    check(
      "realtime_sessions_connected_after_issue",
      sql`${t.connectedAt} is null or ${t.connectedAt} >= ${t.issuedAt}`,
    ),
    /* src/live.ts § `realtimeCloseReason` holds it to 64; this only catches a
       runaway (docs/project/sql.md § "Except a size limit"). */
    check("realtime_sessions_close_reason_len", sql`length(${t.closeReason}) <= 10000`),
    /** A running total of seconds is never negative; the mark only moves up. */
    check("realtime_sessions_voice_seconds_not_negative", sql`${t.voiceSecondsReported} >= 0`),
  ],
);

/* ------------------------------------------------------------- ai calls -- */

/**
 * **One row per model call — the ledger.** Written when a call finishes, by the
 * sink in [`src/ai-spend.ts`](../ai-spend.ts), and never amended afterwards: a
 * finished call is a fact about the past.
 *
 * The shape is borrowed from the old app — see
 * docs/project/original-version/llm-plumbing.md — with three of its columns
 * deliberately not taken.
 *
 * - **`raw_response` is gone.** In the old project it was 31 MB over 306 rows
 *   and dominated their entire database — and, worse here, it would hold model
 *   output derived from the reader's article, their chat, or their dictated
 *   voice. That turns a small financial ledger into the project's largest and
 *   most sensitive store, kept alive by a pruner that can quietly stop. Every
 *   row carries `generation_id` instead, which is the handle to ask OpenRouter
 *   about the call afterwards. GPT Sol's call, 2026-08-28, reversing Greg's
 *   earlier "always store, with pruning" — written up in
 *   docs/plans/260827q-ai-cost-tracking.md rather than merely done.
 * - **`cost_micros` is gone**, in favour of nano-dollars in a `bigint`. A single
 *   query embedding costs about $0.0000006, which is **less than one
 *   micro-dollar** and rounded to zero — the row read as free.
 * - **A retry is a separate call and gets its own row and its own id**;
 *   `run_id` is what groups the calls one piece of work made. Since 2026-10-06
 *   the `attempt` column below says which go a row was inside one call's
 *   transport retry (this line said *"No `attempt` column"* until 2026-10-07).
 *
 * ## `owner_id` is here, and src/owner.ts's rule says it should not be
 *
 * That file lists the tables that deliberately do not carry an owner, because
 * each belongs to a row that does. Good rule, and this is its exception, for two
 * reasons: `article_id` is `on delete set null`, so an article going away would
 * strip a billing row of its person, permanently and without erroring; and not
 * every call has an article at all — library search, and an ordinary chat with
 * nothing open. `on delete restrict`, like every other owner FK here
 * (drizzle/0001_auth_fks_and_guards.sql): deleting an account is already a thing
 * this schema refuses to do quietly.
 */
export const aiCalls = spideryarn.table(
  "ai_calls",
  {
    /**
     * **Minted before the request goes out**, not when it comes back — so a call
     * that never returns still has a name. Hence no `defaultRandom()`: the
     * value comes from the process that made the call.
     */
    id: uuid("id").primaryKey(),
    /** Every call one collector saw, so a log line and its rows can be joined. */
    runId: uuid("run_id").notNull(),
    /** `x-generation-id` — the key to `GET /api/v1/generation?id=…` afterwards. */
    generationId: text("generation_id"),
    /** `request`, `job_step`, `cli` or `eval`. Eval spend is real and is not product spend. */
    scopeKind: text("scope_kind").notNull(),
    ownerId: uuid("owner_id").notNull(),
    articleId: uuid("article_id").references(() => articles.id, { onDelete: "set null" }),
    /**
     * The article as it was called at the time.
     *
     * Kept **beside** `article_id` rather than instead of it, because the id is
     * `on delete set null` on purpose and the slug is the historical fact a
     * later delete cannot revoke.
     */
    articleSlug: text("article_slug"),
    /**
     * Which ingest job, as text rather than a foreign key: finished jobs are
     * trimmed on a retention sweep, and a billing row must not be deletable by
     * housekeeping.
     */
    jobId: text("job_id"),
    stepName: text("step_name"),
    /**
     * Which transport the call went over: a member of `Wire` in src/models.ts,
     * which is the list. It is not copied here because it has grown (three
     * values when this line last named them, seven by 2026-10-06) and no CHECK
     * holds the column to it; two CHECKs below do name `'realtime'`.
     *
     * **On the row because the two wires do not mean the same thing by "input
     * tokens"** — the Messages shape reports cache reads and writes *outside*
     * `input_tokens`, and the chat shape reports them inside `prompt_tokens`. A
     * column summed across both without this is a number with no meaning.
     */
    wire: text("wire").notNull(),
    /** Which job made the call: `structure`, `chat`, `embeddings`, … */
    purpose: text("purpose").notNull(),
    requestedModel: text("requested_model").notNull(),
    /** Which model answered, when the response said. Not always the one asked for. */
    answeredModel: text("answered_model"),
    /** Which upstream answered: `"Anthropic"`, `"Google"`, … */
    upstream: text("upstream"),
    /** The first 12 hex of the key's SHA-256. Never the key. See src/ai-spend.ts. */
    credentialFingerprint: text("credential_fingerprint"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }).notNull(),
    /**
     * **Nullable since 2026-09-02, and only a realtime row may be null.**
     *
     * The two gateways time their own request, so every row they write has a
     * duration. A live session's input transcription does not: it arrives as one
     * `…input_audio_transcription.completed` event with no matching start, so
     * there is nothing to subtract from. Both alternatives were worse than a
     * null, and both would have been *invisible* — a `0` reads as an instant
     * call and skews any latency figure downwards, and the session's own
     * wall-clock is the length of a conversation rather than of a call, which is
     * the substitution GPT Sol's review named explicitly. src/ai-spend.ts §
     * `AiCallRow.durationMs`.
     */
    durationMs: integer("duration_ms"),
    /**
     * `ok`, `error` or `aborted`. A non-`ok` row's cost is a lower bound —
     * **except on a realtime row, where it is not.**
     *
     * The Realtime API reports the usage it billed on the terminal event
     * whatever the status, so a `cancelled` or `incomplete` response's figure is
     * complete even though its answer was not. OpenAI's four statuses are mapped
     * onto these three by `realtimeOutcome` in src/live.ts and kept verbatim in
     * `provider_status` below, because the map loses information on purpose and
     * that is the column where it is not lost.
     */
    outcome: text("outcome").notNull(),
    /**
     * **Which go this row was, inside one call's transport retry** — 1-based.
     * A row with `attempt > 1` is a retry that really started, and that is the
     * only place a retry is recorded: there is no "was retried" column, because
     * a failed attempt's row is written before the backoff and a Stop during
     * the backoff means nothing follows it.
     *
     * Null where no retry loop of the gateways' counted: every row from before
     * 2026-10-06, every realtime row, and a call made with
     * `retryTransport: false`, whose caller owns the loop (src/pdf-read.ts,
     * src/embeddings.ts). **So null is "not counted", and a count of retries
     * has to say how many rows it could see.**
     * docs/plans/261006b-count-ai-calls-that-die-part-way-and-transport-retries.md.
     */
    attempt: smallint("attempt"),
    /**
     * `before_answer` or `mid_answer`, on a row whose `outcome` is `error`,
     * and since 2026-10-06 on an `aborted` row a gateway wrote, where it is
     * how far the call had got when it was stopped. Null on an `ok` row, on
     * an `aborted` one from the realtime wire and on every older row. The
     * boundary is each seam's own acceptance boundary and is stated on
     * `FailurePhase` in src/call-failure.ts.
     */
    failurePhase: text("failure_phase"),
    /**
     * Why, as a label from the closed list in src/call-failure.ts §
     * `FailureClass` — `refused`, `network:ECONNRESET`, `in_band`, …. **Mapped,
     * never sanitised**: no string off an error is ever stored here, which is
     * what lets this column sit in a table whose rule is that it carries no
     * prose. No CHECK, unlike the phase: the list is expected to grow, and a
     * constraint would make each new label a migration that has to land first.
     */
    failureClass: text("failure_class"),
    /** The HTTP status of the response, when there was one — `200` on a call that died after a `200`. */
    failureStatus: integer("failure_status"),
    /**
     * **Which bill this call lands on** — `openrouter`, `anthropic` or `openai`.
     *
     * Not derivable from `credential_fingerprint`, which identifies a key
     * without saying whose. Money leaves this project from three accounts and
     * `npm run cost --reconcile` can only read one of them, so the row has to
     * say which side of that line it is on or the reconciliation is comparing
     * our total against somebody else's subtotal.
     *
     * `openai` is live conversation, added 2026-09-02 — and it is the one
     * **outside the account-level spend cap** set in OpenRouter, which is the
     * safety net the other two sit behind. The allowed list is a CHECK in SQL
     * (`ai_calls_provider_account_known`, first written in
     * drizzle/0023_ai_calls_cost_provenance.sql and widened in
     * drizzle/20260902150952_realtime_sessions_and_usage.sql), not a Drizzle
     * enum, so widening `ProviderAccount` in TypeScript is *not* enough on its
     * own — that is exactly how the third value nearly shipped with every
     * insert failing.
     */
    providerAccount: text("provider_account").notNull(),
    /**
     * **Where the dollar figure came from**: `provider`, `computed` or `none`.
     *
     * `provider` is OpenRouter's own `usage.cost` and is settled. `computed` is
     * our arithmetic over [`ANTHROPIC_PRICES`](../pricing.ts) for a call that
     * did not go through OpenRouter and therefore has nobody to ask. `none` is a
     * call that reported nothing and could not be priced.
     *
     * A column rather than an inference from which of the two nanos columns is
     * null, because "we were told" and "we worked it out" are different claims
     * and a total that mixes them silently is the thing this whole table exists
     * to stop.
     */
    costSource: text("cost_source").notNull(),
    /**
     * **Our own arithmetic**, in nano-dollars — kept apart from
     * `credits_used_nanos` on purpose, so that column keeps meaning exactly
     * "credits OpenRouter deducted" and nothing else ever lands in it.
     */
    computedCostNanos: bigint("computed_cost_nanos", { mode: "number" }),
    /**
     * Which price table row did the arithmetic, as `checked/effective-from` —
     * so a figure computed today and one computed in December can be told apart
     * without guessing which prices were current. Null unless `computed`.
     */
    priceVersion: text("price_version"),
    /**
     * **Credits OpenRouter deducted**, in nano-dollars — and the name says
     * credits rather than cash on purpose. Their margin is a fee on *buying*
     * credits, not a per-token markup, so a per-row x1.055 would invent a
     * precision that can never match a bank statement.
     */
    /* **`bigint`, against this file's own two warnings about `int8`.** Those are
       right — node-pg hands `int8` back as a *string* — and the reason it is
       safe here is specific rather than general: `mode: "number"` makes Drizzle
       map it back through `Number()` on the way out, where `uploads.bytes` and
       `raw_sources.bytes` are read raw. `integer` is not an option either way:
       nano-dollars overflow `int4` at $2.15. `tests/store-ai-calls.test.ts`
       asserts a round-trip comes back a `number`, because "it should" is exactly
       the assumption those two comments exist to distrust. */
    creditsUsedNanos: bigint("credits_used_nanos", { mode: "number" }),
    /**
     * **What the inference itself was worth, and ONLY on a BYOK row.**
     *
     * Under BYOK OpenRouter's own charge is legitimately `0` because somebody
     * else's key was billed upstream, so this is where that call's real money
     * is. On every other row it is `null`.
     *
     * It was called `upstream_inference_nanos` until 2026-09-02 and was written
     * on **every** chat-wire call, where OpenRouter reports
     * `cost_details.upstream_inference_cost` equal to `cost` — the same money
     * twice. So `SUM(credits_used_nanos) + SUM(upstream_inference_nanos)` was
     * double the truth, and the only expression that got it right lived in JS,
     * in `totalRows` (src/store/ai-calls.ts). An auditor writing the obvious SQL
     * got $23.54 where the truth was $11.77.
     *
     * The name now carries the condition, and
     * [migration 20260902141103](../../drizzle/20260902141103_byok_upstream_nanos.sql) enforces it
     * with a CHECK, so the obvious SQL sum
     * `COALESCE(credits,0) + COALESCE(byok_upstream,0) + COALESCE(computed,0)`
     * is now the correct one. The next thing anybody writes against this table
     * is a per-owner monthly aggregate for Stripe, and it should not have to
     * know a rule that is not in the schema.
     */
    byokUpstreamNanos: bigint("byok_upstream_nanos", { mode: "number" }),
    isByok: boolean("is_byok"),
    /**
     * **`reported_`, because the two wires do not agree what an input token
     * is.** The Messages shape reports cache reads and writes outside it; the
     * chat shape reports them inside. Summed across both without reading `wire`
     * it counts nothing in particular, and a column called `input_tokens` is an
     * invitation to that sum.
     */
    reportedInputTokens: integer("reported_input_tokens"),
    outputTokens: integer("output_tokens"),
    cacheReadTokens: integer("cache_read_tokens"),
    cacheWriteTokens: integer("cache_write_tokens"),
    /** Priced at 1.25x and 2x input respectively, which is why one total will not do. */
    cacheWrite5mTokens: integer("cache_write_5m_tokens"),
    cacheWrite1hTokens: integer("cache_write_1h_tokens"),
    /** Inside `output_tokens`, never added to it. */
    reasoningTokens: integer("reasoning_tokens"),
    /** Billed per search and invisible to token arithmetic. */
    webSearches: integer("web_searches"),
    serviceTier: text("service_tier"),
    inferenceGeo: text("inference_geo"),

    /* ----------------------------------------------- live conversation -- */

    /**
     * **The realtime block — null on every row that is not a live conversation.**
     *
     * Explicit nullable columns rather than one JSON blob, per
     * docs/project/sql.md, and this is **not** a new pattern in this table: it
     * already carries `cache_write_5m_tokens` and `cache_write_1h_tokens` (the
     * Messages wire only), `service_tier` and `inference_geo` (Anthropic's own
     * fields) and `web_searches` (the chat wire only), each null on most rows.
     * A sibling table was the tempting alternative and that precedent settled
     * it — this follows the table's existing design rather than putting a second
     * shape beside it.
     *
     * **Why not the totals alone.** Audio input on `gpt-realtime-2.1` is $32 per
     * million tokens against $4 for text, and audio output $64 against $24. A
     * row holding only `reported_input_tokens` and `output_tokens` can be handed
     * a price once, by whoever wrote it, and can never be repriced or audited
     * afterwards. The splits are the whole point.
     *
     * Which session this call belongs to, and the thing that lets a `left join`
     * find sessions that reported nothing at all.
     */
    realtimeSessionId: uuid("realtime_session_id").references(() => realtimeSessions.id, {
      /* Billing history outlives everything, like `owner_id`. A session row is
         never deleted, so this only ever refuses a mistake. */
      onDelete: "restrict",
    }),
    /** OpenAI's `response.id`, or the transcribed item's id. Half the idempotency key. */
    providerEventId: text("provider_event_id"),
    /**
     * Which bill this row is, and the rest of the key: `response` or
     * `transcription` on a Realtime session, `voice` or `backend` on a
     * GPT-Live one. `RealtimeEventKind` in src/ai-spend.ts.
     */
    eventKind: text("event_kind"),
    /** `completed`, `cancelled`, `failed`, `incomplete` — kept verbatim. See `outcome`. */
    providerStatus: text("provider_status"),
    /** Inside `reported_input_tokens`, never added to it. $4/Mtok. */
    inputTextTokens: integer("input_text_tokens"),
    /** Inside `reported_input_tokens`. **$32/Mtok** — the expensive half of a conversation. */
    inputAudioTokens: integer("input_audio_tokens"),
    /**
     * Always zero today: `liveSession` in src/live.ts configures no image input.
     * Stored so that the day it stops being zero is a visible fact rather than a
     * silently mispriced row — there is no image rate in `REALTIME_PRICES` and
     * `acceptRealtimeUsage` refuses a report carrying one.
     */
    inputImageTokens: integer("input_image_tokens"),
    /**
     * `cached_tokens_details` — the text/audio split of `cache_read_tokens`,
     * which carries the parent total.
     *
     * Cached audio is $0.40/Mtok against $32 uncached, eighty times cheaper, so
     * a single cached total cannot be priced. This is the same argument that
     * produced `cache_write_5m_tokens` and `cache_write_1h_tokens` above.
     */
    cachedTextTokens: integer("cached_text_tokens"),
    cachedAudioTokens: integer("cached_audio_tokens"),
    /** Inside `output_tokens`. $24/Mtok. */
    outputTextTokens: integer("output_text_tokens"),
    /** Inside `output_tokens`. **$64/Mtok** — the most expensive number in this table. */
    outputAudioTokens: integer("output_audio_tokens"),
    /**
     * **Seconds of audio transcribed**, for the half of live conversation that
     * is not billed per token at all.
     *
     * `gpt-live-transcribe` is $0.017 per audio *minute*. A token-only row shape
     * could not price it, which is why the usage DTO is a discriminated union —
     * token detail **or** seconds — rather than one bag of optional counts.
     *
     * `double precision`, not an integer: the event reports a duration in
     * milliseconds and rounding every turn up or down to a whole second would
     * accumulate a real error over a twenty-minute conversation of short turns.
     */
    transcriptionSeconds: doublePrecision("transcription_seconds"),
    /**
     * **Seconds of a GPT-Live voice session this row bills for** — the positive
     * difference between two cumulative reports, at a per-minute rate.
     *
     * Its own column, not `transcription_seconds`: that one is audio a
     * *transcriber* wrote down, on another model's rate card, and a
     * `SUM(transcription_seconds)` that quietly included voice minutes would be
     * a figure about nothing. An integer because the provider reports whole
     * seconds. Set on `voice` rows and on no others — the check below.
     */
    voiceSeconds: integer("voice_seconds"),
    createdAt: createdAt(),
  },
  (t) => [
    /**
     * "What did this owner spend in August" — the query a spend limit would need.
     *
     * `.nullsFirst()` here and on `ai_calls_scope_started` below, since
     * 2026-10-07: both were made by hand as a bare `DESC` (drizzle/0021, 0023),
     * which is `NULLS FIRST`, and declared with a plain `.desc()`, which drizzle
     * reads as `NULLS LAST`. See `jobs_owner_created_idx`; the declaration
     * changed and the indexes did not
     * (drizzle/20261007013835_ledger_indexes_declared_as_made.sql runs nothing).
     */
    index("ai_calls_owner_started").on(t.ownerId, t.startedAt.desc().nullsFirst()),
    /** "What did this ingest cost", asked once per job at the end of it. */
    index("ai_calls_job").on(t.jobId),
    /** "What did this one collector cost" — author lookup rows join their run to the ledger by this key. */
    index("ai_calls_run").on(t.runId),
    /**
     * "What has this article cost, over its whole life" — the metadata page's
     * administrator section (src/store/ai-calls-spend-pg.ts § `belongsTo`).
     * The slug fallback in the same predicate rides `ai_calls_owner_started`.
     */
    index("ai_calls_article").on(t.articleId),
    /**
     * "What did the product cost, as opposed to the measuring of it" — the
     * split `npm run cost` leads with, because a bake-off's forty PDF pages
     * landing in the number Greg sets a price against is how a price gets set
     * wrong.
     */
    index("ai_calls_scope_started").on(t.scopeKind, t.startedAt.desc().nullsFirst()),
    /**
     * **The same report must not become two rows.**
     *
     * The browser posts each turn as it happens and retries what it did not see
     * acknowledged, so a dropped response — a request that succeeded and whose
     * `200` never arrived — is the ordinary case rather than the pathological
     * one. Double-counting is the direction that looks exactly like the thing
     * being measured, which is what makes it worth a constraint rather than a
     * check in TypeScript.
     *
     * `acceptRealtimeUsage` also derives the row's **primary key** from these
     * same three components, so the ordinary retry collides on `ai_calls.id`
     * and the existing `on conflict do nothing` absorbs it. This index is the
     * belt to that pair of braces: it holds even if the derivation is changed,
     * and it holds for anything writing this table that is not that function.
     *
     * Partial, because every non-realtime row has all three columns null and
     * `null` is not equal to `null` in a unique index — but a partial index says
     * what it means instead of relying on that, and it stays small.
     */
    uniqueIndex("ai_calls_realtime_event")
      .on(t.realtimeSessionId, t.providerEventId, t.eventKind)
      .where(sql`${t.realtimeSessionId} is not null`),
    /**
     * **The five below were written by hand in four migrations and were in the
     * database, and not in this file, until 2026-10-07**: drizzle/0023 (the
     * first, second and third), 0025 (the fourth), 20260902141103 (the fifth),
     * and 20260902150952, which widened the first to its third account.
     * Declaring them ran no SQL; see `jobs_queued_idx`. They are the ledger's
     * money rules, and tests/db-schema.test.ts holds each by what it refuses.
     *
     * Only three spellings each. A typo in either is a row that silently drops
     * out of whichever half of the report filters on it, and widening
     * `ProviderAccount` or `CostSource` in TypeScript is not enough without the
     * matching edit here.
     */
    check("ai_calls_provider_account_known", sql`${t.providerAccount} in ('openrouter', 'anthropic', 'openai')`),
    check("ai_calls_cost_source_known", sql`${t.costSource} in ('provider', 'computed', 'none')`),
    /**
     * **The two numbers are different claims and exactly one can be true of a
     * row**: `credits_used_nanos` is what OpenRouter deducted,
     * `computed_cost_nanos` is what we worked out because nobody could be
     * asked. A row carrying both would invite a reader to pick, and a `SUM` over
     * both would double-count.
     */
    check(
      "ai_calls_one_cost_source",
      sql`(${t.costSource} = 'provider' and ${t.creditsUsedNanos} is not null and ${t.computedCostNanos} is null)
          or (${t.costSource} = 'computed' and ${t.creditsUsedNanos} is null and ${t.computedCostNanos} is not null)
          or (${t.costSource} = 'none' and ${t.creditsUsedNanos} is null and ${t.computedCostNanos} is null)`,
    ),
    /** A computed figure without a version cannot be re-checked when a rate changes. */
    check(
      "ai_calls_price_version_iff_computed",
      sql`(${t.costSource} = 'computed' and ${t.priceVersion} is not null)
          or (${t.costSource} <> 'computed' and ${t.priceVersion} is null)`,
    ),
    /** The BYOK pocket: only a provider-priced, bring-your-own-key OpenRouter row has an upstream figure. */
    check(
      "ai_calls_byok_upstream_only",
      sql`${t.byokUpstreamNanos} is null
          or (${t.costSource} = 'provider' and ${t.isByok} is true and ${t.providerAccount} = 'openrouter')`,
    ),
    /**
     * **A realtime row is fully identified or it is not a realtime row.**
     *
     * The three parts of the idempotency key arrive or refuse together. Without
     * this a report missing its `response.id` would insert happily, sit outside
     * the unique index above because one of its columns is null, and be counted
     * again on the next retry — the exact failure the index exists to stop,
     * walking in through the gap the index cannot cover.
     */
    check(
      "ai_calls_realtime_identified",
      sql`(${t.realtimeSessionId} is null and ${t.providerEventId} is null and ${t.eventKind} is null)
          or (${t.realtimeSessionId} is not null and ${t.providerEventId} is not null and ${t.eventKind} is not null)`,
    ),
    check(
      "ai_calls_realtime_event_kind",
      sql`${t.eventKind} is null or ${t.eventKind} in ('response','transcription','voice','backend')`,
    ),
    /**
     * **`voice_seconds` is set on a `voice` row, positive, and on nothing
     * else.** `is not distinct from`, because `event_kind` is null on every row
     * that is not a live conversation and a CHECK passes on null — a plain `=`
     * would let a chat row carry voice seconds. A `voice` row implies a
     * realtime session (`ai_calls_realtime_identified`), so this also keeps the
     * column off every other wire.
     */
    check(
      "ai_calls_voice_seconds_on_voice_rows",
      sql`((${t.eventKind} is not distinct from 'voice') and ${t.voiceSeconds} is not null and ${t.voiceSeconds} > 0) or ((${t.eventKind} is distinct from 'voice') and ${t.voiceSeconds} is null)`,
    ),
    /**
     * **The modality columns belong to the realtime wire and nowhere else.**
     *
     * A `input_audio_tokens` on a chat-wire row would be a number nobody can
     * price — there is no audio rate for `claude-sonnet-5` — and, worse, it
     * would be summed by the first person to write `SUM(input_audio_tokens)`
     * for a voice-minutes figure. This is the same shape as
     * `ai_calls_byok_upstream_only` from the migration before it: the column's
     * name carries a condition, and the database is what keeps the condition
     * true. docs/project/sql.md § Get the database to do the work.
     */
    check(
      "ai_calls_realtime_columns_need_realtime_wire",
      sql`${t.wire} = 'realtime' or (
            ${t.realtimeSessionId} is null
            and ${t.providerStatus} is null
            and ${t.inputTextTokens} is null
            and ${t.inputAudioTokens} is null
            and ${t.inputImageTokens} is null
            and ${t.cachedTextTokens} is null
            and ${t.cachedAudioTokens} is null
            and ${t.outputTextTokens} is null
            and ${t.outputAudioTokens} is null
            and ${t.transcriptionSeconds} is null
          )`,
    ),
    /**
     * **`duration_ms` may only be null on a realtime row**, which is the whole
     * of the licence the `NOT NULL` was dropped for.
     *
     * Dropping a `NOT NULL` widens what every *other* writer may do too, and the
     * two gateways always know how long their own request took. Without this,
     * the day one of them stops passing a duration is a day nothing goes red.
     */
    check(
      "ai_calls_duration_known_off_realtime",
      sql`${t.durationMs} is not null or ${t.wire} = 'realtime'`,
    ),
    /**
     * **A cost is never negative.**
     *
     * Cheap, and it earns its place because of the direction the failure runs.
     * A missing cost is loud — `cost_source: 'none'` is counted and printed by
     * `npm run cost` as "short by an unknown amount". A *negative* one is
     * silent and worse than missing: every reader of this table sums a column,
     * so a negative row quietly pays for somebody else's, and the total stays
     * plausible while being wrong in the direction that flatters a price.
     *
     * It is not hypothetical. `computed_cost_nanos` is the one figure this repo
     * works out itself, by subtracting cached tokens from their modality total
     * and multiplying by a rate — and on 2026-09-03 GPT Sol produced a browser
     * report that made that subtraction go negative and wrote a row claiming
     * minus $0.0032. `parseRealtimeUsage` in src/live.ts now refuses the report
     * that caused it; this is the belt to that pair of braces, and it holds for
     * arithmetic nobody has written yet.
     *
     * All three pockets, not only the computed one: `totalRows()` and the
     * per-owner SQL add `COALESCE` of all three, so a negative in any of them
     * has the same effect on the number Greg sets a price against. Neither
     * provider figure has ever been negative — OpenRouter bills, it does not
     * refund through this column — so this constrains nothing that happens
     * today, which is exactly when a constraint is cheap to add.
     */
    /**
     * The two phases, and nothing else. Passes on null, which is every row that
     * did not fail and every row from before the column.
     */
    check(
      "ai_calls_failure_phase_known",
      sql`${t.failurePhase} is null or ${t.failurePhase} in ('before_answer','mid_answer')`,
    ),
    check(
      "ai_calls_costs_not_negative",
      sql`(${t.creditsUsedNanos} is null or ${t.creditsUsedNanos} >= 0)
          and (${t.byokUpstreamNanos} is null or ${t.byokUpstreamNanos} >= 0)
          and (${t.computedCostNanos} is null or ${t.computedCostNanos} >= 0)`,
    ),
  ],
);

/* ------------------------------------------------------------------ chat -- */

/**
 * One conversation about one article. Reader state, so it hangs off the
 * ARTICLE and not off a revision — a re-extraction must not delete a
 * conversation, for the same reason it must not delete a comment.
 *
 * Keyed `(article_id, id)` like comments, because thread ids are minted per
 * article by the same `mintId()` and are not promised to be globally unique.
 */
export const chatThreads = spideryarn.table(
  "chat_threads",
  {
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    id: text("id").notNull(),
    /** `auth.users(id)`. FK in the custom migration. */
    ownerId: uuid("owner_id").notNull(),
    /** Derived from the reader's first message rather than demanded up front. */
    title: text("title").notNull(),
    createdAt: createdAt(),
    /** Bumped on every stored message, so the list can show recent first. */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * When the reader last renamed this conversation. Null means never (the
     * title is still the one derived from the first message, or the one an
     * edit of that message re-derived), or before 2026-10-03. **Not
     * `updated_at`**: the panel sorts by that, and a rename must not jump a
     * conversation to the top. Stored, not shown (plan 261003j).
     */
    renamedAt: timestamp("renamed_at", { withTimezone: true }),
    /**
     * **One line saying what this conversation covered**, written by a small
     * model after each finished answer (src/chat-gist.ts, plan 261008e). Read
     * by the model in the reader's *other* conversations, beside the title, so
     * a new one can see what an earlier one already said. Never the title: the
     * reader's title and renames are untouched. Shown on screen since plan
     * 261010s, on the mark of the item a chat was started from.
     * Null until the first gist, and whenever the last attempt failed before
     * any succeeded.
     */
    gist: text("gist"),
    /** When `gist` was written. Store when it happened. */
    gistAt: timestamp("gist_at", { withTimezone: true }),
    /**
     * **When this guide conversation started a mode by itself**, the one time it
     * may (plan docs/plans/261019p-guide-chat-plainer.md § Stage 2b, Greg's
     * reply to q-y4p2ct). Claimed atomically at the press, `… WHERE
     * mode_prepared_at IS NULL`, so two tabs, a retry or an edit cannot start a
     * second (src/store/pg-chat.ts § `claimModePreparation`). Null: none yet, or
     * any other kind of conversation. A reader's own press of *Get … ready*
     * claims nothing.
     */
    modePreparedAt: timestamp("mode_prepared_at", { withTimezone: true }),

    /**
     * **The passage this conversation was started from**, as three columns.
     *
     * A selection in the prose sets all three; a paragraph's chat button sets
     * only the block; an ordinary chat sets none. See `ChatAnchor` in
     * src/types.ts for why that is a union there and not three optional fields.
     *
     * **Points at the IDENTITY**, exactly as `comments.blockId` does, and the
     * plan this came from argued against that key on a premise that was simply
     * false: a re-extraction replaces *revision blocks*, and identities are
     * never deleted (see `blockIdentities` above). Pointing here is the whole
     * reason a comment survives losing its paragraph, and a conversation has
     * strictly more to lose than a comment does. Hence no `on delete set null`
     * — there is no delete to react to.
     *
     * Written **on insert only**: `upsertThread`'s conflict clause does not
     * name them, for the same reason it does not name `created_at`.
     */
    anchorBlockId: text("anchor_block_id"),
    anchorQuote: text("anchor_quote"),
    anchorStart: integer("anchor_start"),

    /**
     * A question about the article, or the reader saying what they took from
     * it — which chooses the system prompt the whole conversation is answered
     * with. See docs/plans/260827ah-review-mode.md.
     *
     * **Written on insert only**, and `upsertThread`'s conflict clause does not
     * name it, for a sharper version of the reason it does not name the anchor
     * columns: every later turn of a Learn thread comes through that upsert,
     * so a stale tab sending `kind: "chat"` would turn a Learn thread into a
     * chat on its second question. The prompt would change, the list tag would
     * change, and the transcript would still read as one conversation.
     *
     * `default 'chat'` is what makes the original migration additive: every
     * thread that existed before the mode is a chat, and no backfill was needed.
     *
     * **The second value was `'review'` until 2026-09-01**, when the mode was
     * renamed to Remember. `drizzle-kit generate` cannot see a data movement,
     * so drizzle/0048_rename_review_thread_kind.sql was hand-completed: DROP
     * the constraint, UPDATE the rows, then re-ADD it. Re-adding a narrowed
     * CHECK validates it against the rows already there, so the order is the
     * whole point — the other order passes on an empty container and fails
     * wherever there is history.
     * docs/plans/260901d-rename-review-mode-to-remember-mode-everywhere.md.
     *
     * **This note used to say `generate` cannot see a check expression. It
     * does now.** The installed drizzle-kit wrote the drop and re-add of two
     * changed CHECKs by itself in
     * drizzle/20261005203554_chat_thread_origin_lens.sql. So a changed CHECK
     * is generated and then read, never hand-written beside the generated
     * one. What it still cannot write is the UPDATE between the two.
     *
     * **And `'remember'` until 2026-10-06**, a day after the reader's word for
     * the mode became Learn. The same move, hand-completed the same way, and
     * the one-per-article index went with it (dropped and created, because a
     * partial index's predicate cannot be altered):
     * drizzle/20261006035355_rename_remember_thread_kind_to_learn.sql,
     * docs/plans/261006a-remember-identifiers-become-learn-all-the-way-down.md.
     *
     * **The third value, `'candidates'`, arrived on 2026-09-01** with Referee
     * mode's fourth sub-mode — drizzle/0050_candidates_thread_kind.sql. That one
     * is the *safe* direction of the same move: every row already in the table
     * satisfies a wider CHECK, so the drop and the re-add need nothing between
     * them and the migration cannot fail on history. The order still matters for
     * the reason above, which is why it is spelled out there and not repeated
     * here.
     */
    kind: text("kind").notNull().default("chat"),

    /**
     * **Where the conversation was started from, when that was an item in
     * another mode** — `ThreadOrigin` in src/types.ts, as seven columns
     * (docs/project/sql.md: columns over JSON). All null for every other
     * thread. Plan docs/plans/261005i-chats-started-from-a-mode-a-thread-remembers-where-it-began.md, D1.
     *
     * - `origin_mode`: which mode. `reception` (a lens), `sources-claims` (a
     *   claim), `glossary`, `bibliography`, `ideas` and `cite-check` (a
     *   citation's *Does it say that?*: a work id, its citing block and the
     *   title, plan 261024m), `quiz`, `situate`, `sources-digest` and
     *   `summary` (the digest or a paragraph of it, and a summary level, plan
     *   261030b) are written. `citations` (a cited work) and `debate` (a claim or a
     *   lens) are origins as written before 2026-10-09 (plan 261009w): still
     *   admitted, never written now, and read as `bibliography`, and by shape
     *   as `sources-claims` or `reception`, by `originFromColumns`
     *   (src/thread-origin.ts). The contract migration rewrites those rows and
     *   narrows the CHECKs below.
     * - `origin_item_id`: the item's id where it has a durable one (a glossary
     *   entry, a cited work, a literature-search finding, a digest or a
     *   summary level). Null for a claim,
     *   which has none. Never dereferenced, and no foreign key: the entry may
     *   be regenerated away.
     * - `origin_block_id`: the block the item sits in. Points at the identity,
     *   like `anchor_block_id`, so it survives a re-extraction.
     * - `origin_quote`: the item's own words when the chat started: a claim's
     *   words, or a glossary entry's, cited work's or finding's name. Article
     *   prose or a model's: never logged.
     * - `origin_lens`: the angle the reader typed to look at the debate from
     *   (`LensOrigin`; plan 261005k, A). The reader's words: never logged. A
     *   `reception` origin has this and a `sources-claims` origin a block and a
     *   quote; an old `debate` origin has one or the other, never both.
     * - `origin_batch_id` and `origin_attempt_id`: a `quiz` origin's batch and
     *   the `quiz_attempts` row it is about (`QuizOrigin`; plan 261024i,
     *   stage 2). Its question id is `origin_item_id` and its question
     *   `origin_quote`. Null on every other mode
     *   (`chat_threads_origin_quiz_only`), and held to the attempt by
     *   `chat_threads_origin_quiz_attempt_fk`.
     *
     * Written **on insert only**, like the anchor and the kind:
     * `upsertThread`'s conflict clause does not name them.
     */
    originMode: text("origin_mode"),
    originItemId: text("origin_item_id"),
    originBlockId: text("origin_block_id"),
    originQuote: text("origin_quote"),
    originLens: text("origin_lens"),
    originBatchId: text("origin_batch_id"),
    originAttemptId: uuid("origin_attempt_id"),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.id] }),
    check("chat_threads_id_format", sql`${t.id} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX}'`)}`),
    /* A quote is meaningless without the block it sits in. */
    check(
      "chat_threads_anchor_quote_needs_block",
      sql`${t.anchorQuote} is null or ${t.anchorBlockId} is not null`,
    ),
    /* Both or neither. Half an anchor is a mark drawn a few characters to the
       left of the words it belongs to — wrong, and wrong in a way that looks
       like a styling glitch. Same rule, same reason, as
       `chat_messages_attempt_both`. */
    check(
      "chat_threads_anchor_both",
      sql`(${t.anchorQuote} is null) = (${t.anchorStart} is null)`,
    ),
    check(
      "chat_threads_anchor_start",
      sql`${t.anchorStart} is null or ${t.anchorStart} >= 0`,
    ),
    /* These checks are necessary and nowhere near sufficient, which is worth
       saying next to them: a malformed id, an empty quote, an offset past the
       end of the block, and a quote that is not the text at that offset all
       pass every one of them. Format and existence are the foreign key's job;
       the rest is route validation against the rendered block. */
    foreignKey({
      name: "chat_threads_anchor_identity_fk",
      columns: [t.articleId, t.anchorBlockId],
      foreignColumns: [blockIdentities.articleId, blockIdentities.blockId],
    }),
    /* `tutorial` until 2026-10-20, when Tutorial was folded into Recall:
       drizzle/20261020063618_fold_tutorial_into_recall.sql. */
    check("chat_threads_kind", sql`${t.kind} in ('chat','learn','candidates','explore','guide')`),
    /* The origin's shapes, the same ones `ThreadOrigin` allows. The list of
       modes is wider than the union on purpose: the later callers are named
       in the plan, and widening a CHECK is a migration each time. Necessary
       and not sufficient, like the anchor's: the route checks the block is the
       article's and the quote is not empty. */
    check(
      "chat_threads_origin_mode",
      sql`${t.originMode} is null or ${t.originMode} in ('debate','reception','sources-claims','summary','glossary','citations','bibliography','ideas','quiz','cite-check','situate','sources-digest')`,
    ),
    /* No mode, no origin: the original four shape columns mean nothing
       without it. The two Quiz columns have their own null-safe check below. */
    check(
      "chat_threads_origin_none",
      sql`${t.originMode} is not null or (${t.originItemId} is null and ${t.originBlockId} is null and ${t.originQuote} is null and ${t.originLens} is null)`,
    ),
    /* A `debate` origin, as written before 2026-10-09, is one of two shapes
       and never a mix: a claim (a block and its words, no lens) or a lens (no
       block, no words). Neither has an id. The mapper reads anything else as no
       origin, so the database must not hold it (plan 261005k's review, F7).
       Plan 261009w split it in two, the next two checks; this one goes with
       the contract migration, which rewrites the old rows. */
    check(
      "chat_threads_origin_debate",
      sql`${t.originMode} is distinct from 'debate' or (${t.originItemId} is null and ((${t.originBlockId} is not null and ${t.originQuote} is not null and ${t.originLens} is null) or (${t.originBlockId} is null and ${t.originQuote} is null and ${t.originLens} is not null)))`,
    ),
    /* Reception's lens: the angle the reader typed, no block, no words, no id. */
    check(
      "chat_threads_origin_reception",
      sql`${t.originMode} is distinct from 'reception' or (${t.originItemId} is null and ${t.originBlockId} is null and ${t.originQuote} is null and ${t.originLens} is not null)`,
    ),
    /* A claim in Sources › Claims: the block and its words, no lens, no id. */
    check(
      "chat_threads_origin_sources_claims",
      sql`${t.originMode} is distinct from 'sources-claims' or (${t.originItemId} is null and ${t.originBlockId} is not null and ${t.originQuote} is not null and ${t.originLens} is null)`,
    ),
    /* A glossary entry, a cited work, an idea or a literature-search finding
       is an id and a snapshot of its name, with no block and no lens (plan
       261006d, D2; the idea is plan 261009k, the finding plan 261025h, the
       digest and a summary level plan 261030b). Spelled null-safe: a row with no mode, or another mode, passes
       without the last arm being read. */
    check(
      "chat_threads_origin_item",
      sql`${t.originMode} is null or ${t.originMode} not in ('glossary','citations','bibliography','ideas','situate','sources-digest','summary') or (${t.originItemId} is not null and ${t.originQuote} is not null and ${t.originBlockId} is null and ${t.originLens} is null)`,
    ),
    /* The digest's id, or one paragraph's: `SOURCES_DIGEST_ITEM_ID` in
       src/types.ts, the same pattern (plan 261030b). Null-safe: another mode
       passes, and a null id is the item check's to refuse. */
    check(
      "chat_threads_origin_sources_digest",
      sql`${t.originMode} is distinct from 'sources-digest' or ${t.originItemId} ~ '^sd-[0-9]{14,17}(-p[1-9][0-9]{0,2})?$'`,
    ),
    /* A citation's *Does it say that?*: the cited work's id, the citing block,
       and the work's title as a snapshot; no lens (plan 261024m). The item
       check above does not name this mode, so it passes there. Null-safe like
       its neighbours. */
    check(
      "chat_threads_origin_cite_check",
      sql`${t.originMode} is distinct from 'cite-check' or (${t.originItemId} is not null and ${t.originBlockId} is not null and ${t.originQuote} is not null and ${t.originLens} is null)`,
    ),
    /* A mark in Learn › Quiz: the question's id and words, its batch, and the
       attempt it is about; no block, no lens (plan 261024i, stage 2). */
    check(
      "chat_threads_origin_quiz",
      sql`${t.originMode} is distinct from 'quiz' or (${t.originItemId} is not null and ${t.originQuote} is not null and ${t.originBatchId} is not null and ${t.originAttemptId} is not null and ${t.originBlockId} is null and ${t.originLens} is null)`,
    ),
    /* And only a quiz origin names a batch or an attempt. A null mode is not
       `quiz`, so this also covers "no mode, no origin". */
    check(
      "chat_threads_origin_quiz_only",
      /* `is not distinct from`, not `=`: with no mode, `= 'quiz'` is null,
         and a CHECK that is null passes, so a batch with no mode got in. */
      sql`(${t.originBatchId} is null and ${t.originAttemptId} is null) or ${t.originMode} is not distinct from 'quiz'`,
    ),
    /* **The mark, with its batch and question, on this article** — so the
       copies the row keeps for the way back cannot disagree with the attempt.
       MATCH SIMPLE, so a row with these null (every other origin) is not
       checked. No `on delete`: an attempt goes only with its article, whose
       cascade takes the thread in the same statement, or in a transfer, which
       deletes `chat_threads` before `quiz_attempts` (`READER_STATE`,
       src/admin-articles.ts). A delete of a discussed attempt alone is
       refused, and that is the point. */
    foreignKey({
      name: "chat_threads_origin_quiz_attempt_fk",
      columns: [t.articleId, t.originAttemptId, t.originBatchId, t.originItemId],
      foreignColumns: [quizAttempts.articleId, quizAttempts.id, quizAttempts.batchId, quizAttempts.questionId],
    }),
    /* A summary level's id: `SUMMARY_ITEM_ID` in src/types.ts (plan
       261030b). Until that plan `summary` was reserved with no shape, and
       this check refused every shape column (plan 261009k, GPT Sol's F8); the
       item check above now requires the id and the quote, and this one their
       form. Null-safe, like the digest's. */
    check(
      "chat_threads_origin_summary",
      sql`${t.originMode} is distinct from 'summary' or ${t.originItemId} ~ '^ss-(brief|fuller)-[0-9]{14,17}$'`,
    ),
    /* Only Reception takes a lens (and `debate`, its word before plan 261009w,
       until the contract migration rewrites those rows and renames this). */
    check(
      "chat_threads_origin_lens_debate_only",
      sql`${t.originLens} is null or ${t.originMode} in ('reception','debate')`,
    ),
    /* Only a chat is started from an item; the other kinds are about the
       whole article. */
    check("chat_threads_origin_chat_only", sql`${t.originMode} is null or ${t.kind} = 'chat'`),
    foreignKey({
      name: "chat_threads_origin_identity_fk",
      columns: [t.articleId, t.originBlockId],
      foreignColumns: [blockIdentities.articleId, blockIdentities.blockId],
    }),
    /**
     * **One Learn thread per article.** Learn is its own single
     * conversation, not a list. On `article_id` alone: an article has one owner
     * and the server resolves threads per article, so an owner column here
     * would claim a per-reader rule nothing else enforces.
     *
     * The client mints thread ids, so a stale tab can still ask for a second
     * one; `targetOf` in src/chat.ts points that turn at the existing thread
     * before it reaches this index. The migration that created it folded any
     * existing duplicates first, by hand — `drizzle-kit generate` cannot see a
     * data movement, the 0048 trap. drizzle/20261001143901_remember_one_thread.sql,
     * docs/plans/261001m-remember-is-its-own-single-thread.md.
     *
     * `chat_threads_one_remember`, over `kind = 'remember'`, until 2026-10-06:
     * drizzle/20261006035355_rename_remember_thread_kind_to_learn.sql.
     *
     * `chat_threads_one_tutorial` guarded the Tutorial thread the same way
     * until 2026-10-20, when Tutorial was folded into Recall and its threads
     * into this one: drizzle/20261020063618_fold_tutorial_into_recall.sql,
     * docs/plans/261020m-recall-and-tutorial-become-one-recall.md.
     */
    uniqueIndex("chat_threads_one_learn")
      .on(t.articleId)
      .where(sql`${t.kind} = 'learn'`),
    /**
     * **One Explore thread per article**, one of Learn's sub-modes: the same
     * reason, the same fallback, and again no fold, because no Explore thread
     * existed before the index. docs/plans/261003l-reader-notes-chat-tool-and-explore-sub-mode-of-remember.md.
     */
    uniqueIndex("chat_threads_one_explore")
      .on(t.articleId)
      .where(sql`${t.kind} = 'explore'`),
    /**
     * **One guide per article**: the conversation about how to read this
     * piece, opened in the Chat band. The same reason, the same fallback
     * (`targetOf`), and no fold, because no guide thread existed before the
     * index. docs/plans/261007j-the-guide-a-conversation-about-how-to-read-this.md.
     */
    uniqueIndex("chat_threads_one_guide")
      .on(t.articleId)
      .where(sql`${t.kind} = 'guide'`),
    /**
     * **One *Does it say that?* chat per cited work and citing paragraph**
     * (plan docs/plans/261024m-citation-card-streams-a-note-on-what-this-paragraph-cites-the-work-for.md,
     * GPT Sol's C1). Two tabs resting on the same citation at once must not
     * buy two Opus turns. The backstop, not the first line: the route refuses
     * a second with a 409 carrying the first's id, and `withTurn` decides it
     * again under the article row lock; a violation that still reaches here is
     * translated by name into the same refusal (`pgChatStore.begin`), never a
     * 500. Deleting the chat frees the key. On `article_id`, like the
     * single-thread indexes above: the server resolves threads per article.
     */
    uniqueIndex("chat_threads_one_cite_check")
      .on(t.articleId, t.originItemId, t.originBlockId)
      .where(sql`${t.originMode} = 'cite-check'`),
    /**
     * The thread list, newest first — what the chat panel opens with. Made by
     * hand in drizzle/0003_reader_state_owner_fks.sql and declared here on
     * 2026-10-07, with no SQL run; see `jobs_queued_idx`.
     */
    index("chat_threads_article_updated_idx").on(t.articleId, t.updatedAt.desc().nullsFirst()),
  ],
);

/**
 * **The owner's added Skim briefs** — one sentence each, *what are you
 * skimming for?*, and the route planned for it.
 * docs/plans/261027d-several-skim-briefs-per-article-and-a-picker-between-them.md
 * (report `spya-xyje0z`).
 *
 * The default brief is not here: it is the reader profile plus the article's
 * *why you're reading*, and its route stays `article_revisions.skim`. A row
 * here is planned from the profile with `brief` **in place of** that purpose
 * (`renderProfile({ profile, purpose: brief })`), by a `skim` job carrying
 * `Job.skimBrief`, which writes `skim` on this row and nowhere else.
 *
 * Modelled on `chat_threads`: keyed `(article_id, id)`, the id minted by the
 * client in the house format, deleted with the article, and owner-only through
 * the article (src/store/pg-skim-briefs.ts). **Reader state with the reader's
 * own words**: a transfer deletes it and an unattended voucher transfer is
 * refused while one exists (src/admin-articles.ts § `READER_STATE`). At most
 * `SKIM_BRIEFS_MAX` per article, enforced in the store under the article lock.
 *
 * Never log `brief`: it is the reader's own words (docs/project/logging.md).
 */
export const skimBriefs = spideryarn.table(
  "skim_briefs",
  {
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    id: text("id").notNull(),
    /** The reader's sentence. Also its name in the picker. */
    brief: text("brief").notNull(),
    /**
     * The route planned for it — the `Skim` artefact, stamp inside it
     * (`sourceHash`, `profileHash`, `version`, `generatedAt`) as on the
     * revision's column. Null until planned. Not tied to a revision, as the
     * default's route survives re-extraction (plan review: brief text stays on
     * the article); freshness compares its stamp against the article now.
     */
    skim: jsonb("skim").$type<Skim>(),
    /**
     * The profile-changed notice the owner sent away for this route, as
     * `profileNoticeKey(generatedAt, profileHash)` (src/skim.ts) — the
     * default's `articles.skim_profile_notice_dismissed_for`, per brief.
     */
    profileNoticeDismissedFor: text("profile_notice_dismissed_for"),
    profileNoticeDismissedAt: timestamp("profile_notice_dismissed_at", { withTimezone: true }),
    createdAt: createdAt(),
    /** When the sentence was last written: on create, and on every edit. */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** When `skim` was last written by a finished job. Null until then. */
    plannedAt: timestamp("planned_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.id] }),
    check("skim_briefs_id_format", sql`${t.id} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX}'`)}`),
    /* 600 is `MAX_PURPOSE_CHARS` (src/types.ts), written out because this file
       may import nothing but its leaves (tests/public-imports.test.ts);
       tests/skim-briefs-pg.test.ts holds the two to one number. */
    check(
      "skim_briefs_brief_length",
      sql`length(btrim(${t.brief})) > 0 and length(${t.brief}) <= 600`,
    ),
    /* A route and when it was planned arrive together. */
    check("skim_briefs_planned_both", sql`(${t.skim} is null) = (${t.plannedAt} is null)`),
  ],
);

/**
 * One turn of a conversation. **A row, not an element of a JSONB array**, and
 * this is the clearest "a feature owns a row" in the codebase: a message is
 * individually created, retried, edited and stopped.
 *
 * `ordinal` IS conversation order, written from the array index — for exactly
 * the reason `revisionBlocks.ordinal` exists. `createdAt` cannot do the job:
 * a user turn and the pending assistant turn that answers it are written
 * together and collide within the millisecond. It is also what makes "editing a
 * question discards every turn after it" a `delete where ordinal > n` rather
 * than a scan.
 *
 * **No foreign key from the block ids this message cites**, and that is
 * deliberate. Those ids live inside prose, and they are the *model's claims*
 * about blocks rather than an anchor our code wrote. `src/web/ChatPanel.tsx`
 * already renders a citation the article does not have as plain text rather
 * than a chip. An FK would turn a wrong id into a rejected write that loses the
 * whole answer — the failure shape the summaries' partial salvage exists to
 * prevent. Contrast `comments`, whose `blockId` IS the anchor and IS keyed.
 */
export const chatMessages = spideryarn.table(
  "chat_messages",
  {
    articleId: uuid("article_id").notNull(),
    threadId: text("thread_id").notNull(),
    id: text("id").notNull(),
    ordinal: integer("ordinal").notNull(),
    role: text("role").notNull(),
    text: text("text").notNull(),
    /** Written before the model is called, so a crash leaves a visible unfinished turn. */
    status: text("status").notNull(),
    citations: jsonb("citations").$type<Citation[]>(),
    /** How many web searches it ran. 0 means it answered from the article. */
    searches: integer("searches"),
    /**
     * The tools this answer ran, in order — see docs/project/chat-tools.md.
     *
     * `jsonb` rather than a `chat_message_tools` table, and that is the same
     * call `citations` above made: a run is read only ever as *the whole list
     * for one message*, never queried across messages, never joined to, never
     * ordered by anything but its own position. A table would buy a foreign key
     * over data nothing else references and cost a join on every read.
     *
     * Null, not `[]`, when the answer used none — matching the filesystem store,
     * which omits the key. The two have to agree byte for byte or
     * tests/store-roundtrip.test.ts fails, which is exactly how this column came
     * to exist: chat grew tools, `chat.json` grew the field, and the Postgres
     * store dropped it silently on the way through.
     */
    tools: jsonb("tools").$type<ToolRun[]>(),
    model: text("model"),
    /**
     * **How hard the model was asked to think for this answer** — the
     * `reasoning.effort` we sent (`low`…`max`, `none`), or `default` when we
     * sent none and the model thought as much as it likes. Null on every row
     * written before 2026-10-08 and on a spoken answer, which has no effort of
     * ours: "not recorded", never guessed. Stamped from `wireEffort`
     * (src/ai-call.ts), the function that decides what goes on the wire, so
     * the two cannot disagree. Stored rather than worked out from `model` when
     * read, because the decision table changes and an old answer must keep
     * saying what it was given. A thread's (i) shows it (spya-pd9fnc; plan
     * 261008c § 2).
     */
    effort: text("effort").$type<AnswerEffort>(),
    error: text("error"),
    /**
     * The reader pressed stop, so this answer is short on purpose.
     *
     * A flag rather than a fourth status, and the distinction is the whole
     * point: a stopped answer is `done`. Nothing went wrong, so it must not
     * render as a failure, be swept, or be retried — but it does need to say
     * so, because an answer ending mid-sentence reads exactly like a bug.
     */
    stopped: boolean("stopped").notNull().default(false),
    /**
     * **The model's token ceiling cut this answer off.** `stopped`'s opposite:
     * nobody asked for it to end here, so the panel says so as a failure and
     * offers the retry (`ChatMessage.truncated`, src/types.ts).
     *
     * A column because the flag outlived only the tab that watched it arrive
     * until 2026-10-09: the route sent it and `finish` dropped it, so a reload
     * showed a cut-off answer as a whole one.
     * docs/postmortems/261009h-a-flag-the-store-did-not-keep.md.
     */
    truncated: boolean("truncated").notNull().default(false),
    /**
     * **Passages a spoken answer pointed at instead of citing in words.**
     *
     * `jsonb` and nullable, for exactly the reasons `tools` above gives at
     * length: read only as the whole list for one message, never queried
     * across messages, never joined to. Null — not `[]` — when the answer
     * pointed at nothing, because the filesystem store omits the key and
     * tests/store-roundtrip.test.ts compares the two byte for byte. That test
     * is how `tools` was caught going missing, and this column is the same
     * shape of thing arriving by the same door.
     *
     * See `ChatMessage.passages` in src/types.ts for why this is not folded
     * into `citations` and not spliced into the text.
     */
    passages: jsonb("passages").$type<{ blockIds: string[]; why: string }[]>(),
    /**
     * **The reader talked over this answer, so it may contain words nobody
     * heard.**
     *
     * Beside `stopped` and shaped like it — `notNull().default(false)`, so
     * every existing row reads as "not interrupted", which is true of all of
     * them. The two flags mean opposite things about history: a stopped
     * answer's text is what the reader read and is kept; this one's tail is
     * words the realtime server generated and then truncated out of the audio,
     * so `recentHistory` in src/converse.ts drops the pair.
     */
    interrupted: boolean("interrupted").notNull().default(false),
    /** When the reader last rewrote this. User turns only; the old text is not kept. */
    editedAt: timestamp("edited_at", { withTimezone: true }),
    /**
     * Which stance produced this answer — **legacy, read-only**. Learn
     * answers written before 2026-10-02 may carry one; new turns and retries
     * write null now that Recall has one adaptive voice. The column remains so
     * exports preserve real historic rows without a destructive migration.
     */
    stance: text("stance"),
    /**
     * **The reader pressed the "?" beside a paragraph rather than typing.**
     * User rows only.
     *
     * Report 1R's metadata, and a column of its own rather than a fourth
     * `chat_threads.kind` — the refusal that keeps a help conversation an
     * ordinary anchored chat, and therefore keeps every mark the reading view
     * draws a chat. See `ChatMessage.help` in src/types.ts for why it is on the
     * message rather than on the thread; the short version is that a retry has
     * to inherit it, and a thread-level flag would have had to be refused.
     *
     * `notNull().default(false)`, shaped like `stopped` and `interrupted` beside
     * it, so every existing row reads as "not a help press" — which is true of
     * all of them except the "?" presses of 2026-09-04..05. Those are **not**
     * backfilled: the only way to find them is to match stored question text
     * against two historical wordings, and that is a heuristic rewrite of real
     * readers' rows. The preflight `SELECT` and the exact `UPDATE` are Greg's to
     * run or refuse. docs/plans/260905c-gutter-comment-chip-explanation-metadata-and-prompt.md.
     */
    help: boolean("help").notNull().default(false),
    /**
     * **How this message was made** — `ChatMessage.modality` in src/types.ts
     * (report spya-z30x5n). Nullable, null meaning "not recorded": every row
     * before 2026-10-11, and a question that did not come through the composer.
     * Not backfilled: old spoken answers are found exactly by `model`, and the
     * query is in docs/project/live-conversation.md.
     */
    modality: text("modality").$type<MessageModality>(),
    createdAt: createdAt(),

    /**
     * **Which attempt is producing this answer.** Same rule, same reason, as
     * `search_runs` — see the long note there.
     *
     * Chat needs it *more*, not less. A retry keeps the message id, because
     * that is what makes it a retry rather than a new turn: everything already
     * pointing at the answer goes on pointing at it. So identity cannot be the
     * fence. Process A starts an answer, process B's sweep buries it, the
     * reader retries into the same row, A's model call returns — and a finish
     * matching on `(article, thread, message)` writes the dead answer over the
     * live one while the reader watches.
     *
     * Null on a finished message, and on every imported one: `chat.json` never
     * recorded an attempt.
     */
    attemptId: text("attempt_id"),
    attemptStartedAt: timestamp("attempt_started_at", { withTimezone: true }),
    /**
     * **When this message stopped being `pending`.** For a model's reply: the
     * answer landed, failed or was stopped (the fenced `finish`), or the sweep
     * declared it abandoned. Null while `pending` — a retry nulls it — and on a
     * row written before 2026-10-03.
     *
     * **A row that is born complete takes its own `created_at`**: the reader's
     * question, and both halves of a spoken exchange (`appendSpoken`), are
     * whole when they are inserted. That is one rule for every insert —
     * "pending is null, anything else finished when it was written" — rather
     * than a second meaning of null for user rows. An edit of a question is
     * `edited_at`, and does not move this.
     *
     * `attempt_started_at` cannot stand in: it is nulled at finish. Stored, not
     * shown (plan 261003j).
     */
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    /**
     * **When the reader first pressed Hint under this answer.** Assistant rows
     * of Recall threads only; see `ChatMessage.hintOpenedAt` in src/types.ts.
     *
     * Set once, by `markHintOpened` in src/store/pg-chat.ts, and only while the
     * stored answer still carries the hint the reader pressed. A retry reuses
     * the row for a new answer, so it nulls this.
     */
    hintOpenedAt: timestamp("hint_opened_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.threadId, t.id] }),
    /* Both columns or neither: half an attempt is a message that can never be
       swept (no age) or never be finished (no id), and both end as a spinner
       nobody can clear. */
    check(
      "chat_messages_attempt_both",
      sql`(${t.attemptId} is null) = (${t.attemptStartedAt} is null)`,
    ),
    /* The rule (one message per position in a thread) and also the index a
       thread's messages are read through, in order. It had a non-unique twin on
       the same three columns, `chat_messages_thread_ordinal_idx`, from the
       migration after the one that made this; that was dropped on 2026-10-07,
       and tests/db-schema.test.ts refuses the next such pair on any table. */
    unique("chat_messages_thread_ordinal").on(t.articleId, t.threadId, t.ordinal),
    check("chat_messages_role", sql`${t.role} in ('user','assistant')`),
    check("chat_messages_status", sql`${t.status} in ('pending','done','error')`),
    check("chat_messages_ordinal", sql`${t.ordinal} >= 0`),
    check(
      "chat_messages_stance",
      sql`${t.stance} is null or ${t.stance} in ('balanced','respond','socratic','signposts')`,
    ),
    /* Historic stances described model answers, so only assistant rows may carry
       one. The constraint stays with the legacy column. */
    check(
      "chat_messages_stance_assistant_only",
      sql`${t.stance} is null or ${t.role} = 'assistant'`,
    ),
    /* The mirror of the rule above it, and there for the same reason: `help`
       describes the reader's own request, so only the reader's rows may carry
       one. Without this a bug that wrote it onto the answer would be invisible —
       nothing reads it there, and the transcript would look right. */
    check(
      "chat_messages_effort",
      sql`${t.effort} is null or ${t.effort} in ('none','minimal','low','medium','high','xhigh','max','default')`,
    ),
    /* Only an answer was thought about. */
    check("chat_messages_effort_assistant_only", sql`${t.effort} is null or ${t.role} = 'assistant'`),
    check("chat_messages_help_user_only", sql`${t.help} = false or ${t.role} = 'user'`),
    /* Each value to its role: the database refuses a `written` question or a
       `dictated` answer from any writer. */
    check(
      "chat_messages_modality",
      sql`${t.modality} is null or (${t.role} = 'user' and ${t.modality} in ('typed','dictated','mixed','spoken')) or (${t.role} = 'assistant' and ${t.modality} in ('written','spoken'))`,
    ),
    /* A hint sits under an answer, so only an assistant row can have had one
       opened. Same shape as the stance check above. */
    check(
      "chat_messages_hint_opened_assistant_only",
      sql`${t.hintOpenedAt} is null or ${t.role} = 'assistant'`,
    ),
    foreignKey({
      name: "chat_messages_thread_fk",
      columns: [t.articleId, t.threadId],
      foreignColumns: [chatThreads.articleId, chatThreads.id],
    }).onDelete("cascade"),
  ],
);

/**
 * **Another of the reader's articles, brought into a conversation by an
 * @-mention on one question.** One row per article per question, in the order
 * the question named them. Plan docs/plans/261012d-chat-at-mention-your-own-articles.md § 2.
 *
 * Rows rather than a jsonb list on the message, because each one points at
 * another row and docs/project/sql.md wants that to be a foreign key.
 *
 * - **Under the question it came with**: the composite key to `chat_messages`
 *   cascades, so an edit or a delete-from that discards later questions takes
 *   their mentions with them, and deleting the open article takes the lot.
 * - **`mentioned_article_id`, never the slug**: a slug can be reused and an
 *   article can change owner. Who may read it is decided per turn against the
 *   *current* owner (src/chat-mentions.ts § `resolveMentions`), not here.
 * - **`set null`, not `cascade`, on the mentioned article**: deleting it leaves
 *   the mention and its `title`, so the conversation can say by name that the
 *   article is no longer available.
 * - **`title` is a snapshot at send**, and the only thing an unavailable
 *   mention ever shows. Not a size-limited column (sql.md § Except a size limit).
 *
 * Written only by `chatStore.begin`, in the same transaction as the question.
 * A retry or an edit writes none: it keeps what the question was sent with.
 */
export const chatMentions = spideryarn.table(
  "chat_mentions",
  {
    articleId: uuid("article_id").notNull(),
    threadId: text("thread_id").notNull(),
    messageId: text("message_id").notNull(),
    /** Order within the question, from 0. */
    position: smallint("position").notNull(),
    mentionedArticleId: uuid("mentioned_article_id").references(() => articles.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.threadId, t.messageId, t.position] }),
    check("chat_mentions_position", sql`${t.position} >= 0`),
    foreignKey({
      name: "chat_mentions_message_fk",
      columns: [t.articleId, t.threadId, t.messageId],
      foreignColumns: [chatMessages.articleId, chatMessages.threadId, chatMessages.id],
    }).onDelete("cascade"),
    /* "Which conversations mention this article" is what `set null` has to
       find when an article is deleted; without an index that is a scan of
       every mention on every article delete. */
    index("chat_mentions_mentioned_idx").on(t.mentionedArticleId),
  ],
);

/* ---------------------------------------------------------------- search -- */

/**
 * One saved meaning-search: what the reader asked for, and what came back.
 *
 * Reader state, article-scoped, `(article_id, id)` — the same shape as comments
 * and chat threads for the same reasons.
 *
 * **`hits` stays JSONB.** A run's hits are one model call's wholesale output:
 * generated together, replaced together, never edited one at a time. Splitting
 * them into rows would buy only a foreign key onto `block_identities`, and that
 * is a key we specifically do not want — see the note on `chatMessages`. A
 * `SearchHit.blockId` is the model's claim about a block, and `src/quote-match.ts`
 * already re-finds the quote rather than trusting it. Rejecting the write
 * because one hit of ten named a block that is not there would be much worse
 * than rendering nine.
 *
 * Only the *meaning* half of search has a stored shape at all. Matching on the
 * letters you typed happens in the browser and is fully described by `?find=`
 * in the URL; a stored one would be a cache of an instant computation.
 */
export const searchRuns = spideryarn.table(
  "search_runs",
  {
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    id: text("id").notNull(),
    /** `auth.users(id)`. FK in the custom migration. */
    ownerId: uuid("owner_id").notNull(),
    /** What the reader typed, in their own words. **Never logged** — it is prose. */
    criterion: text("criterion").notNull(),
    /** Written before the model is called, so a crash leaves a visible unfinished run. */
    status: text("status").notNull(),
    hits: jsonb("hits").$type<SearchHit[]>().notNull().default([]),
    model: text("model"),
    error: text("error"),
    createdAt: createdAt(),

    /**
     * **The article this run was answered against** — `hashBlocks`,
     * src/source-hash.ts, sixteen hex characters.
     *
     * Without it a saved search survives a re-extraction still presenting
     * itself as an answer about *this* article: hits whose blocks are gone are
     * silently dropped and the rest may quote text that has moved. Nothing
     * about that has a symptom. The same field, the same function and the same
     * word for it as `tweet_threads`, the glossary and the summaries carry —
     * one definition of "current" for the whole article, which is the reason
     * src/source-hash.ts exists.
     *
     * Nullable for the two cases where there is honestly no answer: a run
     * imported from a `searches.json` written before 2026-08-26, and an article
     * whose blocks could not be read at the moment the run started. Null counts
     * as **stale** (`isStale`, src/searches.ts) — not knowing is not the same as
     * knowing it is fine.
     */
    sourceHash: text("source_hash"),

    /**
     * **Which attempt is in flight, so a second server cannot kill it.**
     *
     * `src/searches.ts` sweeps stale `pending` runs by asking an in-process
     * `Set` which ones it started. That works for one server on one disk and
     * breaks the moment two processes share a database, which on Vercel is not
     * an edge case but the ordinary shape: process A takes the POST, process B
     * takes a GET a second later, sees A's `pending` run in nobody's set, and
     * marks it `error`. The reader retries. A's model call then returns and
     * `finishRun` — matching on identity alone — overwrites the retry with the
     * older answer.
     *
     * So the attempt gets an identity of its own. The sweep may only error an
     * attempt whose `attempt_started_at` is genuinely old, and `finishRun` may
     * only write to the attempt it started: `where id = $ and attempt_id = $
     * and status = 'pending'`. Naming the status as well as the identity is the
     * rule step 12's job lease arrives at independently — a conditional write
     * must say what it expects to find, not only what it wants to change.
     *
     * Nullable because an imported run has no attempt: it is finished, and
     * `data/<slug>/searches.json` never recorded one. GPT Sol's review called
     * this the single change that most reduces risk in step 10.
     */
    attemptId: text("attempt_id"),
    attemptStartedAt: timestamp("attempt_started_at", { withTimezone: true }),

    /**
     * **The palette slot the reader picked** — null means "whichever one the
     * hash gives it", which is every run written before 2026-08-27.
     *
     * The one column on this table that neither the model nor the pipeline
     * writes: it is the reader's own choice, from Greg's ask on 2026-08-27.
     *
     * **The database does not know what colour this is, and that is on
     * purpose.** The eight hues live in styles/colourscales.css and the
     * slot-to-hue step happens in the browser (src/web/hit-colours.ts § the
     * seam). So the check below bounds it loosely rather than at the size of
     * today's palette: a value past the end of the palette is ignored by
     * `assignSlots` and the row falls back to its automatic hue, which is the
     * safe way to be wrong. A tight check would instead refuse a reader's
     * choice the day the palette grows, from a constraint nobody thought to
     * migrate. `MAX_STORED_COLOUR`, src/searches.ts, is the same number.
     */
    colour: integer("colour"),
    /**
     * When the reader last picked or cleared `colour`. Null means never, or
     * before 2026-10-03. Nothing else moves it, and a recolour moves nothing
     * else. Stored, not shown (plan 261003j).
     */
    colourAt: timestamp("colour_at", { withTimezone: true }),
    /**
     * **When the latest attempt ended**: the hits landed, the call failed, or
     * the sweep declared it abandoned. Null while `pending` — every path back to
     * `pending` (a retry of an errored run, a quick search re-run) nulls it —
     * and on a run finished before 2026-10-03.
     *
     * Written only inside the attempt-fenced `finish` and by the sweep, so a
     * stale attempt's late answer cannot move it. `created_at` stays "when it
     * was asked"; `attempt_started_at` is nulled at finish. Stored, not shown.
     */
    finishedAt: timestamp("finished_at", { withTimezone: true }),

    /**
     * **Which matcher answered** — `'meaning'` (src/search.ts) or `'quick'`
     * (Jev, src/quick-search.ts). Plan 261002e.
     *
     * Stated rather than inferred from `model`, because a pending or failed run
     * has no model and the panel still has to label it. `NOT NULL DEFAULT
     * 'meaning'` because every row before 2026-10-02 was one, and the CHECK
     * because a third value read back as either would be wrong in silence.
     */
    kind: text("kind").notNull().default("meaning"),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.id] }),
    check("search_runs_status", sql`${t.status} in ('pending','done','error')`),
    check("search_runs_kind", sql`${t.kind} in ('quick','meaning')`),
    check("search_runs_id_format", sql`${t.id} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX}'`)}`),
    check("search_runs_colour", sql`${t.colour} is null or (${t.colour} >= 0 and ${t.colour} < 64)`),
    /* An attempt is both columns or neither. Half of one is a run that either
       cannot be swept (no age) or cannot be finished (no id), and both of those
       fail by leaving a `pending` row on the reader's screen for ever. */
    check(
      "search_runs_attempt_both",
      sql`(${t.attemptId} is null) = (${t.attemptStartedAt} is null)`,
    ),
    /**
     * The saved-search list, newest first, and the input to the trim that keeps
     * the newest `MAX_RUNS`. Made by hand in
     * drizzle/0003_reader_state_owner_fks.sql and declared here on 2026-10-07,
     * with no SQL run; see `jobs_queued_idx`.
     */
    index("search_runs_article_created_idx").on(t.articleId, t.createdAt.desc().nullsFirst()),
  ],
);

/* ------------------------------------------------------ glossary lookups -- */

/**
 * "Check this term on the web" — the model's answer about one glossary entry.
 *
 * **A table, and article-scoped rather than revision-scoped.** Both halves
 * matter. Article-scoped because a lookup is reader state that must survive the
 * glossary being regenerated, which is the whole subject of
 * src/glossary-lookups.ts. A table rather than one JSONB map because the map
 * has a read-modify-write race — two lookups finishing close together, or one
 * landing while a glossary job is writing — and a row upsert deletes that race
 * for free rather than carrying the file's bug into Postgres.
 *
 * **No foreign key on `entryId`**, because there is no entries table to point
 * at and there should not be: the glossary stays a document. A lookup whose
 * entry was deduped away on a regeneration is simply not attached at read time,
 * exactly as today.
 *
 * What this table does change is the status of an entry id. The comment on
 * `articleRevisions.glossary` used to call them an implementation detail; they
 * are a promise now, because this row and the `?term=` URL both address one.
 */
export const glossaryLookups = spideryarn.table(
  "glossary_lookups",
  {
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    /** A `GlossaryEntry.id`, minted by the same `mintId()` as everything else. */
    entryId: text("entry_id").notNull(),
    /** `auth.users(id)`. FK in the custom migration. */
    ownerId: uuid("owner_id").notNull(),
    answer: text("answer").notNull(),
    /** Every URL passed `safeUrl` before it was stored. */
    citations: jsonb("citations").$type<Citation[]>().notNull().default([]),
    /**
     * How many web searches the model chose to run — **`0` is a real answer**,
     * not a missing one, so this is `not null` rather than nullable.
     */
    searches: integer("searches").notNull(),
    model: text("model").notNull(),
    /** ISO 8601 on the artefact: an answer is about the web on the day it was asked. */
    at: timestamp("at", { withTimezone: true }).notNull(),
    /**
     * **Set when the reader added this term themselves**, from the glossary's
     * *Look up a term* box, and then it is the term's name: the row is the
     * whole entry, not an explanation of one in the blob. Null for every
     * explanation of a model-written entry.
     *
     * Here rather than in a table of its own because an added term has
     * exactly one finished explanation, and this table is already outside
     * the glossary document (so *Find more* cannot merge it away) and already
     * absent from the public read (so a shared link does not publish it) —
     * the three reasons docs/user-feedback/260904_1301 deferred "add it".
     * `pgGlossaryLookupStore.save`'s upsert sets only the answer columns, so
     * *Dig deeper again* keeps the name.
     * docs/plans/261002f-glossary-add-a-looked-up-term.md.
     */
    addedName: text("added_name"),
    /**
     * **When this row was first written** — the first lookup, and for a reader-added term the moment the reader added it. `at` is re-stamped by
     * a later re-run, which overwrites the row; this keeps the first, because
     * the upsert in the store never names it. Filled by the database default,
     * so every writer is covered. **Null means before 2026-10-03, when we
     * started keeping it** — nullable on purpose, since no row is given an
     * invented time. AGENTS.md § Writing code, "Store when it happened".
     */
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.entryId] }),
    /* Non-empty. The length is `MAX_ASKED_TERM`'s (src/asked-term.ts), the
       box's own bound; 10,000 here only catches a runaway (docs/project/sql.md
       § "Except a size limit"). */
    check(
      "glossary_lookups_added_name_length",
      sql`${t.addedName} is null or char_length(${t.addedName}) between 1 and 10000`,
    ),
    check(
      "glossary_lookups_entry_id_format",
      sql`${t.entryId} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX}'`)}`,
    ),
    check("glossary_lookups_searches", sql`${t.searches} >= 0`),
  ],
);

/**
 * **A cited work's own page, found on the web** — Bibliography's *Find it*,
 * docs/plans/260911g-citations-mode.md § Stage 3. `glossary_lookups`' shape
 * exactly: reader state, one row per `(article, entry)`, apart from the
 * artefact and attached to the entry at read time (src/store/pg.ts §
 * `loadBibliography`), keyed on the entry id that stage 1 inherits across re-runs
 * by dedupe key — so a page found once survives the list being found again.
 *
 * **Only a kept find is a row.** A search that matched nothing stores nothing;
 * the row's Scholar search stays. And every column but `searches` and `model`
 * is the *search result's*, never the model's: `url` is one of the call's own
 * `url_citation` annotations and `title` is what that result called itself
 * (src/citation-find.ts § `readFind`).
 */
export const citationFinds = spideryarn.table(
  "citation_finds",
  {
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    /** A `CitedWork.id`, minted by `mintUniqueId` and inherited across re-runs. */
    entryId: text("entry_id").notNull(),
    /** `auth.users(id)`. FK in the custom migration, as `glossary_lookups`. */
    ownerId: uuid("owner_id").notNull(),
    /** The annotation's URL, exactly as the search returned it. http(s) only. */
    url: text("url").notNull(),
    /** The annotation's own title, when it had one. */
    title: text("title"),
    /** `url`'s host, without `www.` — what the row prints. */
    host: text("host").notNull(),
    /**
     * Billed web searches the call reported — **nullable, and null is not
     * zero**: it is "the provider's usage said nothing", which
     * `whereSearchCountCameFrom` distinguishes and a `0` would erase.
     */
    searches: integer("searches"),
    model: text("model").notNull(),
    foundAt: timestamp("found_at", { withTimezone: true }).notNull(),
    /*
     * **What *Look it up* read from the result's search extract** —
     * docs/plans/260929g-check-a-cited-paper-supports-the-claim.md,
     * src/citation-lookup.ts. All null on a find made before it existed, and
     * the CHECKs below hold the shape `CitationLookup` has in src/types.ts, so
     * no writer can store a verdict without its quote or a reading without
     * its fingerprint. On a row the article linked, `url` above is the page
     * whose extract was read and is never the row's link.
     */
    /** `CitationLookupState`: assessed, no-extract, not-identified, unreadable. */
    lookupState: text("lookup_state"),
    /** `CitationSupport`, only when assessed. */
    lookupSupport: text("lookup_support"),
    /** The extract's own words showing `supports`/`partly` — never the model's typing. */
    lookupSupportQuote: text("lookup_support_quote"),
    /** The AI's one sentence on what the work does, only with its quote. */
    lookupPaperDoes: text("lookup_paper_does"),
    lookupPaperDoesQuote: text("lookup_paper_does_quote"),
    /** Words in the extract that was read. */
    lookupExcerptWords: integer("lookup_excerpt_words"),
    /** R-4: recomputed at read time; a lookup attaches only while it matches. */
    lookupContextHash: text("lookup_context_hash"),
    /** R-4: the result's URL, title and extract. Provenance only. */
    lookupEvidenceHash: text("lookup_evidence_hash"),
    /**
     * **When this row was first written** — the first find of this work. `found_at` is re-stamped by
     * a later re-run, which overwrites the row; this keeps the first, because
     * the upsert in the store never names it. Filled by the database default,
     * so every writer is covered. **Null means before 2026-10-03, when we
     * started keeping it** — nullable on purpose, since no row is given an
     * invented time. AGENTS.md § Writing code, "Store when it happened".
     */
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.entryId] }),
    check(
      "citation_finds_entry_id_format",
      sql`${t.entryId} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX}'`)}`,
    ),
    check("citation_finds_searches", sql`${t.searches} is null or ${t.searches} >= 0`),
    check("citation_finds_url_scheme", sql`${t.url} ~ '^https?://'`),
    check(
      "citation_finds_lookup_state",
      sql`${t.lookupState} is null or ${t.lookupState} in ('assessed', 'no-extract', 'not-identified', 'unreadable')`,
    ),
    check(
      "citation_finds_lookup_support",
      sql`${t.lookupSupport} is null or ${t.lookupSupport} in ('supports', 'partly', 'not-in-extract')`,
    ),
    /* A lookup always carries both fingerprints; no lookup carries neither. */
    check(
      "citation_finds_lookup_hashes",
      sql`(${t.lookupState} is null) = (${t.lookupContextHash} is null) and (${t.lookupState} is null) = (${t.lookupEvidenceHash} is null)`,
    ),
    /* A verdict and an extract size exactly when assessed. */
    check(
      "citation_finds_lookup_assessed",
      sql`(${t.lookupState} is not distinct from 'assessed') = (${t.lookupSupport} is not null) and (${t.lookupState} is not distinct from 'assessed') = (${t.lookupExcerptWords} is not null)`,
    ),
    /* `supports` and `partly` exactly when there is a quote showing it. */
    check(
      "citation_finds_lookup_support_quote",
      sql`coalesce(${t.lookupSupport} in ('supports', 'partly'), false) = (${t.lookupSupportQuote} is not null)`,
    ),
    /* `paperDoes` only with its quote, and only on an assessed lookup. */
    check(
      "citation_finds_lookup_paper_does",
      sql`(${t.lookupPaperDoes} is null) = (${t.lookupPaperDoesQuote} is null) and (${t.lookupPaperDoes} is null or ${t.lookupSupport} is not null)`,
    ),
    /* src/citation-lookup.ts holds the model's answer to 240 and 400; these
       only catch a runaway (docs/project/sql.md § "Except a size limit"). */
    check(
      "citation_finds_lookup_lengths",
      sql`coalesce(char_length(${t.lookupPaperDoes}), 0) <= 1000000 and coalesce(char_length(${t.lookupSupportQuote}), 0) <= 1000000 and coalesce(char_length(${t.lookupPaperDoesQuote}), 0) <= 1000000 and coalesce(${t.lookupExcerptWords}, 0) >= 0`,
    ),
  ],
);

/**
 * **One cited work, looked into on demand** — Bibliography's *Investigate*,
 * docs/plans/260930a-citations-investigate-one-work-on-demand.md,
 * src/citation-investigate.ts. `citation_finds`' shape: reader state, one row
 * per `(article, entry)`, overwritten by a second press, attached to the entry
 * at read time only while `context_hash` matches a recomputation over what the
 * call was sent (src/citation-investigate-context.ts).
 *
 * **Only an answer that passed every check is a row**: a clean `finished`
 * ending, the in-stream quote guard, and at least one search result with a
 * non-empty extract, unless the paper itself was read. `sources` are exactly
 * those results, safeUrl-filtered —
 * a variable list, as `glossary_lookups.citations` — and `extracts_read`,
 * `longest_extract_words` and `matched_host` are code's account of what was
 * read, never the model's.
 */
export const citationInvestigations = spideryarn.table(
  "citation_investigations",
  {
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    /** A `CitedWork.id`, inherited across re-runs by dedupe key. */
    entryId: text("entry_id").notNull(),
    /** `auth.users(id)`. FK in the custom migration, as `citation_finds`. */
    ownerId: uuid("owner_id").notNull(),
    /** The streamed prose, as it passed the quote guard. */
    answer: text("answer").notNull(),
    /** The results with a non-empty extract, every URL through `safeUrl`. */
    sources: jsonb("sources").$type<Citation[]>().notNull().default([]),
    /** How many results came back with a non-empty extract. At least one unless `paperState` is `read`. */
    extractsRead: integer("extracts_read").notNull(),
    /** Words in the longest of those extracts — *the longest about W words*. */
    longestExtractWords: integer("longest_extract_words").notNull(),
    /**
     * The host of *Look it up*'s matched page, **only when that page's URL was
     * among this answer's own extracts**; null otherwise — the provenance then
     * says no result was confirmed to be the work.
     */
    matchedHost: text("matched_host"),
    /** Billed searches the call reported — nullable, and null is not zero. */
    searches: integer("searches"),
    /** Which usage field `searches` came from (`SearchUsagePath`). */
    searchesFrom: text("searches_from").notNull(),
    model: text("model").notNull(),
    /** Recomputed at read time; the row attaches only while it matches. */
    contextHash: text("context_hash").notNull(),
    /** `CITATION_INVESTIGATE_VERSION` when it was written. Inside the hash too. */
    promptVersion: text("prompt_version").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull(),
    /*
     * **The paper itself, as this press found it** — plan 261001a stage 3,
     * `InvestigatedPaper` in src/types.ts, src/paper-evidence.ts. **All null
     * is an answer from before that stage**, drawn as it was then. The CHECKs
     * below tie each field to the states that have it, so no writer can store
     * a `read` without what was sent or a refusal with a word count.
     */
    /** `read`, `no-address`, `unreadable`, `not-the-full-text`, `not-confirmed`, `identity-conflict`. */
    paperState: text("paper_state"),
    /** The address we asked for: the row's DOI or arXiv link, or the quick check's page. */
    paperRequestedUrl: text("paper_requested_url"),
    /** After redirects — the PDF's own address. */
    paperFinalUrl: text("paper_final_url"),
    paperHost: text("paper_host"),
    /** Words in the paper's text as read, up to its references. `read` only. */
    paperWords: integer("paper_words"),
    /** Words of it the AI was shown. `read` only. */
    paperSentWords: integer("paper_sent_words"),
    /** The chunk ids the AI was shown, in document order. `read` only. */
    paperChunks: text("paper_chunks").array(),
    /** `PaperMatchedBy`. `read` only. */
    paperMatchedBy: text("paper_matched_by"),
    /** `PaperUnreadableReason`. `unreadable` only. */
    paperUnreadableWhy: text("paper_unreadable_why"),
    /** sha256 hex of exactly the text the AI was shown. `read` only. */
    paperEvidenceSha: text("paper_evidence_sha"),
    /** `PAPER_SELECTION_VERSION` the chunks were chosen under. `read` only. */
    paperSelectionVersion: text("paper_selection_version"),
    /** When the paper was fetched — a dated snapshot, never re-fetched on read (Sol P-10). */
    paperReadAt: timestamp("paper_read_at", { withTimezone: true }),
    /**
     * At most three `{ chunk, page, text, bears }`, each the chunk's own
     * characters as `verifyPassage` found them. One display value, read and
     * written whole (sql.md's allowance for an opaque value). `read` only;
     * null on a `read` means the call for passages failed, `[]` that none
     * survived the check.
     */
    paperPassages: jsonb("paper_passages").$type<PaperPassage[]>(),
    /*
     * **How influential the work is, as one page of this press's web search
     * says** — plan 261003m stage 2, `CitationWebInfluence` in src/types.ts,
     * src/citation-influence.ts. **All null** is a press that found nothing
     * code could keep, or an answer from before that stage. Columns, not JSON
     * (sql.md): the number is ordered and thresholded on. When it happened is
     * this row's own `at`.
     */
    /** 0–1 on the list's rubric: the model's number, kept only with a checked quote. */
    influence: doublePrecision("influence"),
    /** The page's own words the number rests on, as code found them in its extract. */
    influenceQuote: text("influence_quote"),
    /** The search result's address, through `safeUrl`. Copied by code, never the model's. */
    influenceSourceUrl: text("influence_source_url"),
    /** The search result's own title. Copied by code; outside the presence CHECK (Sol F5). */
    influenceSourceTitle: text("influence_source_title"),
    /** `INFLUENCE_VERSION` when it was written; a stale one is not read (Sol F7). */
    influenceVersion: text("influence_version"),
    /**
     * **When this row was first written** — the first press of *Investigate* on this work. `at` is re-stamped by
     * a later re-run, which overwrites the row; this keeps the first, because
     * the upsert in the store never names it. Filled by the database default,
     * so every writer is covered. **Null means before 2026-10-03, when we
     * started keeping it** — nullable on purpose, since no row is given an
     * invented time. AGENTS.md § Writing code, "Store when it happened".
     */
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.entryId] }),
    check(
      "citation_investigations_paper_state",
      sql`${t.paperState} is null or ${t.paperState} in ('read', 'no-address', 'unreadable', 'not-the-full-text', 'not-confirmed', 'identity-conflict')`,
    ),
    /* No state, no paper fields: an answer from before stage 3. A state always has its date. */
    check(
      "citation_investigations_paper_dated",
      sql`(${t.paperState} is null) = (${t.paperReadAt} is null)`,
    ),
    /* Every state but `no-address` names where it looked. */
    check(
      "citation_investigations_paper_address",
      sql`(${t.paperState} is not null and ${t.paperState} <> 'no-address') = (${t.paperRequestedUrl} is not null) and (${t.paperRequestedUrl} is not null) = (${t.paperHost} is not null)`,
    ),
    /* A final address exactly when a document came back. */
    check(
      "citation_investigations_paper_final_url",
      sql`coalesce(${t.paperState} in ('read', 'not-the-full-text', 'not-confirmed'), false) = (${t.paperFinalUrl} is not null)`,
    ),
    /* What was read and sent, exactly on a `read`. */
    check(
      "citation_investigations_paper_read",
      sql`coalesce(${t.paperState} = 'read', false) = (${t.paperWords} is not null) and coalesce(${t.paperState} = 'read', false) = (${t.paperSentWords} is not null) and coalesce(${t.paperState} = 'read', false) = (${t.paperChunks} is not null) and coalesce(${t.paperState} = 'read', false) = (${t.paperMatchedBy} is not null) and coalesce(${t.paperState} = 'read', false) = (${t.paperEvidenceSha} is not null) and coalesce(${t.paperState} = 'read', false) = (${t.paperSelectionVersion} is not null) and (${t.paperPassages} is null or coalesce(${t.paperState} = 'read', false))`,
    ),
    check(
      "citation_investigations_paper_read_values",
      sql`(${t.paperMatchedBy} is null or ${t.paperMatchedBy} in ('doi', 'arxiv', 'title-author')) and (${t.paperWords} is null or (${t.paperWords} >= 0 and ${t.paperSentWords} >= 0 and ${t.paperSentWords} <= ${t.paperWords})) and (${t.paperEvidenceSha} is null or ${t.paperEvidenceSha} ~ '^[0-9a-f]{64}$') and (${t.paperPassages} is null or (case when jsonb_typeof(${t.paperPassages}) = 'array' then jsonb_array_length(${t.paperPassages}) <= 3 else false end))`,
    ),
    /* The reason exactly when unreadable, and only a reason the reader has a sentence for. */
    check(
      "citation_investigations_paper_unreadable",
      sql`coalesce(${t.paperState} = 'unreadable', false) = (${t.paperUnreadableWhy} is not null) and (${t.paperUnreadableWhy} is null or ${t.paperUnreadableWhy} in ('invalid-url', 'blocked', 'refused', 'not-found', 'site-error', 'network', 'timeout', 'too-large', 'not-a-document', 'paywall-or-empty', 'scan', 'damaged'))`,
    ),
    check(
      "citation_investigations_entry_id_format",
      sql`${t.entryId} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX}'`)}`,
    ),
    /* At least one extract — unless the paper itself was read, when the model
       may answer from it alone and search nothing (the P0 of 2026-10-01).
       `coalesce`, because a CHECK that evaluates to NULL passes: a bare
       `paper_state = 'read'` would let a pre-stage-3 row (state NULL) through
       with no extract. */
    check(
      "citation_investigations_counts",
      sql`${t.extractsRead} >= 0 and (${t.extractsRead} >= 1 or coalesce(${t.paperState} = 'read', false)) and ${t.longestExtractWords} >= 0 and (${t.searches} is null or ${t.searches} >= 0)`,
    ),
    check("citation_investigations_answer", sql`char_length(${t.answer}) > 0`),
    /* The number, its quote, its source and its version: all four or none
       (plan 261003m stage 2). The title follows the address and may be null
       beside it, but never stands alone. */
    check(
      "citation_investigations_influence_whole",
      sql`(${t.influence} is null) = (${t.influenceQuote} is null) and (${t.influence} is null) = (${t.influenceSourceUrl} is null) and (${t.influence} is null) = (${t.influenceVersion} is null) and (${t.influenceSourceTitle} is null or ${t.influenceSourceUrl} is not null)`,
    ),
    /* `NaN` is greater than every number in Postgres, so the upper bound refuses it too. */
    check(
      "citation_investigations_influence_range",
      sql`${t.influence} is null or (${t.influence} >= 0 and ${t.influence} <= 1)`,
    ),
  ],
);

/**
 * **A short note on one cited work, from one web search** — the owner's press
 * of *Open in Sources* on a row with no abstract note,
 * docs/plans/261018o-citation-notes-web-search-for-the-clicked-work-and-registry-keys.md
 * § Stage 2 as amended by its review's R4; src/citation-web-note.ts writes it
 * through src/store/pg-citation-web-notes.ts. `citation_finds`' shape: reader
 * state, one row per `(article, entry)`, overwritten by a later press, apart
 * from the artefact and attached to the entry at read time (src/store/pg.ts §
 * `loadBibliography`, by `attachWebNotes` in src/citation-web-note-shown.ts)
 * only while `identity` is the row's `rowIdentity` and `validation_version` is
 * today's — and only when the row has no abstract note, which always wins.
 *
 * **Two states, and only completed answers are rows** (R4): `note`, with the
 * sentences and the page they rest on, or `none` with its `why`, which stands
 * as a negative for a week from `checked_at`. A call that failed, was cut off
 * or could not be read stores nothing, so the next press asks again. The
 * CHECKs below tie every field to its state, so no writer can store a note
 * without its page or a negative without its reason.
 *
 * **`url`, `host` and `title` are the search result's, never the model's**:
 * one of the call's own `url_citation` annotations and what that result
 * called itself. The read guard recomputes `host` from `url` anyway.
 *
 * **No claim columns.** The press's own allowance runs one press at a time
 * per reader (R7) and the store is re-read after it is taken, so a second
 * press waits and then finds the first one's answer.
 */
export const citationWebNotes = spideryarn.table(
  "citation_web_notes",
  {
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    /** A `CitedWork.id`, minted by `mintUniqueId` and inherited across re-runs. */
    entryId: text("entry_id").notNull(),
    /** `auth.users(id)`. FK in the custom migration, as `citation_finds`. */
    ownerId: uuid("owner_id").notNull(),
    /**
     * `rowIdentity` of the row **as the list stores it** when the press ran
     * (src/citation-blurbs-identity.ts). A list made again that changed the
     * work changes it, and the note is no longer shown.
     */
    identity: text("identity").notNull(),
    /** `CitationWebNote.state`: `note` or `none`. */
    state: text("state").notNull(),
    /** `CitationWebNoteWhy`, exactly when `none`. */
    why: text("why"),
    /**
     * One or two `{ text, quote }`, each quote the page extract's own words as
     * code found them. One display value, read and written whole (sql.md's
     * allowance for an opaque value). Exactly when `note`.
     */
    sentences: jsonb("sentences").$type<CitationBlurbSentence[]>(),
    /** The annotation's URL, exactly as the search returned it. http(s) only. Exactly when `note`. */
    url: text("url"),
    /** `url`'s host — stored for the record; the read recomputes it. Exactly when `note`. */
    host: text("host"),
    /** The result's own title, capped; only beside a `url`, and may be null there. */
    title: text("title"),
    /** When the search read the page — the press's moment. Exactly when `note`. */
    readAt: timestamp("read_at", { withTimezone: true }),
    /**
     * `WebNotePageKind`, only beside a note (plan 261025d): `own` — the work's
     * doi.org or arXiv page, by its identifier; `looks-like` — a page titled
     * as the work that names its first author. Decided by code at the press,
     * never derived from `host`. **Null on a note means `own`**: only a writer
     * from before the column leaves it null, and that writer took only the
     * strict rule's pages — so the migration needs no backfill. The
     * `citation_web_notes_normalise_page_kind` trigger also nulls an inherited
     * value when that writer updates a row a newer writer already touched, so
     * a rolling deploy or code rollback can still write (GPT Sol's plan review
     * #3). Today's writer always names it (`webNoteColumns`).
     */
    pageKind: text("page_kind"),
    /** When the press decided. A `none` is asked again a week after this. */
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull(),
    model: text("model").notNull(),
    /** `CITATION_WEB_NOTE_PROMPT_VERSION`. Says which prompt wrote it; hides nothing. */
    promptVersion: text("prompt_version").notNull(),
    /** `CITATION_WEB_NOTE_VALIDATION_VERSION`. A stale one is not shown, and its negative is asked again. */
    validationVersion: text("validation_version").notNull(),
    /** Billed web searches the call reported — nullable, and null is not zero (as `citation_finds`). */
    searches: integer("searches"),
    /**
     * **When this row was first written** — the first press on this work.
     * `checked_at` is re-stamped by a later press, which overwrites the row;
     * this keeps the first, because the upsert in the store never names it.
     * Filled by the database default, so every writer is covered. Nullable as
     * its siblings are, though every row of this table has one.
     * AGENTS.md § Writing code, "Store when it happened".
     */
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.entryId] }),
    check(
      "citation_web_notes_entry_id_format",
      sql`${t.entryId} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX}'`)}`,
    ),
    check("citation_web_notes_state", sql`${t.state} in ('note', 'none')`),
    /* The reason exactly when `none`, and only one the reader has a sentence
       for (`CitationWebNoteWhy` in src/types.ts). `coalesce`, because a CHECK
       that evaluates to NULL passes
       (docs/postmortems/261004a-a-nullable-state-turns-a-check-into-permission.md). */
    check(
      "citation_web_notes_why",
      sql`coalesce(${t.state} = 'none', false) = (${t.why} is not null) and (${t.why} is null or ${t.why} in ('no-results', 'none-picked', 'not-a-result', 'not-the-work', 'the-article', 'no-extract', 'declined', 'quote-not-in-evidence', 'quote-too-short', 'quote-too-long', 'too-long', 'not-supported'))`,
    ),
    /* A note has its sentences, its page and its moment; a `none` has none of
       them. The title follows the address and may be null beside it. */
    check(
      "citation_web_notes_note",
      sql`coalesce(${t.state} = 'note', false) = (${t.sentences} is not null) and coalesce(${t.state} = 'note', false) = (${t.url} is not null) and coalesce(${t.state} = 'note', false) = (${t.host} is not null) and coalesce(${t.state} = 'note', false) = (${t.readAt} is not null) and (${t.title} is null or ${t.url} is not null)`,
    ),
    check(
      "citation_web_notes_page_kind",
      sql`${t.pageKind} is null or (${t.pageKind} in ('own', 'looks-like') and coalesce(${t.state} = 'note', false))`,
    ),
    /* One or two sentences. `case` first, so `jsonb_array_length` never meets
       a non-array. */
    check(
      "citation_web_notes_sentences",
      sql`${t.sentences} is null or (case when jsonb_typeof(${t.sentences}) = 'array' then jsonb_array_length(${t.sentences}) between 1 and 2 else false end)`,
    ),
    check("citation_web_notes_url_scheme", sql`${t.url} is null or ${t.url} ~ '^https?://'`),
    check("citation_web_notes_searches", sql`${t.searches} is null or ${t.searches} >= 0`),
  ],
);

/**
 * **Our guess at where an uploaded paper lives on the web** — one row per
 * article, docs/plans/260929g-canonical-link-for-an-uploaded-paper.md § Stored
 * where. Written by src/source-guess.ts through
 * src/store/pg-source-guesses.ts; read onto the owner's article payload as
 * `Article.sourceGuess`.
 *
 * **A claim as well as an answer.** `searching` is a live claim: whoever holds
 * `claim_token` is the one searching, and the answer is written only
 * `where status = 'searching' and claim_token = <theirs>`, so a writer that
 * stalled past its claim and woke up cannot overwrite its successor's answer.
 * A `searching` row whose `claimed_at` is older than the deadline plus a margin
 * is reclaimable, and `attempts` counts the claims — at most two, after which
 * the row is `none` with `why = 'attempts'`.
 *
 * **Not `final_url`, not `meta.url`**: those are the address the article was
 * fetched from, and an upload has none. This is a guess, drawn as one.
 *
 * - **No `owner_id`**, like `reading_time`: only the article's owner ever
 *   causes a write, and ownership is inherited through the article.
 * - `url` on a `canonical` row is the one we built from a verified DOI or arXiv
 *   id; on a `matching` row it is the search result's own address, never text
 *   the model wrote (src/source-guess.ts § `isSamePaper`).
 * - `why` is the logged no-match vocabulary, not reader copy.
 */
export const uploadSourceGuesses = spideryarn.table(
  "upload_source_guesses",
  {
    articleId: uuid("article_id")
      .primaryKey()
      .references(() => articles.id, { onDelete: "cascade" }),
    status: text("status").$type<"searching" | "found" | "none">().notNull(),
    url: text("url"),
    /** `url`'s host without `www.`, as the masthead prints it. */
    host: text("host"),
    kind: text("kind").$type<"canonical" | "matching">(),
    matchedBy: text("matched_by").$type<"doi" | "arxiv" | "content">(),
    why: text("why"),
    /** The fencing token of the live claim; null once settled. */
    claimToken: text("claim_token"),
    attempts: integer("attempts").notNull().default(0),
    /** Billed searches the provider reported — nullable, and null is not zero (as `citation_finds`). */
    searches: integer("searches"),
    model: text("model"),
    /**
     * **The eligibility clock, not when the row was made.** `claim` re-stamps
     * it on every reclaim, and `release` sets it to the Unix epoch so the row
     * is reclaimable at once (src/store/pg-source-guesses.ts). Until
     * 2026-10-07 it was also this table's only "when", and it stopped being one
     * the first time a search failed. `created_at` below is that.
     */
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    /**
     * **When this row was first written** — the first claim on this article.
     * Filled by the database default; no store names it, so the upsert in
     * `claim` and the `release` that zeroes `claimed_at` cannot move it.
     * **Null means the row predates the column's installation** — nullable
     * on purpose, since no row is given an invented time, and not backfilled
     * from `claimed_at`, which may be a later claim or the epoch. AGENTS.md
     * § Writing code, "Store when it happened".
     */
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    check("upload_source_guesses_status", sql`${t.status} in ('searching', 'found', 'none')`),
    check("upload_source_guesses_kind", sql`${t.kind} is null or ${t.kind} in ('canonical', 'matching')`),
    check(
      "upload_source_guesses_matched_by",
      sql`${t.matchedBy} is null or ${t.matchedBy} in ('doi', 'arxiv', 'content')`,
    ),
    /* A constructed canonical link exists only because an identifier agreed;
       a content match is only ever "a page that matches". */
    check(
      "upload_source_guesses_kind_matches",
      sql`${t.kind} is null or (${t.kind} = 'canonical') = (${t.matchedBy} in ('doi', 'arxiv'))`,
    ),
    check("upload_source_guesses_url_scheme", sql`${t.url} is null or ${t.url} ~ '^https?://'`),
    check("upload_source_guesses_attempts", sql`${t.attempts} between 0 and 2`),
    check("upload_source_guesses_searches", sql`${t.searches} is null or ${t.searches} >= 0`),
    /* Each status, and the columns it requires and forbids. */
    check(
      "upload_source_guesses_searching",
      sql`${t.status} <> 'searching' or (${t.claimToken} is not null and ${t.claimedAt} is not null
        and ${t.finishedAt} is null and ${t.url} is null and ${t.host} is null and ${t.kind} is null
        and ${t.matchedBy} is null and ${t.why} is null)`,
    ),
    check(
      "upload_source_guesses_found",
      sql`${t.status} <> 'found' or (${t.url} is not null and ${t.host} is not null and ${t.kind} is not null
        and ${t.matchedBy} is not null and ${t.why} is null and ${t.claimToken} is null
        and ${t.finishedAt} is not null)`,
    ),
    check(
      "upload_source_guesses_none",
      sql`${t.status} <> 'none' or (${t.why} is not null and ${t.url} is null and ${t.host} is null
        and ${t.kind} is null and ${t.matchedBy} is null and ${t.claimToken} is null
        and ${t.finishedAt} is not null)`,
    ),
  ],
);

/**
 * **How long the reader has spent on each block** — a running total of seconds
 * on screen, drawn as the spine's and the gutter's reading-time layer.
 * docs/plans/260916c-show-where-you-have-spent-time-reading-in-the-spine-and-gutter.md
 * § The table.
 *
 * - **Keyed to `block_identities`, by a composite foreign key**, so an id this
 *   article never had cannot be stored, and — since identity rows are never
 *   deleted — the time survives a re-extraction. Deleting the article cascades
 *   through that table to this one.
 * - **No `owner_id`**, unlike the sibling reader-state tables: only an
 *   article's owner writes, and ownership is inherited through the article.
 * - **No timestamps.** The row is a total, not a history of reading sessions —
 *   which is also what docs/project/privacy.md promises.
 *
 * The write adds rather than replaces (src/store/pg-reading-time.ts).
 */
export const readingTime = spideryarn.table(
  "reading_time",
  {
    articleId: uuid("article_id").notNull(),
    blockId: text("block_id").notNull(),
    seconds: doublePrecision("seconds").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.blockId] }),
    check("reading_time_block_id_format", sql`${t.blockId} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX}'`)}`),
    check("reading_time_seconds", sql`${t.seconds} >= 0`),
    foreignKey({
      name: "reading_time_block_fk",
      columns: [t.articleId, t.blockId],
      foreignColumns: [blockIdentities.articleId, blockIdentities.blockId],
    }).onDelete("cascade"),
  ],
);

/**
 * **Where the owner last was in each of their articles, on any device** — one
 * row per article, so a browser that has never seen it can open at the
 * paragraph the reader reached somewhere else.
 * docs/plans/261029f-your-place-in-an-article-follows-you-to-another-device.md.
 *
 * - **`block_id` null is a place too**: opened, and at the top. A row of any
 *   kind says the article has been opened, so "first open" means no row
 *   anywhere (last-view.ts § The first-open default).
 * - **Keyed to `block_identities` by a composite foreign key**, as
 *   `reading_time` is, so an id the article never had cannot be stored; a null
 *   block skips that key (MATCH SIMPLE), so the article has its own.
 * - **No `owner_id`**, like `reading_time`: only the owner writes, and a
 *   transfer deletes it (pg-article-transfer.ts).
 * - **`saved_at`**, *Store when it happened*; docs/project/privacy.md says so.
 *
 * Replaced, not added to (src/store/pg-reading-time.ts § `setPlace`).
 */
export const readingPlace = spideryarn.table(
  "reading_place",
  {
    articleId: uuid("article_id")
      .primaryKey()
      .references(() => articles.id, { onDelete: "cascade" }),
    blockId: text("block_id"),
    savedAt: timestamp("saved_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("reading_place_block_id_format", sql`${t.blockId} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX}'`)}`),
    foreignKey({
      name: "reading_place_block_fk",
      columns: [t.articleId, t.blockId],
      foreignColumns: [blockIdentities.articleId, blockIdentities.blockId],
    }).onDelete("cascade"),
  ],
);

/**
 * **The words a share of the article is measured in, cached for the shelf** —
 * `readSoFarWords(blocks, foldedOnArrival(article))`, the reading view's
 * denominator, worked out by the owner's `loadArticle` so the shelf's pie and
 * the masthead's agree without the shelf reading every block's text.
 * docs/plans/261025l-shelf-cards-show-the-how-much-read-pie.md.
 *
 * - **`basis` says whether it is still true**: a hash of every input and rule
 *   it came from (src/store/read-so-far-basis.ts § `readSoFarBasis`). The shelf
 *   uses a row only while its basis equals the current one, so a stale row is
 *   a missing pie, never a wrong one.
 * - **Derived, not the reader's activity**: no seconds and no band, only which
 *   blocks count and their words. Left out of both exports; moves with the
 *   article in a transfer, where the cleared rename makes it stale by itself.
 */
export const readSoFarWords = spideryarn.table(
  "read_so_far_words",
  {
    articleId: uuid("article_id")
      .primaryKey()
      .references(() => articles.id, { onDelete: "cascade" }),
    basis: text("basis").notNull(),
    /** Block id to words, exactly `readSoFarWords`' map. */
    words: jsonb("words").$type<Record<string, number>>().notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("read_so_far_words_object", sql`jsonb_typeof(${t.words}) = 'object'`)],
);

/**
 * **The glossary entries the owner has hidden from their own view of one
 * article** — docs/plans/261002c-glossary-hide-an-entry-dig-deeper-from-the-card-hyphens-match-spaces.md § 2.
 * Greg, 2026-10-02: *"Let's go with Hide for now"* — hide for me, not delete
 * for everyone.
 *
 * - **Keyed on the entry id**, which *Find more* keeps for an incumbent and
 *   every new revision carries, so a hide outlives both. An entry that leaves
 *   the glossary leaves a harmless orphan row, and `DELETE` can still remove
 *   it; `PUT` refuses an id the current glossary does not have
 *   (src/store/pg-glossary-hidden.ts).
 * - **A foreign key to `articles`, not to `block_identities`** as
 *   `reading_time` has: an entry id is minted from the same alphabet as a
 *   block id but is not one.
 * - **No `owner_id`**, like `reading_time`: only the owner writes, and
 *   ownership is inherited through the article.
 * - **`created_at` is when the reader hid it**, and nothing reads it yet. The
 *   table was made without a time because nothing read one (GPT Sol's plan
 *   review, finding 6); the rule since is Greg's, 2026-10-03 — AGENTS.md
 *   § Writing code, "Store when it happened". A second hide is `do nothing`,
 *   so it keeps the first; un-hiding deletes the row and its time with it.
 *
 * Attached to the owner's read as `hidden: true` in `loadGlossary`; the public
 * read never touches this table.
 */
export const glossaryHiddenEntries = spideryarn.table(
  "glossary_hidden_entries",
  {
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    entryId: text("entry_id").notNull(),
    /**
     * When the reader hid the entry, from the database default. **Null means
     * hidden before 2026-10-03, when we started keeping it** — nullable on
     * purpose, since no row is given an invented time.
     */
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.entryId] }),
    check(
      "glossary_hidden_entries_entry_id_format",
      sql`${t.entryId} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX}'`)}`,
    ),
  ],
);

/**
 * **The "older version of the article" notices the owner sent away** — one row
 * per (article, mode). Greg, 2026-10-09 (`spya-mutgym`): *"Look for all of
 * those and in each case make sure there is a way for me to dismiss them if I
 * don't want to rerun it."* docs/plans/261010a-dismiss-older-version-notices.md.
 *
 * - **`dismissed_for` is the identities dismissed** — the artefact's own clock
 *   (src/stale-notice.ts): one for every mode but Search, whose banner counts
 *   saved runs and sends every stale run it counted. A dismissal **replaces**
 *   the array, so storage stays at a handful of rows per article however often
 *   anyone presses × (GPT Sol's plan review, finding 5). Bounded here as well
 *   as in the route: 1–50 elements, each 1–120 printable ASCII characters
 *   with no whitespace, and no nulls. The no-whitespace test is independent
 *   of the newline-delimited length test: otherwise a newline inside one
 *   element looks exactly like the separator between two valid elements.
 * - **No `owner_id`**, like `glossary_hidden_entries`: only the owner writes,
 *   and ownership is inherited through the article, which also deletes it.
 * - **`created_at` is the first dismissal, `dismissed_at` the latest** — Store
 *   when it happened. Nothing reads either yet.
 *
 * Read by `GET /api/stale-notices/:slug`; never on the public read.
 */
/**
 * The modes and bounds `stale_notice_dismissals`' checks hold — the same as
 * src/stale-notice.ts's `STALE_NOTICE_MODES`, `MAX_DISMISSED_IDENTITIES` and
 * `MAX_IDENTITY_LENGTH`, written out here rather than imported, because the
 * public read's predicates import this file and must reach nothing else
 * (tests/public-imports.test.ts). tests/stale-notices-route.test.ts holds the
 * two copies equal.
 */
export const STALE_NOTICE_TABLE = {
  modes: [
    "glossary",
    "ideas",
    "faq",
    "timeline",
    "simple",
    "bibliography",
    "tweets",
    "reception",
    "sources-claims",
    "quotes",
    "skim",
    "search",
    "sketch",
    "illustrated",
    "promises",
  ],
  /**
   * Words the check still admits and nothing writes: src/stale-notice.ts §
   * `RETIRED_STALE_NOTICE_MODES`. `citations` was Bibliography's until plan
   * 261009w, whose migration `…_stale_notice_bibliography.sql` widened the
   * check to both, because the code deployed before it writes the old word;
   * `debate` and `debate-claims` were Reception's and Claims' until the same
   * plan's `…_reception_expand.sql` did the same for them; `claims` was
   * Referee's Promises' until plan 261011g, whose `…_referee_promises.sql` did
   * the same. Each plan's contract drops its words from this list.
   */
  retiredModes: ["citations", "debate", "debate-claims", "claims"],
  maxIdentities: 50,
  maxIdentityLength: 120,
} as const;
const MAX_DISMISSED_IDENTITIES = STALE_NOTICE_TABLE.maxIdentities;
const MAX_IDENTITY_LENGTH = STALE_NOTICE_TABLE.maxIdentityLength;
const STALE_NOTICE_MODES = [...STALE_NOTICE_TABLE.modes, ...STALE_NOTICE_TABLE.retiredModes];

export const staleNoticeDismissals = spideryarn.table(
  "stale_notice_dismissals",
  {
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    mode: text("mode").notNull(),
    dismissedFor: text("dismissed_for").array().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.mode] }),
    check(
      "stale_notice_dismissals_mode",
      sql`${t.mode} in (${sql.raw(STALE_NOTICE_MODES.map((m) => `'${m}'`).join(", "))})`,
    ),
    check(
      "stale_notice_dismissals_dismissed_for",
      sql`cardinality(${t.dismissedFor}) between 1 and ${sql.raw(String(MAX_DISMISSED_IDENTITIES))} and array_ndims(${t.dismissedFor}) = 1 and array_position(${t.dismissedFor}, null) is null and array_to_string(${t.dismissedFor}, '') ~ '^[!-~]+$' and array_to_string(${t.dismissedFor}, chr(10)) ~ ${sql.raw(`'^[!-~]{1,${MAX_IDENTITY_LENGTH}}(\\n[!-~]{1,${MAX_IDENTITY_LENGTH}})*$'`)}`,
    ),
  ],
);

/**
 * **The command bar's suggestions the owner dismissed** — one row per article.
 * Greg, 2026-10-10 (`spya-yf23zk`): *"It should be possible to dismiss some of
 * them so that they don't come up again if they're not helpful."*
 * docs/plans/261010u-bar-suggestions-capped-dismissable-collapsible-and-the-guide-at-the-top.md.
 *
 * - **Hashes, never words.** `dismissed` holds identities — sixteen hex digits
 *   from src/command-suggest.ts § `suggestionIdentity`, a hash of the kind and
 *   the folded words or mode id. A suggestion's words are written from the
 *   reader's profile; storing them would keep that text after the reader
 *   changed or cleared the profile (GPT Sol's plan review, F2). Nothing here
 *   is ever sent to a model.
 * - **`read_from` is the fingerprint the dismissals belong to** — the
 *   `readFromHash` of the profile and reason the list was made from. Once
 *   either box is edited the list is about somebody else, so a dismissal
 *   posted under a different fingerprint **replaces** the row, and the suggest
 *   route filters only when the stored fingerprint is the one it has just
 *   computed (F6).
 * - **Bounded here as well as in the route**: 1–50 identities, newest kept
 *   (src/store/pg-suggestion-dismissals.ts drops the oldest), each sixteen
 *   lowercase hex digits, one-dimensional, no nulls. The hex-only test on the
 *   joined array is independent of the newline-delimited length test, as in
 *   `stale_notice_dismissals`: otherwise one element holding a newline looks
 *   exactly like two valid elements.
 * - **No `owner_id`**, like `stale_notice_dismissals`: only the owner writes,
 *   and ownership is inherited through the article, which also deletes it.
 * - **`created_at` is when this article first acquired the row and never
 *   moves; `dismissed_at` is the latest dismissal**, including one under a new
 *   fingerprint — docs/project/sql.md § Store when it happened. Nothing reads
 *   either yet.
 *
 * Read by `POST /api/command-suggest/:slug`; never on the public read.
 */
/**
 * The bound `command_suggestion_dismissals`' check holds — the same as
 * src/command-suggest.ts's `MAX_DISMISSED_SUGGESTIONS`, written out here rather
 * than imported, because the public read's predicates import this file and
 * must reach nothing else (tests/public-imports.test.ts).
 * tests/command-suggest-route.test.ts holds the two copies equal.
 */
export const SUGGESTION_DISMISSAL_TABLE = { maxIdentities: 50 } as const;

export const commandSuggestionDismissals = spideryarn.table(
  "command_suggestion_dismissals",
  {
    articleId: uuid("article_id")
      .primaryKey()
      .references(() => articles.id, { onDelete: "cascade" }),
    readFrom: text("read_from").notNull(),
    dismissed: text("dismissed").array().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("command_suggestion_dismissals_read_from", sql`${t.readFrom} ~ '^[0-9a-f]{16}$'`),
    check(
      "command_suggestion_dismissals_dismissed",
      sql`cardinality(${t.dismissed}) between 1 and ${sql.raw(String(SUGGESTION_DISMISSAL_TABLE.maxIdentities))} and array_ndims(${t.dismissed}) = 1 and array_position(${t.dismissed}, null) is null and array_to_string(${t.dismissed}, '') ~ '^[0-9a-f]+$' and array_to_string(${t.dismissed}, chr(10)) ~ '^[0-9a-f]{16}(\\n[0-9a-f]{16})*$'`,
    ),
  ],
);

/**
 * **Every finished mark in the quiz** — the reader's answer and the mark it was
 * given, so that both are still there when they come back.
 * docs/plans/261005b-quiz-answers-are-kept-and-restored.md § The table (report
 * spya-e8ujxn). Until 2026-10-05 nothing about an answer was stored.
 *
 * - **Append-only, one row per finished mark.** Answering a question again
 *   adds a row; the read takes the latest per question
 *   (src/store/pg-quiz-attempts.ts). `created_at` is when the mark finished,
 *   from the database default — no store names it.
 * - **`batch_id` and `question_id` are text with no foreign key**, because the
 *   batch they name lives inside one JSON column (`article_revisions.quiz`)
 *   that *Write them again* overwrites. Which is why **`question` is copied
 *   in**: once the batch has been replaced, the row's ids name nothing, and the
 *   question's words at the time are what keeps it meaning something.
 * - **Rows for a replaced batch are kept**, not shown: the read is scoped to
 *   the current batch, and the export carries all of them.
 * - **No `owner_id`**, like `reading_time`: only the owner writes, and
 *   ownership is inherited through the article, which also takes these rows
 *   with it when it is deleted.
 * - **`verdict` since 2026-10-30**, Greg's option B on q-m9zkx3 (plan
 *   docs/plans/261030c-quiz-keeps-right-or-wrong-and-spacing-adapts.md): the
 *   hidden check's word on this mark, which keeps the deeper green across a
 *   reload and decides when the question comes back (src/quiz-spacing.ts).
 *   Until then it was deliberately not stored — docs/project/privacy.md §
 *   Quiz answers says what changed and what the public page now says.
 *
 * The public read never touches this table.
 */
export const quizAttempts = spideryarn.table(
  "quiz_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    /** `Quiz.batchId` — the batch the answer was marked against. */
    batchId: text("batch_id").notNull(),
    questionId: text("question_id").notNull(),
    /** The question's words when it was answered — see the header. */
    question: text("question").notNull(),
    /**
     * The reader's words as they went to the marker, trimmed. The route holds
     * them to `MAX_QUIZ_ANSWER_CHARS` (src/types.ts); the CHECK below is only
     * non-empty and a ceiling of a million that catches a runaway
     * (docs/project/sql.md § "Except a size limit").
     */
    answer: text("answer").notNull(),
    /** The mark, exactly as the reader saw it. */
    reply: text("reply").notNull(),
    /**
     * **Whether the hidden check judged this answer right** — `QuizVerdict`,
     * or `NULL` when the check failed or declined, and on every row from
     * before 2026-10-30. **`NULL` is never "wrong"**: the check is a cheap
     * model, and a failure of it is not a judgement of the reader
     * (src/quiz-spacing.ts skips it). No `judged_at`: the check finishes
     * before the row is inserted, so `created_at` is its time (GPT Sol agreed,
     * plan 261030c's review).
     */
    verdict: text("verdict").$type<QuizVerdict>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("quiz_attempts_answer_length", sql`char_length(${t.answer}) between 1 and 1000000`),
    check("quiz_attempts_verdict", sql`${t.verdict} in ('right', 'wrong')`),
    /** The one read: this batch's latest answer to each question. */
    index("quiz_attempts_latest").on(t.articleId, t.batchId, t.questionId, t.createdAt.desc()),
    /* Trivially unique, since `id` is the key: it is what
       `chat_threads_origin_quiz_attempt_fk` points at, so a chat about a mark
       carries that mark's article, batch and question exactly. */
    unique("quiz_attempts_attempt_identity").on(t.articleId, t.id, t.batchId, t.questionId),
  ],
);

/* -------------------------------------------------------- reader profile -- */

/**
 * "About you" — the global half of docs/plans/260826t-reader-profile.md, true on
 * every article rather than on one. `ShelfState.purpose` on `articles` above
 * is the other half; src/profile.ts joins the two into one string a prompt
 * can carry.
 *
 * `ownerId` IS the primary key, not a foreign key on a surrogate id: there is
 * exactly one profile per reader, so there is nothing for a second key to
 * distinguish. `src/store/pg-reader.ts` upserts on it — see
 * src/store/pg-lookups.ts for the same shape used for the same reason.
 *
 * **It is the reader's row rather than only their prose**, which is what makes
 * `experimental_since` below belong here rather than in a settings table of its
 * own: one nullable column on a row that already exists, against a table, a
 * foreign key and a join, for one switch. Revisit at three or four settings.
 */
export const readerProfiles = spideryarn.table("reader_profiles", {
  /** `auth.users(id)`. FK in the custom migration, as with every other `owner_id`. */
  ownerId: uuid("owner_id").primaryKey(),
  /** Absent (no row) and empty are treated the same by src/profile.ts; this
      column is simply `null` for "never written". */
  profile: text("profile"),
  /**
   * **Experimental features: null is off, a timestamp is on since then.**
   *
   * A nullable `timestamptz` rather than a `boolean not null default false`, at
   * Greg's direction and for the reason docs/project/sql.md now states
   * generally: the same storage carries strictly more of the truth. "On" and
   * "on since Tuesday" are one column; "on" and a second `experimental_set_at`
   * beside it are two columns that can disagree.
   *
   * Nullable also means **nothing to backfill**: every existing row is already
   * off, because off is what the absence of a date means. (A `not null default
   * false` would not have rewritten the table either — Postgres has stored a
   * constant default as metadata since 11 — but it would have put a value in
   * every reader's row to mean "nobody ever asked them".)
   *
   * `src/store/pg-reader.ts` keeps the *first* date across a re-assertion —
   * turning it on when it is already on must not move it, or the value answers
   * "when did the client last send true" instead of "since when".
   * docs/project/experimental-features.md.
   */
  experimentalSince: timestamp("experimental_since", { withTimezone: true }),
  /**
   * **Generate the main modes after an import: null is on, a timestamp is when
   * the reader switched it off.**
   *
   * The shape `experimental_since` has, inverted because the default is on: a
   * reader with no row, and every row from before this column, gets the modes.
   * Read by the publication that queues them, inside its transaction
   * (src/store/pg-revisions.ts § `publishRevisionIn`), and written by
   * `PATCH /api/reader { autoModes }` from the add page's tick box.
   * docs/plans/261004h-post-import-modes-decided-on-the-server-for-every-import-path.md.
   */
  autoModesOffAt: timestamp("auto_modes_off_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  /**
   * **When the row was first written** — the reader's first profile text or
   * first flip of the switch above, whichever came first. `updated_at` moves
   * on every write; this does not, because neither upsert in
   * src/store/pg-reader.ts names it and the database default fills it in.
   * **Null means a row from before 2026-10-03, when we started keeping it** —
   * nullable on purpose, since no row is given an invented time. AGENTS.md
   * § Writing code, "Store when it happened".
   */
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

/**
 * **One row per account the server has seen**, written on its first
 * authenticated request — which is the only way the server learns of a
 * sign-up at all, since sign-up is Supabase Auth in the browser.
 *
 * It exists to answer one question exactly once across every instance: *is
 * this account new?* `insert … on conflict do nothing returning` gives a row to
 * exactly one request, and that request tells the admin (src/arrivals.ts).
 * The migration that made it backfilled every account that already existed,
 * so shipping it announced nobody.
 *
 * Deliberately nothing but the id and a time: no address, no provider. The
 * address is in `auth.users`, and a second copy would be one more place an
 * erasure has to reach. docs/plans/260930i-email-admin-on-sign-up-and-plan-upgrade.md.
 */
export const readerArrivals = spideryarn.table("reader_arrivals", {
  /** `auth.users(id)`, ON DELETE CASCADE. FK in the migration by hand, like every other owner key. */
  ownerId: uuid("owner_id").primaryKey(),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * **When each account opened an article, at most once per UTC half-hour** —
 * what lets Active days on /admin/users count a day spent only reading.
 * docs/plans/261020y-record-article-opens-with-a-timestamp-for-active-days.md.
 *
 * - **Keyed on the account, not the article.** An open is something the
 *   account did at a moment, which stays true after the article is deleted or
 *   transferred; hung off the article, either would shrink the old owner's
 *   days after the fact (GPT Sol's plan review, finding 2).
 * - **Not which article.** The count needs only when, and which-article-when
 *   is a reading history, which /privacy does not promise to keep.
 * - **The primary key is the throttle.** `slot` is the UTC half-hour the open
 *   fell in, and the insert is `on conflict do nothing`, so a reload or a run
 *   through several articles makes one row, two tabs at once cannot make two,
 *   and a slot never crosses a UTC midnight (src/store/pg-shelf.ts §
 *   `recordOpen`).
 */
export const articleOpenTimes = spideryarn.table(
  "article_open_times",
  {
    /** `auth.users(id)`, ON DELETE CASCADE. FK in the migration by hand, like every other owner key. */
    ownerId: uuid("owner_id").notNull(),
    slot: timestamp("slot", { withTimezone: true }).notNull(),
    /** The first open in the slot. */
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.ownerId, t.slot] })],
);

/**
 * **One row per time the administrator viewed the app as another reader**,
 * read-only — docs/plans/261019n-admin-sees-other-users-articles-and-views-as-them.md
 * § Part 3. Written only by the three `/api/admin/view-as` routes
 * (src/store/pg-view-as.ts) and never deleted by the app, so it is the audit:
 * who looked, at whom, when, for how long and why.
 *
 * - **`nonce_hash`, never the nonce.** The nonce is a bearer half-credential
 *   (useless without the admin's own token, but still one); a sha256 of it is
 *   all a lookup needs, and a leaked table then names nobody's live session.
 * - **`expires_at` is absolute**, `started_at + 30 min`, and nothing extends it.
 * - **Both ids reference `auth.users`, ON DELETE CASCADE**, by hand in the
 *   migration (the header says why Drizzle must not learn about `auth.users`).
 *   CASCADE as `reader_arrivals` and `rate_limit_events` are: this is
 *   bookkeeping about an account, and a RESTRICT would stop a reader who was
 *   once viewed from ever erasing their account.
 */
export const viewAsSessions = spideryarn.table(
  "view_as_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** sha256 of the nonce, lower-case hex. */
    nonceHash: text("nonce_hash").notNull().unique(),
    /** The administrator. `auth.users(id)`, FK in the migration by hand. */
    actorId: uuid("actor_id").notNull(),
    /** The reader whose app was viewed. `auth.users(id)`, FK in the migration by hand. */
    subjectId: uuid("subject_id").notNull(),
    /** Why, in the administrator's words, asked for before the session starts. */
    reason: text("reason").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Stop pressed. Null while live or after it simply expired. */
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => [
    check("view_as_sessions_reason", sql`char_length(${t.reason}) between 1 and 300`),
    /* Viewing yourself as yourself is not a session; it would also make the
       gate's "the subject is not an admin" check the only thing between the
       admin and a self-session, and one check is not enough. */
    check("view_as_sessions_not_self", sql`${t.actorId} <> ${t.subjectId}`),
  ],
);

/* -------------------------------------------------------------- feedback -- */

/**
 * **A bug report, filed by the reader who is looking at the thing that went
 * wrong.** docs/plans/260831aj-feedback-button-and-bug-reports-to-sentry.md.
 *
 * Sentry hears about a *throw*. It does not hear about a summary that is subtly
 * wrong, a column that will not scroll, or a job that reports success and
 * produces nothing — and docs/reusable/silent-success.md says that last class is
 * most of what goes wrong here. The reader is the only instrument that detects
 * those, and this table is the wire from that instrument.
 *
 * ## The row is the authoritative report, which is why it holds everything
 *
 * A copy also goes to Sentry, and Sentry is the *second* destination: the row is
 * written first, and its success is what the reader is told about. So the row has
 * to be the whole report rather than a stub beside it — which is why
 * `diagnostics` and `screenshot` are stored here as well, and why an earlier
 * draft that left screenshot storage undecided was refused in review. If part of
 * a report exists only in Sentry, "the durable row is the report" is false for
 * that part.
 *
 * `mirrored_at` records that Sentry took it. The crash window between the insert
 * and the mirror is real, small, and accepted rather than engineered away; an
 * outbox is more machinery than an alpha feedback button is worth, and
 * `mirrored_at is null` is the query that finds anything stranded.
 *
 * ## One answer, and it used to be three
 *
 * *Steps to reproduce*, *what you expected*, *what you saw* were three `text`
 * columns, on the argument that "how many reports mention scrolling" should be a
 * query rather than a regex over prose — docs/project/sql.md. They are gone, and
 * the argument for splitting them turned out to be worth less than what it cost
 * at the other end. Greg, 2026-09-02:
 *
 * > It has three input boxes. I worry that will be intimidating/off-putting to
 * > users, so let's combine them into one.
 *
 * Three boxes is a form, and a form is a thing you fill in once you have decided
 * to file a bug. The reader this feature exists for is the one who was merely
 * annoyed — docs/reusable/silent-success.md is why: most of what goes wrong in
 * this app never throws, so the reader is the only instrument that detects it,
 * and an instrument you have to fill in a form to use is an instrument nobody
 * uses.
 *
 * So there is one `body`, and `kind` beside it. The three old columns were
 * **backfilled into `body` with their headings kept and then dropped** — Greg's
 * call, over keeping them as dead nullable columns:
 * docs/plans/260902m-one-feedback-box-with-a-kind-toggle-and-dictation.md.
 *
 * ## What is deliberately NOT here
 *
 * **This section used to begin with the URL**, and had gone on saying so for a
 * day after the `url` column below arrived — it was Greg's call to reverse it,
 * and the reasoning is on that column. What is still true is the *reason* the
 * vocabulary existed: this app's addresses carry `?q=` and `?find=`, which are
 * reader-typed search text, and `/add/<a whole third-party URL>`, which may
 * carry a token. So the address is now stored knowingly and the reader is told
 * so (docs/project/privacy.md § What a bug report carries), rather than kept
 * out.
 *
 * **Article prose.** The diagnostics blob carries block *ids*, never block text
 * — docs/project/block-ids.md is why an id is enough, and src/monitoring-scrub.ts
 * is why the text may not go. Greg's own question contains the argument:
 * *"presumably we already have it in our database"*.
 *
 * ## No foreign key on `slug`
 *
 * `articles.slug` is unique, so one is possible, and it is wrong. A report is a
 * historical fact about a moment; deleting the article must not delete the
 * report of the bug, and must not fail because a report exists. The slug is
 * recorded as what the reader was looking at, and it is looked up by hand
 * afterwards.
 */
export const feedback = spideryarn.table(
  "feedback",
  {
    /**
     * **Client-minted, and the idempotency key**, exactly as `comments.id` is:
     * a double-clicked Save and a retried POST carry the id the browser already
     * has, so the second one finds the first and files nothing.
     */
    id: text("id").notNull(),
    /** `auth.users(id)`. FK in a custom migration, as with every other `owner_id`. */
    ownerId: uuid("owner_id").notNull(),
    /**
     * **A snapshot of the gate's email, not a join.** `auth.users` is not ours
     * and an address can change; what we want months later is the address this
     * reader had when they wrote to us. Never a value the browser supplied.
     */
    reporterEmail: text("reporter_email").notNull(),
    /**
     * **What the reader wrote**, in one box, in their own order.
     *
     * `not null`, which is the whole of the old `feedback_says_something`: a
     * report with nothing in it is not a report, and that is now the column's
     * type rather than a constraint beside it. Reports filed before 2026-09-02
     * carry the three old answers glued together with their headings, so the
     * backfill is what made this possible — see the migration.
     */
    body: text("body").notNull(),
    /**
     * *A problem*, *a suggestion* or (an admin only) *a discussion* —
     * `FEEDBACK_KINDS` in src/types.ts.
     *
     * **Nullable, and starting unset is the design.** Greg, 2026-09-02: *"don't
     * default to Problem. Default to null/unknown."* So null means the reader
     * did not say, which is also true of every report filed before the toggle
     * existed, and the two are the same fact rather than two that have to be
     * told apart.
     */
    kind: text("kind"),
    /**
     * Whether the reader ticked *Send extra diagnostics*, recorded as its own
     * fact rather than inferred from `diagnostics` being present: "they said yes
     * and there was nothing to collect" and "they said no" are different
     * answers, and only one of them is a bug in the collector.
     */
    consented: boolean("consented").notNull(),
    /**
     * **The address the reader was at, whole** — `route_kind`, a closed
     * vocabulary of ten route names, until 2026-09-02.
     *
     * The vocabulary existed to keep the address bar out of this table, and it
     * was Greg's call to reverse that: *"I think it's fine (and even
     * advantageous) to store the url with the Feedback"*. What it cost was a
     * migration for every new page, and a 500 on a valid report whenever its
     * four hand-mirrored copies drifted. `isWebUrl` (src/urls.ts) and the
     * route's length limit replace it; the CHECK below only catches a runaway.
     * This column is `text` because a URL has no vocabulary to close.
     *
     * The whole address reaches Sentry too, deliberately — see
     * docs/project/privacy.md § What a bug report carries, which is where the
     * reader is told so.
     *
     * **Nullable, and that is the stale-tab case rather than laziness.** A
     * reader whose bundle was loaded before this deploy posts `routeKind` and
     * no `url` at all, and this is the one endpoint where a client and a server
     * disagreeing is likely to be the very thing they are trying to report. So
     * an old report is filed with `null` here rather than refused — the same
     * call `LEGACY_ANSWER_FIELDS` in src/routes.ts makes one field over. `null`
     * means *an old client*, and it stops meaning anything once those bundles
     * are gone.
     */
    url: text("url"),
    /** The article they were on, where there was one. No FK — see the header. */
    slug: text("slug"),
    /** `__SPIDERYARN_BUILD_COMMIT__`, so a report names a deploy and its source maps. */
    buildCommit: text("build_commit"),
    environment: text("environment").notNull(),
    /**
     * `x-vercel-id` for the submit itself — Greg's *"anything else that will
     * help us correlate it with our Vercel logs"*, and the only thing in this
     * repo that ties a browser to a line in one.
     */
    requestVercelId: text("request_vercel_id"),
    /**
     * The opt-in diagnostics, as **one opaque blob**.
     *
     * The JSONB exception docs/project/sql.md allows, and here is the sentence
     * it demands: this is a versioned artefact that only means anything as a
     * whole, its shape will change, and **no part of it is queried** — the
     * fields worth pivoting on (the route, the slug, the build, the Vercel id)
     * are columns beside it, precisely so that nothing ever needs to index into
     * this. `article_revisions.summary` is the precedent.
     */
    diagnostics: jsonb("diagnostics").$type<FeedbackDiagnosticsPayload>(),
    /**
     * Which shape `diagnostics` has. A column rather than a key inside the blob,
     * so an old report can be found without reading every blob — and so there is
     * one copy of the number rather than two that can disagree.
     */
    diagnosticsVersion: integer("diagnostics_version"),
    /**
     * A screenshot the reader pasted in — already downscaled, and held by the
     * route to `MAX_FEEDBACK_SCREENSHOT_BYTES` in **decoded** bytes, because
     * client-side downscaling is not validation.
     *
     * `bytea` and not a bucket reference: it is small, it is bounded, and a
     * reference would give the report a second place to be incomplete.
     * `feedback_screenshot_size` below is 50 MiB, the largest object we take
     * anywhere (`uploads_claimed_bytes`): a ceiling that only catches a runaway,
     * not the product's limit (docs/project/sql.md § "Except a size limit",
     * plan 261007q). The filename and content type
     * are never stored — the route writes a constant pair, so a client-supplied
     * MIME type or filename can never be forwarded.
     */
    screenshot: bytea("screenshot"),
    /**
     * **Null until the report was handed to Sentry**, which is a different fact
     * from Sentry having taken it — and they were one column until GPT Sol's
     * code review, 2026-08-31, pointed out that the SDK sends asynchronously and
     * swallows transport failures, so the one column said *delivered* for
     * reports that went nowhere.
     */
    mirrorAttemptedAt: timestamp("mirror_attempted_at", { withTimezone: true }),
    /** Null until Sentry **acknowledged** it. See the header on the crash window. */
    mirroredAt: timestamp("mirrored_at", { withTimezone: true }),
    sentryEventId: text("sentry_event_id"),
    /**
     * **When an administrator marked this report as one to leave alone**, or
     * null. The only field on the row the reader did not send and the server
     * did not record at filing: Greg, 2026-10-03 (`spya-g95x4j`), *"I just saw
     * feedback that I wished I could delete, and there wasn't a way to do it,
     * or at least mark it as to be ignored."* A mark rather than a delete, so
     * it can be taken back and the report itself is never changed.
     * `scripts/feedback-unswept.ts` leaves a marked row out of the agents'
     * queue. Nothing a reader sees reads it, bar one: an admin's own Earlier
     * tab shows their ignored report as *Set aside* (261007d).
     * docs/plans/261003j-mark-a-feedback-report-as-ignored-from-the-admin-page.md.
     */
    ignoredAt: timestamp("ignored_at", { withTimezone: true }),
    /**
     * **The report's number, as people say it: `#212`, "feedback 212".** One
     * sequence across every owner, so a number names one report — which the
     * `spya-` id, minted by a browser and unique only per owner, does not.
     * Greg, 2026-10-06 (`spya-cnbv8f`): *"give every single feedback report
     * its own ID somehow, so that it would be easy for us to refer to them in
     * conversation."*
     *
     * Stored, not a rank computed on read: a number said in conversation has
     * to mean the same report next month, whatever is deleted in between.
     * An identity column, so the database hands the next one to any insert
     * that does not name it — including code deployed before the column was.
     * Rows from before the column were numbered in the order they were filed
     * (the migration). Shown only to an admin today; nothing else reads it.
     * docs/plans/261007d-earlier-tab-says-what-became-of-each-report-numbers-them-and-asks-greg-questions-in-place.md.
     */
    number: integer("number").notNull().generatedByDefaultAsIdentity({ name: "feedback_number_seq" }),
    createdAt: createdAt(),
  },
  (t) => [
    /** A number names exactly one report, whoever filed it. */
    uniqueIndex("feedback_number_unique").on(t.number),
    /**
     * **The composite key IS the idempotency key**, the same shape
     * `comments` uses for the same reason: the id is minted by a browser, so it
     * is unique within the thing it was minted for and not globally. One
     * constraint doing both jobs rather than a surrogate key plus a unique
     * index that nothing else ever uses.
     */
    primaryKey({ columns: [t.ownerId, t.id] }),
    /** The same CHECK every other minted id is held to — `mintId()`, one regex. */
    check("feedback_id_format", sql`${t.id} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX}'`)}`),
    /**
     * **The closed vocabulary, written out by hand** — like `comments_status`
     * and `checkpoints_namespace` above, and unlike the temptation.
     *
     * `FEEDBACK_ENVIRONMENTS` in src/types.ts is the same list, and building
     * this constraint *from* that array was tried and reverted: it would make
     * this file import src/types.ts at **runtime**, and
     * src/store/public-slug.ts imports this one — so the public read path's
     * import graph would grow a node, which tests/public-imports.test.ts calls a
     * regression whatever the node is.
     *
     * So the list is in two places, and the drift is caught **behaviourally**
     * instead: tests/feedback-store.test.ts files a report under every value of
     * the union and watches the database take it. A value added to the union and
     * not to the CHECK below goes red there, at the insert, which is where it
     * would have hurt.
     *
     * **There were two of these until 2026-09-02.** `feedback_route_kind` held
     * ten route names, and it is gone with the column — see `url` above for why,
     * and note the shape of the argument, because it applies to the next
     * constraint somebody is tempted to write: a vocabulary that has to be
     * widened by migration every time the product grows a page is a vocabulary
     * whose escape hatch gets used, and an escape hatch in use is worse data
     * than no constraint.
     */
    check(
      "feedback_environment",
      sql`${t.environment} in ('production', 'preview', 'development', 'test')`,
    ),
    /**
     * **Non-empty, and under a ceiling**, which is the whole of what this
     * column promises. The 2048 a reader can send is `MAX_FEEDBACK_URL_CHARS`
     * in src/types.ts, held by the route; 10,000 here only catches a runaway
     * (docs/project/sql.md § "Except a size limit", plan 261007q).
     *
     * That the value is an `http(s)` address is `isWebUrl`'s job at the route,
     * not this constraint's: a URL grammar in SQL would be a second, worse
     * parser, and the one place that decides what a web URL is already exists.
     */
    check(
      "feedback_url_shape",
      sql`${t.url} is null or (length(btrim(${t.url})) > 0 and length(${t.url}) <= 10000)`,
    ),
    /**
     * Non-empty, and under a ceiling of a million characters.
     *
     * **The ceiling is not the product's limit.** What stops one paste of an
     * entire article becoming an attachment on its way to Sentry is
     * `MAX_FEEDBACK_BODY_CHARS` (20,000) in the dialog and the route. Greg,
     * 2026-10-07: *"I don't see the point of including a character/size limit
     * on fields. or if we're going to, make it very high"* — so this only
     * catches a runaway, and the reader's limit moves without a migration
     * (docs/project/sql.md § "Except a size limit", plan 261007q).
     * tests/feedback-store.test.ts files one past the product's limit and
     * refuses one past this.
     *
     * **It may never go below 12,072**, three old answers: the backfill of
     * 2026-09-02 glued three answers, each capped at 4,000
     * (`MAX_LEGACY_FEEDBACK_ANSWER_CHARS`), under their headings, so a lower
     * CHECK would fail on a row that was legal when it was filed. GPT Sol's
     * review of that plan, 2026-09-02.
     */
    check(
      "feedback_body_shape",
      sql`length(btrim(${t.body})) > 0 and length(${t.body}) <= 1000000`,
    ),
    /**
     * The third closed vocabulary, written out by hand for the reason the two
     * above are. `FEEDBACK_KINDS` in src/types.ts is the same list, and
     * tests/feedback-store.test.ts files a report under every value of it.
     *
     * **Null is a member of the domain and not of the list**: it means the
     * reader did not say, which is what the toggle starts as.
     */
    check("feedback_kind", sql`${t.kind} is null or ${t.kind} in ('problem', 'suggestion', 'discussion')`),
    check("feedback_reporter_email", sql`length(btrim(${t.reporterEmail})) > 0`),
    /**
     * **Diagnostics cannot exist without consent.** The tick-box is the whole
     * argument for this feature being an exception to
     * src/monitoring-scrub.ts's rule, so it is a constraint rather than an
     * intention: a row that carries diagnostics the reader did not agree to is
     * a state this database does not have.
     *
     * The screenshot is deliberately not covered. Pasting a picture into the
     * box *is* the consent for that picture, and it is a separate act from the
     * tick-box — gating it on `consented` would refuse a report a reader
     * knowingly assembled.
     */
    check("feedback_diagnostics_consented", sql`${t.consented} or ${t.diagnostics} is null`),
    /** The blob and its version arrive together or not at all. */
    check(
      "feedback_diagnostics_version",
      sql`(${t.diagnostics} is null) = (${t.diagnosticsVersion} is null)`,
    ),
    check(
      "feedback_screenshot_size",
      sql`${t.screenshot} is null or octet_length(${t.screenshot}) <= 52428800`,
    ),
    /**
     * An event id without a time it was mirrored would be a row that says Sentry
     * both did and did not take this. `markMirrored` writes both in one
     * statement; this is what makes that the only possibility.
     */
    check(
      "feedback_mirrored_pair",
      sql`${t.sentryEventId} is null or ${t.mirroredAt} is not null`,
    ),
    /**
     * **Delivered implies attempted.** A row saying Sentry acknowledged a report
     * we never handed over is the state this pair of columns exists to make
     * impossible, so it is a constraint rather than an ordering somebody
     * remembers in src/feedback.ts.
     */
    check(
      "feedback_mirror_attempted_first",
      sql`${t.mirroredAt} is null or ${t.mirrorAttemptedAt} is not null`,
    ),
    /**
     * **The rate cap's only query**, and the reason it can be a `count` rather
     * than a scan: a fixed number of reports an hour, per owner, counted over
     * `(owner_id, created_at)` inside the transaction that is about to insert.
     * src/store/pg-feedback.ts.
     */
    index("feedback_owner_created_idx").on(t.ownerId, t.createdAt),
  ],
);

/**
 * **One row per report whose reader we have emailed, or tried to, that it
 * shipped** — the ledger behind the last step of `npm run deploy`
 * (scripts/feedback-shipped-emails.ts). Greg, 2026-10-02: *"When someone (other
 * than an admin …) has submitted a Feedback report that gets shipped &
 * deployed, send them an email"*.
 *
 * Every deploy reconciles against it: a shipped report from a reader with no
 * `sent` row here gets a letter. `failed` is a definite refusal and is retried
 * by the next deploy; `sending` is either in flight or a send that may have
 * gone, and only a person moves it on. **No address is stored**: the letter
 * goes to the account's current confirmed address, read at send time, and
 * `feedback.reporter_email` stays the address the reader had when they wrote.
 * docs/plans/261002f-email-readers-when-their-feedback-ships.md.
 */
export const feedbackShippedEmails = spideryarn.table(
  "feedback_shipped_emails",
  {
    ownerId: uuid("owner_id").notNull(),
    reportId: text("report_id").notNull(),
    status: text("status").notNull(),
    /** Bumped by each reservation. */
    attempts: integer("attempts").notNull().default(1),
    /** Why the last attempt did not end `sent`: an error name, never a body or an address. */
    detail: text("detail"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.reportId] }),
    /* Erasing the report erases the record that we wrote about it. */
    foreignKey({
      name: "feedback_shipped_emails_feedback_fk",
      columns: [t.ownerId, t.reportId],
      foreignColumns: [feedback.ownerId, feedback.id],
    }).onDelete("cascade"),
    check("feedback_shipped_emails_status", sql`${t.status} in ('sending', 'sent', 'failed')`),
    check("feedback_shipped_emails_attempts", sql`${t.attempts} >= 1`),
    check(
      "feedback_shipped_emails_detail_length",
      sql`${t.detail} is null or char_length(${t.detail}) <= 10000`,
    ),
  ],
);

/**
 * **What an admin replied to a question an agent asked** — one row a reply,
 * written only by `POST /api/admin/feedback/answers`, read by the Earlier tab
 * (the admin's own newest reply under each open question) and by
 * `scripts/feedback-questions.ts --answers` (every reply, for agents).
 * docs/plans/261007d-earlier-tab-says-what-became-of-each-report-numbers-them-and-asks-greg-questions-in-place.md.
 *
 * > you can ask me inside the feedback dialogue on Spideryarn, and I can
 * > respond there
 * >
 * > — Greg, 2026-10-06 (`spya-sshjd2`)
 *
 * **A table of its own, not rows of `feedback`**: a reply is not a report, and
 * as one it would have appeared as a second open report on `/admin/feedback`
 * and in Sentry (GPT Sol's plan review, F2). Nothing here is mirrored anywhere.
 *
 * `question_id` is a text id with **no foreign key**: the question is a file in
 * git (`docs/user-feedback/questions/`), compiled into the server, and the
 * route checks the id against that list before it writes. Append-only: a
 * second reply to one question is a second row.
 */
export const feedbackQuestionAnswers = spideryarn.table(
  "feedback_question_answers",
  {
    /** Client-minted, and the idempotency key, exactly as `feedback.id` is. */
    id: text("id").notNull(),
    /** `auth.users(id)`. FK in the migration by hand, as with every other `owner_id`. */
    ownerId: uuid("owner_id").notNull(),
    /** `q-k3m9qt`: src/feedback-question-values.ts § `isFeedbackQuestionId`. */
    questionId: text("question_id").notNull(),
    /** What the admin typed or said. Plain text. */
    body: text("body").notNull(),
    /**
     * **Which deployment wrote the row, asked of the server**, as
     * `feedback.environment` is and from the same mapping. It is what lets the
     * script that reads production tell a reply written there from one written
     * by a local stack pointed at the wrong database (plan 261007d, F13).
     */
    environment: text("environment").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    /** The composite key is the idempotency key, as on `feedback`. */
    primaryKey({ columns: [t.ownerId, t.id] }),
    check("feedback_question_answers_id_format", sql`${t.id} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX}'`)}`),
    /* The same six characters after `q-` as after `spya-`: one id rule. */
    check(
      "feedback_question_answers_question_id_format",
      sql`${t.questionId} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX.replace(ID_PREFIX, "q-")}'`)}`,
    ),
    /* `feedback_environment`'s list, written out for the reason given there. */
    check(
      "feedback_question_answers_environment",
      sql`${t.environment} in ('production', 'preview', 'development', 'test')`,
    ),
    /* Non-empty and under a ceiling, in `feedback_body_shape`'s style. The
       reply box and the route hold a reply to `MAX_FEEDBACK_ANSWER_CHARS`
       (src/types.ts); the million here only catches a runaway, so the two no
       longer have to move together (docs/project/sql.md § "Except a size
       limit", plan 261007q). */
    check(
      "feedback_question_answers_body_shape",
      sql`length(btrim(${t.body})) > 0 and length(${t.body}) <= 1000000`,
    ),
  ],
);

/**
 * **An admin's "not now" on a question an agent asked** — one row per admin
 * per question, written only by `POST /api/admin/feedback/deferrals`, read by
 * the Earlier tab (which group the thread is in) and by
 * `scripts/feedback-questions.ts --answers` (so agents do not chase it).
 * docs/plans/261008i-needs-a-decision-becomes-threads-you-can-reply-to-or-defer.md, decision 3.
 *
 * > And maybe there should be a button to say, do you know what, I think for
 * > now let's defer this as an alternative to replying.
 * >
 * > — Greg, 2026-10-08 (`spya-t6nmxt`)
 *
 * **A time, not a flag, and reversible**: `deferred_at` is when it was
 * deferred, null once brought back; `updated_at` is when either last
 * happened. Both are the database's `now()`, the same clock as a reply's
 * `created_at`, because the thread's state is the later of the two (F2).
 * Writes are conditional both ways (F5), so a retry changes neither time.
 *
 * `question_id` has no foreign key, for `feedback_question_answers`' reason.
 * `environment` is the server's, as there (F6).
 */
export const feedbackQuestionDeferrals = spideryarn.table(
  "feedback_question_deferrals",
  {
    /** `auth.users(id)`. FK in the migration by hand, as with every other `owner_id`. */
    ownerId: uuid("owner_id").notNull(),
    /** `q-k3m9qt`. */
    questionId: text("question_id").notNull(),
    /** When it was deferred; null once brought back. */
    deferredAt: timestamp("deferred_at", { withTimezone: true }),
    /** When it was last deferred or brought back. */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** Which deployment wrote the row, asked of the server. */
    environment: text("environment").notNull(),
    /**
     * When it was first deferred, which neither of the two times above keeps:
     * both move on a later press. Store when it happened (docs/project/sql.md).
     */
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.questionId] }),
    check(
      "feedback_question_deferrals_question_id_format",
      sql`${t.questionId} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX.replace(ID_PREFIX, "q-")}'`)}`,
    ),
    check(
      "feedback_question_deferrals_environment",
      sql`${t.environment} in ('production', 'preview', 'development', 'test')`,
    ),
  ],
);

/**
 * **The questions an agent has put to an admin, as the dialog serves them** —
 * one row a question, written only by `scripts/feedback-questions.ts
 * --publish`, read by the admin's *Needs a decision* and by the routes that
 * take a reply or a deferral. docs/plans/261021h-agent-questions-reach-needs-a-decision-without-a-deploy.md.
 *
 * > I guess I had assumed that the Needs Input sections are being stored and
 * > surfaced from the database. […] that way then you can always be sure that
 * > anything you've submitted there is going to be live to me immediately.
 * >
 * > — Greg, 2026-10-21
 *
 * **A published copy of a file** under `docs/user-feedback/questions/`, which
 * stays the one place a question is written: nobody edits a row, and publishing
 * overwrites it from the file. `refs:` is never here, because it is for agents
 * and nothing in this table may be unfit for a browser. No owner: a question is
 * asked of every admin. The checks repeat the file's rules
 * (src/feedback-question-values.ts) so a row written any other way cannot be
 * bigger or stranger than a file could be; Postgres counts code points where
 * the file's rule counts UTF-16 units, so a file within its limit always fits.
 */
export const feedbackQuestions = spideryarn.table(
  "feedback_questions",
  {
    /** `q-k3m9qt`, the file's name. */
    id: text("id").primaryKey(),
    /** One line, at most `MAX_FEEDBACK_QUESTION_TITLE_CHARS`. */
    title: text("title").notNull(),
    /** The `spya-` id of the report it is about, or null (`report: none`). */
    report: text("report"),
    /** `repeats:`, the reports folded into `report`'s note. Empty when `report` is null. */
    repeats: text("repeats").array().notNull().default(sql`'{}'::text[]`),
    /** `yyyy-mm-dd`, the file's `asked:`. Text, as the file has it: it is shown, never compared. */
    asked: text("asked").notNull(),
    /** Plain text, at most `MAX_FEEDBACK_QUESTION_BODY_CHARS`. Never rendered as markup. */
    body: text("body").notNull(),
    /** `open` or `answered`. Publishing never moves an answered row back to open. */
    status: text("status").notNull(),
    /** `acted:`, the replies an agent has acted on. Publishing never drops one. */
    acted: text("acted").array().notNull().default(sql`'{}'::text[]`),
    /** When it was first published. */
    createdAt: createdAt(),
    /** When a publish last changed it. */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "feedback_questions_id_format",
      sql`${t.id} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX.replace(ID_PREFIX, "q-")}'`)}`,
    ),
    check(
      "feedback_questions_report_format",
      sql`${t.report} is null or ${t.report} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX}'`)}`,
    ),
    check("feedback_questions_repeats_need_report", sql`${t.report} is not null or cardinality(${t.repeats}) = 0`),
    check("feedback_questions_title_shape", sql`length(btrim(${t.title})) > 0 and length(${t.title}) <= 120`),
    check("feedback_questions_body_shape", sql`length(btrim(${t.body})) > 0 and length(${t.body}) <= 6000`),
    check("feedback_questions_asked_format", sql`${t.asked} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`),
    check("feedback_questions_status", sql`${t.status} in ('open', 'answered')`),
  ],
);

/**
 * **More words an admin added to one of their own earlier reports** — one row
 * an addendum, written only by `POST /api/admin/feedback/addenda`, read by the
 * admin's Earlier tab (under the report's own words) and by
 * `scripts/feedback-reporter.ts` and `scripts/feedback-unswept.ts` (for agents).
 * docs/plans/261010o-addendum-to-an-earlier-feedback-report.md.
 *
 * > Make it possible for me to add a reply as a kind of addendum to any
 * > earlier open feedback reports.
 * >
 * > — Greg, 2026-10-10 (`spya-saz0yw`)
 *
 * **A table of its own**, not a column on `feedback` and not rows of
 * `feedback_question_answers`: a reply belongs to a question, an addendum to a
 * report, and one table for both would be a nullable `question_id` beside a
 * nullable `report_id`. Not a report either: never mirrored, never rate-capped,
 * never in the endings map. Append-only; rows are never deleted.
 *
 * **The composite foreign key is what makes "own reports only" a key** rather
 * than a good intention (docs/project/sql.md): the row is written under the
 * signed-in owner, so an addendum to a report id that is not that owner's own
 * cannot exist. `restrict`, so an addendum is never silently lost with its
 * report.
 */
export const feedbackAddenda = spideryarn.table(
  "feedback_addenda",
  {
    /** Client-minted, and the idempotency key, exactly as `feedback.id` is. */
    id: text("id").notNull(),
    /** `auth.users(id)`. FK in the migration by hand, as with every other `owner_id`. */
    ownerId: uuid("owner_id").notNull(),
    /** The report it adds to: `feedback.id`, under the same owner. */
    reportId: text("report_id").notNull(),
    /** What the admin typed or said. Plain text. */
    body: text("body").notNull(),
    /** Which deployment wrote the row, asked of the server, as `feedback_question_answers.environment`. */
    environment: text("environment").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    /** The composite key is the idempotency key, as on `feedback`. */
    primaryKey({ columns: [t.ownerId, t.id] }),
    foreignKey({
      name: "feedback_addenda_feedback_fk",
      columns: [t.ownerId, t.reportId],
      foreignColumns: [feedback.ownerId, feedback.id],
    }).onDelete("restrict"),
    check("feedback_addenda_id_format", sql`${t.id} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX}'`)}`),
    check("feedback_addenda_report_id_format", sql`${t.reportId} ~ ${sql.raw(`'${SPIDERYARN_ID_REGEX}'`)}`),
    /* `feedback_environment`'s list, written out for the reason given there. */
    check(
      "feedback_addenda_environment",
      sql`${t.environment} in ('production', 'preview', 'development', 'test')`,
    ),
    /* Non-empty and under a ceiling that only catches a runaway, in
       `feedback_body_shape`'s style. The product's limit is the route's: all of
       one report's addenda together at most `MAX_FEEDBACK_BODY_CHARS`
       (src/types.ts), checked under the report's row lock in
       src/store/pg-feedback.ts § `submitAddendum`. */
    check(
      "feedback_addenda_body_shape",
      sql`length(btrim(${t.body})) > 0 and length(${t.body}) <= 1000000`,
    ),
    /** The Earlier list's and the scripts' lookup: a report's addenda. */
    index("feedback_addenda_owner_report_idx").on(t.ownerId, t.reportId),
  ],
);

/* ----------------------------------------------------------- checkpoints -- */

/**
 * **Work a failed attempt already paid for, so the next attempt does not buy it
 * again.** The Postgres home of `labels-progress.json` and `pdf-chunks/<key>.json`
 * — docs/plans/260827aa-delete-the-importer.md § B3.
 *
 * ## The key is the article and the question, never the revision
 *
 * A retry is a **new job** (src/jobs.ts), and a new job begins a new draft
 * revision. So a checkpoint keyed on `revision_id` is written on every run and
 * read on none, and the only symptom is a larger bill — the plan's own § *B3's
 * key is not the revision* says this at length. `article_id` is stable across
 * every attempt, so it may be in the key and `revision_id` may not.
 *
 * `key` is a caller-supplied content address — a digest over everything the
 * work was about. Nothing here interprets it, and nothing may start to: what
 * makes an entry reusable is that the question is identical, and what makes it
 * unusable is that the question changed. Both are the same sentence, which is
 * why no part of this table ever has to invalidate anything.
 *
 * ## Why `article_id` and not a globally shared row
 *
 * A pure content address with no article would let two readers who uploaded the
 * same PDF share one transcription. That is not today's behaviour — the labels
 * checkpoint already gates on `slug`, and `pdf-chunks/` already lives inside
 * `data/<slug>/` — so removing the article would be *adding* cross-reader
 * sharing, which nobody asked for and which would need its own argument about
 * what a cache hit tells a stranger. Scoping to the article keeps every reuse
 * that matters (every retry, and every re-run of the same article) and costs
 * only the reuse nobody has ever had.
 *
 * ## And therefore no `owner_id`
 *
 * `article_id` is `not null`, so every row belongs to exactly one article, and
 * `articles.owner_id` is the owner. That is the rule src/owner.ts states and
 * `revision_blocks`, `revision_step_runs` and `block_identities` all follow:
 * carrying the owner twice is a second copy to disagree with the first.
 * `ai_calls` is the documented exception because its `article_id` is `on delete
 * set null` and half its rows have no article at all — neither is true here.
 *
 * `on delete cascade` is doing privacy work, not tidiness: a checkpoint holds a
 * transcription of the reader's own document, and deleting the article has to
 * take it with it rather than leave it for a sweep.
 *
 * ## Retention
 *
 * `last_used_at` is bumped on every hit as well as on the write, because
 * `created_at` cannot tell a hot cache entry from a dead one — an article
 * re-read every week would be swept on its birthday. The sweep is
 * `scripts/checkpoints-sweep.ts`; nothing schedules it yet, and
 * docs/plans/260827aa-delete-the-importer.md § B3 says why that is safe.
 */
export const checkpoints = spideryarn.table(
  "checkpoints",
  {
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    /**
     * Which checkpoint this is. **Deliberately not a `StepName`**, and the
     * reason has changed rather than gone away. It used to be that `labels` was
     * not a step at all and `revision_step_runs_step` rejected the name; stage
     * 2a of docs/plans/260906a-labels-leave-the-blocking-hierarchy-step.md
     * brought the step back, so that CHECK now accepts it. What still holds is
     * the other half: `structure` writes **two** kinds of checkpoint
     * (`structure-whole-document` and `structure-deepen`), so a namespace keyed on
     * the step name would share one key space between them for no reason. A
     * closed set,
     * with the CHECK below, for the same reason `revision_step_runs_step` is
     * closed: a typo would otherwise open a namespace nothing ever reads.
     */
    namespace: text("namespace").notNull(),
    /** The content address. Opaque here; `CHECKPOINT_KEY_RE` in src/store/checkpoints.ts. */
    key: text("key").notNull(),
    value: jsonb("value").notNull(),
    createdAt: createdAt(),
    /** When something last asked this question and got this answer. */
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.namespace, t.key] }),
    /**
     * **The other copy of `CheckpointNamespace`** (src/store/checkpoints.ts),
     * and the two are checked against each other by *"the checkpoints namespace
     * CHECK lists exactly the namespaces the type has"* in
     * tests/db-schema.test.ts. Adding a name to the union without adding it here
     * is a write Postgres refuses — and the callers deliberately treat a failed
     * checkpoint write as a `warn`, so the only symptom would be the bill.
     */
    check(
      "checkpoints_namespace",
      sql`${t.namespace} in ('structure-deepen','structure-labels','structure-whole-document','pdf-chunk','illustrated-brief')`,
    ),
    /**
     * The same rule as `CHECKPOINT_KEY_RE`, here as well, because the
     * filesystem adapter (deleted 2026-09-01) turned this string into a **file
     * name**. A key the database would take and the filesystem would not was a
     * divergence that showed up as one store working and the other quietly not — and no dot is
     * allowed at all, so `..` is impossible by construction rather than by a
     * second check. Lower case only: macOS filesystems are case-insensitive, so
     * two keys differing only in case would be one file and two rows.
     */
    check("checkpoints_key_format", sql`${t.key} ~ '^[a-z0-9][a-z0-9_-]{0,127}$'`),
    /** The sweep's only query. */
    index("checkpoints_last_used_at").on(t.lastUsedAt),
  ],
);

/* --------------------------------------------------------------- billing -- */

/**
 * **What we sell — as rows, so it can be changed without a deploy.**
 *
 * Greg's call, 2026-09-02, asked for after the tiers had already been built as
 * constants: *"instead of adding them as environment variables, could we add
 * them to the database, so that it's easier to modify (e.g. for agents, in UI,
 * etc)"*. He was offered ids-only, ids-and-quotas, or the whole table, and took
 * the whole table with the costs stated.
 *
 * **This table is the source of truth and Stripe follows it.** Edit a row (or
 * insert one), run `npx tsx scripts/stripe-setup.ts --apply`, and the script
 * creates or replaces the Stripe product and price to match and writes
 * `stripe_price_id` back. Nothing is ever pasted into an environment file, on
 * any machine — which is the whole point, and why `STRIPE_PRICE_READER` and its
 * siblings are gone.
 *
 * ## What that bought, and what it cost
 *
 * `PaidTier` used to be a TypeScript union of two literals, so the compiler
 * refused an unknown tier and `tests/billing-tiers.test.ts` could check the
 * invariants over constants. Tier ids are now strings from a database and none
 * of that is available. The invariants did not go away; they moved **into the
 * schema**, where they hold for every writer including a hand-typed `UPDATE` at
 * midnight, which is what docs/project/sql.md § *Get the database to do the
 * work* asks for. See the CHECKs below.
 *
 * The one invariant a CHECK cannot express — a dearer tier must not allow fewer
 * ingests, which is a statement about *pairs* of rows — is asserted in
 * `tests/billing-tiers.test.ts` against the seeded rows instead.
 *
 * ## Sold, not merely defined
 *
 * `stripe_price_id` is null until the setup script has run. A tier with no
 * price cannot be sold and is not offered — `entitlementForRow` will never
 * match a subscription to it, because matching happens by price id.
 */
export const billingTiers = spideryarn.table(
  "billing_tiers",
  {
    /**
     * Internal id — `reader`, `researcher`. Appears in logs and in
     * `billing_accounts` reporting, never to a customer.
     *
     * The primary key rather than a surrogate uuid: it is a short stable name
     * chosen by a person, it is what a human editing this table will type, and
     * a second key would only add a number to remember.
     */
    id: text("id").primaryKey(),
    /** Customer-visible, on the Stripe product and the Checkout page. */
    productName: text("product_name").notNull(),
    description: text("description").notNull(),
    /** New article ingests allowed per billing period. */
    ingestsPerPeriod: integer("ingests_per_period").notNull(),
    /**
     * The stable handle Stripe indexes, and what makes the setup script
     * idempotent. **Never change one on a tier that has been sold**: it is how
     * a re-run finds the price it made last time rather than minting a second
     * one that nobody notices until two customers are on different prices.
     */
    lookupKey: text("lookup_key").notNull(),
    /** Written back by the setup script. Null means "not yet created in Stripe". */
    stripePriceId: text("stripe_price_id"),
    /** Which side of Stripe's test/live divide the price above came from. */
    livemode: boolean("livemode"),
    /**
     * Off the pricing page without deleting the row.
     *
     * Deleting a tier somebody is subscribed to would orphan their
     * entitlement; this is how a tier stops being *offered* while existing
     * subscribers keep working, which is the ordinary way tiers retire.
     */
    active: boolean("active").notNull().default(true),
    /** Cheapest first on the pricing page. Nothing else reads it. */
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    /* A tier that allows nothing is not a tier, and a negative one would make
       every account instantly over its limit. */
    check("billing_tiers_ingests_positive", sql`${t.ingestsPerPeriod} > 0`),
    /* The id is typed by a person and reaches logs and URLs. Same shape as the
       slug rules elsewhere: lower-case, no spaces, no surprises. */
    check("billing_tiers_id_format", sql`${t.id} ~ '^[a-z][a-z0-9_-]{1,30}$'`),
    /* Two tiers sharing a lookup key would fight over one Stripe price on
       every run of the setup script. */
    unique("billing_tiers_lookup_key").on(t.lookupKey),
    /* And two tiers sharing a price id would make `price_id → tier` ambiguous,
       which is the lookup entitlement is decided by. */
    unique("billing_tiers_price_id").on(t.stripePriceId),
  ],
);

/**
 * **What a tier costs, one row per currency.**
 *
 * A child table rather than `amount_usd`/`amount_gbp`/`amount_eur` columns, and
 * the reason is the request this whole change came from: adding a currency has
 * to be something a person or an agent can *do*, and with columns it is a
 * migration. Here it is an insert.
 *
 * docs/project/sql.md prefers columns over JSON, and this is neither — it is
 * the ordinary relational answer to a repeating group, which is what a set of
 * per-currency amounts is.
 *
 * **Amounts are chosen, never converted at run time.** A customer seeing €8.62
 * knows they are being shown somebody else's price. The seeded numbers were set
 * at roughly GBP/USD 1.35 and EUR/USD 1.16 and rounded up to whole units,
 * landing 4–8% above spot — headroom on purpose, because Stripe prices are
 * immutable and one set at spot goes underwater on the next move.
 */
export const billingTierPrices = spideryarn.table(
  "billing_tier_prices",
  {
    tierId: text("tier_id")
      .notNull()
      .references(() => billingTiers.id, { onDelete: "cascade" }),
    /** ISO 4217, lower case, as Stripe spells it. */
    currency: text("currency").notNull(),
    /** In the smallest unit — cents, pence, cents. */
    unitAmount: integer("unit_amount").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tierId, t.currency] }),
    /* Free is the absence of a subscription, not a zero-priced one. */
    check("billing_tier_prices_amount_positive", sql`${t.unitAmount} > 0`),
    /* Stripe's currency codes are three lower-case letters. A `USD` here would
       be accepted by us and rejected by Stripe, one run of the setup script
       later and a long way from the row somebody typed. */
    check("billing_tier_prices_currency_format", sql`${t.currency} ~ '^[a-z]{3}$'`),
  ],
);

/**
 * **One row per owner, and every owner gets one** — the anchor the ingest quota
 * serialises on, whether or not anybody has ever paid.
 *
 * docs/project/billing.md, and
 * docs/plans/260902i-stripe-payments-and-subscription-tiers.md.
 *
 * ## Why a free reader has a row here
 *
 * It reads like waste — a table of subscriptions holding rows for people with
 * no subscription — and it is the whole reason the quota cannot be bypassed.
 * Admission takes `select … for update` on this row so that concurrent requests
 * for one owner are counted one at a time, and **a row lock is taken on rows
 * the statement returns, so a `for update` that matches nothing locks nothing**
 * (docs/postmortems/260901f-a-for-update-that-locks-nothing.md). The free tier
 * is exactly where the boundary matters, so exactly there the row must exist.
 * Admission creates it with `on conflict do nothing` and then locks it, which
 * is that postmortem's prescribed shape; measured on 2026-09-02, a second
 * transaction blocks for as long as the first holds it and then reads the
 * first's committed value.
 *
 * It is also where a comp subscription will live — a journalist given a free
 * month has no Stripe subscription at all, so there is nowhere else to put it.
 *
 * ## What is stored, and what is deliberately not
 *
 * Opaque Stripe ids and the few fields entitlement is derived from. **No card
 * data, ever** — hosted Checkout and the hosted Customer Portal mean none of it
 * reaches this server, which is what keeps us in Stripe's lightest PCI scope.
 * `status` is raw Stripe text rather than an enum or a CHECK: entitlement comes
 * from an allowlist in src/billing/tiers.ts, so a status Stripe invents next
 * year falls to the free tier instead of failing an insert inside a webhook.
 */
export const billingAccounts = spideryarn.table(
  "billing_accounts",
  {
    /** `auth.users(id)`. FK in the custom migration, as with every other `owner_id`. */
    ownerId: uuid("owner_id").primaryKey(),
    /**
     * The Stripe customer, once one exists. Nullable because admission creates
     * this row long before anybody visits Checkout, and **unique** because two
     * owners sharing a customer would cross two people's billing — Postgres
     * allows many nulls under a unique constraint, which is exactly the
     * behaviour wanted here.
     */
    stripeCustomerId: text("stripe_customer_id").unique(),
    /** The current subscription, if any. Unique for the same reason. */
    stripeSubscriptionId: text("stripe_subscription_id").unique(),
    /** Which price it is on — the key into the tier map. */
    priceId: text("price_id"),
    /** Raw Stripe status. See the header: an allowlist decides, not this column. */
    status: text("status"),
    /**
     * The billing period, **read from the subscription item rather than the
     * subscription** — Stripe's Basil release (2025-03-31) removed these from
     * the Subscription object. Half-open `[start, end)` everywhere that reads
     * them. src/billing/stripe.ts pins the API version that keeps this true.
     */
    currentPeriodStart: timestamp("current_period_start", { withTimezone: true }),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    /** Cancelled, but paid up until the period ends — still entitled until then. */
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    /**
     * When Stripe will end the subscription, when an ending is scheduled.
     *
     * **Beside the boolean rather than instead of it**, because they are two
     * raw Stripe facts and neither implies the other: a cancellation through
     * the hosted Customer Portal sets this and leaves `cancel_at_period_end`
     * at `false`, which is how a real cancellation went untold on 2026-09-03
     * (docs/project/billing.md § *The first live sale*). Dropping the boolean
     * would buy nothing and lose the record of what Stripe actually said.
     *
     * A timestamp rather than a second boolean because *when* is the thing the
     * reader is owed — docs/project/sql.md. Entitlement never reads it: a
     * subscription scheduled to end is `active` and entitled until it does.
     * `planEndsAt` (src/billing-plan.ts) turns it and the boolean into the one
     * date `/profile` shows.
     */
    cancelAt: timestamp("cancel_at", { withTimezone: true }),
    /**
     * **How far a mid-period plan change moved this account's allowance**, in
     * ingests, away from what its tier sells.
     *
     * Null is the ordinary state and means *ask the tier and nothing else*.
     * Negative for an upgrade — a Reader who upgraded with three days left is
     * 117 short of a whole Researcher month — and positive for a downgrade.
     * `entitlementFromRow` (../store/pg-billing.ts) adds it to
     * `billing_tiers.ingests_per_period`, so admission still reads stored
     * integers and does no arithmetic about time under the row lock.
     *
     * **A delta and not a limit, which is the whole of the difference between a
     * tier table that still governs and one that has been opted out of.**
     * Raising a quota is one `UPDATE` and no deploy (docs/project/billing.md);
     * an account carrying an absolute 33 would have sat at 33 through every
     * future raise, for ever. What the change was *worth* does not go stale when
     * the tier moves. GPT Sol, 2026-09-04.
     *
     * It exists because **Stripe prorates the price and we handed over the
     * allowance whole**. Upgrading with an hour left of the period costs a few
     * pence and used to buy the full 150 ingests — Researcher volume at the
     * Reader price, monthly, from a script. Written only by
     * `syncSubscriptionFromStripe` (../billing/sync.ts), in the same locked
     * write as `price_id`, `stripe_subscription_id` and the period, all of which
     * the arithmetic reads. There is deliberately **no range CHECK**: the bound
     * a delta needs is a function of `billing_tiers`, which a row constraint
     * cannot see, so the clamp lives at the read in ../billing/quota-adjustment.ts
     * where the tier is known.
     */
    quotaLimitDelta: integer("quota_limit_delta"),
    /**
     * Which period the delta above belongs to.
     *
     * **Two columns rather than one**, because without this a period *roll* and
     * a mid-period *switch* are the same event seen from the row: both arrive as
     * a sync carrying a period, and only the stored start says which. It is also
     * what makes a stale delta inert — the read side applies one only when this
     * equals `current_period_start`, so a sync that forgot to clear one still
     * cannot meter anybody on last month's number.
     */
    quotaPeriodStart: timestamp("quota_period_start", { withTimezone: true }),
    /**
     * Which side of Stripe's test/live divide this row came from.
     *
     * Stored rather than inferred so that a row written by a misconfigured
     * deployment can be *seen* afterwards. A production deployment on a test
     * key would write `false` here while granting real quota, and this column
     * is the only thing that would say so — src/billing/stripe.ts refuses such
     * a key, and this is the record of what happened if it ever did not.
     */
    livemode: boolean("livemode"),
    /** When Stripe was last asked. Diagnostic; entitlement never reads it. */
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    /* A period that ends before it starts would make every half-open count
       empty, which reads as "no ingests used" rather than as an error. */
    check(
      "billing_accounts_period_order",
      sql`${t.currentPeriodStart} is null or ${t.currentPeriodEnd} is null or ${t.currentPeriodStart} < ${t.currentPeriodEnd}`,
    ),
    /* A subscription belongs to a customer. A row with the second and not the
       first could only come from a bug, and it would leave the customer→owner
       mapping — the authoritative one — unreachable from the subscription. */
    check(
      "billing_accounts_subscription_needs_customer",
      sql`${t.stripeSubscriptionId} is null or ${t.stripeCustomerId} is not null`,
    ),
    /* **And the four columns a subscription writes belong to one.** They are
       written in a single `UPDATE` by `syncSubscriptionFromStripe`
       (../billing/sync.ts), all of them on every sync and all of them to null
       together, so any of them set without an id is a row nothing in this
       codebase can have produced.

       It is here because that row was **schema-valid and it spent money**.
       `status = 'active'` with a known price and a readable period made
       `entitlementFromRow` answer *paying Reader* while every "do they already
       have a subscription" test — which reads the id — said no, so `/profile`
       offered a Reader the Reader plan and pressing it would have opened a
       second, concurrently billed subscription. GPT Sol found it on 2026-09-04;
       `subscriptionState` (../billing/tiers.ts) is the code half, which fails
       closed for the same row, and this is the half that holds for every writer.

       `num_nonnulls` rather than four disjunctions, the same idiom as
       `billing_accounts_quota_delta_is_dated` below: it says the rule instead of
       encoding it. `cancel_at_period_end` is not in the list — it is `not null`
       with a default of false, so it has no "unset" to mean anything by. */
    check(
      "billing_accounts_subscription_fields_need_subscription",
      sql`${t.stripeSubscriptionId} is not null or num_nonnulls(${t.status}, ${t.priceId}, ${t.currentPeriodStart}, ${t.currentPeriodEnd}) = 0`,
    ),
    /* A delta without a period cannot be applied and a period without a delta
       says nothing, so one of the two alone is a bug rather than a state.
       `num_nonnulls` rather than a pair of disjunctions because it says the rule
       instead of encoding it — the same idiom as `ingest_events_settled_once`
       below.

       **There is no companion range check, and that is deliberate.** The
       previous column held an absolute limit and carried a `>= 0`; a delta is
       legitimately negative, and the bound it would actually need — that
       `ingests_per_period + delta` lands inside `[0, the largest tier]` — is a
       function of another table, which a row constraint cannot see. The clamp
       therefore lives at the read, in ../billing/quota-adjustment.ts, where the
       tier is in hand. */
    check(
      "billing_accounts_quota_delta_is_dated",
      sql`num_nonnulls(${t.quotaLimitDelta}, ${t.quotaPeriodStart}) <> 1`,
    ),
  ],
);

/**
 * **A gift of extra free articles, addressed to an email** — created by the
 * administrator at `/admin/vouchers`, and bound to an account the first time a
 * signed-in reader with that *confirmed* address asks for their plan.
 * docs/plans/261001m-gift-vouchers-for-free-articles.md, and
 * docs/project/billing.md § *Gift vouchers*.
 *
 * **The address is only how it finds its owner; `claimed_by` is who owns it.**
 * Once claimed it belongs to the account, not the address — an address can
 * change and an id cannot, the same reasoning as admin.md § *Who the
 * administrator is*. An address with no account yet simply waits.
 *
 * **It raises the Free allowance only**: `entitlementFromRow`
 * (src/store/pg-billing.ts) adds the claimed, unrevoked sum to every Free
 * answer and to none of the paid ones. A lapsed reader is on Free, so they get
 * it back.
 *
 * Nothing a reader sends writes here except the claim, which can only stamp the
 * caller's own id onto a voucher already addressed to the caller's confirmed
 * address (src/store/pg-vouchers.ts). Every other write is under
 * `/api/admin/vouchers`, behind the admin namespace gate.
 *
 * No hard delete: a revoked voucher stays as a record (`revoked_at`), and
 * restoring it is clearing that column.
 */
export const billingVouchers = spideryarn.table(
  "billing_vouchers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Stored normalised — trimmed and lower-cased — and compared the same way. */
    email: text("email").notNull(),
    /** Whole articles, never points: it is added to an `Articles` limit. */
    articles: integer("articles").notNull(),
    /** The administrator's private note. Never sent to the reader. */
    note: text("note"),
    /**
     * **A note to the recipient**, written by the administrator and put in the
     * gift email above everything we wrote. Untrusted on render: it reaches a
     * stranger's inbox, so the HTML part escapes it (pg-voucher-emails.ts).
     * Plan 261002b.
     */
    recipientNote: text("recipient_note"),
    /**
     * **Who the gift is for, by name**, as the administrator typed it: the gift
     * email opens *Dear <name>,* under its heading. One line, and untrusted on
     * render exactly as the note is. Null is no greeting. Plan 261007f.
     */
    recipientName: text("recipient_name"),
    /**
     * **The starter article**: one of the administrator's own, linked from the
     * gift email (plan 261007j). Here for the voucher list's title; null when
     * there was none, or once the article is deleted.
     *
     * **Which article, never the key.** A private article's link is read for
     * the email when it is queued (src/store/voucher-starter.ts) and frozen
     * into that one email, not kept here.
     */
    starterArticleId: uuid("starter_article_id").references(() => articles.id, { onDelete: "set null" }),
    /**
     * **The starter's slug, as the create named it**, kept when the article is
     * deleted. Two jobs the id cannot do once it is nulled (Sol's F2 and F3 on
     * the plan): a replayed create is the same create only if it names the same
     * starter, and a readdress knows there *was* one, so it can say it dropped
     * it. Key-free, like the id.
     */
    starterSlug: text("starter_slug"),
    createdAt: createdAt(),
    /** The administrator who made it. A plain uuid, like every admin id. */
    createdBy: uuid("created_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * The account that claimed it. **References the billing anchor, not
     * `auth.users`**: the claim inserts that anchor first, in the same
     * transaction, so a claimed voucher always has a row for the locked
     * admission path to find (GPT Sol, plan review F6).
     */
    claimedBy: uuid("claimed_by").references(() => billingAccounts.ownerId, { onDelete: "restrict" }),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    /** Revoked, and when. Null is live. Restoring clears it. */
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    /* Normalised on write, so the claim's `email = $1` is one comparison rather
       than a `lower()` on both sides that one future writer forgets. */
    check(
      "billing_vouchers_email_normalised",
      sql`${t.email} = lower(btrim(${t.email})) and ${t.email} like '%_@_%'`,
    ),
    /* Bounded, because this is the one number in the table that raises what a
       free account may spend. The route validates the same range. */
    check("billing_vouchers_articles_range", sql`${t.articles} between 1 and 1000`),
    check("billing_vouchers_note_length", sql`${t.note} is null or char_length(${t.note}) <= 1000000`),
    check(
      "billing_vouchers_recipient_note_length",
      sql`${t.recipientNote} is null or char_length(${t.recipientNote}) <= 1000000`,
    ),
    check(
      "billing_vouchers_recipient_name_length",
      sql`${t.recipientName} is null or char_length(${t.recipientName}) <= 10000`,
    ),
    /* An article without the slug it was named by would make a replay of its
       create look like one with no starter. The other way round is the deleted
       article, and is fine. */
    check(
      "billing_vouchers_starter_has_slug",
      sql`${t.starterArticleId} is null or ${t.starterSlug} is not null`,
    ),
    /* A claim is an account and a moment, or neither. */
    check("billing_vouchers_claimed_together", sql`num_nonnulls(${t.claimedBy}, ${t.claimedAt}) <> 1`),
    /* The claim's lookup: an unclaimed voucher by address. */
    index("billing_vouchers_unclaimed_email").on(t.email).where(sql`${t.claimedBy} is null`),
    /* The entitlement's sum: one claimant's vouchers. */
    index("billing_vouchers_claimed_by").on(t.claimedBy),
  ],
);

/**
 * **One email about one gift voucher, and how far it got** — the recipient's
 * (`gift`, on create and on each real change of address) or the creator's
 * (`claimed`, when it is claimed). docs/plans/261001p-voucher-emails-to-recipient-and-creator.md;
 * src/store/pg-voucher-emails.ts is the only writer.
 *
 * **A row is queued in the same transaction as its event**, so there is no event
 * without its email and no email without its event. Sending happens after the
 * response and cannot fail the event.
 *
 * **The provider request is frozen when it is queued**: `subject`, `body_text`
 * and `body_html` are rendered in the event's transaction, and so is
 * `recipient` for a gift (the voucher's address at that moment). A claim notice
 * leaves `recipient` null until the first successful lookup of the creator's
 * address sets it, once. After a provider call has been attempted the request
 * never changes, so a retry under the same `Idempotency-Key`
 * (`voucher-email/<id>`) is the same request, which Resend's idempotency needs.
 * The send reads this row and nothing else.
 *
 * **At most once is reserve, send, complete.** A reservation is one `UPDATE …
 * SET status = 'sending', attempts = attempts + 1, attempt_started_at = now()
 * … RETURNING attempts`; a completion must match `attempts`.
 * `attempt_started_at` is the lease: a `sending` row is stale ten minutes on.
 *
 * `detail` is a reason — a status code, an error name, `creator address
 * unavailable` — and **never an address**. The addresses live in `recipient`
 * and the rendered bodies, which is why a voucher's deletion cascades here.
 */
export const billingVoucherEmails = spideryarn.table(
  "billing_voucher_emails",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    voucherId: uuid("voucher_id")
      .notNull()
      .references(() => billingVouchers.id, { onDelete: "cascade" }),
    /** `gift` to the recipient; `claimed` to the creator. */
    kind: text("kind").notNull(),
    status: text("status").notNull().default("queued"),
    /** Bumped by each reservation; the completion must match it. */
    attempts: integer("attempts").notNull().default(0),
    /** When the current attempt was reserved: the lease a stale `sending` is judged by. */
    attemptStartedAt: timestamp("attempt_started_at", { withTimezone: true }),
    detail: text("detail"),
    /** Who it goes to: a gift's from its event, a claim notice's from the first lookup. */
    recipient: text("recipient"),
    subject: text("subject").notNull(),
    bodyText: text("body_text").notNull(),
    bodyHtml: text("body_html"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("billing_voucher_emails_kind", sql`${t.kind} in ('gift', 'claimed')`),
    check(
      "billing_voucher_emails_status",
      sql`${t.status} in ('queued', 'sending', 'sent', 'skipped', 'failed')`,
    ),
    check("billing_voucher_emails_attempts", sql`${t.attempts} >= 0`),
    check("billing_voucher_emails_detail_length", sql`${t.detail} is null or char_length(${t.detail}) <= 10000`),
    /* A gift knows its recipient from the moment it is queued. */
    check("billing_voucher_emails_gift_has_recipient", sql`${t.kind} <> 'gift' or ${t.recipient} is not null`),
    /* Reserved means a lease was taken. */
    check(
      "billing_voucher_emails_sending_has_lease",
      sql`${t.status} <> 'sending' or ${t.attemptStartedAt} is not null`,
    ),
    /* The list's latest-of-each-kind. */
    index("billing_voucher_emails_voucher").on(t.voucherId, t.kind, t.createdAt),
    /* One claim notice per voucher, ever: a voucher is claimed once. */
    uniqueIndex("billing_voucher_emails_one_claimed")
      .on(t.voucherId)
      .where(sql`${t.kind} = 'claimed'`),
  ],
);

/**
 * **An author gift: the draft of a gift voucher for the author of one of the
 * administrator's own articles** — made from the add page or `/admin/vouchers`,
 * filled in by a web-search lookup, and turned into an ordinary voucher only
 * when the administrator presses *Send*.
 * docs/plans/261010c-author-gift-draft-voucher-from-the-add-page.md (D1);
 * src/store/pg-author-gifts.ts is the only writer.
 *
 * **A draft is not a voucher.** It lives here rather than in `billing_vouchers`
 * so that the claim, the entitlement sum, the gift-audience sum and the email
 * queue never see one: nothing is emailed automatically because there is no
 * row of theirs to email from. *Send* goes through `createVoucher` with
 * `voucher_id` as the voucher's id, so a repeated *Send* is that create's
 * replay and queues nothing.
 *
 * **One per article, for good** (`article_id` unique): a second press, or a
 * replay after *Send*, finds this row. Discarding is `discarded_at`, and
 * restoring clears it, so there is never a second row to collide with.
 *
 * **The status is derived, never stored**: discarded, draft, sending (frozen,
 * and no voucher with `voucher_id` yet) or sent (that voucher exists).
 *
 * **The freeze** is `send_started_at` with `send_attempt`, set together by
 * one conditional `UPDATE`. From then on the fields the voucher carries do not
 * change; `notes` still may (R2-F7). The attempt token is what lets a refused
 * starter unfreeze its own attempt and no newer one (R2-F3).
 *
 * Admin-only throughout: `notes` is never in an email or anything a reader
 * sees. Every write is under `/api/admin/author-gifts`, behind the namespace
 * gate.
 */
export const authorGifts = spideryarn.table(
  "author_gifts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The gift's identity. Deleting the article deletes its draft. */
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    /** Minted with the row: the id the voucher gets on *Send*. */
    voucherId: uuid("voucher_id").notNull().defaultRandom(),
    /**
     * **The starter's slug, frozen when the gift is made** (R2-F4): it is part
     * of the voucher create's identity, so a rename later still replays.
     */
    starterSlug: text("starter_slug").notNull(),
    /** The administrator who made it; the voucher's `created_by` whoever sends it. */
    createdBy: uuid("created_by").notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** Normalised as the voucher's is, so *Send* can hand it over unchanged. Null is no address yet. */
    email: text("email"),
    /** One line, as `cleanRecipientName` leaves it (src/admin-vouchers.ts). */
    recipientName: text("recipient_name"),
    /** The note to the recipient, as `noteText` leaves it. */
    recipientNote: text("recipient_note"),
    articles: integer("articles").notNull().default(20),
    /**
     * **The administrator's comments field** (D6): where the address was seen,
     * what was found about the author, a suggested message. The lookup appends;
     * the administrator edits. Never sent to anybody.
     */
    notes: text("notes"),
    notesUpdatedAt: timestamp("notes_updated_at", { withTimezone: true }),
    /**
     * **Which lookup supplied the current address and name** — null when the
     * administrator typed it, or edited it since (Sol's F7). Set null if the
     * lookup row goes.
     */
    emailLookupId: uuid("email_lookup_id").references((): AnyPgColumn => authorLookups.id, {
      onDelete: "set null",
    }),
    nameLookupId: uuid("name_lookup_id").references((): AnyPgColumn => authorLookups.id, {
      onDelete: "set null",
    }),
    /** *Send* was pressed; the voucher's fields are frozen from here. */
    sendStartedAt: timestamp("send_started_at", { withTimezone: true }),
    /** The freeze's own token (R2-F3). Set with `send_started_at`, cleared with it. */
    sendAttempt: uuid("send_attempt"),
    /** Discarded, and when. Restoring clears it. */
    discardedAt: timestamp("discarded_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("author_gifts_article").on(t.articleId),
    uniqueIndex("author_gifts_voucher").on(t.voucherId),
    /* The voucher table's rule, so *Send* never hands `createVoucher` an
       address its CHECK would refuse. */
    check(
      "author_gifts_email_normalised",
      sql`${t.email} is null or (${t.email} = lower(btrim(${t.email})) and ${t.email} like '%_@_%')`,
    ),
    check("author_gifts_articles_range", sql`${t.articles} between 1 and 1000`),
    /* Ceilings that catch a runaway; the app's limits are lower
       (docs/project/sql.md § "Except a size limit"). */
    check("author_gifts_notes_length", sql`${t.notes} is null or char_length(${t.notes}) <= 1000000`),
    check(
      "author_gifts_recipient_note_length",
      sql`${t.recipientNote} is null or char_length(${t.recipientNote}) <= 1000000`,
    ),
    check(
      "author_gifts_recipient_name_length",
      sql`${t.recipientName} is null or char_length(${t.recipientName}) <= 10000`,
    ),
    check("author_gifts_starter_slug_length", sql`char_length(${t.starterSlug}) <= 10000`),
    /* Nothing is sent without an address, and a discarded gift is not sent. */
    check("author_gifts_send_has_email", sql`${t.sendStartedAt} is null or ${t.email} is not null`),
    check("author_gifts_send_not_discarded", sql`${t.sendStartedAt} is null or ${t.discardedAt} is null`),
    /* The freeze is a moment and its token, or neither. */
    check("author_gifts_send_attempt_together", sql`num_nonnulls(${t.sendStartedAt}, ${t.sendAttempt}) <> 1`),
  ],
);

/**
 * **One web-search lookup for an author gift, and what it found** — one row
 * per run (plan 261010c, D5). src/store/pg-author-gifts.ts is the only writer.
 *
 * **Pending, claimed, finished.** `beginLookup` inserts it pending (`outcome`
 * null) under the gift's lock; the after-response task claims it by setting
 * `run_id` — null until then (R2-F6) — and only a claimed row is spent on;
 * `finishLookup` sets `outcome` and `finished_at` under compare-and-swap on
 * `outcome is null`, so a row marked `stale` meanwhile is not overwritten.
 *
 * **At most one unfinished lookup per gift**, as an index rather than a hope:
 * `author_lookups_one_pending`.
 *
 * **Cost has one home, the ledger.** `run_id` is the lookup's own collector,
 * so `ai_calls.run_id` names exactly its calls, retries and failures included.
 * Nothing about money is copied here.
 *
 * The found fields are what survived the server's rules (D4): a URL that was
 * among the search results, an address seen exactly in one. `failure` is a
 * reason — a status code, an error name, `stale` — never the provider's prose.
 */
export const authorLookups = spideryarn.table(
  "author_lookups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    authorGiftId: uuid("author_gift_id")
      .notNull()
      .references(() => authorGifts.id, { onDelete: "cascade" }),
    /** When it was asked for: the start. */
    createdAt: createdAt(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    /** Null while pending; then `address`, `author`, `nothing` or `failed`. */
    outcome: text("outcome"),
    failure: text("failure"),
    authorName: text("author_name"),
    authorSourceUrl: text("author_source_url"),
    /** An address seen in a search result or the article, normalised. */
    email: text("email"),
    emailSourceUrl: text("email_source_url"),
    /** An address the model gave that no result showed. Never written into the draft. */
    suggestedEmail: text("suggested_email"),
    contactUrl: text("contact_url"),
    /** How many searches the provider says ran (Sol's F10). */
    searches: integer("searches"),
    /** The lookup's own collector: the key into `ai_calls`. Null until claimed. */
    runId: uuid("run_id"),
    model: text("model"),
    /**
     * **The model's suggested message**, kept on its own so the card can offer
     * *Use as your message* (plan 261024f, R1). Never written into the draft by
     * the lookup: it reaches the email only through Greg's own edit.
     */
    suggestedMessage: text("suggested_message"),
    /**
     * **Which guidance the lookup ran with** — the `author_gift_guidance` row
     * in force when it was claimed; null for none (the built-in text) or before
     * it was claimed (plan 261024f, R5).
     */
    guidanceId: uuid("guidance_id").references((): AnyPgColumn => authorGiftGuidance.id, { onDelete: "set null" }),
  },
  (t) => [
    check("author_lookups_outcome", sql`${t.outcome} is null or ${t.outcome} in ('address', 'author', 'nothing', 'failed')`),
    check("author_lookups_finished_together", sql`(${t.finishedAt} is null) = (${t.outcome} is null)`),
    check("author_lookups_failure_only_failed", sql`${t.failure} is null or ${t.outcome} = 'failed'`),
    check("author_lookups_searches", sql`${t.searches} is null or ${t.searches} >= 0`),
    check(
      "author_lookups_text_lengths",
      sql`coalesce(char_length(${t.failure}), 0) <= 10000
          and coalesce(char_length(${t.authorName}), 0) <= 10000
          and coalesce(char_length(${t.authorSourceUrl}), 0) <= 10000
          and coalesce(char_length(${t.email}), 0) <= 10000
          and coalesce(char_length(${t.emailSourceUrl}), 0) <= 10000
          and coalesce(char_length(${t.suggestedEmail}), 0) <= 10000
          and coalesce(char_length(${t.contactUrl}), 0) <= 10000
          and coalesce(char_length(${t.model}), 0) <= 10000
          and coalesce(char_length(${t.suggestedMessage}), 0) <= 10000`,
    ),
    /* The list's runs of one gift, newest first. */
    index("author_lookups_gift").on(t.authorGiftId, t.createdAt),
    /* One lookup in flight per gift: `beginLookup` checks under the gift lock,
       and this makes a second pending row impossible rather than unlikely. */
    uniqueIndex("author_lookups_one_pending")
      .on(t.authorGiftId)
      .where(sql`${t.outcome} is null`),
  ],
);

/**
 * **The addresses a lookup offered but did not apply** — written on a page it
 * read, seen in a result but not in the author's name, or guessed from a
 * colleague's pattern. Greg, 2026-10-23 (#686, spya-w5yavh): *"list a few with
 * tooltips for me with a level of confidence for each"*. Plan
 * docs/plans/261024j-author-lookup-tries-harder-reads-the-author-s-page-and-proposes-likely-addresses.md.
 *
 * Nothing here ever fills a draft: *Use this address* on the card is Greg's
 * own edit. `confidence` is computed by src/author-candidates.ts, never the
 * model's. Written once, by `finishLookup`, in the finish's transaction.
 */
export const authorLookupCandidates = spideryarn.table(
  "author_lookup_candidates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    lookupId: uuid("lookup_id")
      .notNull()
      .references(() => authorLookups.id, { onDelete: "cascade" }),
    /** Best first, from 0. */
    position: integer("position").notNull(),
    address: text("address").notNull(),
    kind: text("kind").notNull(),
    confidence: text("confidence").notNull(),
    /** Written by our code, not the model: what it is and what it rests on. */
    why: text("why").notNull(),
    sourceUrl: text("source_url"),
    /** A guess only: whether a colleague's pattern reproduced it. */
    patternSeen: boolean("pattern_seen"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("author_lookup_candidates_position").on(t.lookupId, t.position),
    uniqueIndex("author_lookup_candidates_address").on(t.lookupId, t.address),
    check("author_lookup_candidates_position_range", sql`${t.position} >= 0`),
    check(
      "author_lookup_candidates_kind",
      sql`${t.kind} in ('on-page', 'on-page-disguised', 'in-result', 'guess')`,
    ),
    check("author_lookup_candidates_confidence", sql`${t.confidence} in ('high', 'medium', 'low')`),
    /* No guess is ever "likely" (R3), and only a guess has a pattern verdict. */
    check("author_lookup_candidates_guess_not_high", sql`${t.kind} <> 'guess' or ${t.confidence} <> 'high'`),
    check("author_lookup_candidates_pattern_only_guess", sql`(${t.patternSeen} is not null) = (${t.kind} = 'guess')`),
    check(
      "author_lookup_candidates_confidence_for_kind",
      sql`(${t.kind} in ('on-page', 'on-page-disguised') and ${t.confidence} in ('high', 'medium'))
          or (${t.kind} = 'in-result' and ${t.confidence} = 'medium')
          or (${t.kind} = 'guess' and ((${t.patternSeen} and ${t.confidence} = 'medium')
              or (not ${t.patternSeen} and ${t.confidence} = 'low')))`,
    ),
    check(
      "author_lookup_candidates_source_for_kind",
      sql`(${t.kind} = 'guess' or ${t.sourceUrl} is not null)
          and (${t.patternSeen} is distinct from true or ${t.sourceUrl} is not null)`,
    ),
    check(
      "author_lookup_candidates_address_normalised",
      sql`${t.address} = lower(btrim(${t.address})) and ${t.address} like '%_@_%'`,
    ),
    check(
      "author_lookup_candidates_text_lengths",
      sql`char_length(${t.address}) <= 10000 and char_length(${t.why}) <= 10000
          and coalesce(char_length(${t.sourceUrl}), 0) <= 10000`,
    ),
  ],
);

/**
 * **Greg's guidance for the author lookup's suggested message**, edited on
 * `/admin/vouchers` — Greg, 2026-10-23 (#688, spya-n8ruxv): *"have some kind
 * of prompt or template that I can easily screw with, you know, in the web"*.
 * Plan docs/plans/261024f-author-gift-drafts-permanent-delete-exact-email-preview-editable-lookup-guidance.md § D4 and R5; src/store/pg-author-gifts.ts is
 * the only writer.
 *
 * **Insert-only: the newest row is in force**, so every earlier version is
 * kept with who wrote it and when. `guidance` null means *use the built-in
 * text* (src/author-lookup.ts), so a change to the built-in text is not
 * shadowed by a stored copy of it. No row at all means the same.
 *
 * Only the voice of the message: the fixed rules around it — what to find,
 * the address and URL rules, the untrusted-text fence, the truthfulness and
 * length rules — stay in code.
 */
export const authorGiftGuidance = spideryarn.table(
  "author_gift_guidance",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guidance: text("guidance"),
    createdAt: createdAt(),
    /** The administrator who saved it. */
    createdBy: uuid("created_by").notNull(),
  },
  (t) => [
    /* The app's limit is 4,000 (AUTHOR_GIFT_GUIDANCE_MAX); this catches a runaway. */
    check(
      "author_gift_guidance_length",
      sql`${t.guidance} is null or char_length(${t.guidance}) between 1 and 100000`,
    ),
    index("author_gift_guidance_newest").on(t.createdAt),
  ],
);

/**
 * **Every new ingest an owner is charged for, reserved before it runs and
 * settled when it ends** — and, since 2026-09-30, every High-powered AI upgrade,
 * born settled (`kind`). One row per *attempt to spend* — not per article, and
 * not per job.
 *
 * ## Why this is not a count of jobs, or of articles
 *
 * Job rows are bounded history rather than a ledger: retention and permanent
 * article deletion remove them, and Dismiss itself deleted them until
 * 2026-10-02. So a quota derived from job rows can shrink — which is the one
 * thing an abuse boundary may not do. Articles answer a different question
 * again: they can be archived, and deleting one does not refund the slot.
 * Nothing deletes from this table.
 *
 * ## The three timestamps, and why they are not one status column
 *
 * **This was written in the future tense, and the future arrived on 2026-09-03.**
 * It read "none of this is wired up yet … nothing calls them", which was true
 * when the columns landed and false a few hours later: `reserveIngest` is
 * reached from `POST /api/jobs` via `withIngestSlot`
 * ([src/billing/admission.ts](../billing/admission.ts)), and settlement runs
 * from `settleIn` ([src/store/pg-session.ts](../store/pg-session.ts)) and from
 * three places in [pg-jobs.ts](../store/pg-jobs.ts). `pg-billing.ts`'s own
 * header said "it is wired up" while this said the opposite. So what follows is
 * the contract **and** what the app does.
 *
 * `reserved_at` is set at admission, inside the transaction holding the owner's
 * `billing_accounts` lock — that write is what makes a second concurrent
 * request see the first one. `succeeded_at` is to be set in the *same* Postgres
 * transaction that publishes the revision (src/store/pg-session.ts `settleIn`,
 * the `done` branch), so that there is no window in which an ingest has
 * succeeded and not been counted, and none in which a failure has been charged.
 * `released_at` likewise, from the branch that ends a failed or cancelled job.
 *
 * Nullable timestamps rather than a status enum because a nullable timestamp
 * says more than a boolean (docs/project/sql.md): each of these is genuinely an
 * event with a moment, they can be read independently, and there is no second
 * column to disagree with the first. The CHECK below rules out the one
 * combination that is not a state.
 *
 * ## Usage, and why an unsettled reservation never expires
 *
 * An owner's usage is successes inside the period **plus** every reservation
 * that has not settled:
 *
 *     succeeded_at >= start and succeeded_at < end        -- charged
 *     succeeded_at is null and released_at is null        -- in flight
 *
 * **There is deliberately no age limit on the second clause**, and an earlier
 * draft of this table had a six-hour one. GPT Sol's review, 2026-09-02, showed
 * it was a straightforward bypass rather than a safety valve: with a limit of
 * 100, hold 100 jobs queued for six hours, reserve 100 more, and all 200 can
 * then succeed inside one period — repeatable in cohorts, and *easier* the more
 * contended the job queue is, because contention is what ages the queue. Any
 * expiry rule has to be able to prove the reservation never produced a job, and
 * the honest v1 answer is not to have one: a leaked reservation costs its owner
 * one slot, which is a support conversation, and the bypass costs unbounded
 * model spend, which is the thing this table exists to stop.
 *
 * The leak needs the process to die between the reservation committing and
 * `enqueue()` returning — every other path releases it. A reconciliation that
 * frees only reservations *provably* without a job is possible later, because
 * `jobs.ingest_event_id` makes "without a job" a query rather than a guess.
 *
 * ## Provenance lives on the job, not here
 *
 * The link is `jobs.ingest_event_id`, written by the same INSERT that creates
 * the job, and this table has no `job_id` column. That direction is the whole
 * safety argument, and the other way round was broken three ways: a job that
 * published before a follow-up `update … set job_id` landed was never charged;
 * a crash in that gap left a runnable job nobody paid for; and two duplicate
 * Adds that `enqueueOrGet` deduplicates into one job would have pointed two
 * reservations at it, so one publication settled both.
 *
 * A job with a null `ingest_event_id` — pipeline work from the CLI, a re-run of
 * one step, seeding — settles nothing and is therefore free. That is the entire
 * provenance mechanism: no flag to set, and none to forget.
 */
export const ingestEvents = spideryarn.table(
  "ingest_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** `auth.users(id)`. FK in the custom migration. */
    ownerId: uuid("owner_id").notNull(),
    reservedAt: timestamp("reserved_at", { withTimezone: true }).notNull().defaultNow(),
    /** Set inside the publish transaction. Null until the ingest succeeds. */
    succeededAt: timestamp("succeeded_at", { withTimezone: true }),
    /** Set when the job failed, was cancelled, or never became a job at all. */
    releasedAt: timestamp("released_at", { withTimezone: true }),
    /**
     * **What this charge is for**: `'ingest'` — a URL or file added, reserved
     * before it runs and settled when it ends, which is every row before
     * 2026-09-30 — or `'high_power'`, one article switched to High-powered AI,
     * or (since 2026-10-01) `'minimal'`, one paper added with only its title,
     * authors and abstract read, at a hundredth of an ingest whatever its
     * visibility (`supersededBy` below).
     *
     * An upgrade costs the article's slots again, priced exactly like the ingest
     * of the same article (200 points private, 100 public, live; frozen on delete),
     * so the article costs double — Greg, 2026-09-30: *"it should double the
     * processing cost per-article"*. It is inserted already settled, in the
     * transaction that switches the article on, and never refunded
     * (`switchOnHighPower`, src/store/pg-billing.ts).
     *
     * **The wall adds both kinds; every sentence that says "added" counts only
     * ingests.** `Usage` in pg-billing.ts splits them, which is what stops one
     * public high-powered article reading as two public articles on /profile.
     * docs/plans/260930k-high-power-for-readers-and-cost-only-for-admins.md.
     */
    kind: text("kind").notNull().default("ingest"),
    /**
     * **The article this charge produced** — written in the same statement that
     * sets `succeeded_at`, and null on every other kind of row.
     *
     * ## Why it had to exist
     *
     * A currently-public article costs **half** what a private one does
     * (docs/project/billing.md § *A public article counts half*), and usage is
     * recomputed live from `articles.visibility` rather than credited once — so
     * the usage query has to get from a charged row to the article it produced.
     * Before this column there was no route. `slug` is diagnostic and worse than
     * mutable: it is the pre-allocation stem for a URL add and **null** for an
     * upload. The only other path, `ingest_events → jobs.ingest_event_id →
     * jobs.slug → articles.slug`, fails at both hops — jobs are hard-deleted by
     * the reader and by the retention sweep, and a slug is not identity.
     *
     * `ai_calls.article_id` is the precedent: a real foreign key with
     * `on delete set null`. The *text-not-a-key* reasoning recorded there is
     * about `job_id`, which points at something disposable; an article is not.
     *
     * ## Nullable for ever, so the type is the only guard
     *
     * Every row charged before 2026-09-05 has no way to be backfilled, so a
     * `NOT NULL` constraint is impossible. `usageSql` therefore reads
     * `coalesce(visibility, article_visibility_at_delete, 'private')` over a
     * **left** join: a row that cannot be resolved is charged **full price**,
     * which is the direction that cannot be gamed. The guard against a future
     * caller quietly charging a public article full price for ever is in the
     * type: `settleReservation` takes a discriminated outcome that *carries* the
     * article id, so a successful settlement cannot be expressed without one.
     *
     * ## Deleting an article would silently raise its owner's usage
     *
     * `on delete set null` turns each of that article's charged rows back into
     * something unresolvable, and therefore back into full price — so a reader
     * who destroyed a public article would watch their usage go **up** for
     * having thrown something away. That is what `articleVisibilityAtDelete`
     * below and the `ingest_events_freeze_article_price` trigger exist to stop;
     * read them together with this. The alternative — `on delete restrict` —
     * would make the ledger able to veto a deletion, which is worse.
     *
     * Since 2026-09-07 the `set null` is a **backstop that finds nothing**: the
     * freeze trigger unlinks and stamps in the same `UPDATE`, so the FK's action
     * has no rows left to touch by the time it runs. It stays declared because
     * if that trigger ever drifts away the FK still unlinks — and
     * `ingest_events_require_price_on_unlink` then makes the delete fail loudly
     * rather than quietly change the bill (GPT Sol's F8).
     *
     * A deletion path must still take the owner's `billing_accounts` lock before
     * the article row (the lock order in src/store/pg-billing.ts). It no longer
     * has to *say what it will cost*, because it costs nothing.
     */
    articleId: uuid("article_id").references(() => articles.id, { onDelete: "set null" }),
    /**
     * **What the article was, at the instant it stopped existing** — `'private'`
     * or `'public'`, and null for every row whose article is still there.
     *
     * ## Why the price freezes at deletion rather than at charge
     *
     * A currently-public article costs half a slot, and usage is recomputed
     * **live** from `articles.visibility` on every read, so sharing lowers it
     * and unsharing puts it straight back. Stamping the price when the ingest is
     * charged is the design docs/project/billing.md rejects in as many words —
     * *"charging half at add time misses the article you decide to share three
     * weeks later, which is most of them"* — and it would misprice in both
     * directions. So the live column goes on winning for as long as there is
     * one, and this only answers once there is not.
     *
     * ## Not a second source of truth
     *
     * It is null while the article exists, so there is nothing here for
     * `articles.visibility` to disagree with; the two are never both readable.
     * That is the whole reason it is safe (GPT Sol, F2, 2026-09-06), and it is
     * why nothing may stamp it early. Since 2026-09-07 that is a rule the
     * database keeps rather than one the comments assert — see
     * `ingest_events_frozen_only_after_unlink` below (Sol's F9).
     *
     * ## Written by a trigger, not by the application
     *
     * `ingest_events_freeze_article_price`, a `BEFORE DELETE` on
     * `spideryarn.articles`
     * (drizzle/20260906230500_ingest_events_freeze_price_at_delete.sql) — so it
     * holds for *every* route out of existence: the store method, a future admin
     * path, a cascade, a statement somebody runs by hand. Application code that
     * has to remember is application code that will one day forget, and the
     * ledger is not a place to find that out. drizzle's snapshot knows nothing
     * about triggers, so tests/db-schema.test.ts is the drift guard.
     *
     * It stamps this column **and** nulls `article_id` in one `UPDATE`
     * (drizzle/20260907200800_ingest_events_unlink_atomically.sql), which is
     * what leaves the forbidden state unreachable rather than merely brief.
     *
     * Read by `isPublicPrice` in src/store/pg-billing.ts, which is the one
     * spelling both the quota wall and the admin page use.
     */
    articleVisibilityAtDelete: text("article_visibility_at_delete"),
    /**
     * **The ingest that paid for this minimal paper in full** — set on a
     * charged `'minimal'` row, and null on every other row.
     *
     * Greg, 2026-10-01: a minimal paper costs *"0.01x an AI-processed paper"*,
     * and pressing *Read this* on it costs the rest. So *Read this* reserves an
     * ordinary `'ingest'` row, and the publication that charges it stamps this
     * column on the article's minimal row: a superseded row costs nothing, and
     * the paper totals exactly one ingest (docs/project/billing.md § *A minimal
     * paper costs a hundredth*).
     *
     * **A reference rather than a timestamp**, so the row proves an ingest paid
     * for it, and it survives the delete trigger unlinking `article_id` — the
     * correlation "an ingest exists for this article" would not. Ingest rows are
     * never deleted, so the reference never dangles. Two guards: the check
     * `ingest_events_superseded_shape` below holds the row it is on to a charged
     * minimal one, and the trigger `ingest_events_superseded_by_ingest`
     * (drizzle/20261001211225_bulk_import_minimal.sql) holds the row it points
     * at to a charged ingest of the same owner and the same article. Written by
     * `supersedeMinimal` in src/store/pg-billing.ts and nothing else.
     */
    supersededBy: uuid("superseded_by").references((): AnyPgColumn => ingestEvents.id),
    /**
     * What the article was called at the time — **diagnostic only**. A slug is
     * mutable, so it could never be this row's identity; it is here so that a
     * support conversation about "which article was that" has an answer.
     */
    slug: text("slug"),
    /**
     * **How many articles' worth this row is** — 1 for everything but a long
     * PDF, which costs one slot per 50 pages, rounded up (`slotsForPages` in
     * src/uploads.ts; Greg, 2026-10-20). Every price the usage query puts on an
     * `'ingest'` or `'high_power'` row is multiplied by it; a `'minimal'` row is
     * priced by its kind and its `slots` means nothing.
     *
     * An ingest is reserved at 1 at the route and **repriced in stage 1** once
     * the pages are counted, before anything paid runs (`priceFetchedPdf`).
     * Every row written before 2026-10-20 is 1, which grandfathers it by name —
     * docs/plans/261020b-longer-documents-up-to-400-pages-cost-a-slot-per-100-pages.md.
     */
    slots: smallint("slots").notNull().default(1),
    /**
     * **The PDF's page count**, once stage 1 has counted it — the fact `slots`
     * came from, and the one *Read this* needs from a minimal row because it
     * never fetches again. Null for anything that is not a PDF and for every
     * row written before 2026-10-20.
     */
    pages: integer("pages"),
  },
  (t) => [
    /* A long PDF is at most eight slots: 400 pages at 50 a slot. */
    check("ingest_events_slots", sql`${t.slots} between 1 and 8`),
    check("ingest_events_pages", sql`${t.pages} is null or ${t.pages} > 0`),
    /* A reservation settles once, and only one way. `num_nonnulls` rather than
       a pair of `is null` disjunctions because it says the rule rather than
       encoding it — GPT Sol, 2026-09-02. In the database rather than in
       TypeScript because three separate code paths write these columns, and a
       rule that lives in one of them is not a rule. */
    check("ingest_events_settled_once", sql`num_nonnulls(${t.succeededAt}, ${t.releasedAt}) <= 1`),
    /* Neither terminal moment can precede the reservation it settles. Cheap,
       and it is the constraint that would catch a clock or a code path writing
       one of these from somewhere unexpected. */
    check(
      "ingest_events_settled_after_reserved",
      sql`(${t.succeededAt} is null or ${t.succeededAt} >= ${t.reservedAt})
          and (${t.releasedAt} is null or ${t.releasedAt} >= ${t.reservedAt})`,
    ),
    /* The frozen price is one of the two visibilities or nothing at all — the
       same check `articles_visibility` puts on the live column, because the
       fallback reads them as one value and a third spelling would silently be
       neither branch. Null is the ordinary state: every row whose article still
       exists, and every row charged before this column landed. */
    check(
      "ingest_events_visibility_at_delete",
      sql`${t.articleVisibilityAtDelete} is null
          or ${t.articleVisibilityAtDelete} in ('private','public')`,
    ),
    /**
     * **Never both readable, enforced rather than asserted.** The frozen price
     * is a *second* answer to what an ingest cost, and the only thing that makes
     * a second answer safe is that it is unreadable while the first one exists.
     * The vocabulary check above did not say that, so a live public article's
     * row could carry a frozen `'private'` — no wrong bill today, because
     * `isPublicPrice` reads the live column first, and a trap for whoever
     * reorders that `coalesce`. GPT Sol's F9, 2026-09-07.
     *
     * It is only a constraint the deletion path can satisfy because
     * `ingest_events_freeze_article_price` unlinks and stamps in ONE statement.
     * If it went back to stamping and letting the FK's `on delete set null`
     * unlink afterwards, the intermediate row would violate this and every
     * delete would fail — which is the loud version of the drift.
     */
    check(
      "ingest_events_frozen_only_after_unlink",
      sql`${t.articleId} is null or ${t.articleVisibilityAtDelete} is null`,
    ),
    check("ingest_events_kind", sql`${t.kind} in ('ingest','high_power','minimal')`),
    /**
     * **Only a charged minimal paper can be superseded.** An unsettled one has
     * not been paid for, so there is nothing for an ingest to replace; and an
     * ingest or an upgrade that read as superseded would vanish from usage —
     * a free article. Plan 261001m, Opus's review.
     */
    check(
      "ingest_events_superseded_shape",
      sql`${t.supersededBy} is null
          or (${t.kind} = 'minimal' and ${t.succeededAt} is not null)`,
    ),
    /**
     * **One *Read this* at a time, per article.** A *Read this* reservation is
     * the only unsettled `'ingest'` row born with an `article_id` (an ordinary
     * ingest gets one only as it settles), so this allows at most one in flight
     * per article. Without it two presses could both take the minimal paper's
     * credit. `reserveUpgrade` refuses under the billing lock first; this is the
     * backstop. Sol's plan review, P1.
     */
    uniqueIndex("ingest_events_one_upgrade_in_flight")
      .on(t.articleId)
      .where(
        sql`${t.kind} = 'ingest' and ${t.articleId} is not null
            and ${t.succeededAt} is null and ${t.releasedAt} is null`,
      ),
    /**
     * **An upgrade is born settled, and stays that way.** A `high_power` row
     * with no `succeeded_at` would be counted as an ingest in flight by every
     * usage reader, and one with neither a live article nor a frozen price would
     * be charged full price for nothing anybody can name. Both columns receive
     * the same database timestamp, so the equality is exact. GPT Sol, plan
     * review finding 6, 2026-09-30.
     */
    check(
      "ingest_events_high_power_shape",
      sql`${t.kind} <> 'high_power'
          or (${t.succeededAt} is not null
              and ${t.releasedAt} is null
              and ${t.reservedAt} = ${t.succeededAt}
              and (${t.articleId} is not null or ${t.articleVisibilityAtDelete} is not null))`,
    ),
    /**
     * **One upgrade per article, for ever.** Switching off refunds nothing and
     * switching on again charges nothing; the handler checks under the billing
     * lock, and this is the backstop that makes a second charge an error rather
     * than a bill. A deleted article's rows lose their `article_id`, so its
     * frozen upgrade leaves the index and nothing can collide with it.
     */
    uniqueIndex("ingest_events_high_power_once")
      .on(t.articleId)
      .where(sql`${t.kind} = 'high_power' and ${t.articleId} is not null`),
    /* The admission query, which runs on the critical path of every ingest. */
    index("ingest_events_owner_reserved").on(t.ownerId, t.reservedAt.desc()),
    /**
     * **Postgres does not index the referencing side of a foreign key**, and
     * deleting an article reads exactly this column: the freeze trigger's
     * `update ... where article_id = OLD.id`. The ledger is append-only and
     * unbounded, so without this every deletion is a sequential scan of it, and
     * the way that finally shows up is a delete exceeding the runtime role's
     * two-minute statement timeout — a symptom nobody would trace back to a
     * missing index. GPT Sol's F7, 2026-09-07.
     *
     * **Partial**, because a row with no article can never match the predicate
     * that reads this, and those are the rows that accumulate for ever.
     */
    index("ingest_events_article_id_live")
      .on(t.articleId)
      .where(sql`${t.articleId} is not null`),
    /**
     * **Redundant as a uniqueness claim, and not here for that.** `id` is
     * already the primary key, so `(id, owner_id)` cannot repeat. It exists so
     * that `jobs.ingest_event_id` can carry a *composite* foreign key against
     * `(id, owner_id)` — Postgres requires a unique constraint on exactly the
     * referenced columns — which is what makes "a job cannot spend another
     * owner's reservation" a thing the database refuses rather than a thing the
     * application remembers. GPT Sol, 2026-09-02.
     */
    unique("ingest_events_id_owner").on(t.id, t.ownerId),
  ],
);

/* -------------------------------------------------------- link previews -- */

/**
 * **What a page on the far end of a hyperlink says about itself — fetched once,
 * for everybody.**
 *
 * Hovering an external link in the prose draws a card, and until 2026-09-05 the
 * only things on it were read off the href plus two lookups that answer for a
 * minority of links (docs/project/links.md). This table is the general case: our
 * own server fetches the destination, keeps its title, its site name, its own
 * description and its opening paragraph, and every later hover of that address —
 * by that reader or any other — is a cache hit.
 * docs/plans/260905f-external-link-panel-add-to-spideryarn-and-server-side-preview.md
 * § Stage 2.
 *
 * ## This is the first ownerless table in this schema, and that is deliberate
 *
 * The comment above `checkpoints` is the argument this table has to answer: a
 * row with no article in its key would be *adding* cross-reader sharing, "which
 * nobody asked for and which would need its own argument about what a cache hit
 * tells a stranger". Here the sharing **is** the privacy feature. A per-reader
 * cache would mean the destination's server learns that some particular reader
 * looked at some particular page at some particular moment, every time; one
 * shared row means it learns that Spideryarn fetched a URL once, ever.
 *
 * What survives that argument is a **limited accepted disclosure**, and the plan
 * § *Where the sharing stops* records it as accepted rather than argued away.
 * Three specific things close the parts that would not be:
 *
 * 1. **No timestamp ever leaves the server.** `fetched_at` is here for retention
 *    and for nothing else. Returning it would tell a caller whether — and when —
 *    some prior reader caused a fetch.
 * 2. **A defined retention**, rather than living for ever by default: a row is
 *    dead once `expires_at` has passed by the sweep horizon, and nothing here is
 *    worth keeping longer than the page it describes.
 * 3. **Credential-bearing URLs are refused before they get here**, by
 *    `carriesCredential` in src/urls.ts — an exact URL plus its content in an
 *    ownerless store is the worst available home for a signed link.
 *
 * The route itself does the rest of the work: it is article-scoped, so a caller
 * can only ever cause a fetch of a URL an author published in a piece that
 * caller owns. GPT Sol, 2026-09-05, findings P1-1 and P1-7.
 *
 * ## The key is the exact request target, and NOT `urlKey`
 *
 * `target` is `requestTarget(url)` (src/urls.ts): scheme, host, port, path and
 * query, ignoring only the fragment. `urlKey` folds `http` into `https`, `www.`
 * into the bare host and drops tracking parameters, which is right for *"is this
 * the article on my shelf?"* and wrong for *"what did we ask the network for?"*.
 * Two identities, and this table holds the second one. GPT Sol, P1-2.
 *
 * ## A row is one of five things, and `outcome` says which
 *
 * The TypeScript side is a discriminated union (`CachedPreview` in
 * src/link-previews.ts); this is that union flattened, with a CHECK that keeps
 * the columns and the tag in step, so no row can be an `ok` with no title or an
 * `alias` pointing nowhere.
 *
 * - `pending` — somebody is fetching this right now, and holds the claim until
 *   `expires_at`. This is the single-flight lease: two simultaneous cold hovers
 *   would otherwise both miss, both fetch and both spend, because a unique row
 *   prevents duplicate *storage* and never duplicate *traffic*. GPT Sol, P1-4.
 * - `ok` — we have something worth showing.
 * - `transient` — a timeout, a 429, a 5xx. Short expiry, and `Retry-After` is
 *   respected where the response carried one.
 * - `permanent` — a stable 404, a 403 behind a bot challenge, a PDF, a page with
 *   nothing extractable in it. Long expiry, but still an expiry: *"cache the
 *   failure"* with no clock lets one blip poison a global row for ever. GPT Sol,
 *   P2-2.
 * - `alias` — this target redirected, and the answer is under `final_target`.
 *   Without it, infinitely many redirecting spellings of one address go on
 *   producing independent misses. GPT Sol, P1-2.
 *
 * **The CHECK enforces the union rather than describing it**, and that is a
 * correction: the first version let an alias row carry a title and a failure row
 * carry a description. No writer did either, which is exactly the state in which
 * a later partial update quietly preserves stale content and passes the
 * constraint. Three code paths write this table, and a rule that lives in one of
 * them is not a rule — the argument `ingest_events_settled_once` already makes.
 * GPT Sol, P2-3.
 */
export const linkPreviews = spideryarn.table(
  "link_previews",
  {
    /** `requestTarget(url)`. See the header — never `urlKey`. */
    target: text("target").primaryKey(),
    /**
     * Where the fetch actually ended up, for an `alias` row. Null on every
     * other kind.
     *
     * Deliberately **not** a foreign key onto `target`: the pointed-at row can
     * expire and be replaced independently, and a `references` here would either
     * forbid that or cascade an alias away with it. Following the pointer is one
     * extra select and it is allowed to miss.
     */
    finalTarget: text("final_target"),
    /** Which of the five above. The CHECK below is the closed set. */
    outcome: text("outcome").notNull(),
    /**
     * `FetchFailureCode`, or one of this feature's own classes — diagnostic
     * only, and never shown to a reader. Null unless the outcome is a failure.
     */
    failure: text("failure"),
    /** `og:title` → `twitter:title` → `<title>`. */
    title: text("title"),
    /** `og:site_name`. Often absent, and never guessed from the host. */
    siteName: text("site_name"),
    /** `og:description` → `twitter:description` → `<meta name=description>`. */
    description: text("description"),
    /**
     * Readability's opening paragraph, **only when it survived a sanity check**.
     *
     * Measured 2026-09-05: noema's comes back as the word "Credits", which is a
     * byline artefact rather than an opening. `saneParagraph` in
     * src/link-previews.ts is the check, and null here means it failed — the
     * card then falls back to `description`, which is the right answer there.
     */
    firstParagraph: text("first_paragraph"),
    /** Readability's word count for the destination. Null when it found none. */
    words: integer("words"),
    /**
     * **The opening of Readability's plain text, capped — what the summariser
     * reads, and the only column here that never reaches a card.**
     *
     * Stage 3 asks a model how this destination stands to the piece the reader
     * is holding, and Greg's spec is *"run Mozilla Readability first before
     * passing to GPT Luna"*. The alternatives were both worse: summarising from
     * the four metadata fields above gives the model a CMS blurb to paraphrase,
     * and fetching the page a second time at summary time would undo the one
     * thing this table exists for — that a destination learns of one fetch,
     * ever, rather than of one per reader.
     *
     * **It is more of exactly what is already here**, not a new kind of thing:
     * the page's own public words, under the same expiry and the same retention
     * sweep, in a table that still holds nothing about who asked.
     *
     * **Two caps, and they are different numbers on purpose.**
     * `PREVIEW_EXCERPT_CHARS` in src/link-previews.ts is what is *stored* here —
     * 8,000 — and `SUMMARY_DEST_CHARS` in src/link-summary.ts is what reaches a
     * *prompt* — 6,000. The gap is slack: a modest change to the prompt's
     * appetite must not mean refetching every destination in the cache. Cutting
     * again at the prompt is not theatre either, for the mirror of that reason:
     * a row written by a build with a larger store must not silently become a
     * larger prompt.
     *
     * Null on every row that is not an `ok`, and null on an `ok` written before
     * this column existed — in which case there is no summary for that address
     * until its preview expires and is fetched again. A degradation, deliberately,
     * rather than a refetch on the summary path.
     */
    excerpt: text("excerpt"),
    /**
     * **Retention only, and it must never reach a caller.** See the header,
     * point 1: a `fetched_at` in a response says whether and when some prior
     * reader caused a fetch.
     *
     * Spelled out rather than taken from the `createdAt()` helper every other
     * table uses, because the helper's column is `created_at` and this is not a
     * creation time: a refreshed row keeps its primary key and this moves. The
     * comments here named `fetched_at` while the column said `created_at` for
     * about an hour on 2026-09-05, which is exactly the kind of confidently
     * wrong doc this repo treats as a bug. GPT Sol, P2-4.
     */
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * **The fencing token for the single-flight claim** — the id of the claim
     * that wrote this row, and null on any row nobody is holding.
     *
     * Without it a claim is a lock with no way to tell two holders apart, and
     * GPT Sol's P1-3 walked the sequence: A claims, A stalls past its lease, B
     * reclaims, A wakes up and its `release` deletes *B's* claim. The token
     * makes both destructive operations conditional on being the holder — see
     * `release` in src/store/pg-link-previews.ts.
     *
     * **It does not make "exactly one fetch" true**, and the claim's own comment
     * says so: a stalled winner still fetches after its lease has gone. What it
     * makes true is the property that actually matters, which is that a loser
     * cannot destroy a winner.
     */
    claimId: uuid("claim_id"),
    /**
     * When this row stops being an answer.
     *
     * On a `pending` row it is the claim's lease, which is why an abandoned
     * fetch cannot wedge a URL: the next request past the lease takes the claim.
     */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    check(
      "link_previews_outcome",
      sql`${t.outcome} in ('pending','ok','transient','permanent','alias')`,
    ),
    /**
     * **The union, as a constraint.** Three code paths write this table and a
     * rule that lives in one of them is not a rule — the same argument
     * `ingest_events_settled_once` makes one table up.
     *
     * An `alias` has a `final_target` and nothing else; a failure has a
     * `failure` and no content; an `ok` has at least one of the three things
     * worth showing, because a row with none of them is a cache hit that draws
     * an empty section, which reads as a lookup that broke.
     *
     * **`excerpt` counts as content**, so only an `ok` may carry one — which is
     * what stops a failure row keeping the text of a page it never read.
     */
    check(
      "link_previews_shape",
      sql`case ${t.outcome}
            when 'alias' then ${t.finalTarget} is not null and ${t.failure} is null
                        and ${t.claimId} is null
                        and num_nonnulls(${t.title}, ${t.siteName}, ${t.description}, ${t.firstParagraph}, ${t.words}, ${t.excerpt}) = 0
            when 'ok' then ${t.finalTarget} is null and ${t.failure} is null
                        and ${t.claimId} is null
                        and num_nonnulls(${t.title}, ${t.description}, ${t.firstParagraph}) > 0
            when 'pending' then ${t.finalTarget} is null and ${t.failure} is null
                        and ${t.claimId} is not null
                        and num_nonnulls(${t.title}, ${t.siteName}, ${t.description}, ${t.firstParagraph}, ${t.words}, ${t.excerpt}) = 0
            else ${t.finalTarget} is null and ${t.failure} is not null
                        and ${t.claimId} is null
                        and num_nonnulls(${t.title}, ${t.siteName}, ${t.description}, ${t.firstParagraph}, ${t.words}, ${t.excerpt}) = 0
          end`,
    ),
    check("link_previews_words", sql`${t.words} is null or ${t.words} >= 0`),
    /** The sweep's only query — see the retention note in the header. */
    index("link_previews_expires_at").on(t.expiresAt),
  ],
);

/* ---------------------------------------------------------- rate limits -- */

/**
 * **One row per outbound fetch a reader's pointer caused**, so a bound on how
 * many of them there may be is a bound rather than a hope.
 *
 * `GET /api/link-preview` is the first endpoint in this app where a reader
 * *hovering* something makes us contact a third party and spend, and there was
 * no inbound rate-limit helper to reuse: the ingest quota is a billing
 * allowance, and `src/dictation-limits.ts` is about the size of one upload.
 * docs/plans/260905f-external-link-panel-add-to-spideryarn-and-server-side-preview.md
 * § Stage 2, and GPT Sol's finding P1-5.
 *
 * ## Keyed on the owner and nothing else
 *
 * Not on the article and not on the URL, which an attacker varies freely. The
 * cap is *per person*, and the article-membership check on the route is what
 * stops query-string variation being an unlimited source of cache misses.
 *
 * ## Two bounds out of one table
 *
 * - **A rolling window**: how many rows this owner has with `started_at` inside
 *   the last hour. A row per event rather than a counter column, for the reason
 *   `pg-feedback.ts` counts rows: a *rolling* window needs the times, and a
 *   fixed window that resets lets twice the allowance through at the seam.
 * - **Concurrency**: how many rows have a `lease_until` still in the future. The
 *   fetch clears it when it finishes, so an abandoned request costs the owner
 *   one slot until its lease runs out rather than for ever.
 *
 * Both are counted inside one transaction under an owner-scoped
 * `pg_advisory_xact_lock`, which is what makes them atomic across instances —
 * `count` then `insert` is raceable and a cap without the lock is a suggestion.
 *
 * ## What this records about a reader, and what it does not
 *
 * That an owner caused *n* outbound fetches at these times. **No URL, no article,
 * no host.** The link-preview row holds what was fetched and knows nothing about
 * who asked; this row knows who asked and nothing about what. Keeping them apart
 * is the whole point, and neither table may grow a column that joins them.
 *
 * Rows older than the window are deleted by the same statement that counts them,
 * so an **active** reader's rows are bounded by their allowance rather than by
 * their history.
 *
 * **It sweeps the asking owner's rows and nobody else's**, which is the honest
 * version of a sentence that used to say "rows older than the window are
 * deleted" and stop. A reader who stops hovering links leaves their last
 * window's rows behind for good: nothing counts them, nothing serves them, and
 * nothing comes back to remove them. That is a bounded leak — at most one
 * window's allowance per reader who ever used the feature, which at these caps
 * is a few hundred rows for a whole readership — and it is written down rather
 * than swept because a cron for it would be more machinery than the rows are.
 * The `ON DELETE CASCADE` on `owner_id` is what clears them when an account
 * goes. GPT Sol, 2026-09-05.
 */
export const rateLimitEvents = spideryarn.table(
  "rate_limit_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** `auth.users(id)`. FK in the custom migration, as with every `owner_id`. */
    ownerId: uuid("owner_id").notNull(),
    /**
     * Which allowance. A closed set with a CHECK, for the reason
     * `checkpoints_namespace` is closed: a typo would otherwise open a bucket
     * with its own private, unenforced allowance.
     */
    bucket: text("bucket").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * In flight until this moment; null once the work finished or was released.
     *
     * A lease rather than a flag, because the process holding it can die.
     */
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
  },
  (t) => [
    /* `citation-find` is not in `RateBucket` (src/store/contracts.ts): its only
       spender went with POST …/find on 2026-10-04. It stays here for the rows
       already written. Removing it needs a migration that first proves no such
       rows remain; the per-bucket sweep no longer reaches them (plan 261004h).
       `debate-check` is `sources-claim-check`'s word before plan 261009w, still
       written by the code deployed before it and still counted against the new
       word (contracts.ts § `RETIRED_RATE_BUCKETS`); the contract migration
       rewrites or deletes those rows, then drops it from this list. */
    check(
      "rate_limit_events_bucket",
      sql`${t.bucket} in ('link-preview-fetch', 'link-summary-fill', 'citation-find', 'shelf-topics', 'upload-source-guess', 'citation-investigate', 'dig-deeper', 'feedback-notice', 'help-chat', 'debate-check', 'sources-claim-check', 'related-work-search', 'citation-web-note', 'situate', 'cite-check', 'sources-digest')`,
    ),
    /** Both counting queries, and the sweep, run over exactly this. */
    index("rate_limit_events_owner_bucket_started").on(t.ownerId, t.bucket, t.startedAt),
    /**
     * **The global fuse's query, which is the one that reads across owners.**
     *
     * Everything else here is per-owner and served by the index above. The
     * daily fuse on Luna fills (`RatePolicy.daily.globalFills`) counts one
     * bucket over one window for *everybody*, and without this it is a scan of
     * every reader's rows on the cold path of a summary.
     */
    index("rate_limit_events_bucket_started").on(t.bucket, t.startedAt),
  ],
);

/* --------------------------------------------------------- link summaries -- */

/**
 * **How the page on the far end of a link stands to the piece the reader is
 * holding** — the Luna summary, and the owned half of the link card.
 *
 * `linkPreviews` above is ownerless because it holds *what a page says about
 * itself*, which is the same for everybody. This row is the opposite kind of
 * thing: it is written from the reader's own profile, from the article they are
 * in, and from the paragraph the link sits in, so it is about **this reader
 * reading this piece** and a shared row would be both wrong and a disclosure.
 * Two caches, deliberately, and the split is the most important structural fact
 * in
 * docs/plans/260905f-external-link-panel-add-to-spideryarn-and-server-side-preview.md.
 *
 * ## The owner IS in the key, unlike `glossary_lookups`
 *
 * The obvious shape to copy is `glossaryLookups`, whose primary key is
 * `(article_id, entry_id)` with `owner_id` as a column beside it — and that is
 * correct there, because an `articles` row has exactly one owner today, so the
 * owner in the key would be redundant.
 *
 * This table does not copy it, and the reason is what the two rows *are*. A
 * glossary lookup is a model's answer about **the article**; two readers of one
 * article would want the same one. This is a model's answer about **the
 * reader** — their profile is a prompt input. The day `articles` stops being
 * one row per owner (docs/plans/260827ai-public-read-only-access.md, stage 3,
 * splits `articles` from `shelf_entries` along exactly that line) an
 * article-keyed row would start serving one reader's personalised summary to
 * another. Redundancy today against a cross-reader leak later is not a close
 * call, and it costs one uuid in an index.
 *
 * ## Staleness is validated, not assumed
 *
 * `(owner, article, target)` alone never changes when the article is
 * re-extracted or the reader edits their profile, and both are prompt inputs —
 * so a personalised summary would be stale for ever. GPT Sol, 2026-09-05,
 * finding P1-3. The four fingerprints below are compared on every read and a
 * mismatch is a miss, which rewrites the row in place.
 *
 * They are four columns rather than one combined hash on purpose: when a
 * summary is being regenerated more often than it should be, the column that
 * changed is the whole diagnosis, and a single fingerprint would say only that
 * something did.
 */
export const linkSummaries = spideryarn.table(
  "link_summaries",
  {
    /** `auth.users(id)`. FK in the custom migration, as with every `owner_id`. */
    ownerId: uuid("owner_id").notNull(),
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    /**
     * `requestTarget(url)` — the same identity `link_previews.target` uses, and
     * deliberately not `urlKey`. src/urls.ts, and GPT Sol's P1-2.
     */
    target: text("target").notNull(),
    /**
     * **Which sighting of that link this summary is about** — the id of the
     * block the reader's own pointer was in.
     *
     * In the key rather than beside it, because a destination linked twice in
     * one article is two questions: the answer is *how does this stand to the
     * paragraph you are standing in*, and the two paragraphs are different. The
     * four fingerprints below would already make the other mention a miss — the
     * passage is inside `context_hash` — but a miss on a shared key is the two
     * of them overwriting each other, paying for a model call on every glance
     * from one to the other. docs/project/links.md; GPT Sol, 2026-09-05, P1-1.
     *
     * Rows written before 2026-09-05 carry `''`, which is not a block id any
     * article has, so none of them can be read again; they expire and the sweep
     * takes them. The migration says the same thing at more length.
     */
    blockId: text("block_id").notNull(),
    /** `pending` while somebody is generating it; `ready` once there is one. */
    status: text("status").notNull(),
    /** The summary itself. Null on a `pending` row and never otherwise. */
    summary: text("summary"),
    /**
     * **The fencing token for the single-flight claim**, exactly as
     * `link_previews.claim_id` is, and for the reason written there: without one
     * a claimant that stalled past its lease could delete its successor's claim.
     * Here it also stops a loser writing its answer over a winner's.
     */
    claimId: uuid("claim_id"),
    /**
     * A hash of the destination text the model was given. Changes when the
     * far-end page is fetched again and says something different.
     */
    destHash: text("dest_hash").notNull(),
    /**
     * A hash of what the reader is currently reading, as the prompt carried it
     * — the title, the piece's one-sentence gist, the link's own words and the
     * paragraph it sits in. Changes when the article is re-extracted.
     */
    contextHash: text("context_hash").notNull(),
    /**
     * `hashProfile(renderProfile(…))`, or the sentinel for a reader who has
     * written nothing. src/profile.ts already mints this for exactly this
     * purpose, and it has a defined value for "no profile" so that *having no
     * profile* and *not having asked* cannot be the same string.
     */
    profileHash: text("profile_hash").notNull(),
    /**
     * The prompt's version, bumped by hand when the wording changes — see
     * `LINK_SUMMARY_PROMPT_VERSION` in src/link-summary.ts. A prompt edit that
     * left every stored summary standing would be a change nobody could see the
     * effect of.
     */
    promptVersion: integer("prompt_version").notNull(),
    /** Which model wrote it. A tier change makes every row stale, as it should. */
    model: text("model").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * When this stops being an answer. On a `pending` row it is the claim's
     * lease, which is why an abandoned generation cannot wedge a link.
     */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /**
     * **When the model's answer landed** — the fenced `fill`. `created_at` is
     * the *claim*, so without this the row says when somebody started asking
     * and never when it was answered. Null on a `pending` row (a claim or a
     * reclaim nulls it) and on an answer from before 2026-10-03. A losing
     * claimant's `fill` changes neither the answer nor this. Stored, not shown
     * (plan 261003j).
     */
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.articleId, t.target, t.blockId] }),
    check("link_summaries_status", sql`${t.status} in ('pending','ready')`),
    /**
     * The union, as a constraint — `link_previews_shape`'s argument, one table
     * down: a `pending` row holds a claim and no answer, a `ready` row holds an
     * answer and no claim.
     */
    check(
      "link_summaries_shape",
      sql`case ${t.status}
            when 'pending' then ${t.summary} is null and ${t.claimId} is not null
            else ${t.summary} is not null and ${t.claimId} is null
          end`,
    ),
    /** The sweep's query, and the only one that does not name a key. */
    index("link_summaries_expires_at").on(t.expiresAt),
  ],
);

/* ------------------------------------------------------ bibliographic -- */

/**
 * **What Crossref or DataCite said about one identifier — one row each, shared
 * by every caller.** The cache behind `lookupWork` in src/bibliographic.ts;
 * docs/plans/261001a-citations-read-the-cited-paper-and-a-shared-bibliographic-lookup.md
 * § Stage 1.
 *
 * **Global, not owner-scoped, on purpose.** A row is public metadata about a
 * public identifier: no owner, no article, and nothing about who asked or when
 * they asked it. So it cannot say that a given reader was reading a given
 * paper — the question `link_previews` had to argue its way past. It is also why
 * the cache is the main limiter on what we ask of two free services: a work is
 * asked about once, by anybody.
 *
 * **A row is one of three things**, and `bibliographic_records_shape` keeps the
 * columns in step with which:
 *
 * - `state` null — a claim and no answer yet: somebody is asking right now,
 *   until `claimed_until`. An error on that ask deletes the row, so an error
 *   stores nothing.
 * - `found` — a record, fresh for 180 days from `fetched_at`; a Crossref one
 *   only once `cited_by_count_read_at` is set (see that column).
 * - `not-found` — neither registry has it, remembered for 7 days.
 *
 * A stale `found` or `not-found` row being refreshed keeps its old answer while
 * `claimed_until` is set; freshness is decided on read from `fetched_at`, so a
 * stale answer is never served.
 *
 * Authors are two parallel arrays rather than JSON (docs/project/sql.md): an
 * organisation is a family name with a null given name.
 */
export const bibliographicRecords = spideryarn.table(
  "bibliographic_records",
  {
    /** `doi:<lower-cased doi>` or `arxiv:<lower-cased versionless id>` — `WorkId` in src/bibliographic.ts. */
    id: text("id").primaryKey(),
    /** `found`, `not-found`, or null for a claim with no answer yet. */
    state: text("state").$type<"found" | "not-found">(),
    /** Which registry answered. Null on a claim and on a not-found. */
    source: text("source").$type<"crossref" | "datacite">(),
    title: text("title"),
    authorsFamily: text("authors_family").array(),
    authorsGiven: text("authors_given").array().$type<(string | null)[]>(),
    year: integer("year"),
    venue: text("venue"),
    /** `WorkRecord.published`: the whole day the registry states, `YYYY-MM-DD`. Text for `published_at`'s reason. Null when it states less. */
    publishedDay: text("published_day"),
    /** The DOI the registry gave the record — for an arXiv id, DataCite's `10.48550/arxiv.<id>`. */
    doi: text("doi"),
    /** When the answer was fetched. Null on a claim with no answer. */
    fetchedAt: timestamp("fetched_at", { withTimezone: true }),
    /**
     * `WorkRecord.citedByCount`: Crossref's `is-referenced-by-count`, the works
     * it holds that cite this one. Only on a `found` Crossref row. Null when
     * Crossref gave none, and on every row from before 2026-10-05.
     */
    citedByCount: integer("cited_by_count"),
    /**
     * **When Crossref was asked for that count**: set to `fetched_at`'s moment
     * on every `found` Crossref answer, count or no count, and null otherwise.
     * A second timestamp because null here on a Crossref row means *never
     * asked* (a row cached before the count was kept), which
     * `cited_by_count is null` alone cannot tell from *asked, and there was
     * none*. Such a row is not fresh (src/store/pg-bibliographic.ts §
     * `freshSql`), so it is asked about once more.
     * docs/plans/261005i-citations-show-crossref-citation-count-with-source-and-date-read.md.
     */
    citedByCountReadAt: timestamp("cited_by_count_read_at", { withTimezone: true }),
    /**
     * `WorkRecord.abstract`: the work's abstract as the registry holds it —
     * Crossref's `abstract`, or DataCite's `Abstract` description — as plain
     * text, at most 4,000 characters. Public text about a public work; the
     * evidence a citation blurb is written from (plan 261017h stage 3). Null
     * when the registry gave none, and on every row from before 2026-10-18.
     */
    abstract: text("abstract"),
    /**
     * **When the registry was asked for that abstract**: `fetched_at`'s moment
     * on every `found` answer, abstract or none; null otherwise. Null on a
     * found row means *never asked* (cached before abstracts were kept), and
     * such a row is not fresh (src/store/pg-bibliographic.ts § `freshSql`) —
     * `cited_by_count_read_at`'s argument, for every registry.
     */
    abstractReadAt: timestamp("abstract_read_at", { withTimezone: true }),
    /** The single-flight claim: somebody is asking until then. Null when nobody is. */
    claimedUntil: timestamp("claimed_until", { withTimezone: true }),
  },
  (t) => [
    check(
      "bibliographic_records_id",
      sql`length(${t.id}) <= 600 and ${t.id} = lower(${t.id}) and (
            ${t.id} ~ '^doi:10[.][0-9]{4,9}/[^[:space:]"''<>?#]+$'
            or ${t.id} ~ '^arxiv:([0-9]{4}[.][0-9]{4,5}|[a-z-]+([.][a-z]{2})?/[0-9]{7})$'
          )`,
    ),
    check("bibliographic_records_state", sql`${t.state} is null or ${t.state} in ('found', 'not-found')`),
    check("bibliographic_records_source", sql`${t.source} is null or ${t.source} in ('crossref', 'datacite')`),
    check("bibliographic_records_year", sql`${t.year} is null or ${t.year} between 1500 and 2100`),
    /** Only a found record has one, and only in the one spelling. */
    check(
      "bibliographic_records_published_day",
      sql`${t.publishedDay} is null or (${t.state} is not distinct from 'found' and ${t.publishedDay} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')`,
    ),
    /**
     * A count is Crossref's, on a found record, never negative, and always
     * with the moment it was read. `is not distinct from`, because a claim's
     * `state` and `source` are null and `= 'found'` would let it through
     * (docs/postmortems/261004a-a-nullable-state-turns-a-check-into-permission.md).
     */
    check(
      "bibliographic_records_cited_by_count",
      sql`${t.citedByCount} is null or (${t.citedByCount} >= 0
            and ${t.state} is not distinct from 'found' and ${t.source} is not distinct from 'crossref'
            and ${t.citedByCountReadAt} is not null)`,
    ),
    /** The moment says "Crossref was asked", so only a found Crossref record has one. */
    check(
      "bibliographic_records_cited_by_count_read_at",
      sql`${t.citedByCountReadAt} is null
            or (${t.state} is not distinct from 'found' and ${t.source} is not distinct from 'crossref')`,
    ),
    /** An abstract is a found record's, bounded, never empty, and always with the moment it was read. */
    check(
      "bibliographic_records_abstract",
      sql`${t.abstract} is null or (length(${t.abstract}) between 1 and 4000
            and ${t.state} is not distinct from 'found' and ${t.abstractReadAt} is not null)`,
    ),
    /** The moment says "the registry was asked", so only a found record has one. */
    check(
      "bibliographic_records_abstract_read_at",
      sql`${t.abstractReadAt} is null or ${t.state} is not distinct from 'found'`,
    ),
    /** Same length, at most 100, and a family name for every author. */
    check(
      "bibliographic_records_authors",
      sql`coalesce(cardinality(${t.authorsFamily}), -1) = coalesce(cardinality(${t.authorsGiven}), -1)
          and coalesce(cardinality(${t.authorsFamily}), 0) <= 100
          and array_position(${t.authorsFamily}, null) is null`,
    ),
    /**
     * **The three shapes, as a constraint** — `link_previews_shape`'s argument:
     * a rule that lives in one writer is not a rule.
     */
    check(
      "bibliographic_records_shape",
      sql`case
            when ${t.state} = 'found' then ${t.source} is not null and ${t.title} is not null
              and length(${t.title}) between 1 and 10000
              and ${t.authorsFamily} is not null and ${t.doi} is not null and ${t.fetchedAt} is not null
            when ${t.state} = 'not-found' then ${t.fetchedAt} is not null
              and num_nonnulls(${t.source}, ${t.title}, ${t.authorsFamily}, ${t.authorsGiven}, ${t.year}, ${t.venue}, ${t.doi}) = 0
            else ${t.claimedUntil} is not null and ${t.fetchedAt} is null
              and num_nonnulls(${t.source}, ${t.title}, ${t.authorsFamily}, ${t.authorsGiven}, ${t.year}, ${t.venue}, ${t.doi}) = 0
          end`,
    ),
  ],
);

/**
 * **One row per registry we ask: when the next request may start, and whether
 * we have been told to stop.** Politeness held in the database rather than in
 * process memory, because many server instances would each multiply a
 * per-process limit (GPT Sol, P-4 in the plan above).
 *
 * - `next_start_at` — starts are spaced globally by one `update … set
 *   next_start_at = greatest(next_start_at, now()) + spacing … returning`.
 * - `cooldown_until` — a 429 or a 503 writes it (its `Retry-After`, else 60 s),
 *   and nobody asks that service again until then.
 *
 * Seeded by its migration, one row each. A missing row is a bug, and
 * src/store/pg-bibliographic.ts throws rather than calling it "busy".
 *
 * **Three services since 2026-10-04, and the third is not a registry.**
 * `openalex` is the citation index src/citation-index.ts asks; it shares this
 * limiter and nothing else. `bibliographic_records.source` still allows only
 * the two registries: OpenAlex is never a record's provenance
 * (`LimiterService` against `Registry` in src/bibliographic.ts).
 *
 * **Four since 2026-10-18**: `semantic-scholar`, asked for a cited work's
 * abstract by src/citation-evidence.ts once its key and approval are set
 * (plan 261018o, R2). Not a record's provenance either.
 */
export const bibliographicServices = spideryarn.table(
  "bibliographic_services",
  {
    service: text("service").$type<"crossref" | "datacite" | "openalex" | "semantic-scholar">().primaryKey(),
    nextStartAt: timestamp("next_start_at", { withTimezone: true }).notNull().defaultNow(),
    cooldownUntil: timestamp("cooldown_until", { withTimezone: true }),
  },
  (t) => [
    check(
      "bibliographic_services_service",
      sql`${t.service} in ('crossref', 'datacite', 'openalex', 'semantic-scholar')`,
    ),
  ],
);

/**
 * **Leased slots, bounding how many requests are in flight to each registry
 * across every instance** — 2 for Crossref (under its 3 concurrent), 1 for
 * DataCite, 1 for OpenAlex, 1 for Semantic Scholar. Seeded by the migrations. Taken with `for update skip locked`,
 * leased for 20 s so a dead process cannot hold one for ever, freed in a
 * `finally`.
 */
export const bibliographicServiceSlots = spideryarn.table(
  "bibliographic_service_slots",
  {
    service: text("service")
      .$type<"crossref" | "datacite" | "openalex" | "semantic-scholar">()
      .notNull()
      .references(() => bibliographicServices.service, { onDelete: "cascade" }),
    slot: smallint("slot").notNull(),
    /** Held until then; null or past means free. */
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.service, t.slot] }),
    check("bibliographic_service_slots_slot", sql`${t.slot} >= 1`),
  ],
);

/* ----------------------------------------------------- citation index -- */

/**
 * **What OpenAlex said about who cites one DOI — one row per DOI, shared by
 * every reader of that paper.** The cache behind `citersOf` in
 * src/citation-index.ts;
 * docs/plans/261004h-reception-lists-the-papers-that-cite-the-piece-from-openalex.md.
 *
 * **Global, not owner-scoped**, for `bibliographic_records`' reason: a row is
 * public bibliographic fact about a public identifier. No owner, no article id,
 * nothing a reader wrote, so it cannot say who was reading what.
 *
 * **A row is one of two answers**, and `citation_index_lookups_shape` keeps the
 * columns in step with which. `state` is `not null`, so neither branch can be
 * walked past by a NULL
 * (docs/postmortems/261004a-a-nullable-state-turns-a-check-into-permission.md):
 *
 * - `found` — OpenAlex has the work. Its list is in `citation_index_citers`.
 * - `not-indexed` — OpenAlex has no record of the DOI.
 *
 * Fresh for 7 days from `fetched_at`, either way. A failed request stores
 * nothing, and a count is never stored without its list: the row and its
 * citers are replaced in one transaction.
 *
 * **`target_title` and `target_authors` are OpenAlex's own words for the work
 * the DOI resolves to**, kept so that every later reader of the row is checked
 * against them. Without them a second article carrying this DOI by mistake
 * would be handed the first one's citers off the cache (GPT Sol's F1).
 *
 * **Three numbers, because they are three facts**: `cited_by_count` is
 * OpenAlex's count for the query, `returned` how many records its answer
 * carried, and `dropped` how many of those we could not show (no title, a
 * malformed id, a duplicate). `capped` says the page limit left some out. The
 * number listed is `returned - dropped`.
 */
export const citationIndexLookups = spideryarn.table(
  "citation_index_lookups",
  {
    /**
     * `doi:<lower-cased doi>` — a `WorkId` from src/bibliographic.ts, DOI form
     * only — or, since 2026-10-11, `openalex:w<digits>`: OpenAlex's own id for a
     * work matched by title and authors because the article had no DOI
     * (`CitersKey` in src/citation-index.ts, plan 261011q). Since 2026-10-25
     * (plan 261025h) a work OpenAlex holds as up to four twin records is keyed
     * by all of them, ascending, `openalex:w393180982|w4239232206`, so the key
     * says which were joined; and either form may end `#topic`, the row of the
     * citers that mention the work's keyword.
     */
    workId: text("work_id").primaryKey(),
    state: text("state").$type<"found" | "not-indexed">().notNull(),
    /** OpenAlex's id for the work, `W…`. Only on a found row. */
    openalexId: text("openalex_id"),
    citedByCount: integer("cited_by_count"),
    returned: integer("returned"),
    dropped: integer("dropped"),
    capped: boolean("capped"),
    targetTitle: text("target_title"),
    /** Display names, as OpenAlex gave them, at most 20. */
    targetAuthors: text("target_authors").array(),
    /**
     * OpenAlex's top keyword for the work, when it gives one: what labels the
     * topic view, and, on a `#topic` row, what its list was filtered by. Only
     * on a found row. Plan 261025h, decision 10.
     */
    targetKeyword: text("target_keyword"),
    /** When OpenAlex answered. The row's event time: there is no `created_at`. */
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "citation_index_lookups_work_id",
      sql`length(${t.workId}) <= 600 and ${t.workId} = lower(${t.workId})
          and (${t.workId} ~ '^doi:10[.][0-9]{4,9}/[^[:space:]"''<>?#]+(#topic)?$'
               or ${t.workId} ~ '^openalex:w[0-9]{1,15}([|]w[0-9]{1,15}){0,3}(#topic)?$')`,
    ),
    check("citation_index_lookups_state", sql`${t.state} in ('found', 'not-indexed')`),
    check(
      "citation_index_lookups_shape",
      sql`case
            when ${t.state} = 'found' then
              ${t.openalexId} is not null and ${t.openalexId} ~ '^W[0-9]{1,15}$'
              and ${t.citedByCount} is not null and ${t.citedByCount} >= 0
              and ${t.returned} is not null and ${t.returned} >= 0
              and ${t.dropped} is not null and ${t.dropped} between 0 and ${t.returned}
              and ${t.capped} is not null
              and ${t.targetTitle} is not null and length(${t.targetTitle}) between 1 and 10000
              and ${t.targetAuthors} is not null and cardinality(${t.targetAuthors}) <= 20
              and array_position(${t.targetAuthors}, null) is null
              and (${t.targetKeyword} is null or length(${t.targetKeyword}) between 1 and 200)
            else num_nonnulls(${t.openalexId}, ${t.citedByCount}, ${t.returned}, ${t.dropped},
                              ${t.capped}, ${t.targetTitle}, ${t.targetAuthors}, ${t.targetKeyword}) = 0
          end`,
    ),
  ],
);

/**
 * **One citing paper, in the order OpenAlex returned it** (most cited first).
 * Columns rather than JSON (docs/project/sql.md). Every string was made plain
 * text and bounded before it was written; none is a link, and the panel builds
 * its links from `doi` or `openalex_id` (src/citer-link.ts).
 *
 * No timestamp of its own: a row is part of a lookup, and
 * `citation_index_lookups.fetched_at` times the lookup.
 */
export const citationIndexCiters = spideryarn.table(
  "citation_index_citers",
  {
    workId: text("work_id")
      .notNull()
      .references(() => citationIndexLookups.workId, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    openalexId: text("openalex_id").notNull(),
    doi: text("doi"),
    title: text("title").notNull(),
    /** Display names, at most 20; `author_count` is how many the work has. */
    authors: text("authors").array().notNull(),
    authorCount: integer("author_count").notNull(),
    year: integer("year"),
    venue: text("venue"),
    /** OpenAlex's `type`: `article`, `preprint`, `review`, … */
    kind: text("kind"),
    citedByCount: integer("cited_by_count").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workId, t.position] }),
    check("citation_index_citers_position", sql`${t.position} >= 0`),
    check("citation_index_citers_openalex_id", sql`${t.openalexId} ~ '^W[0-9]{1,15}$'`),
    check(
      "citation_index_citers_doi",
      sql`${t.doi} is null or (${t.doi} = lower(${t.doi}) and ${t.doi} ~ '^10[.][0-9]{4,9}/[^[:space:]"''<>?#]+$')`,
    ),
    check("citation_index_citers_title", sql`length(${t.title}) between 1 and 10000`),
    check(
      "citation_index_citers_authors",
      sql`cardinality(${t.authors}) <= 20 and array_position(${t.authors}, null) is null
          and ${t.authorCount} >= cardinality(${t.authors})`,
    ),
    check("citation_index_citers_year", sql`${t.year} is null or ${t.year} between 1500 and 2100`),
    check("citation_index_citers_cited_by_count", sql`${t.citedByCount} >= 0`),
  ],
);

/**
 * **Sources' *Not cited*: the owner's last OpenAlex search for related work,
 * one row per article** — src/related-work.ts, src/store/pg-related-work.ts,
 * docs/plans/261011ac-sources-not-cited-related-work-it-leaves-out.md.
 *
 * - **Per article, not a global cache** (the plan review's F2): the search is
 *   made from the article's own title and opening, so its key is the reader's
 *   business, and deleting the article deletes it (`on delete cascade`). No
 *   `owner_id`, as `command_suggestion_dismissals`: only the owner writes, and
 *   ownership is the article's.
 * - **`fingerprint` is what was asked**: `related-work/<n>:` and a sha256 of
 *   the query and the year filter (`relatedWorkFingerprint`). Never logged. A
 *   later read compares it with what the article would ask now.
 * - **`results` is OpenAlex's parsed answer, before any exclusion**, a JSON
 *   array of `RelatedWork` (src/types.ts): every string plain and bounded, no
 *   address kept. The Bibliography is applied at read time, so a list made
 *   again is respected at once. JSON rather than rows (docs/project/sql.md
 *   prefers columns) because it is written and read whole, never queried
 *   inside, and is re-checked on every read (`relatedWorkOf`).
 * - **`year_limit`** is the piece's year the search was limited to, or null.
 * - **`searched_at` is when OpenAlex answered** and moves with every *Search
 *   again*; `created_at` is the article's first search and never moves.
 *
 * A failed search stores nothing. Owner-only; never on the public read.
 */
export const relatedWorkSearches = spideryarn.table(
  "related_work_searches",
  {
    articleId: uuid("article_id")
      .primaryKey()
      .references(() => articles.id, { onDelete: "cascade" }),
    fingerprint: text("fingerprint").notNull(),
    yearLimit: integer("year_limit"),
    results: jsonb("results").$type<unknown[]>().notNull(),
    searchedAt: timestamp("searched_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("related_work_searches_fingerprint", sql`${t.fingerprint} ~ '^related-work/[0-9]+:[0-9a-f]{64}$'`),
    check("related_work_searches_year_limit", sql`${t.yearLimit} is null or ${t.yearLimit} between 1500 and 2100`),
    check("related_work_searches_results", sql`jsonb_typeof(${t.results}) = 'array'`),
  ],
);

/**
 * **One owner-scoped walk over everything that hangs off an article**, returned
 * as the rows Postgres actually holds.
 *
 * Two things read an article whole: [`export.ts`](export.ts), which is the
 * rollback and projects these rows into the filesystem store's legacy layout,
 * and the export bundle the reader downloads, which projects them faithfully.
 * The thing worth sharing between those two is **the queries** — the join, the
 * owner filter, and the orderings — not a synthesized middle model, because the
 * rows are already the faithful representation and a second one would have to
 * be both rich enough for the bundle and lossily projectable back to a format
 * that is pinned byte for byte.
 *
 * That pinning is the whole reason this file does no shaping of its own.
 * `tests/store-roundtrip.test.ts` compares the rollback's output against what
 * the filesystem store writes, so the legacy projection is deliberately lossy —
 * `extractedHtml` is never written, among other legacy differences — and **it
 * cannot be enriched in place**. (`candidates`, `passages` and `interrupted`
 * were examples here until their rollback projection was corrected.) Anything
 * that "improves" a value on the way out of here changes the rollback. Give the
 * caller the row; let the caller lose what it must.
 * docs/plans/260901h-export-article-data.md § The design.
 */

import { asc, eq } from "drizzle-orm";

import { type Db, getDb } from "../db/client.js";
import {
  articleRevisionParts,
  articleRevisions,
  articles,
  blockIdentities,
  chatMentions,
  chatMessages,
  chatThreads,
  citationFinds,
  citationInvestigations,
  citationWebNotes,
  comments as commentsTable,
  glossaryLookups,
  readingPlace,
  readingTime,
  glossaryHiddenEntries,
  articleTags,
  quizAttempts,
  staleNoticeDismissals,
  commandSuggestionDismissals,
  refereePromises,
  refereeHiddenChecks,
  refereeCriteria,
  sourcesClaimChecks,
  revisionBlocks,
  searchRuns,
  skimBriefs,
} from "../db/schema.js";
import { ownedSlug } from "./owned-slug.js";
import { ACTIVE_REVISION_COLUMNS, type ActiveRevisionRow } from "./revision-columns.js";

/**
 * The handle inside a transaction — derived from `Db`, so it cannot drift from
 * whatever drizzle hands the callback.
 */
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * What one projection does about one table: names the file it lands in, or says
 * in words why it does not.
 *
 * There is no third state, and in particular there is no **silence** — which is
 * what `referee_criteria` got when it was added on 2026-08-31, so `db:export`
 * dropped every criterion a referee had written and reported success.
 */
export type Destination =
  /**
   * Written into this file — and a row of this table must actually come back
   * out of that file when the projection runs.
   *
   * `tests/store-export-covers-tables.test.ts` puts a sentinel string in every
   * declared table, runs **both** projections, and looks for that string in the
   * file named here. A declaration that says "exported" while nothing writes the
   * row is worse than no declaration: it reads as the check having been done.
   */
  | { readonly exported: true; readonly into: string }
  /** Deliberately left out of this projection, for this stated reason. */
  | { readonly exported: false; readonly why: string };

/**
 * What the **two** projections each do about one table.
 *
 * Two fields rather than one, because the two outputs genuinely disagree and
 * flattening that would make one of them lie. `block_identities` is the case
 * that forced it: the rollback omits it because stage 3 recovers ids from
 * `output/<slug>.html`, which is true for re-ingestion and **false for anchor
 * integrity** — a comment can point at a block that has since left the article,
 * so the reader's bundle must carry the ids and the rollback need not.
 */
export interface TableCoverage {
  /** `npm run db:export` — the rollback, into `data/<slug>/`. [export.ts](export.ts) */
  readonly rollback: Destination;
  /** The zip a reader downloads. [export-bundle.ts](export-bundle.ts) */
  readonly bundle: Destination;
}

/**
 * **Every table that hangs off an article, and what each projection does with it.**
 *
 * **It lives here, beside the query walk, and not beside either projection.**
 * That is the point of the file: `readArticleRows` is the one place an article
 * is read whole, so a table declared here is a table both outputs are answerable
 * for, and a table added to `src/db/schema.ts` fails the guard on the day it
 * lands for *both* of them rather than for whichever file somebody remembered.
 * (It used to live in `export.ts`, which re-exports it for its old importers.)
 *
 * Keyed by the SQL table name, because that is what the schema and a migration
 * both call it. In scope is anything that reaches an article at all: an
 * `article_id` column, a foreign key to something that has one, or — one hop —
 * something an in-scope table itself points at. Each of those three was added
 * after the one before it was found to be missing something, on 2026-09-01:
 * `revision_step_runs` is keyed by `revision_id` alone and was invisible to a
 * collector that only looked for `articleId`; `raw_sources` and `uploads` are
 * pointed *at* rather than pointing, and were invisible to one that only walked
 * child → parent. The collector is
 * tests/store-export-covers-tables.test.ts § `articleScopedTables`.
 *
 * **The foreign-key rule over-reaches, deliberately.** It follows every key, not
 * only the ones that mean ownership, so `jobs` arrives here because it points at
 * the draft revision it is building. (`queue_state` arrived the same way, through
 * an unused key to `jobs`, until that column was dropped on 2026-10-07.)
 * Narrowing it would drop `jobs` and would also drop the next child
 * table that happens to hold a nullable parent id, which is the silence this
 * record exists to prevent. The cost of over-reach is one written-down sentence
 * per table; the cost of under-reach is a rollback that quietly loses somebody's
 * work. So some entries are here to say, on the record, that they are not
 * article data.
 */
export const ARTICLE_TABLE_COVERAGE = {
  /* The article's own row — the shelf state the reader made, plus (for the
     bundle) the identity and sharing columns the rollback has nowhere to put:
     `data/` has no public sharing at all. `purpose` went missing from the
     rollback once already. */
  articles: {
    rollback: { exported: true, into: "shelf.json" },
    bundle: { exported: true, into: "article.json" },
  },
  /* The current revision. Some of its columns are files of their own in both
     outputs — the HTML, and every artefact column from `tree` to `labels` — but
     the file named here is where **the row itself** lands, and that is what
     both checks in tests/store-export-covers-tables.test.ts follow.

     **The bundle's answer said `manifest.json` until 2026-09-01, and that was
     the bug.** The manifest carries exactly one column of this table — `title` —
     so of forty-six columns, fifteen were files of their own and the other
     thirty were in no file in the zip at all: `byline`, `siteName`, `excerpt`,
     `publishedAt` and `wordCount` among them. The sentinel went into `title`, so
     one column out of forty-six satisfied the guard for the whole table. Naming
     the file the **whole row** goes into, rather than a file some of it reaches,
     is what lets the column check in that test ask the right question. */
  article_revisions: {
    rollback: { exported: true, into: "meta.json" },
    bundle: { exported: true, into: "content/revision.json" },
  },
  /* The further pages of a piece spread over several (plan 261024p): the
     rollback carries them in `raw.json`'s `parts`, each page's bytes in a
     `raw.part-<n>.html` beside it, so a re-load gets every page back. */
  article_revision_parts: {
    rollback: { exported: true, into: "raw.json" },
    bundle: {
      exported: false,
      why:
        "The further pages of the source document, for a piece the site split over " +
        "several pages: an address and an object in the sources bucket each. The " +
        "bundle carries no source document at all, by Greg's call — see raw_sources — " +
        "and the article read from all of them is in content/ as it is for one page.",
    },
  },
  revision_blocks: {
    rollback: { exported: true, into: "blocks.json" },
    bundle: { exported: true, into: "content/blocks.json" },
  },
  comments: {
    rollback: { exported: true, into: "comments.json" },
    bundle: { exported: true, into: "augmentations/comments.json" },
  },
  chat_threads: {
    rollback: { exported: true, into: "chat.json" },
    bundle: { exported: true, into: "augmentations/chat.json" },
  },
  chat_messages: {
    rollback: { exported: true, into: "chat.json" },
    bundle: { exported: true, into: "augmentations/chat.json" },
  },
  /* The other articles a question brought into its conversation (plan
     261012d § 5): the reference and the title snapshot, never the mentioned
     article's text, nested under the question in chat.json. */
  chat_mentions: {
    rollback: {
      exported: false,
      why:
        "The rollback's chat.json is pinned byte for byte against what the filesystem " +
        "store wrote (tests/store-roundtrip.test.ts), and that store had no mentions: a " +
        "relation table cannot ride in it as a field without changing that format. A " +
        "mention is also a pointer to another article by its database id, which a rollback " +
        "to data/<slug>/ has nothing to resolve against. The reader's zip carries them.",
    },
    bundle: { exported: true, into: "augmentations/chat.json" },
  },
  /* The owner's added Skim briefs — their sentences, and the route planned for
     each. Reader state with the reader's own words, exported for
     `reading_time`'s reason, planned or not: the sentence is worth having
     before any model succeeds (plan 261027d, Sol F8). */
  skim_briefs: {
    rollback: { exported: true, into: "skim-briefs.json" },
    bundle: { exported: true, into: "augmentations/skim-briefs.json" },
  },
  search_runs: {
    rollback: { exported: true, into: "searches.json" },
    bundle: { exported: true, into: "augmentations/searches.json" },
  },
  referee_criteria: {
    rollback: { exported: true, into: "referee-criteria.json" },
    bundle: { exported: true, into: "augmentations/referee-criteria.json" },
  },
  referee_promises: {
    rollback: { exported: true, into: "referee-promises.json" },
    bundle: { exported: true, into: "augmentations/referee-promises.json" },
  },
  /* Claims' checks of the claims the reader picked — reader state: their
     presses, the claims they typed in their own words, and what each search
     found. Exported for `reading_time`'s reason, it is the reader's own.
     docs/plans/261008i-debate-claims-picked-by-the-reader.md § 3. */
  sources_claim_checks: {
    rollback: { exported: true, into: "sources-claim-checks.json" },
    bundle: { exported: true, into: "augmentations/sources-claim-checks.json" },
  },
  /* Hidden text's Opus check, kept since 2026-10-09 — plan 261009a. */
  referee_hidden_checks: {
    rollback: { exported: true, into: "referee-hidden-check.json" },
    bundle: { exported: true, into: "augmentations/referee-hidden-check.json" },
  },
  glossary_lookups: {
    rollback: { exported: true, into: "glossary-lookups.json" },
    bundle: { exported: true, into: "augmentations/glossary-lookups.json" },
  },
  /* Bibliography's *Find it* — the pages found for searched works, reader
     state beside the `bibliography` artefact exactly as `glossary_lookups` sits
     beside the glossary. docs/plans/260911g-citations-mode.md § Stage 3. */
  citation_finds: {
    rollback: { exported: true, into: "citation-finds.json" },
    bundle: { exported: true, into: "augmentations/citation-finds.json" },
  },
  /* Bibliography's *Dig deeper* — one kept answer per cited work, reader state
     beside the `bibliography` artefact exactly as `citation_finds` is. The
     action went on 2026-12-27 and nothing shows a row now, so these exports are
     how a reader's answers still reach them (plan 261227e).
     docs/plans/260930a-citations-investigate-one-work-on-demand.md. */
  citation_investigations: {
    rollback: { exported: true, into: "citation-investigations.json" },
    bundle: { exported: true, into: "augmentations/citation-investigations.json" },
  },
  /* A web note on one cited work, or a completed *none* — reader state beside
     the `bibliography` artefact exactly as `citation_finds` is.
     docs/plans/261018o-citation-notes-web-search-for-the-clicked-work-and-registry-keys.md
     § Stage 2. */
  citation_web_notes: {
    rollback: { exported: true, into: "citation-web-notes.json" },
    bundle: { exported: true, into: "augmentations/citation-web-notes.json" },
  },
  /* Seconds spent per block — reader state keyed on block ids, so it travels
     with them. docs/plans/260916c-show-where-you-have-spent-time-reading-in-the-spine-and-gutter.md
     § Privacy. */
  reading_time: {
    rollback: { exported: true, into: "reading-time.json" },
    bundle: { exported: true, into: "augmentations/reading-time.json" },
  },
  /* The paragraph the owner last read, on any device — reader state, exported
     for `reading_time`'s reason. Plan 261029f. */
  reading_place: {
    rollback: { exported: true, into: "reading-place.json" },
    bundle: { exported: true, into: "augmentations/reading-place.json" },
  },
  /* The glossary entries the owner hid — reader state beside the glossary, as
     `reading_time` is beside the blocks, and exported for its reason: it is the
     reader's own. docs/plans/261002c-glossary-hide-an-entry-dig-deeper-from-the-card-hyphens-match-spaces.md
     § 2, GPT Sol's plan review finding 3. */
  glossary_hidden_entries: {
    rollback: { exported: true, into: "glossary-hidden.json" },
    bundle: { exported: true, into: "augmentations/glossary-hidden.json" },
  },
  /* The reader's own tags on the article — reader state, exported for
     `reading_time`'s reason. docs/plans/261003d-your-own-tags-on-articles-on-the-shelf-and-the-metadata-page.md,
     GPT Sol's plan review finding 6. */
  article_tags: {
    rollback: { exported: true, into: "tags.json" },
    bundle: { exported: true, into: "augmentations/tags.json" },
  },
  /* The reader's finished quiz marks — their own words and what they were
     told about them, so exported for `reading_time`'s reason. Every row,
     including those for a batch *Write them again* has since replaced: the
     `question` column is what lets such a row be read on its own.
     docs/plans/261005b-quiz-answers-are-kept-and-restored.md, GPT Sol's plan
     review finding 6. */
  quiz_attempts: {
    rollback: { exported: true, into: "quiz-attempts.json" },
    bundle: { exported: true, into: "augmentations/quiz-attempts.json" },
  },
  /* The "older version of the article" notices the owner sent away — reader
     state, exported for `reading_time`'s reason: it is the reader's own.
     docs/plans/261010a-dismiss-older-version-notices.md. */
  stale_notice_dismissals: {
    rollback: { exported: true, into: "stale-notices.json" },
    bundle: { exported: true, into: "augmentations/stale-notices.json" },
  },
  /* The command bar's suggestions the owner dismissed, as hashes — reader
     state, exported for the same reason. Plan 261010u. */
  command_suggestion_dismissals: {
    rollback: { exported: true, into: "suggestion-dismissals.json" },
    bundle: { exported: true, into: "augmentations/suggestion-dismissals.json" },
  },

  /** The one table the two projections disagree about — see `TableCoverage`. */
  block_identities: {
    rollback: {
      exported: false,
      why:
        "Recovered from output/<slug>.html, which that export writes. Stage 3 reads " +
        "the ids back out of that file rather than re-minting them, which is the " +
        "whole of docs/project/block-ids.md's preservation promise.",
    },
    bundle: { exported: true, into: "content/block-identities.json" },
  },
  link_summaries: {
    rollback: {
      exported: false,
      why:
        "A cache of a model's line on where a hovered link goes, keyed by the reader, " +
        "the article, the address and the block it is linked from, and validated " +
        "against four fingerprints of its own inputs — src/db/schema.ts § " +
        "linkSummaries. Every one of those inputs is " +
        "exported or is somebody else's public page, so the row can be rebuilt for " +
        "about a hundredth of a penny, and nothing here is anything the reader wrote.",
    },
    bundle: {
      exported: false,
      why:
        "The same cache, and the bundle has a second reason: a row is written from the " +
        "reader's own profile, so it is the one per-article artefact that says more " +
        /* It said what a rebuild costs, in pennies, until 2026-09-30; this reaches
           the reader in the export, and what AI processing costs us is for the
           administrator alone (plan 260930k § 3). */
        "about the person than about the piece. It is quick to make again, and it " +
        "is meaningless outside the card it is drawn on.",
    },
  },
  /* The shelf pie's cached denominator — plan 261025l. */
  read_so_far_words: {
    rollback: {
      exported: false,
      why:
        "A cache of which blocks count toward how much of the article has been read, " +
        "and their words, worked out from the blocks, the matter and the title, all " +
        "exported. It is written again by the next minute of reading, and it says " +
        "nothing the blocks do not.",
    },
    bundle: {
      exported: false,
      why:
        "The same cache. The reading time it is used with is exported " +
        "(augmentations/reading-time.json); this is only a step towards the shelf's pie.",
    },
  },
  /* An uploaded paper's guessed web address, and the claim that found it —
     docs/plans/260929g-canonical-link-for-an-uploaded-paper.md. */
  upload_source_guesses: {
    rollback: {
      exported: false,
      why:
        "Our guess at where an uploaded paper lives on the web, and the claim " +
        "bookkeeping that found it (a token, a count of attempts). Nothing the reader " +
        "wrote and nothing the pipeline produced: it is looked for again the next " +
        "time the article is opened on a database that has no row for it.",
    },
    bundle: {
      exported: false,
      why:
        "A guess, not a fact about the piece — we show it with a question mark — " +
        "and it is not part of the article's data in the sense docs/project/export.md " +
        "means: the reader uploaded the file and has it. Deferred rather than refused: " +
        "if readers ask for the guessed link in their export, it is one column.",
    },
  },
  /* Sources › Not cited's last OpenAlex search — plan 261011ac. */
  related_work_searches: {
    rollback: {
      exported: false,
      why:
        "OpenAlex's answer to one search on the article's own title and opening — public " +
        "bibliographic records about other papers, nothing the reader wrote and nothing a " +
        "model made. Pressing Search again rebuilds it for free.",
    },
    bundle: {
      exported: false,
      why:
        "A list of other papers from a public index, found from this piece's own words, " +
        "not anything you wrote. Searching again in Spideryarn gives it back, filtered " +
        "against the bibliography as it is then.",
    },
  },
  checkpoints: {
    rollback: {
      exported: false,
      why:
        "A cache of work a failed attempt already paid for, keyed by content hash — " +
        "docs/project/database.md § Checkpoints. Losing it costs money on the next " +
        "run and loses nothing the reader made.",
    },
    bundle: {
      exported: false,
      why:
        "A cache of model output keyed by content hash, not something the reader " +
        "wrote and not meaningful outside Spideryarn's own pipeline. Every finished " +
        "artefact it stands behind is in the bundle already.",
    },
  },
  /* The admin's draft gift voucher for an article's author, and the web
     lookups for the author's name and address — plan 261010c. Admin-only
     marketing records attached to an article, never the reader's: the notes
     are "never in anything the recipient or any reader sees" (§ D6), so neither
     projection may carry them. The bundle's sentence is read by the reader. */
  author_gifts: {
    rollback: {
      exported: false,
      why:
        "An administrator's draft gift voucher for the article's author, with private " +
        "notes and a send state — docs/plans/261010c-author-gift-draft-voucher-from-the-add-page.md. " +
        "Admin-only marketing bookkeeping, not article state, and a restore that brought " +
        "back a half-sent gift could send it twice.",
    },
    bundle: {
      exported: false,
      why:
        "Spideryarn's own administrative record about the article, not anything you " +
        "wrote or anything about the piece, so it is kept out of exports.",
    },
  },
  author_lookups: {
    rollback: {
      exported: false,
      why:
        "The web searches behind an `author_gifts` row — who wrote the piece and how to " +
        "reach them. Belongs to that admin-only draft and goes where it goes, and it is " +
        "looked for again rather than restored.",
    },
    bundle: {
      exported: false,
      why:
        "Spideryarn's own administrative record about the article, not anything you " +
        "wrote or anything about the piece, so it is kept out of exports.",
    },
  },
  /* The addresses a lookup offered but did not apply — plan 261024j. Rows of
     an `author_lookups` row, and go where it goes. */
  author_lookup_candidates: {
    rollback: {
      exported: false,
      why:
        "The addresses an author lookup offered the administrator without applying — " +
        "docs/plans/261024j-author-lookup-tries-harder-reads-the-author-s-page-and-proposes-likely-addresses.md. " +
        "Belongs to its `author_lookups` row, which is not restored either.",
    },
    bundle: {
      exported: false,
      why:
        "Spideryarn's own administrative record about the article, not anything you " +
        "wrote or anything about the piece, so it is kept out of exports.",
    },
  },
  /* Reached only through `author_lookups.guidance_id` — plan 261024f § D4. Not
     about any one article at all: the admin's wording for every lookup's message. */
  author_gift_guidance: {
    rollback: {
      exported: false,
      why:
        "The administrator's guidance for how author lookups write a message, shared " +
        "by every article — docs/plans/261024f-author-gift-drafts-permanent-delete-exact-email-preview-editable-lookup-guidance.md. " +
        "Not article state; a lookup only records which version it used.",
    },
    bundle: {
      exported: false,
      why:
        "Spideryarn's own administrative wording, shared by every article and not " +
        "anything you wrote or anything about the piece, so it is kept out of exports.",
    },
  },
  ai_calls: {
    rollback: {
      exported: false,
      why:
        "The spend ledger, and it is not article state: src/store/ai-calls-fs.ts " +
        "writes it to data/_ai-calls.jsonl, one file for the whole library, not to " +
        "any data/<slug>/. An article's directory has nowhere to put it.",
    },
    bundle: {
      exported: false,
      why:
        /* Read by the reader: this sentence is in the export's manifest and its
           index.html. What AI processing costs us is for the administrator
           alone (Greg, 2026-09-30; plan 260930k § 3), so it says what the table
           is and nothing about the figure. */
        "The record of what the AI processing cost Spideryarn. It is Spideryarn's " +
        "own accounting rather than anything of yours, so it is kept out of exports.",
    },
  },
  realtime_sessions: {
    rollback: {
      exported: false,
      why:
        "The live-conversation journal — one row per issued session, and the parent " +
        "the realtime `ai_calls` rows hang off. Accounting rather than article " +
        "state, and it follows `ai_calls` straight above for the same reason: the " +
        "filesystem store keeps it in data/_realtime-sessions.json, one file for " +
        "the whole library, and an article's directory has nowhere to put it.",
    },
    bundle: {
      exported: false,
      why:
        "The live-conversation journal. What the reader actually made in a spoken " +
        "conversation is already in the bundle as chat rows (`withSpokenTurn` in " +
        "src/chat.ts); this table is the accounting shadow of it — when a token was " +
        "minted, when a channel opened, when it closed — which is our record of our " +
        "own spending rather than anything of theirs.",
    },
  },
  /**
   * **The quota ledger, which started reaching an article on 2026-09-05.**
   *
   * It follows `ai_calls` and `realtime_sessions` above, and it is here at all
   * because of one column: `ingest_events.article_id`, added so that usage could
   * ask whether the article a charge produced is public right now — a public one
   * costs half a slot (src/billing/points.ts). Before that column this table
   * did not reach an article and this guard had nothing to say about it.
   */
  ingest_events: {
    rollback: {
      exported: false,
      why:
        "The ingest quota's ledger — one row per *attempt to spend* (an ingest, or " +
        "one article's High-powered AI), carrying when a slot was reserved and " +
        "whether it was charged or given back. It is an " +
        "abuse boundary against model spend, not article state " +
        "(docs/project/billing.md § The quota), and it is deliberately Postgres-" +
        "only: there is no filesystem quota and there will not be one, so a " +
        "rollback to data/<slug>/ has nothing that could read it back. It is also " +
        "not one-to-one with an article — a re-added URL adopts the same article " +
        "and charges again — so there is no single row an article's directory " +
        "could hold.",
    },
    bundle: {
      exported: false,
      why:
        "The ingest quota's ledger: our accounting of what adding this article " +
        "cost *us*, not anything the reader wrote or the pipeline produced. An " +
        "export is one article's data out (docs/project/export.md), and handing a " +
        "reader rows about slots and settlements would be answering a question " +
        "they did not ask with a number they cannot act on. It would also be " +
        "incomplete twice over: `article_id` is null for every row charged before " +
        "the column existed and for every row whose article was later deleted, and " +
        "an administrator's ingests are never written here at all. This changes " +
        "the day the ledger holds something the reader is owed — a receipt, a " +
        "per-article cost they are billed on — rather than the day it merely gets " +
        "another column.",
    },
  },
  article_share_link_events: {
    rollback: {
      exported: false,
      why:
        "An append-only audit of who made a private link for an article and who " +
        "turned it off (src/store/pg-share-link.ts). The filesystem store has no " +
        "sharing of any kind, so a rollback to data/ has nothing that could read it.",
    },
    bundle: {
      exported: false,
      why:
        "An append-only audit of the private link, kept for takedown evidence, " +
        "like the visibility log below. That a link is on, and since when, is in " +
        "article.json as `shareTokenAt`; the link's key is deliberately in no file, " +
        "because a zip gets forwarded and the key opens the article.",
    },
  },
  private_link_openers: {
    rollback: {
      exported: false,
      why:
        "Which signed-in accounts opened the article's private link, and when " +
        "(plan 261021d). The filesystem store has no sharing of any kind, so a " +
        "rollback to data/ has nothing that could read it.",
    },
    bundle: {
      exported: false,
      why:
        "Other readers' account ids, recorded for the administrator alone; the " +
        "owner is not shown who opened their link, so their export does not " +
        "carry it either (plan 261021d § 5).",
    },
  },
  private_link_signed_out_opens: {
    rollback: {
      exported: false,
      why:
        "A count of signed-out opens of the private link (plan 261021d). The " +
        "filesystem store has no sharing of any kind.",
    },
    bundle: {
      exported: false,
      why:
        "An approximate count kept for the administrator alone, which the owner " +
        "is not shown; their export does not carry it either (plan 261021d § 5).",
    },
  },
  article_visibility_changes: {
    rollback: {
      exported: false,
      why:
        "An append-only audit of who made an article public and when " +
        "(src/store/pg-visibility.ts). The filesystem store has no public sharing " +
        "at all, so a rollback to data/ has nothing that could read it back.",
    },
    bundle: {
      exported: false,
      why:
        "An append-only audit of the sharing switch, kept for takedown evidence. " +
        "The state it audits is in article.json as `visibility` and `publicAt`; " +
        "the history of switching is about the decision, not about the article.",
    },
  },
  jobs: {
    rollback: {
      exported: false,
      why:
        "The ingest queue's own state, reachable from here only because a job " +
        "points at the draft revision it is building (`draft_revision_id`). It is " +
        "not one article's data: the filesystem store keeps jobs in data/_jobs, " +
        "one file for the whole library, and a finished job is scaffolding.",
    },
    bundle: {
      exported: false,
      why:
        "The ingest queue's own state, reachable only because a job points at the " +
        "draft revision it built. Scaffolding once the article exists — and it " +
        "carries a reader-profile snapshot, which is not this article's data.",
    },
  },
  /* The two the record could not see until 2026-09-01, because the guard's
     closure only ever walked **child → parent**: nothing an article *points at*
     was ever discovered. Both are now found by one outward hop in
     tests/store-export-covers-tables.test.ts, and being here is the whole point
     — `manifest.json`'s `omitted` list is derived from this record, so a table
     missing from it is a table no reader is ever told about. The plan said
     `uploads` was deliberately omitted; that was true in the plan and in
     nothing a reader could see. GPT Sol's second code review, finding 3. */
  raw_sources: {
    rollback: {
      exported: false,
      why:
        "The catalogue of the sources bucket — one row per stored document, by " +
        "hash and kind. The rollback writes the document's bytes themselves, " +
        "through writeRawDocument into data/<slug>/, and the filesystem store has " +
        "no bucket for a catalogue to describe.",
    },
    bundle: {
      exported: false,
      why:
        "One row describing an object in the sources bucket: its hash, kind, size " +
        "and content type. The document it names is the original PDF or page, " +
        "which Greg's call keeps out of the zip anyway — and content/revision.json " +
        "carries rawSourceSha256 and rawSourceKind, so the object is named even " +
        "though neither it nor its catalogue row is carried.",
    },
  },
  uploads: {
    rollback: {
      exported: false,
      why:
        "One upload attempt: the grant we minted, its expiry, what the browser " +
        "claimed and what actually landed. Reachable from an article only because " +
        "a job points at it, and joined to the article it became by a bare `slug` " +
        "text column with no key. Queue state, kept for the whole library beside " +
        "data/_jobs, not one article's data.",
    },
    bundle: {
      exported: false,
      why:
        "The record of a file being uploaded — grant, expiry, the hash the browser " +
        "claimed and the one we computed. It is about how the article arrived, not " +
        "about the article, and its only link to one is an unconstrained `slug` " +
        "column. What the upload produced is in the zip as content/stamped.html.",
    },
  },
  revision_step_runs: {
    rollback: {
      exported: false,
      why:
        "Whether a pipeline step's output is CURRENT, keyed by input hash — the " +
        "same class of thing as checkpoints, and derived from artefacts this " +
        "export does write. A rollback to data/ recovers currency the way the " +
        "filesystem store always has, by looking at the files.",
    },
    bundle: {
      exported: false,
      why:
        "Whether each pipeline step's output is still current, keyed by input " +
        "hash. Derived from the artefacts the bundle already carries, and " +
        "meaningless outside Spideryarn's own pipeline.",
    },
  },
  /* The shelf's filter terms, step 1 — docs/plans/260928a-shelf-facet-terms.md. */
  revision_phrase_runs: {
    rollback: {
      exported: false,
      why:
        "A cache of a deterministic function of the current revision's blocks, " +
        "which this export writes. Dropped, the next shelf load recomputes it.",
    },
    bundle: {
      exported: false,
      why:
        "Candidate phrases counted from the article's own text by a fixed " +
        "program — derived from the blocks the bundle already carries, and " +
        "recomputed by Spideryarn on demand.",
    },
  },
  /* The next three arrive together, through one key: since 2026-10-07 a gift
     voucher may name a starter article (`billing_vouchers.starter_article_id`,
     plan 261007j), which makes the voucher article-scoped by this file's rule,
     its emails a child of it, and the billing anchor it points at one hop out.
     None of them is the article's. */
  billing_vouchers: {
    rollback: {
      exported: false,
      why:
        "An administrator's gift of free articles to an email address, which may " +
        "name one of their articles to link from its email. Billing is Postgres-" +
        "only, so a rollback to data/ has nothing that could read it, and the " +
        "voucher is about its recipient, not about the article.",
    },
    bundle: {
      exported: false,
      why:
        "A gift of free articles that an administrator sent to somebody else's " +
        "email address, linking this article as a place to start. It is about " +
        "that person, not about the article: their address, and notes about them, " +
        "do not belong in a file the article's owner may forward.",
    },
  },
  billing_voucher_emails: {
    rollback: {
      exported: false,
      why:
        "The outbox of a gift voucher's emails (src/store/pg-voucher-emails.ts): " +
        "billing, Postgres-only, and not article state.",
    },
    bundle: {
      exported: false,
      why:
        "The emails sent about a gift voucher, to its recipient and its creator. " +
        "They hold other people's addresses and, for a private article, its " +
        "private link, which is deliberately in no file: a zip gets forwarded and " +
        "the link opens the article.",
    },
  },
  billing_accounts: {
    rollback: {
      exported: false,
      why:
        "A reader's billing anchor, reached only because a gift voucher points at " +
        "the account that claimed it. One row per account, not per article, and " +
        "Postgres-only.",
    },
    bundle: {
      exported: false,
      why:
        "A reader's subscription and allowance, reached from this article only " +
        "through a gift voucher that linked it. It is one row per account, not " +
        "anything about the article, and it belongs to whoever claimed the gift.",
    },
  },
} as const satisfies Readonly<Record<string, TableCoverage>>;

/** A table name this record knows about. */
export type ArticleTable = keyof typeof ARTICLE_TABLE_COVERAGE;

/** Every table name in the record whose `projection` destination is a file. */
type ExportedInto<Projection extends keyof TableCoverage> = {
  [K in ArticleTable]: (typeof ARTICLE_TABLE_COVERAGE)[K][Projection]["exported"] extends true
    ? K
    : never;
}[ArticleTable];

/**
 * A table the record says the **rollback** exports — and the only thing
 * `exportArticle`'s `put` will take.
 *
 * The compiler half of the promise. Attributing a write to a table declared
 * `exported: false`, or to one the record has never heard of, does not compile;
 * and every write that does compile lands in `ExportResult.tables`, so the test
 * can ask what the export touched rather than reading its source.
 */
export type RollbackTable = ExportedInto<"rollback">;

/** A table the record says the reader's **bundle** carries. */
export type BundledTable = ExportedInto<"bundle">;

/**
 * No article of this reader's by that slug, or one with no current revision.
 *
 * **A type rather than a message**, because a caller has to be able to tell it
 * apart. `exportArticle` threw a plain `Error` here, which a route can only turn
 * into a 500 — and "somebody else's slug" is a 404: the reader asked for
 * something that, as far as they are concerned, does not exist. Note the two
 * cases are deliberately one: an article whose current revision is missing is
 * not something to explain to a stranger, and distinguishing them out loud would
 * tell them a slug they cannot see does exist.
 */
export class ArticleNotFound extends Error {
  readonly slug: string;

  constructor(slug: string) {
    /* The wording is the one `exportArticle` has always thrown. `npm run
       db:export`'s output is somebody's rollback log; there is no reason to
       change what it says. */
    super(`${slug}: no article with a current revision in Postgres`);
    this.name = "ArticleNotFound";
    this.slug = slug;
  }
}

/**
 * Every row of one article, as Postgres holds it.
 *
 * Keyed by the Drizzle table, and typed by `$inferSelect` rather than by a
 * hand-written interface, so a column added to the schema arrives here without
 * anybody remembering to add it — which is how `tools`, `stance`, `criterionId`
 * and `valence` each went missing from an export for a while.
 */
export interface ArticleRows {
  readonly article: typeof articles.$inferSelect;
  /** The CURRENT revision only, without its legacy columns (src/store/revision-columns.ts). Older ones are history — see `readArticleRows`. */
  readonly revision: ActiveRevisionRow;
  /** **In document order.** See the ordering note on `readArticleRows`. */
  readonly blocks: readonly (typeof revisionBlocks.$inferSelect)[];
  /** The current revision's further source pages, **by `ordinal`**. Empty for a single page. Plan 261024p. */
  readonly rawParts: readonly (typeof articleRevisionParts.$inferSelect)[];
  /**
   * Every block id this article has ever minted, including ones no longer in
   * the current revision.
   *
   * **Not read by the rollback**, which declares the table `exported: false`
   * because stage 3 recovers ids from `output/<slug>.html`. That reasoning holds
   * for re-ingestion and fails for anchor integrity: a comment or a chat thread
   * can point at a block that has since left the article, so a bundle without
   * these rows contains anchors pointing at nothing.
   */
  readonly blockIdentities: readonly (typeof blockIdentities.$inferSelect)[];
  readonly comments: readonly (typeof commentsTable.$inferSelect)[];
  readonly chatThreads: readonly (typeof chatThreads.$inferSelect)[];
  /**
   * Every message of every thread, flat. Ordered by thread and then `ordinal`,
   * so filtering to one thread leaves that thread's messages in order.
   */
  readonly chatMessages: readonly (typeof chatMessages.$inferSelect)[];
  /**
   * Every @-mention on every question, flat. Ordered by thread, question and
   * position, so filtering to one question leaves its mentions in order.
   */
  readonly chatMentions: readonly (typeof chatMentions.$inferSelect)[];
  readonly searchRuns: readonly (typeof searchRuns.$inferSelect)[];
  /** The owner's added Skim briefs, oldest first. Plan 261027d. */
  readonly skimBriefs: readonly (typeof skimBriefs.$inferSelect)[];
  readonly refereeCriteria: readonly (typeof refereeCriteria.$inferSelect)[];
  /**
   * At most one row — `referee_promises.article_id` is its primary key. An array
   * because every other member here is one, and because the caller reading
   * `[0]` says what the shape is at the point it matters.
   */
  readonly refereePromises: readonly (typeof refereePromises.$inferSelect)[];
  /** Every claim check, oldest first. Plan 261008i § 3. */
  readonly sourcesClaimChecks: readonly (typeof sourcesClaimChecks.$inferSelect)[];
  /** At most one row, keyed by `article_id` like `refereePromises`. Plan 261009a. */
  readonly refereeHiddenChecks: readonly (typeof refereeHiddenChecks.$inferSelect)[];
  readonly glossaryLookups: readonly (typeof glossaryLookups.$inferSelect)[];
  readonly citationFinds: readonly (typeof citationFinds.$inferSelect)[];
  readonly citationInvestigations: readonly (typeof citationInvestigations.$inferSelect)[];
  /** One per cited work pressed: a web note or a completed *none*. Plan 261018o stage 2. */
  readonly citationWebNotes: readonly (typeof citationWebNotes.$inferSelect)[];
  readonly readingTime: readonly (typeof readingTime.$inferSelect)[];
  /** At most one: where the owner last was. Plan 261029f. */
  readonly readingPlace: readonly (typeof readingPlace.$inferSelect)[];
  /** The glossary entries the owner hid, by entry id. Plan 261002c § 2. */
  readonly glossaryHiddenEntries: readonly (typeof glossaryHiddenEntries.$inferSelect)[];
  /** The reader's own tags, by tag. Plan 261003d. */
  readonly articleTags: readonly (typeof articleTags.$inferSelect)[];
  /**
   * Every finished quiz mark, oldest first — **all batches**, not only the one
   * the article has now. Plan 261005b.
   */
  readonly quizAttempts: readonly (typeof quizAttempts.$inferSelect)[];
  /** The stale notices the owner sent away, one row per mode. Plan 261010a. */
  readonly staleNoticeDismissals: readonly (typeof staleNoticeDismissals.$inferSelect)[];
  /** The command bar's suggestions the owner dismissed, as hashes — at most one row. Plan 261010u. */
  readonly commandSuggestionDismissals: readonly (typeof commandSuggestionDismissals.$inferSelect)[];
}

/**
 * Read one article whole, **owner-scoped and as one snapshot**, or throw
 * `ArticleNotFound`.
 *
 * ## One snapshot for every statement
 *
 * Every statement runs inside a single read-only `repeatable read` transaction
 * — `SNAPSHOT` below says why, and `walk` says what that costs. The short
 * version: the rows this returns have to agree with each other, because the
 * callers join them (a message is nested under its thread) and a caller handed
 * a message whose thread it was never given **drops it in silence**.
 *
 * ## Owner scoping
 *
 * `ownedSlug` and nothing else: `articles.slug` is globally unique, so
 * `eq(articles.slug, …)` on its own finds anybody's article and the failure is
 * silent in the worst way — the query works and a real article comes back.
 * [`owned-slug.ts`](owned-slug.ts) has the long version.
 *
 * ## Only the current revision
 *
 * A rollback wants the article as it is being served, not an archive, and the
 * bundle makes the same product choice deliberately rather than out of
 * necessity — revisions do carry lineage (`basedOnRevisionId`).
 *
 * ## The invariant the owner scoping rests on, once `ownedSlug` has answered
 *
 * **`ownedSlug` is the only owner predicate in this function.** The nine child
 * reads below are `where article_id = …` and nothing else, and that is correct
 * *today* for one reason worth writing down rather than rediscovering: **every
 * row that hangs off an article was written by that article's owner.** Every
 * write path stamps `currentOwnerId()`, and the public surface — a shared
 * article a stranger reads — is read-only, so a stranger's row cannot exist.
 *
 * **The schema does not itself forbid the other case.** `glossary_lookups` is
 * the clearest example: its primary key is `(article_id, entry_id)` and
 * `owner_id` sits outside it, so a row whose owner differs from the article's is
 * a legal row that nothing rejects. Several of the others are the same shape.
 *
 * So the day anyone can annotate, comment on or chat about **someone else's**
 * shared article, this walk starts exporting their rows into the owner's
 * download, and every test here will stay green: the article is the right
 * article, the query is the right query, and the rows are simply somebody
 * else's. That change is the trigger to add `owner_id` to these predicates —
 * not a redundant one now, which would read as the guard and hide the fact that
 * the guarantee currently comes from the write paths.
 *
 * ## The orderings, all of which are load-bearing
 *
 * - **Blocks by `ordinal`.** This is the whole ballgame. Block ids are random
 *   and carry no position (docs/project/block-ids.md), so a missing ORDER BY
 *   here silently produces a shuffled article that still validates.
 * - **Everything else by `created_at, id`** (or the natural key where there is
 *   one). A `select` with no `order by` returns rows in whatever order Postgres
 *   finds them, which is usually insertion order and is guaranteed to be
 *   nothing: the day `import.ts` started deleting and re-inserting reader state
 *   the physical order changed and `searches.json` came back shuffled. `id`
 *   breaks the tie between two rows written in the same millisecond, so two
 *   exports of an unchanged article cannot differ.
 */
export async function readArticleRows(slug: string): Promise<ArticleRows> {
  return getDb().transaction((tx) => walk(tx, slug), SNAPSHOT);
}

/**
 * **One snapshot for the whole walk**, and nothing may be written down it.
 *
 * `repeatable read` because the statements below are one *logical* read
 * and must agree with each other. At `read committed` — Postgres's default, and
 * what an unpinned transaction inherits — every statement takes its own
 * snapshot, so a thread committed between the `chat_threads` read and the
 * `chat_messages` read gives the caller a message whose thread it has never
 * heard of. `export-bundle.ts` nests messages under the threads it was handed,
 * so that message is dropped in silence, out of a zip that says it holds
 * everything. GPT Sol's second review of
 * docs/plans/260901h-export-article-data.md, finding 2; the proof is
 * tests/article-rows-snapshot.test.ts, which commits exactly that row mid-walk.
 *
 * `read only` because neither caller writes and because `BEGIN … READ ONLY` is
 * the cheapest possible statement of that: a future edit that tries to write
 * down this connection is refused by the server rather than reviewed by a human.
 * It also tells Postgres this transaction can never contribute to a conflict.
 *
 * **`serializable` would be wrong**, not merely stronger: it makes a read-only
 * transaction abortable with `40001`, nothing in `src/` retries that code
 * (docs/postmortems/260901f-a-for-update-that-locks-nothing.md is the last time
 * that mattered), and a snapshot is all a read needs.
 */
const SNAPSHOT = { isolationLevel: "repeatable read", accessMode: "read only" } as const;

/**
 * The walk itself, on one connection, in order.
 *
 * **The cost, measured rather than waved at.** When this snapshot was added,
 * its nine child reads had run through the pool with `Promise.all`, on up to
 * five connections at once. A
 * transaction is *one* connection, and one connection runs one statement at a
 * time, so that parallelism is gone. Against
 * `noema-mythology-of-conscious-ai` (141 blocks, 58 chat messages) on the local
 * database, 40 runs of each interleaved in one process so they share the
 * machine's noise:
 *
 *     Promise.all, no transaction   median 20.1 ms   (what this replaced)
 *     sequential, in the snapshot   median 32.5 ms   (what this is)
 *     Promise.all inside that same transaction   median 27.9 ms
 *
 * So the snapshot costs about **12 ms per walk** here, and about 5 ms of that
 * is the sequencing rather than the transaction. That third line is not taken,
 * deliberately: `pg` does queue statements on one connection, so it is *safe*
 * for consistency, but when one of nine fails the other eight are still queued,
 * drizzle's `rollback` lands behind them, and each of the eight rejects into a
 * `Promise.all` that has already settled — eight unhandled rejections in
 * exchange for five milliseconds. Sequential also stops at the first failure.
 *
 * The walk is one `BEGIN`, one `COMMIT`, and one round trip per select below.
 * That count grows whenever another exported table is added; against the
 * remote pooler each round trip is tens of milliseconds. It is paid on an
 * explicit Export press and on `npm run db:export`, neither of which is a hot
 * path, and the alternative is a download that silently omits rows. If it ever
 * needs to be cheaper, the honest fix is fewer statements, not a wider
 * snapshot.
 *
 * The other cost is that a caller now **holds a pooled connection for the whole
 * walk** rather than borrowing one per statement. The pool is five
 * (src/db/client.ts § `poolMax`), so four concurrent exports and the server is
 * out of connections. That is a reason not to grow this function into anything
 * slow, and the reason the zip is assembled *after* it returns rather than
 * inside it.
 */
async function walk(tx: Tx, slug: string): Promise<ArticleRows> {
  const found = (
    await tx
      .select({ article: articles, revision: ACTIVE_REVISION_COLUMNS })
      .from(articles)
      .innerJoin(articleRevisions, eq(articleRevisions.id, articles.currentRevisionId))
      .where(ownedSlug(slug))
      .limit(1)
  )[0];
  if (!found) throw new ArticleNotFound(slug);
  const { article, revision } = found;

  const blocks = await tx
    .select()
    .from(revisionBlocks)
    .where(eq(revisionBlocks.revisionId, revision.id))
    .orderBy(revisionBlocks.ordinal);
  const rawParts = await tx
    .select()
    .from(articleRevisionParts)
    .where(eq(articleRevisionParts.revisionId, revision.id))
    .orderBy(asc(articleRevisionParts.ordinal));
  const identities = await tx
    .select()
    .from(blockIdentities)
    .where(eq(blockIdentities.articleId, article.id))
    .orderBy(asc(blockIdentities.firstSeenAt), asc(blockIdentities.blockId));
  const comments = await tx
    .select()
    .from(commentsTable)
    .where(eq(commentsTable.articleId, article.id))
    .orderBy(asc(commentsTable.createdAt), asc(commentsTable.id));
  const threads = await tx
    .select()
    .from(chatThreads)
    .where(eq(chatThreads.articleId, article.id))
    .orderBy(asc(chatThreads.createdAt), asc(chatThreads.id));
  /* One query for every thread's messages rather than one per thread. The
     filter is on `article_id` — a thread id is unique only within its article
     (`chat_threads`'s primary key is `(article_id, id)`, the same rule as
     block ids), so a query keyed on `thread_id` alone would mix two articles'
     conversations together. */
  const messages = await tx
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.articleId, article.id))
    .orderBy(asc(chatMessages.threadId), asc(chatMessages.ordinal));
  const mentions = await tx
    .select()
    .from(chatMentions)
    .where(eq(chatMentions.articleId, article.id))
    .orderBy(asc(chatMentions.threadId), asc(chatMentions.messageId), asc(chatMentions.position));
  const runs = await tx
    .select()
    .from(searchRuns)
    .where(eq(searchRuns.articleId, article.id))
    .orderBy(asc(searchRuns.createdAt), asc(searchRuns.id));
  const criteria = await tx
    .select()
    .from(refereeCriteria)
    .where(eq(refereeCriteria.articleId, article.id))
    .orderBy(asc(refereeCriteria.createdAt), asc(refereeCriteria.id));
  const promises = await tx
    .select()
    .from(refereePromises)
    .where(eq(refereePromises.articleId, article.id))
    .limit(1);
  const checks = await tx
    .select()
    .from(sourcesClaimChecks)
    .where(eq(sourcesClaimChecks.articleId, article.id))
    .orderBy(asc(sourcesClaimChecks.createdAt), asc(sourcesClaimChecks.id));
  const hiddenChecks = await tx
    .select()
    .from(refereeHiddenChecks)
    .where(eq(refereeHiddenChecks.articleId, article.id))
    .limit(1);
  const lookups = await tx
    .select()
    .from(glossaryLookups)
    .where(eq(glossaryLookups.articleId, article.id))
    .orderBy(asc(glossaryLookups.entryId));
  const finds = await tx
    .select()
    .from(citationFinds)
    .where(eq(citationFinds.articleId, article.id))
    .orderBy(asc(citationFinds.entryId));
  const investigations = await tx
    .select()
    .from(citationInvestigations)
    .where(eq(citationInvestigations.articleId, article.id))
    .orderBy(asc(citationInvestigations.entryId));
  const webNotes = await tx
    .select()
    .from(citationWebNotes)
    .where(eq(citationWebNotes.articleId, article.id))
    .orderBy(asc(citationWebNotes.entryId));
  const briefs = await tx
    .select()
    .from(skimBriefs)
    .where(eq(skimBriefs.articleId, article.id))
    .orderBy(asc(skimBriefs.createdAt), asc(skimBriefs.id));
  const hiddenTerms = await tx
    .select()
    .from(glossaryHiddenEntries)
    .where(eq(glossaryHiddenEntries.articleId, article.id))
    .orderBy(asc(glossaryHiddenEntries.entryId));
  const secondsRead = await tx
    .select()
    .from(readingTime)
    .where(eq(readingTime.articleId, article.id))
    .orderBy(asc(readingTime.blockId));
  /* At most one row: the primary key is the article. */
  const place = await tx.select().from(readingPlace).where(eq(readingPlace.articleId, article.id));
  const tags = await tx
    .select()
    .from(articleTags)
    .where(eq(articleTags.articleId, article.id))
    .orderBy(asc(articleTags.tag));
  const quizMarks = await tx
    .select()
    .from(quizAttempts)
    .where(eq(quizAttempts.articleId, article.id))
    .orderBy(asc(quizAttempts.createdAt), asc(quizAttempts.id));
  const noticesDismissed = await tx
    .select()
    .from(staleNoticeDismissals)
    .where(eq(staleNoticeDismissals.articleId, article.id))
    .orderBy(asc(staleNoticeDismissals.mode));
  /* At most one row: the primary key is the article. */
  const suggestionsDismissed = await tx
    .select()
    .from(commandSuggestionDismissals)
    .where(eq(commandSuggestionDismissals.articleId, article.id));

  return {
    article,
    revision,
    blocks,
    rawParts,
    blockIdentities: identities,
    comments,
    chatThreads: threads,
    chatMessages: messages,
    chatMentions: mentions,
    searchRuns: runs,
    skimBriefs: briefs,
    refereeCriteria: criteria,
    refereePromises: promises,
    sourcesClaimChecks: checks,
    refereeHiddenChecks: hiddenChecks,
    glossaryLookups: lookups,
    citationFinds: finds,
    citationInvestigations: investigations,
    citationWebNotes: webNotes,
    readingTime: secondsRead,
    readingPlace: place,
    glossaryHiddenEntries: hiddenTerms,
    articleTags: tags,
    quizAttempts: quizMarks,
    staleNoticeDismissals: noticesDismissed,
    commandSuggestionDismissals: suggestionsDismissed,
  };
}

/**
 * One thread's messages, in order — the grouping every caller of
 * `ArticleRows.chatMessages` needs.
 *
 * A thread with no messages is a real state, so this can legitimately answer
 * empty; the rollback counts what comes back rather than assuming a thread row
 * implies a message row, because `chat.json` is written from two tables and
 * claiming coverage it had not exercised is the shape of thing the coverage
 * record exists to stop.
 */
export function messagesOfThread(
  rows: ArticleRows,
  threadId: string,
): readonly (typeof chatMessages.$inferSelect)[] {
  return rows.chatMessages.filter((message) => message.threadId === threadId);
}

/** One question's @-mentions, in the order it named them. */
export function mentionsOfMessage(
  rows: ArticleRows,
  threadId: string,
  messageId: string,
): readonly (typeof chatMentions.$inferSelect)[] {
  return rows.chatMentions.filter((m) => m.threadId === threadId && m.messageId === messageId);
}

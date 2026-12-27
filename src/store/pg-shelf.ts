/**
 * The shelf's writes, and the library-wide search box — the Postgres halves.
 *
 * Split out of src/store/pg.ts rather than added to it for the reason that file
 * gives about itself: it is the **read** store, and the one property a read
 * store has going for it is that it cannot change anything. These are writes.
 * Search is here rather than there for a weaker but real reason — it is the only
 * thing in the codebase that touches `revision_blocks.fts`, and keeping the one
 * `tsvector` query beside the one column it queries means the two cannot drift
 * apart unnoticed.
 *
 * Same three rules as pg.ts, and they bite here too:
 *
 * 1. `exactOptionalPropertyTypes` is on — every optional field is a conditional
 *    spread, because Postgres says `null` where the file said nothing.
 * 2. Errors carry a `status`, or routes.ts turns "no such article" into a 500.
 * 3. **No fallback to the filesystem, ever.** Not even for "the article is only
 *    on disk". A silent fallback hides the divergence the parity test exists to
 *    find. See docs/plans/260826e-postgres-storage-implementation.md § Rules.
 */

import { and, asc, count, desc, eq, gt, inArray, isNotNull, isNull, ne, or, sql, type SQL } from "drizzle-orm";

import { getDb } from "../db/client.js";
import {
  articleOpenTimes,
  articles,
  articleRevisions,
  importRecords,
  ingestEvents,
  jobs,
  revisionBlocks,
} from "../db/schema.js";
import { MAX_TITLE_CHARS } from "../shelf.js";
import { MAX_PURPOSE_CHARS, normaliseProfileText } from "../profile.js";
import { log } from "../log.js";
import { DELETE_HELD_BY_UNSETTLED_SLOT } from "../messages.js";
import { currentOwnerId, type OwnerId } from "../owner.js";
import { READ_COMMITTED } from "./isolation.js";
import { lockBillingAccount } from "./pg-billing.js";
import { TERMINAL } from "./pg-jobs.js";
import { notFound, onTheShelf, ownedByReader, ownedSlug, requireSlug, shelfFrom } from "./pg.js";
import type { DestroyOptions, LibrarySearch, LibrarySearchOptions, ShelfStore } from "./contracts.js";
import { guardDbStore } from "./db-errors.js";
import type { LibraryEntry, LibraryHit, ShelfState } from "../types.js";
import { pgArticleReader } from "./pg.js";

/**
 * The text-search configuration, in the one place that is allowed to name it.
 *
 * It must be the same string the generated column in src/db/schema.ts uses. A
 * vector built with `'english'` and queried with `'simple'` matches almost
 * nothing and raises no error at all — the query is valid, the stems just never
 * line up. That is the whole failure: a search box that returns nothing and
 * looks like an empty library.
 */
const CONFIG = "english";

/** How long one row of `article_open_times` stands for. It must divide a day. */
const OPEN_SLOT = "30 minutes";

/**
 * **The UTC half-hour a moment falls in** — the key that throttles
 * `article_open_times` to one row per account per slot. `date_bin` from a UTC
 * midnight, so with a stride that divides a day no slot crosses a UTC midnight,
 * and a 23:50 open cannot swallow a 00:10 one and lose a day from Active days
 * (GPT Sol's plan review of 261020y, finding 1). Exported for the test that
 * pins exactly that.
 */
export function openSlot(at: SQL): SQL<Date> {
  return sql<Date>`date_bin(${sql.raw(`'${OPEN_SLOT}'`)}::interval, ${at}, '2000-01-01 00:00:00+00'::timestamptz)`;
}

/**
 * **The article this delete is about to destroy, read and locked** — taking its
 * builder so a test can read the SQL rather than a constant beside it.
 *
 * The same shape and the same reason as `lockedGlossaryArticleQuery`
 * ([pg-glossary.ts](pg-glossary.ts)) and `lockedArticleQuery`
 * ([pg-visibility.ts](pg-visibility.ts)), and the finding behind all three is
 * one finding: deleting `.for("update")` leaves the entire suite green, because
 * a lock's absence is only visible while a race is actually happening.
 * `tests/store-shelf-pg.test.ts` reads this statement instead, and that
 * assertion fires every time.
 *
 * **`for update` is the whole ordering argument here, and it is doing more work
 * than it does for the glossary.** It is the same row `lockOrCreateArticle`
 * takes (src/store/pg-revisions.ts) and — since Sol's F4, 2026-09-06 — the same
 * row `tryEnqueue` takes before inserting a job. So the three are serialised
 * against each other: either the delete gets it and a later enqueue re-reads
 * absence and answers 404, or the enqueue gets it and the job check below sees
 * a committed row and refuses. Without it, an enqueue that had already passed
 * `articleExists` can insert *after* the check and *before* the delete, and the
 * worker that picks that job up recreates the article the reader destroyed.
 *
 * **Through `ownedSlug`, like everything else**, so the owner check and the
 * lookup are one clause and there is no window between "whose is it" and
 * "destroy it".
 */
export function lockedArticleForDestroyQuery(
  db: Pick<ReturnType<typeof getDb>, "select">,
  slug: string,
  ownerId: OwnerId,
) {
  return db
    .select({ id: articles.id })
    .from(articles)
    .where(ownedSlug(slug, ownerId))
    .for("update")
    .limit(1);
}

/**
 * **Is anything working on this article right now?**
 *
 * Deliberately **broader** than `liveJobHoldingADraftQuery` in
 * [pg-glossary.ts](pg-glossary.ts), which this was first written as a copy of,
 * and the two narrowings that file makes on purpose are the two this must not
 * inherit. GPT Sol's F3, 2026-09-06.
 *
 * - **A claimed job that has not opened its draft yet counts.** The glossary
 *   query misses it, correctly for its own question — it is asking whether a
 *   job could put the deleted list back, and a job with no draft cannot. This
 *   asks a different question, and `draft_revision_id is null` is the ordinary
 *   *first* state of every ingest (src/db/schema.ts § `draft_revision_id`).
 *   That job is charged, and deleting the article under it strands its
 *   reservation.
 * - **A running job whose lease has expired counts.** The glossary query
 *   excludes it through `leaseIsLive`, again correctly: a fenced-out job cannot
 *   publish. But it is not finished — `settleExpired` puts it back to `queued`
 *   on the same row and it carries on (src/db/schema.ts § `requeues`) — so it
 *   is a wait the reader can end by pressing Stop, not a row to delete under.
 *
 * `done`, `error` and `cancelled` are the three this does **not** match, and
 * that is measured rather than assumed: both slug indexes are partial on
 * `status in ('queued','running')`, so a terminal row blocks nothing and the
 * reader can re-add the same URL afterwards. It does not stay as history
 * either — `deleteTerminalJobs` below says why the delete takes it.
 *
 * **Owner-scoped as well as slug-scoped.** `jobs.slug` carries no foreign key
 * and no owner filter of its own, so without `owner_id` this would let one
 * reader's job refuse another reader's delete — which is both a leak (the 409
 * says the slug is busy) and a denial of service.
 *
 * **No `limit`, because it locks.** Every matching row is locked, not just the
 * first: the point is to hold whatever is live still for the length of this
 * transaction. Nothing is locked when nothing matches, which is exactly the
 * hole the article lock above closes
 * (docs/postmortems/260901f-a-for-update-that-locks-nothing.md).
 */
function liveJobsForQuery(
  db: Pick<ReturnType<typeof getDb>, "select">,
  slug: string,
  ownerId: OwnerId,
) {
  return db
    .select({ id: jobs.id })
    .from(jobs)
    .where(
      and(
        eq(jobs.ownerId, ownerId),
        eq(jobs.slug, slug),
        inArray(jobs.status, ["queued", "running"]),
      ),
    )
    .for("update");
}

/**
 * **The import the reader is being asked to stop**, in the words they will see.
 *
 * A sentence rather than a code, and written for somebody who pressed a button:
 * it says what is in the way and what to do about it, and nothing about leases,
 * reservations or drafts. The same discipline as `jobRunning` in
 * [pg-glossary.ts](pg-glossary.ts).
 *
 * **Refusing is the cheap answer, not the cautious one.** The first draft of
 * this deleted the slug's non-terminal jobs instead, to clear the
 * `jobs_reserved_slug` collision the Stage A spike measured — and that leaks the
 * job's quota slot for ever, because deleting a job deliberately does not touch
 * its reservation (src/db/schema.ts § `ingest_event_id`) and an unsettled
 * reservation deliberately never expires (§ `ingest_events`). Refusing solves
 * the collision as well: the reader stops the import, which settles the
 * reservation through the path that exists for it, and then deletes.
 */
function importRunning(): Error {
  return Object.assign(
    new Error(
      "An import is running on this article, so it cannot be deleted yet. Stop it, or wait " +
        "for it to finish, then delete.",
    ),
    { status: 409 },
  );
}

/**
 * **Why the finished jobs go with the article, when the running ones stop it.**
 *
 * The argument needs a home, because the two halves look contradictory: a live
 * job makes the delete refuse, and a terminal one is deleted outright.
 *
 * ## What a leftover terminal row can do
 *
 * `jobs` has no `article_id`; it is keyed by `slug` text and is invisible to the
 * cascade. Stage C left the terminal rows on the grounds that they are inert
 * against all four of the queue's partial unique indexes, which is true and is
 * not the whole question. `retryJob` (src/jobs.ts) copies the failed attempt's
 * own `url` or `upload` into the new request, and `slugForRetry` deliberately
 * keeps the failed attempt's own slug — so **Retry on a long-dead failure
 * queues a job for the destroyed slug, and the worker's `lockOrCreateArticle`
 * remakes the article.** That is not a race the reader has to win: the row
 * survives on purpose, so they can do it weeks later. GPT Sol's F20,
 * docs/plans/260906h-delete-an-article-permanently.md.
 *
 * ## Why deleting them cannot leak a quota slot, where deleting a live one can
 *
 * F3 is why an *active* job is refused rather than deleted: it may be holding an
 * unsettled reservation, deleting the row does not settle it
 * (src/db/schema.ts § `ingest_event_id`), and an unsettled reservation never
 * expires (§ `ingest_events`).
 *
 * A terminal job cannot be in that state, and this is a property of the code
 * rather than an observation about the rows. **Every transition into a terminal
 * status settles the reservation inside the same transaction**, and there are
 * only four of them: `settlingIfTerminal` (pg-jobs.ts) wraps `releaseStep` and
 * `finish`, `requestCancel` settles on the branch that answers `cancelled`,
 * `settleExpired`'s sweep releases everything it ended, and `settleIn`
 * (pg-session.ts) succeeds the slot in the publishing transaction. So by the
 * time a row is `done`, `error` or `cancelled` its slot is already `succeeded_at`
 * or `released_at`, and the `ingest_events` row — which is what the bill is
 * computed from — is untouched by this delete in either case. `jobs.ingest_event_id`
 * is `NO ACTION` in both directions.
 *
 * `trimFinished` has deleted terminal rows on exactly this reasoning since
 * before any of it was written down; `pgJobStore.forget` did too until Dismiss
 * became a soft delete on 2026-10-02. This is the same deletion, chosen by
 * article rather than by retention.
 *
 * **And the argument above is checked rather than trusted**, by
 * `strandedReservationsQuery` below. It is an argument about the *application*,
 * and the database does not carry it: `jobs_status` permits `error` while
 * `ingest_events_settled_once` permits both settlement timestamps to stay null
 * (src/db/schema.ts), so a hand-run `UPDATE`, an admin repair or a migration can
 * make the state this paragraph says is unreachable — and this delete would then
 * erase the only link from the slot to the job that spent it. GPT Sol's F42.
 *
 * ## Owner-scoped, like everything else here
 *
 * `articles.slug` is globally unique, so another owner cannot have this article
 * — but they *can* have a terminal job that lost the race for the name, and it
 * is not this delete's business. Their retry would create *their* article, which
 * is a different row and already possible today.
 */
async function deleteTerminalJobs(
  tx: Pick<ReturnType<typeof getDb>, "delete">,
  slug: string,
  ownerId: OwnerId,
): Promise<void> {
  await tx
    .delete(jobs)
    .where(and(eq(jobs.ownerId, ownerId), eq(jobs.slug, slug), inArray(jobs.status, TERMINAL)));
  /* **And the record of every import under this address**, since 2026-10-08.
     `import_records` keeps an import's address, file name and error for us to
     debug from after its job row is trimmed (src/db/schema.ts §
     `importRecords`), and Delete permanently promises to erase "everything you
     did with it", so the reader's record of importing it goes too — Retry's
     records with it, since Retry keeps the slug. Owner-scoped for the reason
     the jobs are. Plan 261008j § Stage 2. */
  await tx
    .delete(importRecords)
    .where(and(eq(importRecords.ownerId, ownerId), eq(importRecords.slug, slug)));
}

/**
 * **A finished job of this article's still holding a slot nobody gave back.**
 *
 * The check `deleteTerminalJobs` above is not allowed to skip, and the reason it
 * is a query rather than a comment: the sentence *"a terminal job's reservation
 * is always settled"* is true of every path through this codebase and is **not**
 * a constraint. `jobs_status` allows `error`, `ingest_events_settled_once` allows
 * `num_nonnulls(succeeded_at, released_at) <= 1` — which includes zero — and one
 * `update spideryarn.jobs set status = 'error'` by hand puts the two together.
 * GPT Sol's F42, docs/plans/260906h-delete-an-article-permanently.md.
 *
 * If that row is deleted, the slot is counted against the reader for ever and
 * `jobs.ingest_event_id` was the only thing that said which job had spent it. So
 * the delete refuses instead, loudly — see `strandedReservation`.
 *
 * **It refuses rather than settling.** Settling would mean choosing between
 * charging the reader and refunding them on the strength of a job status that is
 * corrupt by hypothesis, which is a bill nobody asked for either way. Sol's
 * finding says the same in one line: *"Do not infer whether to charge or
 * release."*
 *
 * **`for update`, and it locks nothing at all in the ordinary case** — the join
 * is inner and the predicate is *unsettled*, so a healthy article matches no
 * rows and there is nothing to lock. When it does match, the lock makes the
 * check and `deleteTerminalJobs` one decision about the same rows, and the
 * transaction throws immediately afterwards and releases them.
 *
 * Not `for update of jobs`, which is what this asked for first and is what a
 * reviewer will reach for: drizzle qualifies the table with its schema there,
 * and `for update of "spideryarn"."jobs"` is a `42601` syntax error — Postgres
 * wants the alias alone. Locking the ledger row as well costs nothing here for
 * the reason above.
 *
 * **Pre-existing rather than introduced**, and worth saying so: `trimFinished`
 * and permanent article deletion remove terminal rows on the same assumption;
 * `forget` did as well until Dismiss became a soft delete. This is one delete
 * path made stricter than the status quo, not a hole this one opened.
 */
function strandedReservationsQuery(
  db: Pick<ReturnType<typeof getDb>, "select">,
  slug: string,
  ownerId: OwnerId,
) {
  return db
    .select({ jobId: jobs.id, reservationId: ingestEvents.id })
    .from(jobs)
    .innerJoin(ingestEvents, eq(jobs.ingestEventId, ingestEvents.id))
    .where(
      and(
        eq(jobs.ownerId, ownerId),
        eq(jobs.slug, slug),
        inArray(jobs.status, TERMINAL),
        isNull(ingestEvents.succeededAt),
        isNull(ingestEvents.releasedAt),
      ),
    )
    .for("update");
}

/**
 * **The refusal for a state that should not exist**, and it says so.
 *
 * A 500 rather than a 409: a conflict is something the reader can resolve by
 * waiting or pressing Stop, and this is neither their doing nor within their
 * power. The `status` is also what lets the sentence out past `guardDbStore`
 * (src/store/db-errors.ts) — without one, the reader would get *"Something went
 * wrong"* and nobody would ever learn what.
 *
 * Ids, no prose: a job id and a reservation id are both ours (src/log.ts). They
 * go to the log rather than into the sentence, because they are what a person
 * repairing this needs and are noise to the reader who cannot.
 */
function strandedReservation(rows: { jobId: string; reservationId: string }[]): Error {
  log("store").error(
    { jobIds: rows.map((r) => r.jobId), reservationIds: rows.map((r) => r.reservationId) },
    "refusing to delete an article: a finished job still holds an unsettled ingest reservation",
  );
  /* Coded (src/messages.ts) so `handleApi` still lets it out: a 5xx's message
     now reaches the reader only when it is declared or coded. */
  return Object.assign(new Error(DELETE_HELD_BY_UNSETTLED_SLOT.message), { status: 500 });
}

const rawPgShelfStore: ShelfStore = {
  async read(slug: string): Promise<ShelfState> {
    requireSlug(slug);
    const db = getDb();
    const [row] = await db.select().from(articles).where(ownedSlug(slug)).limit(1);
    if (!row) throw notFound(slug);
    return shelfFrom(row);
  },

  /**
   * Both fields in **one** `UPDATE`.
   *
   * Two statements would be two chances for a reader to see half of one act,
   * and — worse on the route side — a chance to write the first and reject the
   * second. See `ShelfStore.patch`.
   */
  async patch(slug, change): Promise<LibraryEntry | null> {
    requireSlug(slug);

    const title = change.title === undefined ? undefined : (change.title?.trim() ?? "");
    if (title !== undefined && title.length > MAX_TITLE_CHARS) {
      throw Object.assign(new Error(`Title must be ${MAX_TITLE_CHARS} characters or fewer`), {
        status: 400,
      });
    }

    // `normaliseProfileText`, not `trim()` — this column has to agree with the
    // filesystem store's normalisation byte for byte, or the same purpose typed
    // twice would hash to two different values. See src/shelf.ts.
    const purpose =
      change.purpose === undefined ? undefined : normaliseProfileText(change.purpose);
    if (purpose && purpose.length > MAX_PURPOSE_CHARS) {
      throw Object.assign(new Error(`Purpose must be ${MAX_PURPOSE_CHARS} characters or fewer`), {
        status: 400,
      });
    }

    const set: Record<string, unknown> = {};
    const changed: SQL[] = [];
    // Whitespace-only clears the override, exactly as it does on disk.
    if (title !== undefined) {
      set.titleOverride = title || null;
      changed.push(sql`${articles.titleOverride} is distinct from ${title || null}`);
    }
    if (purpose !== undefined) {
      set.purpose = purpose || null;
      changed.push(sql`${articles.purpose} is distinct from ${purpose || null}`);
    }
    if (change.archived !== undefined) {
      /* `coalesce(archived_at, now())` rather than a plain `now()`: archiving
         something already archived keeps the ORIGINAL date. Undo is one click
         away and a second Delete must not quietly reset the clock — the same
         rule src/shelf.ts keeps on the filesystem side. */
      set.archivedAt = change.archived ? sql`coalesce(${articles.archivedAt}, now())` : null;
      changed.push(sql`(${articles.archivedAt} is not null) is distinct from ${change.archived}`);
    }
    // The route refuses an empty change before it gets here; this is the
    // belt-and-braces that stops a future caller producing `UPDATE … SET` with
    // nothing after it, which is a syntax error rather than a no-op.
    if (Object.keys(set).length === 0) {
      const shelf = await rawPgShelfStore.read(slug);
      return entryFor(slug, !!shelf.archivedAt);
    }
    /* Compare normalized values inside the UPDATE: supplying a setting again
       is not a transition. A separate read would race another reader change.
       Use the database wall clock rather than the transaction's older start
       time or an application clock read before sending the query. */
    set.updatedAt = sql`case when ${or(...changed)} then clock_timestamp() else ${articles.updatedAt} end`;

    const [row] = await db().update(articles).set(set).where(ownedSlug(slug)).returning();
    if (!row) throw notFound(slug);
    return entryFor(slug, !!row.archivedAt);
  },

  async recordOpen(slug: string): Promise<void> {
    requireSlug(slug);
    /* `opens + 1` computed by Postgres, never read-then-write from here. Two
       tabs opening the same article at once would otherwise both read 4, both
       write 5, and lose one — with both writes reporting success, which is the
       failure this repo keeps finding (docs/reusable/silent-success.md). The
       filesystem side gets the same guarantee a different way, by serialising
       its read-modify-write in one process. */
    const ownerId = currentOwnerId();
    return getDb().transaction(async (tx) => {
      /* **And opening an archived article puts it back on the shelf** — Greg,
         spya-h8cda9 (2026-10-30): *"I open an archived article. It should
         unarchive it."* In this UPDATE, so the open and the un-archive cannot
         disagree. Un-archiving is a reader-settings change, so it moves
         `updated_at` as Put back does; an open of an article already on the
         shelf does not (schema.ts § `updatedAt`) — so the `case` reads the
         row's own old value, in the one statement. Plan 261030f.

         Nothing public moves with it: a shared article is on `/read/public`
         archived or not (plan 261031c), so the route has nobody to tell. */
      const [row] = await tx
        .update(articles)
        .set({
          opens: sql`${articles.opens} + 1`,
          lastOpenedAt: sql`now()`,
          archivedAt: null,
          updatedAt: sql`case when ${articles.archivedAt} is not null
            then clock_timestamp() else ${articles.updatedAt} end`,
        })
        .where(ownedSlug(slug, ownerId))
        .returning({ id: articles.id });
      if (!row) throw notFound(slug);
      /* **And when, for Active days on /admin/users** (src/db/schema.ts §
         `articleOpenTimes`). After the update, so an open of somebody else's
         slug has already 404'd. The primary key is the throttle: a second open
         in the same half-hour, or a second tab at the same moment, conflicts
         and writes nothing — no read first, so nothing to race. The same
         transaction's `now()`, so `opened_at` is the `last_opened_at` the
         slot's first open wrote. */
      await tx
        .insert(articleOpenTimes)
        .values({ ownerId, slot: openSlot(sql`now()`), openedAt: sql`now()` })
        .onConflictDoNothing({ target: [articleOpenTimes.ownerId, articleOpenTimes.slot] });
    }, READ_COMMITTED);
  },

  async articlesOpenedBefore(slug: string): Promise<number> {
    requireSlug(slug);
    /* The shelf's own three predicates — `ownedByReader`, not archived, and
       `onTheShelf` — so this cannot count an article the reader could not see
       on their shelf. `count()` is drizzle's, which maps to a number;
       `Number(...)` below is the runtime check that a string never gets through
       as one (src/store/pg-admin.ts § `.mapWith` has the trap). */
    const [row] = await db()
      .select({ n: count() })
      .from(articles)
      .where(
        and(
          ownedByReader(),
          isNull(articles.archivedAt),
          onTheShelf(),
          gt(articles.opens, 0),
          ne(articles.slug, slug),
        ),
      );
    const n = Number(row?.n ?? 0);
    if (!Number.isInteger(n) || n < 0) throw new Error("articlesOpenedBefore: the count was not a whole number");
    return n;
  },

  async hasOpenedAnother(slug: string): Promise<boolean> {
    requireSlug(slug);
    const found = await db()
      .select({ id: articles.id })
      .from(articles)
      .where(and(ownedByReader(), gt(articles.opens, 0), ne(articles.slug, slug)))
      .limit(1);
    return found.length > 0;
  },

  /**
   * **One statement, and the cascade does the rest.** See `ShelfStore.destroy`
   * for what the three answers mean; this is why it is shaped the way it is.
   *
   * ## Why nothing is tidied up first
   *
   * `articles_current_revision_fk` is `NO ACTION` and **not deferrable**, so it
   * is checked at the end of each *statement* rather than at commit. Deleting
   * the children by hand first therefore fails, and wrapping that in a
   * transaction rescues nothing — measured, both ways round, by the Stage A
   * spike on a fully populated article
   * (docs/plans/260906h-delete-an-article-permanently.md § What the spike
   * found). The single `delete from articles` succeeds on exactly that row.
   *
   * So the transaction here is not for the delete. It is for the three
   * decisions in front of it, which have to be taken against a state nothing
   * can move underneath them.
   *
   * ## The lock order, which is not negotiable
   *
   * `billing_accounts` **before** `articles`, everywhere — the rule
   * [pg-billing.ts](pg-billing.ts) § *The lock order* states and the reason it
   * is stated as *everywhere*: a consistent order is what stops this
   * deadlocking, so a second writer that took the article first and the billing
   * row second would be the cycle. Deleting an article moves usage in exactly
   * the way an unshare does, which is why this transaction is in the rule at
   * all — and since 2026-09-06 the price is frozen by a `BEFORE DELETE` trigger
   * on `articles` (Stage B), which runs inside this lock and therefore cannot
   * read a visibility somebody is changing.
   *
   * `lockBillingAccount` creates the row if the reader has none, because a
   * `FOR UPDATE` that matches nothing locks nothing
   * (docs/postmortems/260901f-a-for-update-that-locks-nothing.md) — a free
   * reader is precisely the case the boundary is for.
   *
   * ## What survives, deliberately
   *
   * Six kinds of reference survive: the five `article_id` columns on
   * `ai_calls`, `ingest_events`, `article_visibility_changes`,
   * `article_share_link_events` and `realtime_sessions` are set to null, and a
   * `chat_mentions.mentioned_article_id` is set to null so the conversation
   * keeps the title it was sent with. The first two are ledgers; the middle
   * three are audit trails. The `uploads` row survives too, with a stale `slug`
   * and no foreign key at all — the column has no unique index, so it dangles
   * harmlessly. **The terminal `jobs` rows do not survive**: they carry the
   * attempt's own slug and URL, which is a live Retry button pointing at a
   * destroyed article, so `deleteTerminalJobs` takes them in this transaction.
   *
   * **The `uploads` row is left alone on purpose.** Deleting it destroys the
   * only durable mapping from this article back to its staging object
   * ([pg-uploads.ts](pg-uploads.ts) § `forget`), and Stage E owns removing that
   * object. Removing the row here would make the bytes unreachable rather than
   * deleted, which is the failure that stage exists to prevent.
   */
  async destroy(slug: string, opts?: DestroyOptions): Promise<{ destroyed: string }> {
    /* Before any query, so a pasted title comes back as "that is not a name"
       rather than as "there is no such article". tests/store-slug-guard.test.ts. */
    requireSlug(slug);

    /* Read once, out here, and passed down. Asking `currentOwnerId()` again at
       each of the three sites would be three opinions that can differ — the
       argument `ownedSlug` (src/store/owned-slug.ts) already makes about the AI
       ledger, and it matters more here than anywhere: the owner in the `where`
       of the DELETE has to be the owner the lock was taken as. */
    const ownerId = currentOwnerId();

    return getDb().transaction(async (tx) => {
      /* **An unlocked read, and it has to come first.** `lockBillingAccount`
         below *creates* the reader's billing row if they have none — so taking
         it before establishing that the article is theirs means a request that
         is about to be refused writes a row on its way out. For a stranger with
         a real account that is a harmless empty anchor; for one without,
         `billing_accounts.owner_id` references `auth.users(id)` and the whole
         thing comes back as a `23503` wearing a 500 instead of the 404 it is.
         Watched doing exactly that, 2026-09-06, by
         tests/owner-isolation.test.ts.

         **This is not the authorising read**, and moving the locked one up here
         instead would break the lock order (`billing_accounts` before
         `articles`, everywhere) and put the documented deadlock cycle back. A
         plain `SELECT` takes no row lock at all, so it is outside that order and
         cannot be half of a cycle. It refuses early and never permits: the
         answer that counts is the locked re-read below, which is the one the
         DELETE is ordered against. */
      const [seen] = await tx
        .select({ id: articles.id })
        .from(articles)
        .where(ownedSlug(slug, ownerId))
        .limit(1);
      if (!seen) throw notFound(slug);

      await lockBillingAccount(tx, ownerId);

      const [article] = await lockedArticleForDestroyQuery(tx, slug, ownerId);
      if (!article) throw notFound(slug);

      const live = await liveJobsForQuery(tx, slug, ownerId);
      if (live.length > 0) throw importRunning();

      /* **And now the finished ones, which are safe to delete for a reason and
         not by assumption.** The reason is that a terminal job's slot is always
         settled; the database does not enforce it, so this asks. Nothing can
         become terminal underneath it either: the refusal above has just locked
         every active row for this slug and found none, and an insert can only
         ever arrive `queued`. See `strandedReservationsQuery`. */
      const stranded = await strandedReservationsQuery(tx, slug, ownerId);
      if (stranded.length > 0) throw strandedReservation(stranded);

      /* **The caller's own last check, under these locks** (`DestroyOptions`
         in contracts.ts). Before `deleteTerminalJobs`, so it still sees every
         job row this transaction is about to take. */
      if (opts?.beforeDelete) await opts.beforeDelete(tx, article);

      /* **And the finished ones go with it**, in this transaction, and only
         after the refusal above has established there are no others. See
         `deleteTerminalJobs` for why a terminal row is safe to delete and an
         active one is not. */
      await deleteTerminalJobs(tx, slug, ownerId);

      const result = await tx.delete(articles).where(ownedSlug(slug, ownerId));

      /* `rowCount === 1`, never `>= 1` and never ignored — the house idiom for a
         conditional write. The `where` names a globally unique slug, so any
         other number is a bug rather than a busier day, and reporting
         `{ destroyed }` over a zero would be the silent success this repo keeps
         writing up: the client navigates away and the article is still there. */
      if (result.rowCount !== 1) throw notFound(slug);

      return { destroyed: slug };
    }, READ_COMMITTED);
  },
};

/** Guarded where it is built, not where it is selected — src/store/db-errors.ts. */
export const pgShelfStore: ShelfStore = guardDbStore("shelf", rawPgShelfStore);

/** `getDb()`, named so the statements above read as statements. */
const db = () => getDb();

/**
 * The article as the shelf now describes it.
 *
 * Through `listArticles` rather than assembled here, so the card the client
 * renders after a write comes from the same derivation as the card before it.
 * A second way of building a `LibraryEntry` is the divergence this seam exists
 * to make impossible — and it is worth the extra query at this size.
 */
async function entryFor(slug: string, archived: boolean): Promise<LibraryEntry | null> {
  const entries = await pgArticleReader.listArticles({ archived });
  /* `null`: the owned row was found above, so no card means the
     article has no card in this shelf read. That includes every article while
     it is being imported, and a concurrent edit moving it to the other archive
     state between the write and this read. The add page saves the purpose
     during import (plan 261004l), and until
     2026-10-05 this threw 404 after the UPDATE had committed: a request that
     reported failure and changed the data. `ShelfStore.patch`. */
  return entries.find((e) => e.slug === slug) ?? null;
}


/* --------------------------------------------- one rule for "a passage matches" --- */

/**
 * Joined on `current_revision_id`, not just on `article_id`. Without it a
 * search would return the same paragraph once per historical revision — and
 * since the pipeline publishes a new revision on every re-run, an article you
 * had rebuilt three times would quietly outrank everything else by having three
 * copies of itself in the results.
 *
 * Shared by `searchLibrary` and `countArchivedMatches` so that "the archive has
 * 3 articles that mention it" and the passages the chip then reveals are
 * answers to the same question (plan 261002b § Part D).
 */
const currentRevisionOfItsArticle = and(
  eq(articles.id, revisionBlocks.articleId),
  eq(articles.currentRevisionId, revisionBlocks.revisionId),
);

/** What makes a block a hit, whoever is asking — everything but the archive rule. */
function matchingPassage(tsquery: ReturnType<typeof sql>) {
  return [
    /* **Your library, not the union of everybody's.** This one is reached
       by chat's `search_library` tool as well as by the reader's own box,
       so without it a model answering your question could quote a
       stranger's article back at you. src/store/pg.ts § `ownedSlug`. */
    ownedByReader(),
    /* Headings and media carry no prose worth a snippet, and a hit on a
       one-word heading is noise at the top of the list.

       **And no `treatment <> 'supplement'` beside it, deliberately.** This
       is library full-text search, and `isSearchable` in
       src/block-policy.ts is the one predicate of the five that includes
       supplements: a note is often the best sentence in a piece, and a
       reader who searches for it has to find it. docs/plans/260828o-footnotes.md
       recorded the opposite as work to do and was wrong; GPT Sol's
       decision 4. tests/library-search.test.ts holds the filesystem half
       to the same rule, and tests/block-policy.test.ts guards this line. */
    eq(revisionBlocks.gistable, true),
    sql`${revisionBlocks.fts} @@ ${tsquery}`,
  ];
}

const rawPgLibrarySearch: LibrarySearch = {
  async searchLibrary(query: string, limit: number, opts: LibrarySearchOptions = {}) {
    const trimmed = query.trim();
    if (!trimmed) return { hits: [], capped: false };

    const db = getDb();

    /* `websearch_to_tsquery`, not `to_tsquery` or `plainto_tsquery`.
       `to_tsquery` demands operator syntax and throws a 42601 on a bare
       sentence — a search box that 500s when you type two words. `plainto_`
       ANDs everything and understands no syntax at all. `websearch_to_` is the
       one that takes what a person types: quoted phrases, `or`, a leading `-`
       to exclude. It never throws on malformed input, which is the property
       that matters when the input is a half-typed word.

       So `qualia OR "hard problem"` becomes `'qualia' | ( 'hard' <-> 'problem' )`
       — a real disjunction with a real phrase in it. The filesystem adapter
       could not do any of that and did not pretend to; src/library-search.ts
       § parseQuery says so out loud. */
    const tsquery = sql`websearch_to_tsquery(${CONFIG}, ${trimmed})`;

    /* `ts_headline` is deliberately NOT used for the snippet. It re-parses the
       document per row, is the expensive half of a query like this, and returns
       HTML we would then have to sanitise — for a result the client can get by
       finding the words itself, which it already does for in-article hits
       (src/web/search-hits.ts). So: return the block's text and let the client
       mark it. One highlighter, not two that disagree. */
    /* Normalisation flag **1** — divide the rank by `1 + log(document length)`
       — not the default 0, which is no normalisation at all. Without it a long
       paragraph outranks a short one simply by containing more words, and the
       filesystem adapter explicitly damped for length, so the two would have
       disagreed about which hit is best for a reason nobody had chosen.
       https://www.postgresql.org/docs/17/textsearch-controls.html */
    const rank = sql<number>`ts_rank_cd(${revisionBlocks.fts}, ${tsquery}, 1)`;

    /* One more than asked for, so "there were more" is a fact rather than a
       guess. A list that is silently cut reads as "that is everything". */
    const rows = await db
      .select({
        slug: articles.slug,
        title: sql<string>`coalesce(nullif(${articles.titleOverride}, ''), ${articleRevisions.title}, ${articles.slug})`,
        /* The first rung of that `coalesce`, so the flag cannot disagree with
           the title it describes. Empty is absent here just as `titleFor` and
           `shelfFrom` treat it: normal writes store NULL, but the column has no
           CHECK and can contain an older/manual empty value. */
        titleOverridden: sql<boolean>`nullif(${articles.titleOverride}, '') is not null`,
        blockId: revisionBlocks.blockId,
        text: revisionBlocks.text,
        rank,
        archived: sql<boolean>`${articles.archivedAt} is not null`,
      })
      .from(revisionBlocks)
      .innerJoin(articleRevisions, eq(articleRevisions.id, revisionBlocks.revisionId))
      .innerJoin(articles, currentRevisionOfItsArticle)
      .where(
        and(
          ...matchingPassage(tsquery),
          /* Archived articles are out of the index, not filtered from the
             results — unless the reader asked for them with the shelf's
             Include archived chip, and then each hit says it is archived so
             the client can mark it (plan 260930d). A hit that opens an
             article you archived, unmarked, reads as a ghost. */
          ...(opts.includeArchived ? [] : [isNull(articles.archivedAt)]),
          /* In the WHERE clause, so it happens before `limit` below. Chat's
             `search_library` asks for this to leave out the article the reader
             already has open, and removing it from the returned rows instead
             would let it spend every place in the list first — which is
             exactly the bug `LibrarySearchOptions` in ./contracts.ts describes.
             An unknown slug simply excludes nothing; `ne` on a column with no
             such value is true for every row. */
          ...(opts.excludeSlug ? [ne(articles.slug, opts.excludeSlug)] : []),
        ),
      )
      /* Tie-broken by slug then position, so two equally-ranked passages come
         back in the same order every time. Without it the cap below silently
         keeps a different hit on different runs, and a result list that
         reshuffles for no visible reason reads as a bug. */
      .orderBy(desc(rank), asc(articles.slug), asc(revisionBlocks.ordinal))
      .limit(limit + 1);

    const capped = rows.length > limit;
    const hits: LibraryHit[] = rows.slice(0, limit).map((row) => ({
      slug: row.slug,
      title: row.title,
      titleOverridden: row.titleOverridden,
      blockId: row.blockId,
      text: row.text,
      rank: Number(row.rank),
      archived: row.archived,
    }));

    log("store").debug({ hits: hits.length, capped }, "library search");
    return { hits, capped };
  },

  /* **How many archived articles the search would have found**, counted rather
     than listed, so no cap applies. The shelf says it beside a search run with
     Include archived off — Greg, spya-s9fhmw: *"include a sense of how many
     archived and public results would have matched, so that the user knows
     whether it's worth bothering"*. Same parse, same predicates; only the
     archive rule is turned round. */
  async countArchivedMatches(query: string) {
    const trimmed = query.trim();
    if (!trimmed) return 0;
    const tsquery = sql`websearch_to_tsquery(${CONFIG}, ${trimmed})`;
    const [row] = await getDb()
      .select({ n: sql<number>`count(distinct ${articles.id})::int` })
      .from(revisionBlocks)
      .innerJoin(articleRevisions, eq(articleRevisions.id, revisionBlocks.revisionId))
      .innerJoin(articles, currentRevisionOfItsArticle)
      .where(and(...matchingPassage(tsquery), isNotNull(articles.archivedAt)));
    return Number(row?.n ?? 0);
  },
};

/** Guarded where it is built, not where it is selected — src/store/db-errors.ts. */
export const pgLibrarySearch: LibrarySearch = guardDbStore("library", rawPgLibrarySearch);

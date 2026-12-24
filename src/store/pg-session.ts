/**
 * The seam from src/store/session.ts, with a transaction actually in it.
 *
 * > A stage stops writing. It returns a product. A short commit afterwards
 * > writes the product, checks it, finishes the step, and moves the job on.
 *
 * This is the only implementation since 2026-10-07. The filesystem one
 * (`fsStoreSession`, which only a test still called) held no transaction: its
 * four writes happened one after another and a kill between any two of them
 * left the state it always did. The whole of this one's value is the word
 * *one*: **artefacts, postcondition, step
 * completion, publication and job transition commit together or not at all.**
 *
 * The model call stays outside, permanently. `run` happens between `beginStep`
 * and `commit`, and neither of those two is inside the other's transaction.
 *
 * docs/plans/260827aa-delete-the-importer.md § D1b, and the design review that rewrote
 * half of it: docs/plans/260827aa-delete-the-importer-d1b-design-sol.md.
 *
 * ## The settlement state machine — five cases, not two
 *
 * This is the part most likely to be misremembered later, so it is written down
 * here as well as spelled out in the code below.
 *
 * 1. **Non-terminal success.** Write, validate, finish the step, release the
 *    claim — and **retain** the draft, because the next request continues into
 *    it. `commit` with a `release` transition.
 * 2. **Terminal success.** Write, validate, finish the step, **publish**, finish
 *    the job, and the publication clears `jobs.draft_revision_id` on its way
 *    past. `commit` with an `end` transition whose ending is `done`.
 * 3. **Stage failure or cancellation.** No product, so no write: **mark the step
 *    that was begun and never finished `error`**, fail the draft, clear the
 *    pointer, end the job. `settleJob` with an `end` transition whose ending is
 *    `error` or `cancelled`. The step comes first of the four, because the two
 *    after it are what stop it being allowed.
 * 4. **A release that resolves to cancellation.** A Stop landed while the step
 *    ran, so `releaseStepIn`'s own `case` expression ends the job instead of
 *    queueing it. The draft has to be disposed of and the *actual* settlement
 *    returned — a caller that believed its own request would tell the reader the
 *    job was still working.
 * 5. **Every step skipped.** Reaches `settleJob` and never `commit` at all
 *    (src/jobs.ts, the line after the step loop). It must **publish or discard
 *    the copied draft explicitly**, not merely finish the job.
 *
 * Cases 2 and 5 both publish, which is the sentence worth keeping: **publication
 * does not hang off `commit`.**
 *
 * **Cases 2 to 5 all settle the job's quota slot**, in the same transaction —
 * charged on a `done`, given back on every other ending, including case 4's,
 * which is inside the `release` branch and is therefore not one of "both
 * branches". Case 1 settles nothing: the job is not over. The other two endings
 * a job can have are the ones that happen with nobody inside it, and they settle
 * their own — `settleExpired` and `requestCancel` in src/store/pg-jobs.ts.
 * docs/project/billing.md.
 *
 * And clearing `jobs.draft_revision_id` is part of every ending, because
 * `sweepAbandonedDrafts` treats *any* job's pointer as ownership — a terminal
 * job's included. `finish` and `releaseStep` still do not clear it and must not:
 * the first is always preceded here by a publication or a failure that clears it
 * on its own fence, and the second is the statement that hands the same draft to
 * the next request. The endings that happen to a job *nobody is inside* —
 * `settleExpired`, and `requestCancel` on a job that is queued or whose lease
 * has lapsed — clear it themselves, since no session will ever run for them
 * (src/store/pg-jobs.ts; GPT Sol, 2026-08-30,
 * docs/plans/260827aa-delete-the-importer-d1b-sol.md finding 1).
 *
 * ## The lock order: article, then job, always
 *
 * `lockOrCreateArticle` is taken at the **top** of every transaction here,
 * before the artefact write's fence takes the job row — including on the commits
 * that will not publish and therefore have no other use for it. That is
 * correctness, not tidiness: a transaction that takes the job lock first and
 * reaches `publishRevisionIn` later still has job→article ordering, and being
 * inside one transaction does not stop it deadlocking with another article→job
 * transaction. Re-locking an article this transaction already holds is free,
 * which is why `publishRevisionIn` and `failRevisionIn` may go on taking it for
 * themselves. GPT Sol, 2026-08-29.
 *
 * ## It does not take the job store's public methods
 *
 * `releaseStepIn(tx, …)` and `finishIn(tx, …)` are called directly, because
 * `JobStore.releaseStep` and `.finish` reach `getDb()` for themselves and
 * injecting them would bind nothing to this transaction — artefacts and step
 * state committing while the release fails separately is the exact fault this
 * file exists to remove. (The injected pair was a type, `JobSettles`, which
 * went with the filesystem session on 2026-10-07.)
 *
 * ## Every real step runs through it, and once nothing could
 *
 * `checkProduct` refuses a product with no `parts` for every step, with no
 * exemption (the list of exempt names, `LEGACY_UNCONVERTED_STEPS`, emptied on
 * 2026-08-31 and was deleted on 2026-10-07): every step returns
 * `parts` and this session is what writes them. This paragraph said *"nothing
 * real can run through it yet, and that is correct"* while all ten steps were
 * still legacy and a stage that wrote its own files during `run` wrote them
 * outside this transaction — which was the failure the transaction is for. D3
 * converted `arc` and the rest followed.
 */
import { and, eq, sql } from "drizzle-orm";

import { getDb } from "../db/client.js";
import { jobs as jobsTable } from "../db/schema.js";
import { currentOwnerId } from "../owner.js";
import { whyUnusable, ProductRefused } from "./artifacts.js";
import { writeSkimBriefRouteIn } from "./pg-skim-brief-route.js";
import { assertProduced } from "../pipeline.js";
import type { StepName } from "../types.js";
import {
  type JobDraftRef,
  pgArtifactsIn,
  readsPgArtifacts,
} from "./artifacts-pg.js";
import { createPgCheckpointStore } from "./checkpoints-pg.js";
import { guardDbStore } from "./db-errors.js";
import { READ_COMMITTED } from "./isolation.js";
import { DraftGoneError, StaleAttemptError } from "./jobs.js";
import type { JobEnding } from "./jobs.js";
import { RELEASED, settleReservation, supersedeMinimal } from "./pg-billing.js";
import { anotherJobCarriesLabelsIn, finishIn, keepStepIn, releaseStepIn, retireMadeGoodIn } from "./pg-jobs.js";
import {
  JobDraftGone,
  NotTheLiveAttempt,
  failRevisionIn,
  finishStepRun,
  liveJobDraft,
  lockOrCreateArticle,
  logDraftFailure,
  logNavLabelsFailed,
  logPublication,
  logRebase,
  markNavLabelsFailedIn,
  publishRevisionIn,
  requireLiveJobOwnsDraft,
  openOrBeginJobDraft,
  rebaseSharingDraftIn,
  type PublishRevisionResult,
  type RebaseOutcome,
} from "./pg-revisions.js";
import {
  checkProduct,
  settlementOf,
  type JobEndTransition,
  type JobSettlement,
  type JobTransition,
  type StoreSession,
} from "./session.js";

type Db = ReturnType<typeof getDb>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/* **`READ_COMMITTED` was defined here, and moved to [isolation.ts](isolation.ts)
   on 2026-09-03** when every transaction in the store started naming its level
   rather than four of twenty-four. The argument and the measurement behind it
   went with it; this note is the pointer.

   All three transactions below — `commit`, `settleJob` and `beginStep` — are
   pinned, because each reaches `lockOrCreateArticle` or a `for update` on the
   `jobs` row and none has any reason to run at a level nobody chose. GPT Sol's
   final review, finding 3, docs/plans/260901d-final-review-sol.md.

   tests/store-session-isolation.test.ts is the check that this file's `commit`
   really gets it, asked of the transaction itself down a connection whose
   default is wrong. */

/** What the transaction decided that only the caller may say out loud. */
interface Announcement {
  readonly published?: PublishRevisionResult;
  /** Whether the draft was carried onto a newer base before publishing. */
  readonly rebase?: RebaseOutcome;
  readonly failed?: { readonly revisionId: string; readonly reason: string; readonly changed: number | null };
  /** The published revision whose `nav_label_status` this failure moved to `failed`. */
  readonly navLabelsFailed?: string;
}

/**
 * **The lineage check is not here any more, and this note is where it was.**
 *
 * `DraftBase`, `draftBaseOf` and `refuseIfBaseMoved` lived in this file until
 * 2026-09-01. They compared the revision a draft was copied from with the
 * pointer `publishRevisionIn` had just moved, one statement after it returned,
 * and refused a job that would bury a publication landing while it ran.
 *
 * They were deleted rather than kept, because a guard in one caller is a guard
 * the next caller forgets: standalone `publishRevision` moved the same pointer
 * without ever reading `based_on_revision_id`, so a script or `db:import` could
 * do exactly what this session was stopped from doing. The comparison now lives
 * **inside `publishRevisionIn`** (src/store/pg-revisions.ts), before the pointer
 * moves, reading the column and the pointer in one transaction under one lock —
 * which is strictly stronger than reading the base when the claim opened. GPT
 * Sol, finding 1 of docs/plans/260901d-stage3-code-review-sol.md.
 *
 * Nothing about this session's behaviour changed: the refusal is still
 * `PublishRefused`, still raised inside `commit`'s transaction, so it still
 * takes the publication, the step completion and the job's ending back with it.
 * tests/pg-session-exact-base.test.ts still proves that, cases 1 to 4 through
 * this file and case 5 through the primitive.
 *
 * `openOrBeginJobDraft` still returns `basedOn`, and it is still worth having —
 * tests/helpers/load-article.ts reports it — but nothing here reads it.
 */

/**
 * **Mark a read paper's minimal row as paid for by the ingest that read it**,
 * or take the publication back. Inside `settleIn`'s transaction, after that
 * ingest was charged — the order the ledger trigger
 * `ingest_events_superseded_by_ingest` requires.
 *
 * `supersedeMinimal` answers 1 normally and throws on more than one. **Zero
 * is a rollback when the paper has a minimal row at all** (Sol's plan review,
 * P1): it means the row is already superseded, or the charge landed on
 * something the minimal row cannot name, and a publication over either would be
 * a paper paid for twice or once too few. Zero with no minimal row is allowed —
 * a paper the administrator added, who reserves nothing, read later by an
 * account that pays.
 */
async function supersedeReadPaper(tx: Tx, articleId: string, ingestEventId: string): Promise<void> {
  if ((await supersedeMinimal(tx, articleId, ingestEventId)) === 1) return;
  const minimal = await tx.execute(sql`
    select 1 from spideryarn.ingest_events
     where article_id = ${articleId}::uuid and kind = 'minimal'
     limit 1`);
  if (minimal.rows.length === 0) return;
  throw new Error(
    `article ${articleId} was read in full by ${ingestEventId}, but its minimal row could not be ` +
      "marked as paid for by it; refusing the publication rather than charging the paper twice",
  );
}

export interface PgStoreSessionOptions {
  /** The draft this claim owns — `openOrBeginJobDraft`'s answer, plus the claim. */
  readonly ref: JobDraftRef;
  /** Overridable so a test can drive two sessions down one connection. */
  readonly db?: Db;
}

/**
 * Open (or reopen) this claim's draft and build the session over it.
 *
 * The production shape, and the shape the tests use: a session is built **once
 * per successful claim**, immediately after `claim` returns, because a Postgres
 * draft reference embeds the attempt token and a session built per job would be
 * stale on the second request.
 */
export async function openPgStoreSession(opts: {
  readonly slug: string;
  readonly job: { readonly id: string; readonly attemptId: string };
  /** The article is born minimal if this claim creates it — see `lockOrCreateArticle`. */
  readonly processing?: "minimal";
  /** The job's own address, for `articles.asked_url`. Absent for an upload. */
  readonly askedUrl?: string;
}): Promise<StoreSession> {
  const draft = await openOrBeginJobDraft({
    slug: opts.slug,
    job: opts.job,
    ...(opts.processing ? { processing: opts.processing } : {}),
    ...(opts.askedUrl !== undefined ? { askedUrl: opts.askedUrl } : {}),
  });
  return pgStoreSession({
    ref: {
      slug: opts.slug,
      articleId: draft.articleId,
      revisionId: draft.revisionId,
      jobId: opts.job.id,
      attemptId: opts.job.attemptId,
    },
  });
}

/**
 * A session over one job's draft, with the commit as one transaction.
 *
 * The returned object goes through `guardDbStore`, which is the other half of
 * the note at the head of the settlement helpers in src/store/pg-jobs.ts:
 * `releaseStepIn` and `finishIn` are free functions and cannot be wrapped, so a
 * raw Drizzle error out of either of them — query text and bound parameters in
 * `Error.message` — would otherwise reach whatever is rendering the job card.
 * One of those rendered on the homepage on 2026-08-27.
 *
 * **`reads` is wrapped separately and on purpose.** `guardDbStore` walks own
 * enumerable *function* properties; `reads` is an object, so it is copied
 * across untouched and its six methods would be unguarded. Wrapping it as its
 * own store keeps the generics: the wrapper is `<T>(what, store: T): T`, so
 * `read<K>` and `readBaseline<K>` come back with their type parameter intact
 * rather than collapsed to `unknown`.
 */
export function pgStoreSession(options: PgStoreSessionOptions): StoreSession {
  const { ref } = options;
  const db = options.db ?? getDb();
  const job = { id: ref.jobId, attemptId: ref.attemptId };

  /**
   * The article row, locked, and **confirmed to be the one this draft is in.**
   *
   * The identity check is not decoration. `ref.articleId` came from
   * `openOrBeginJobDraft`; if the row now under this slug is a different one,
   * the article was deleted and re-created under us, and everything below would
   * write a perfectly valid draft into an article nobody is reading.
   */
  const lockArticleFor = async (tx: Tx, slug: string): Promise<void> => {
    /* No asked-for address: this is a commit's lock on an article the claim
       already opened, and told. A row created here is the wrong article, and
       the check below refuses it. */
    const article = await lockOrCreateArticle(tx, slug, { askedUrl: null });
    if (article.id !== ref.articleId) {
      throw new Error(
        `The article for "${slug}" is now ${article.id}, but this session's draft belongs to ` +
          `${ref.articleId}. Refusing to commit into an article this draft is not part of.`,
      );
    }
  };

  /**
   * Fail the draft and take the job's pointer off it, **unfenced**.
   *
   * Used only after `releaseStepIn` has already ended the job as cancelled —
   * case 4. `failRevisionIn`'s own fence requires `status = 'running'`, and by
   * then the status is `cancelled` and the token is null, so the fenced form
   * cannot be used and calling it would refuse rather than clean up.
   *
   * **It is safe on the commit path and it is reachable from nowhere else, and
   * the second half of that is what makes the first half true.** `commit`'s
   * artefact write has already proved job, attempt, status *and* draft
   * ownership through `requireLiveJobOwnsDraft`, and it holds the job row's
   * `for update` lock from then on, so the pointer cannot move underneath this.
   * `releaseStepIn` on its own would not be that fence: it checks job, attempt
   * and status and says nothing at all about which draft the job points at. An
   * earlier version of this comment credited the fence to `releaseStepIn` alone
   * and to "one statement earlier", which was false for any caller that had not
   * written artefacts first — so `settleJob` no longer accepts a `release` at
   * all (`JobEndTransition` in src/store/session.ts). GPT Sol, 2026-08-30,
   * docs/plans/260827aa-delete-the-importer-d1b-sol.md finding 4.
   *
   * The pointer update names the revision it expects as well, so it cannot
   * clear somebody else's.
   */
  const discardAfterCancel = async (tx: Tx, slug: string, reason: string): Promise<Announcement> => {
    const failed = await failRevisionIn(tx, { slug, revisionId: ref.revisionId, reason });
    const cleared = await tx
      .update(jobsTable)
      .set({ draftRevisionId: null })
      .where(and(eq(jobsTable.id, job.id), eq(jobsTable.draftRevisionId, ref.revisionId)));
    if (cleared.rowCount !== 1) {
      /* **A throw, and it rolls the cancellation back with it.** Given the fence
         above, exactly one row is the only answer this statement can have — so
         any other answer means something believed about this transaction is not
         true, and the two things it could mean are both worse than an ending
         that has to be made again. Zero rows is a draft the sweeper spares for
         ever, which is the leak this case exists to close; more than one is a
         pointer clear that reached a job this session does not own. The caller
         records the throw as a step failure and ends the job through
         `settleJob`, which fails the draft and clears the pointer on its own
         fence. A warning here left the job cancelled and the draft immortal,
         which is the silent half. */
      throw new Error(
        `Cancelling job ${job.id} cleared ${cleared.rowCount} draft pointers rather than 1. ` +
          "The job row is locked by this transaction and its pointer was proved to be " +
          `${ref.revisionId} before the artefacts were written, so neither answer is possible.`,
      );
    }
    return { failed: { revisionId: ref.revisionId, reason, changed: failed.changed } };
  };

  /**
   * Publish this job's draft — **carried onto a newer base first, when it is a
   * mode job and what published in the meantime was another mode's column.**
   *
   * 2026-09-29: compatible mode jobs now run side by side on one article
   * (src/sharing-steps.ts), so for them a moved base is the ordinary case
   * rather than a race, and refusing it would throw the second mode's paid
   * work away. `rebaseSharingDraftIn` decides on the data whether carrying it
   * is safe, and does nothing otherwise; either way `publishRevisionIn` is
   * unchanged and still refuses a base that moved — so what it publishes is
   * the fresh draft when there was a rebase, and this job's own otherwise, and
   * the announcement names the revision actually published.
   * docs/plans/260929c-modes-generate-in-parallel-on-one-article.md § 2.
   */
  const publishIn = async (tx: Tx, slug: string): Promise<Announcement> => {
    const rebase = await rebaseSharingDraftIn(tx, { slug, revisionId: ref.revisionId, job });
    const revisionId = rebase.kind === "rebased" ? rebase.revisionId : ref.revisionId;
    const published = await publishRevisionIn(tx, { slug, revisionId, job });
    return { published, rebase };
  };

  /** Why a draft is being thrown away, in the words the ending already has. */
  const reasonFor = (ending: JobEnding): string =>
    ending.error ?? `the job ended ${ending.status} with no message`;

  /**
   * **The quota slot this job is spending**, read inside the settling
   * transaction and off the job row itself.
   *
   * A read rather than a value carried in. `settleIn` is handed `{ id,
   * attemptId }` and a transition, and widening either of those to carry a
   * billing id would push it through `JobTransition` — which the filesystem
   * session shares — for a column only Postgres has. One extra `select` on a row
   * this transaction has already fenced and locked is cheaper than that, and it
   * cannot be stale: nothing but `enqueueOrGet`'s own INSERT ever writes this
   * column.
   *
   * `null` means the job spends no quota — CLI work, a step re-run, seeding.
   * `settleReservation` does nothing with it.
   *
   * It stopped being the *ordinary* answer on 2026-09-03: this comment used to
   * end "and every job today, because nothing calls `reserveIngest` yet", and a
   * job enqueued through `POST /api/jobs` now arrives carrying one
   * ([src/billing/admission.ts](../billing/admission.ts)).
   */
  const reservationOf = async (tx: Tx, jobId: string): Promise<string | null> => {
    const [row] = await tx
      .select({ ingestEventId: jobsTable.ingestEventId })
      .from(jobsTable)
      .where(eq(jobsTable.id, jobId))
      .limit(1);
    return row?.ingestEventId ?? null;
  };

  /**
   * The whole of the state machine, inside the caller's transaction.
   *
   * Returns what happened **and** what the caller should log once the
   * transaction has committed — `publishRevisionIn` and `failRevisionIn`
   * deliberately return their log fields rather than printing them, because a
   * `logger.info` in here would announce a publication that a later statement
   * then rolls back.
   */
  const settleIn = async (
    tx: Tx,
    slug: string,
    transition: JobTransition,
    /**
     * The step this session begun and never finished, if there is one.
     *
     * Passed in rather than read off `begunStep` at the point of use, because
     * the two callers know different things about it and only one of them is
     * looking at a `revision_step_runs` row that is still `running`: `commit`
     * has just finished the row inside this same transaction, and asking to
     * finish it a second time would be refused by `finishStepRun`'s fence and
     * take the whole commit down with it.
     *
     * It is only read on the failing branch, and there is no case where it
     * arrives with a `done` ending: the all-skipped claim that ends `done`
     * through `settleJob` never begins a step at all. Worth knowing if that ever
     * changes — the publication gate checks the `structure` run row and no other, so a
     * revision published with some *other* step still `running` would not be
     * refused by it.
     */
    unfinished?: StepName,
  ): Promise<{ settlement: JobSettlement; announce: Announcement }> => {
    /**
     * **The step is done and the job goes on, holding its claim.** Case 0, and
     * it is the one the coordinator takes between the steps of a walk.
     *
     * **The job's `steps` are written here, and nothing else on the row is.**
     * Until 2026-10-07 this branch wrote nothing, on the argument that `steps`
     * is a progress bar nothing decides anything on. One thing does: a forced
     * step runs again unless its stored status is `done` (`stillForced`,
     * src/jobs.ts), and the artefacts cannot say that for it. Left to
     * `noteProgress`, outside this transaction, the receipt could be lost
     * while the product was kept, and the next claim paid for the step twice.
     * It took no new lock to put it here: `finishStepRun`, a statement
     * earlier, already holds the job row. See `keepStepIn`.
     *
     * The lease is not renewed and `cancelling` is not read; `noteProgress`
     * still follows, and is still how the walk hears a Stop.
     *
     * **And the draft stays exactly where it is**, which is the whole point of
     * keeping the claim: the next step in this same walk writes into it.
     */
    if (transition.kind === "keep") {
      await keepStepIn(tx, transition.jobId, transition.attempt, transition.steps);
      return { settlement: { kind: "kept" }, announce: {} };
    }
    if (transition.kind === "release") {
      /* Case 1 and case 4, and which of the two it is cannot be decided here.
         `releaseStepIn`'s `case when cancelling` is the authority on it; asking
         the flag separately and predicting the answer would be a second copy of
         the same decision, free to drift from the statement that makes it. */
      const after = await releaseStepIn(
        tx,
        transition.jobId,
        transition.attempt,
        transition.steps,
        transition.fields,
      );
      const settlement = settlementOf(transition, after);
      /* Narrowed on `ended` rather than on "not released", because the union
         now carries `kept` too — and a `keep` never reaches here, so the
         remaining case would type as `kept | ended` and lose its `ending`. */
      if (settlement.kind !== "ended") return { settlement, announce: {} };
      /* **Case 4 is an ending, so the slot goes back here too** — and it is the
         one the plan's "both branches of `settleIn`" misses. The reader pressed
         Stop while the step ran, `releaseStepIn`'s own `case` ended the job
         instead of queueing it, and nothing below this line runs for it. */
      await settleReservation(tx, await reservationOf(tx, transition.jobId), RELEASED);
      return {
        settlement,
        announce: await discardAfterCancel(tx, slug, reasonFor(settlement.ending)),
      };
    }

    const { ending } = transition;
    /* Cases 2, 3 and 5. The draft is disposed of **before** the job row moves,
       and that ordering is required rather than tidy: both disposals fence on
       `status = 'running'`, and `finishIn` is the statement that stops that
       being true. */
    let announce: Announcement;
    if (ending.status === "done") {
      /* **Publish, rather than discard, and this is the one place that choice is
         live.** A `done` ending reaches here from two places: a last step that
         ran (case 2), and a claim where every step skipped (case 5). In the
         second the draft is usually a byte-for-byte copy of what is published
         and either answer looks the same — but not always. A two-step job whose
         first request ran `fetch` and *released*, and whose second request found
         every step current, holds that first request's real work in a draft
         nothing has published. Discarding would lose it and report the job done:
         a silent success, in the path built to prevent them.
         `publishRevisionIn` fences on the live attempt and clears the draft
         pointer as it goes.

         **And it refuses to bury a publication that landed while this job
         ran**, by comparing the draft's `based_on_revision_id` with the pointer
         it is about to move. That check used to be a call from right here,
         after `publishRevisionIn` returned; it is inside the primitive since
         2026-09-01, so every caller gets it and not just this one — see the note
         above `PgStoreSessionOptions`. The throw is still `PublishRefused`
         inside this transaction, so it still takes the publication, the step
         and the job's ending back with it. */
      announce = await publishIn(tx, slug);
    } else {
      /* **The step that was begun and never finished is marked `error` first.**
         A stage that threw, or that the reader stopped, leaves the row
         `beginStep` committed saying `running` — and nothing else ever revisits
         it, so the draft keeps a step that claims to be in flight for as long as
         the row survives. `interrupted` reads exactly that status, so the next
         claim over this draft would refuse to believe the step had ended.

         **Before the two below, and that ordering is required rather than
         tidy.** `finishStepRun` takes `requireLiveJobOwnsDraft`, which asks that
         the job still be `running` and still point at this revision;
         `failRevisionIn` clears the pointer and `finishIn` changes the status,
         so either of them going first makes this refuse. GPT Sol, 2026-08-30,
         docs/plans/260827aa-delete-the-importer-d1b-sol.md finding 2. */
      if (unfinished) {
        /* **Unless the draft is not ours any more, in which case there is
           nothing to tidy and asking would take the ending down with it.**

           This is the ending `endAsStorageFailure` reaches for when `commit`
           raised `JobDraftGone` — the draft was deleted underneath a live claim
           — so `finishStepRun`'s own `requireLiveJobOwnsDraft` would raise it a
           second time and the recovery would throw where the failure did. The
           step run is in a revision this job no longer points at, and usually in
           one the database has already deleted (`revision_step_runs` cascades),
           so there is no row to mark and marking a stranger's would be worse
           than leaving it. `failRevisionIn` below still clears the pointer:
           its fence is `liveAttempt` alone and the claim is still live.
           docs/postmortems/260902f-a-lost-claim-that-was-never-lost-and-a-publication-that-was-never-buried.md. */
        const stillOurs = (await liveJobDraft(tx, job)) === ref.revisionId;
        if (stillOurs) {
          await finishStepRun(
            { revisionId: ref.revisionId, stepName: unfinished, job, status: "error" },
            tx,
          );
        }
      }
      const reason = reasonFor(ending);
      const failed = await failRevisionIn(tx, { slug, revisionId: ref.revisionId, reason, job });
      /**
       * **The one step whose failure a reader is still looking at.**
       *
       * Every other step's failure discards a draft nobody was served, and the
       * article on the shelf is unchanged and honest. `labels` is not: since
       * stage 2a the article publishes saying *"Paragraph labels are still
       * arriving"*, and the job that was going to make that stop being true is
       * this one. So the base revision has to learn that it lost —
       * `markNavLabelsFailedIn` is where the rule about *which* revision, and
       * about a newer one having overtaken it, is written down.
       *
       * **`unfinished`, not the job's step list**, and it is exactly the right
       * signal: it is the step that opened a `revision_step_runs` row and never
       * closed it, so a two-step job whose `structure` failed before `labels`
       * ever started does not reach this line. And **`error` only** — a reader
       * who pressed Stop has not been told anything went wrong, and asking again
       * is the remedy the pending sentence already implies.
       *
       * **And only when nobody else is going to make them.** A job that fails
       * here while another `labels` job for this article is still queued has not
       * lost the article its labels, and saying so would be a sentence that is
       * wrong until it heals. `anotherJobCarriesLabelsIn` (./pg-jobs.ts) is the
       * same question the lease sweep asks, in one place since 2026-10-07; this
       * job is named to it because it is still `running` and would otherwise
       * count as its own successor. The ambient owner, as the mark itself uses:
       * a claimant runs as the article's owner.
       */
      const navLabelsFailed =
        unfinished === "labels" &&
        ending.status === "error" &&
        !(await anotherJobCarriesLabelsIn(tx, { slug, ownerId: currentOwnerId() }, [
          transition.jobId,
        ]))
          ? await markNavLabelsFailedIn(tx, slug, ref.revisionId)
          : null;
      announce = {
        failed: { revisionId: ref.revisionId, reason, changed: failed.changed },
        ...(navLabelsFailed ? { navLabelsFailed } : {}),
      };
    }

    const after = await finishIn(tx, transition.jobId, transition.attempt, ending);
    /* After the fence has accepted the ending, and never for a failure. */
    if (ending.status === "done") await retireMadeGoodIn(tx, transition.jobId);

    /**
     * **The charge, and the release, in the transaction that just ended the
     * job.** Cases 2, 3 and 5 — a terminal success, a stage failure or
     * cancellation, and an all-skipped claim.
     *
     * **After `finishIn`, not before**, so it runs only over an ending the
     * fence accepted: a claimant that had lost the job raises
     * `StaleAttemptError` above this line and settles nothing.
     *
     * A `done` **charges, strictly** — `settleReservation` throws unless exactly
     * one row moved, and that throw takes the publication back with it. Both
     * directions of getting this wrong are bad: publishing without charging is a
     * free ingest, and charging without publishing is a debit for an article
     * nobody got. Every other ending **releases, tolerantly**; see
     * src/store/pg-billing.ts for why the two differ.
     */
    const reservation = await reservationOf(tx, transition.jobId);
    await settleReservation(
      tx,
      reservation,
      /* **The charge carries the article it is for**, and the type is what makes
         that unforgettable — see `Settlement` in ./pg-billing.ts. `ref.articleId`
         is this draft's article, already cross-checked against the locked row by
         `lockArticleFor` above, so no second read is needed and no second read
         could be more authoritative than this one. */
      ending.status === "done" ? { kind: "succeeded", articleId: ref.articleId } : RELEASED,
    );
    /* **Read this, paid in full and no more**: the tree that landed on a minimal
       paper was charged as an ingest one statement up, so the paper's minimal
       row is marked as paid for by it, in this same transaction — a paper totals
       exactly one article (docs/project/billing.md § A minimal paper costs a
       hundredth). `publishRevisionIn` has already refused a tree that no *Read
       this* reservation paid for, unless the owner is the administrator, who
       reserves nothing and has no row to supersede. */
    if (announce.published?.upgradedFromMinimal && reservation) {
      await supersedeReadPaper(tx, ref.articleId, reservation);
    }
    return { settlement: settlementOf(transition, after), announce };
  };

  /** Everything the transaction decided, said out loud now that it has committed. */
  const announce = (slug: string, what: Announcement): void => {
    if (what.rebase) logRebase(slug, what.rebase);
    if (what.published) logPublication({ slug }, what.published);
    if (what.failed) {
      logDraftFailure(
        { slug, revisionId: what.failed.revisionId, reason: what.failed.reason },
        { changed: what.failed.changed },
      );
    }
    if (what.navLabelsFailed) logNavLabelsFailed(slug, what.navLabelsFailed);
  };

  /**
   * `NotTheLiveAttempt` is this store's way of saying what `StaleAttemptError`
   * says, and src/jobs.ts only knows the second one — it answers `busy` on an
   * `instanceof` and would otherwise turn a lost claim into a 500. Translated at
   * this boundary, which is the only place that knows both vocabularies.
   *
   * **`JobDraftGone` is the other one, and it must not become the first.** It
   * arrives from the same fence and means the opposite thing — the claim is
   * still ours, the draft is not — so it gets its own name on the way out and
   * src/jobs.ts ends the job instead of answering `busy`. Collapsing the two
   * here would put back the wedge in
   * docs/postmortems/260902f-a-lost-claim-that-was-never-lost-and-a-publication-that-was-never-buried.md
   * one layer up from where it was.
   */
  const asStaleClaim = (err: unknown): never => {
    if (err instanceof JobDraftGone) throw new DraftGoneError(job.id);
    if (err instanceof NotTheLiveAttempt) throw new StaleAttemptError(job.id);
    throw err;
  };

  /**
   * The step `beginStep` started and nothing has finished yet.
   *
   * **Session state, because there is nowhere else it could live.** The runner
   * begins a step, runs it, and — when it throws or is stopped — ends the job
   * through `settleJob`, which is handed a `JobEnding` and knows nothing about
   * steps. Threading the name through `endJob` would put a Postgres-only
   * argument on the filesystem seam as well; a session is already one claim's
   * worth of state, and a claim runs **one step at a time** — the walk visits
   * them in order, so at most one is ever open. (It said *"one claim runs one
   * step"*, which was the shape until 2026-08-30 and is not what makes this
   * single field sound.)
   *
   * Cleared only once a transaction that finished the row has **committed**.
   * Clearing it inside `commit`'s transaction would be wrong in the one case
   * that matters: a commit that rolls back leaves the row `running` again.
   */
  let begunStep: StepName | undefined;

  const session: StoreSession = {
    reads: guardDbStore("session.reads", readsPgArtifacts(ref, db)),

    /**
     * **The article, not the draft** — and that is the whole of why this seam
     * sat unused for three days.
     *
     * `createPgCheckpointStore` binds one `articleId`, and until this line
     * nothing handed a stage one: the stages were given `ctx.dir`, which on
     * Vercel is job-scoped `/tmp` and therefore gone on the retry that needed
     * it. A hundred-page PDF could fail for ever without accumulating enough
     * finished chunks to get under the deadline — the liveness failure in
     * docs/plans/260901d-simpler-finish-sol.md § 4. `ref.articleId` is stable
     * across every job, every attempt and every draft revision, which is exactly
     * what a checkpoint has to be keyed on.
     *
     * **`db` is not passed and must not be.** The store uses `getDb()` — the
     * pool — so its writes land on a connection of their own and survive
     * `commit`'s transaction rolling back. A session that handed it this
     * session's `db` would be one edit away from handing it a `tx`, which is the
     * one thing src/store/checkpoints-pg.ts says it must never take.
     *
     * Already wrapped in `guardDbStore` by its own constructor, so the
     * `guardDbStore("session", …)` at the foot of this function — which walks
     * function properties and copies objects across untouched — has nothing left
     * to do here.
     */
    checkpoints: createPgCheckpointStore({ slug: ref.slug, articleId: ref.articleId }),

    /**
     * **Its own transaction, and that is the point of it.**
     *
     * The `revision_step_runs` row saying *running* has to be committed before
     * `run` is called, or nothing records that this step started — and an
     * interrupted step that left no mark is one the next claim skips. It is the
     * Postgres counterpart of the `.running` marker file, and the same rule
     * applies: it is cleared only on the success path, so a throw, a cancel or a
     * kill all leave the step honestly not-done.
     *
     * Through `pgArtifactsIn` rather than calling `beginStepRun` directly, so
     * that the "is this store even about that article" refusal is the same one
     * `write` and `finishStep` make, from the same line.
     */
    async beginStep(slug, step) {
      const attempt = await db
        .transaction((tx) => pgArtifactsIn(ref, tx).beginStep(slug, step), READ_COMMITTED)
        .catch(asStaleClaim);
      /* **After the transaction, never before.** A `beginStep` that was refused
         left no `running` row, and a session that remembered one anyway would
         send a settlement off to finish a row that is not there — turning a
         step failure into `StepRunNotHeld` and a job that never ends. */
      begunStep = step;
      return attempt;
    },

    async settleJob(transition: JobEndTransition) {
      const slug = ref.slug;
      let announced: Announcement = {};
      const settled = await db
        .transaction(async (tx) => {
          await lockArticleFor(tx, slug);
          const { settlement, announce: what } = await settleIn(
            tx,
            slug,
            transition,
            /* The whole reason this session remembers anything: an ending with
               no product is an ending after a step that started and did not
               finish. See `begunStep`. */
            begunStep,
          );
          announced = what;
          return settlement;
        }, READ_COMMITTED)
        .catch(asStaleClaim);
      begunStep = undefined;
      announce(slug, announced);
      return settled;
    },

    async commit(ctx, step, attempt, product, transition, target) {
      /* **Before the transaction opens**, because it is a claim about the
         product and not about the database, and a refusal that has not touched
         Postgres is one nothing has to roll back. */
      checkProduct(step, product);
      const briefRoute = product.parts?.skim;
      if (target && (step.name !== "skim" || !briefRoute)) {
        throw new ProductRefused("Only a Skim route may be committed to a brief.");
      }
      if (!target && attempt === undefined) throw new Error("a draft step has no marker");
      if (target && whyUnusable("skim", briefRoute)) {
        throw new ProductRefused("The brief's Skim route is not usable.");
      }

      let announced: Announcement = {};
      const settled = await db
        .transaction(async (tx) => {
          /* **The article, first, before anything takes the job row.** See the
             file header: the order has to hold on the commits that will never
             publish, or one of them deadlocks with a publication. */
          await lockArticleFor(tx, ctx.slug);

          if (target) {
            // No revision marker or revision skim write: only the brief owns this route.
            await requireLiveJobOwnsDraft(tx, job, ref.revisionId);
            const kept = await writeSkimBriefRouteIn(
              tx, { jobId: job.id, attempt: job.attemptId }, currentOwnerId(),
              ctx.slug, target.skimBrief, briefRoute!,
            );
            if (!kept) {
              const steps = transition.kind === "end" ? transition.ending.steps : transition.steps;
              const finished = steps.find((s) => s.name === "skim");
              if (finished) finished.detail = "the brief was deleted before its route was ready, so nothing was kept";
            }
          } else {
            const artifacts = pgArtifactsIn(ref, tx);
            if (product.parts) {
              await artifacts.write(ctx.slug, step.name, product.parts, product.stamp ?? {});
            }
            /* Asked of the same transaction that just wrote, so it sees this
               step's own uncommitted writes and nothing else's. `checkProduct`
               knows what the step *says* it made; this knows what the store can
               read back. */
            await assertProduced(step, ctx, readsPgArtifacts(ref, tx));
            await artifacts.finishStep(ctx.slug, step.name, attempt!);
          }

          /* **No unfinished step**, because the line above just finished it in
             this transaction. `settleIn` would otherwise ask `finishStepRun` to
             end a row that is already `done`, its fence would refuse, and a
             perfectly good commit would roll back — which is reachable, since
             `transitionAfter` returns an `end` with a `cancelled` ending after
             a step that ran to completion when a Stop on this instance landed
             with steps still to run. (It returned an `interrupted` one too,
             until our own deadline stopped committing at all on 2026-10-07.) */
          const { settlement, announce: what } = await settleIn(tx, ctx.slug, transition);
          announced = what;
          return settlement;
        }, READ_COMMITTED)
        .catch(asStaleClaim);
      /* Only now: a commit that threw rolled its `finishStep` back with
         everything else, and the row is `running` again for the settlement that
         follows the failure. */
      begunStep = undefined;
      announce(ctx.slug, announced);
      return settled;
    },
  };

  return guardDbStore("session", session);
}

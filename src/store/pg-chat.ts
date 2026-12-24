/**
 * Conversations about an article — the Postgres half. src/chat.ts is the other.
 *
 * **The rules are not here.** Which ids are free, which question names a
 * thread, what may be retried, what an edit discards: all of that is
 * `withTurn`, `withRetry` and `withEdit` in src/chat.ts, which both stores
 * call. Only persistence differs. An invariant with two implementations is an
 * invariant with two behaviours, and this migration exists to make that
 * impossible rather than to make it unlikely.
 *
 * ## The article lock is the mutex
 *
 * src/chat.ts serialises every write in the process through one promise chain.
 * Here it is `select … from articles … for update`, and **every method that
 * writes takes it** — not only the three that read-then-write.
 *
 * That last part was got wrong first time and is worth stating plainly. The
 * original took the lock in `begin`, `retry` and `edit` only, on the reasoning
 * that those are the ones that decide something from what they read. But
 * `begin` upserts the *title* it read, so a `rename` landing in between is
 * silently written back to the old name — a lost update the filesystem mutex
 * makes impossible. GPT Sol found it, 2026-08-26.
 *
 * **Article-wide, not per-thread**, and that is not caution. `taken()` scans
 * ids across every thread in the article, and the schema permits the same
 * message id in two different threads — so two writers on *different* threads
 * would otherwise mint against the same stale snapshot and collide. A
 * same-thread concurrency test cannot catch that, which is exactly why it is
 * written down here.
 *
 * **The article row, not an advisory lock.** `beginTurn` may have no thread row
 * to lock — a thread is created by its first question — and the design reached
 * for `pg_advisory_xact_lock` on that basis before noticing that the parent
 * always exists.
 *
 * ## Conflicts come out as themselves
 *
 * `ChatConflict` is thrown from the pure functions, run on the thread list read
 * **inside** the locked transaction, and allowed to propagate. It must not be
 * turned into `tx.rollback()`: Drizzle replaces that with its own
 * `TransactionRollbackError` and src/routes.ts then answers 500 where it should
 * answer 409. Asserted in tests/db-transaction-errors.test.ts rather than left
 * as a paragraph.
 *
 * There is deliberately **no version column**. A `where updated_at = $expected`
 * check would 409 two concurrent *appends* that both succeed today, which is a
 * failure mode invented by the storage change. Every `ChatConflict` here is a
 * stale client, as it always was. The one real hole — a stale tab's edit
 * silently deleting turns it never saw — is closed by `expectedTailId` on the
 * destructive operation alone. See `requireTail` in src/chat.ts.
 *
 * **No model call happens inside any of these transactions.**
 *
 * ## What may be logged from this file
 *
 * Ids, slugs, counts, statuses. **Never a message's `text`, never a thread's
 * `title`, never the stored `error`** — src/chat.ts says why the last one
 * matters, and it is the same provider-echo reason here.
 */

import { randomUUID } from "node:crypto";

import { and, asc, eq, gt, gte, isNull, lt, notInArray, or, sql } from "drizzle-orm";

import {
  CHAT_SWEPT,
  ChatTurnRefused,
  CiteCheckExists,
  requireTail,
  titleFrom,
  withDeleteFrom,
  withEdit,
  withRetry,
  withSpokenTurn,
  withTurn,
} from "../chat.js";
import { getDb } from "../db/client.js";
import { articles, chatMessages, chatThreads } from "../db/schema.js";
import { log } from "../log.js";
import { currentOwnerId } from "../owner.js";
import type {
  ChatAnchor,
  Citation,
  ChatMessage,
  ChatThread,
  CiteCheckOrigin,
  LearnStance,
  ThreadOrigin,
  ToolRun,
} from "../types.js";
import { storedThreadKind } from "../types.js";
import { originColumns, originFromColumns } from "../thread-origin.js";
import { splitHint } from "../recall-hint.js";
import {
  MissingAttempt,
  type ChatStore,
  type HintOpened,
  type MentionRow,
  type SweepOptions,
} from "./contracts.js";
import { heldMentionKeys, insertMentions, mentionKey, mentionRows } from "./pg-chat-mentions.js";
import {
  MENTIONS_MAX_PER_QUESTION,
  MENTIONS_MAX_PER_THREAD,
  MENTIONS_QUESTION_FULL,
  MENTIONS_THREAD_FULL,
} from "../chat-mention-limits.js";
import { guardDbStore, violatesConstraint } from "./db-errors.js";
import { READ_COMMITTED } from "./isolation.js";
import { articleIdForOwned, lockArticleRow } from "./pg.js";

const logger = log("store");

/**
 * The database's clock at the moment the statement runs — **not this process's,
 * and not `now()`**.
 *
 * Two things are wrong with taking the time in TypeScript before the
 * transaction. It is a different clock from the one the sweep compares against,
 * so skew between two servers becomes a birth defect in the lease; and it is
 * read before the wait for the article lock, so a write that queued for four
 * seconds starts life four seconds old.
 *
 * `clock_timestamp()` rather than `now()` for the second reason again:
 * `now()` is the *transaction's* start time, which is also before the lock
 * wait. Only `clock_timestamp()` is the moment the row is actually written.
 */
const DB_NOW = sql`clock_timestamp()` as unknown as Date;

type Db = ReturnType<typeof getDb>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Move the conversation clock only when this attempt actually stored its answer. */
async function dateLandedFinish(
  tx: Tx,
  articleId: string,
  threadId: string,
  at: Date,
  landed: boolean,
): Promise<void> {
  if (!landed) return;
  await tx
    .update(chatThreads)
    .set({ updatedAt: at })
    .where(and(eq(chatThreads.articleId, articleId), eq(chatThreads.id, threadId)));
}

/**
 * A message as the client sees it. Absent, not null — `exactOptionalPropertyTypes`.
 *
 * Exported, with `messageRow`, for tests/pg-chat-row-roundtrip.test.ts: every
 * `ChatMessage` field through both halves, so a field one of them does not
 * name fails there rather than vanishing in production.
 */
export function toMessage(row: typeof chatMessages.$inferSelect): ChatMessage {
  return {
    id: row.id,
    role: row.role as ChatMessage["role"],
    text: row.text,
    createdAt: row.createdAt.toISOString(),
    status: row.status as ChatMessage["status"],
    ...(row.citations === null ? {} : { citations: row.citations as Citation[] }),
    ...(row.searches === null ? {} : { searches: row.searches }),
    ...(row.tools === null ? {} : { tools: row.tools as ToolRun[] }),
    ...(row.model === null ? {} : { model: row.model }),
    ...(row.effort === null ? {} : { effort: row.effort }),
    ...(row.error === null ? {} : { error: row.error }),
    ...(row.stopped ? { stopped: true } : {}),
    ...(row.truncated ? { truncated: true } : {}),
    /* **Both of these must be named here or they do not exist.** This mapping
       enumerates fields, so a column the reader half of the store does not
       mention is written, stored, and then silently dropped on the way out —
       and every consumer sees an answer that pointed at nothing and was never
       interrupted. Same rule as `citations` and `tools` above. */
    /* Cast to the ARRAY, not to `ChatMessage["passages"]`. That alias includes
       `undefined`, and under `exactOptionalPropertyTypes` spreading a
       possibly-undefined value into an optional property is exactly the thing
       the flag is on to forbid — the key would be present and undefined, which
       the filesystem store never produces. */
    ...(row.passages === null
      ? {}
      : { passages: row.passages as { blockIds: string[]; why: string }[] }),
    ...(row.interrupted ? { interrupted: true } : {}),
    ...(row.editedAt === null ? {} : { editedAt: row.editedAt.toISOString() }),
    /* Absent, never `stance: undefined` — the filesystem store simply has no
       key on a chat answer, and tests/store-roundtrip.test.ts compares the two
       byte for byte. Same rule as every field above it. */
    ...(row.stance === null ? {} : { stance: row.stance as LearnStance }),
    /* `true` or nothing at all, exactly like `stopped` and `interrupted` above —
       the filesystem store has no key on an ordinary question and
       tests/store-roundtrip.test.ts compares the two byte for byte. */
    ...(row.help ? { help: true as const } : {}),
    /* How it was made (report spya-z30x5n). Named here or it does not exist on
       the way out; absent rather than `undefined` when not recorded. */
    ...(row.modality === null ? {} : { modality: row.modality }),
    /* The reader's press on Hint. Named here or it does not exist on the way
       out — the rule the note above `passages` gives. */
    ...(row.hintOpenedAt === null ? {} : { hintOpenedAt: row.hintOpenedAt.toISOString() }),
  };
}

/**
 * Every thread in the article, with its messages.
 *
 * Threads by `created_at, id`; messages by **`ordinal`**. Both clauses are the
 * ones src/store/export.ts already uses and must stay identical to them.
 *
 * Ordering messages by `created_at` is the obvious clause, looks right, and is
 * wrong: a question and the empty answer beneath it are written in one call
 * with one timestamp, so they collide and sort arbitrarily. That is the whole
 * reason `ordinal` exists — and a test that only ever writes one turn cannot
 * tell the two clauses apart.
 */
/**
 * The three anchor columns, back as the union `ChatAnchor` is.
 *
 * Returns a **fragment to spread**, not a value, so that a thread with no
 * anchor gets no `anchor` key at all rather than `anchor: undefined`. The
 * filesystem store omits the key, `tests/store-roundtrip.test.ts` compares the
 * two, and an explicit undefined is not the same thing as an absent one.
 *
 * The middle case — a block with no quote — is a chat started from a
 * paragraph's chat button rather than from a selection.
 */
export function anchorOf(t: {
  anchorBlockId: string | null;
  anchorQuote: string | null;
  anchorStart: number | null;
}): { anchor?: ChatAnchor } {
  if (!t.anchorBlockId) return {};
  if (t.anchorQuote === null || t.anchorStart === null) return { anchor: { blockId: t.anchorBlockId } };
  return { anchor: { blockId: t.anchorBlockId, quote: t.anchorQuote, start: t.anchorStart } };
}

/* `"quote" in anchor` rather than `anchor.quote`, because the union's first arm
   has no such property and reading one off it is a type error rather than a
   silent undefined. The check constraint `chat_threads_anchor_both` says these
   two agree; this is the code that makes sure they always do. */
function quoteOf(anchor: ChatAnchor | undefined): string | null {
  return anchor && "quote" in anchor ? anchor.quote : null;
}

function startOf(anchor: ChatAnchor | undefined): number | null {
  return anchor && "start" in anchor ? anchor.start : null;
}

/* Exported for tests/unknown-stored-thread-kind.test.ts, which has to hand it a
   transaction it will roll back. Unguarded: everything else reaches it through
   `pgChatStore` below. */
export async function threadsFor(articleId: string, db: Db | Tx = getDb()): Promise<ChatThread[]> {
  const [threadRows, messageRows] = await Promise.all([
    db
      .select()
      .from(chatThreads)
      .where(eq(chatThreads.articleId, articleId))
      .orderBy(asc(chatThreads.createdAt), asc(chatThreads.id)),
    db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.articleId, articleId))
      .orderBy(asc(chatMessages.threadId), asc(chatMessages.ordinal)),
  ]);

  const byThread = new Map<string, ChatMessage[]>();
  for (const row of messageRows) {
    const list = byThread.get(row.threadId) ?? [];
    list.push(toMessage(row));
    byThread.set(row.threadId, list);
  }

  return threadRows.map((t) => ({
    id: t.id,
    title: t.title,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    ...anchorOf(t),
    /* Where it was started from. Named here or it does not exist on the way
       out; `upsertThread` is the write half. src/thread-origin.ts. */
    ...originFromColumns(t),
    /* The column is `not null default 'chat'` with a CHECK listing the kinds,
       so this only narrows the string to the union. `ChatThread.kind` is
       required so that nothing downstream has to remember a fallback.

       **A kind this code does not know throws; it is not a chat** (2026-10-06).
       Until then this line fell back to `"chat"`, which during a deploy that
       renames a kind is the same conversation answered with a different prompt
       and stored, and nothing anywhere saying so. One unknown row fails the
       read of every thread of its article, which is deliberate: the route picks
       a thread out of this list, and a list that left one out would let a
       single-thread kind be begun a second time.
       src/types.ts § storedThreadKind, and
       docs/plans/261006a-remember-identifiers-become-learn-all-the-way-down.md
       stage 0. */
    kind: storedThreadKind(t.kind),
    /* Omitted rather than `undefined` when there is none, like `anchor`. */
    ...(t.gist ? { gist: t.gist } : {}),
    messages: byThread.get(t.id) ?? [],
  }));
}

/**
 * One message, as a row.
 *
 * **`ordinal` is always the index in the array the pure function produced**,
 * never `max(ordinal) + 1` worked out separately. Two derivations of one
 * position can disagree, and the unique index on `(article_id, thread_id,
 * ordinal)` then rejects a perfectly legitimate write.
 */
export function messageRow(
  articleId: string,
  threadId: string,
  message: ChatMessage,
  ordinal: number,
  attempt?: string,
): typeof chatMessages.$inferInsert {
  return {
    articleId,
    threadId,
    id: message.id,
    ordinal,
    role: message.role,
    text: message.text,
    status: message.status,
    citations: message.citations ?? null,
    searches: message.searches ?? null,
    tools: message.tools ?? null,
    model: message.model ?? null,
    effort: message.effort ?? null,
    error: message.error ?? null,
    stopped: message.stopped ?? false,
    truncated: message.truncated ?? false,
    /* **The write half of the mapping, and it has to be listed here too.**
       `toMessage` above names these on the way out; without them here they are
       never written in the first place, and nothing complains — both are
       optional on `ChatMessage`, so the type system is happy and every spoken
       answer simply loses its pointers on the way to the database. Same class
       of silent loss as `tools`, which is how that column came to exist. */
    passages: message.passages ?? null,
    interrupted: message.interrupted ?? false,
    editedAt: message.editedAt ? new Date(message.editedAt) : null,
    /* Legacy, but still part of the lossless row mapping: imported answers from
       before Recall became one voice may carry it. New begin/edit/spoken paths
       construct messages without one, so they write null. */
    stance: message.stance ?? null,
    /* **The write half, and it has to be listed here too.** `toMessage` names it
       on the way out; without this line it is never written in the first place,
       nothing complains — the field is optional on `ChatMessage` — and every "?"
       press loses its metadata between the route and the database. Same class of
       silent loss as `tools`, which is how that column came to exist. */
    help: message.help ?? false,
    /* The write half of `modality`: without this line it is never written,
       and nothing complains because the field is optional. */
    modality: message.modality ?? null,
    /* The write half of the mapping. Every path that builds a message for
       insert builds a fresh one, so this writes null there; it is named so a
       message that does carry the time is not silently stripped of it. */
    hintOpenedAt: message.hintOpenedAt ? new Date(message.hintOpenedAt) : null,
    createdAt: new Date(message.createdAt),
    /* **One rule for every insert: a row that is not `pending` was finished
       when it was written.** That is the reader's question, and both halves of
       a spoken exchange, which arrive whole. Only a reply still waiting for its
       model is null, and `finish` or the sweep stamps it.
       src/db/schema.ts § `chatMessages.finishedAt`. */
    finishedAt: message.status === "pending" ? null : new Date(message.createdAt),
    ...(attempt === undefined ? {} : { attemptId: attempt, attemptStartedAt: DB_NOW }),
  };
}

/** Insert the thread if it is new, or move its title and clock if it is not. */
async function upsertThread(tx: Tx, articleId: string, thread: ChatThread): Promise<void> {
  await tx
    .insert(chatThreads)
    .values({
      articleId,
      id: thread.id,
      ownerId: currentOwnerId(),
      title: thread.title,
      createdAt: new Date(thread.createdAt),
      updatedAt: new Date(thread.updatedAt),
      anchorBlockId: thread.anchor?.blockId ?? null,
      anchorQuote: quoteOf(thread.anchor),
      anchorStart: startOf(thread.anchor),
      kind: thread.kind,
      /* The write half of the origin; `threadsFor` is the read half. On
         insert only, like the anchor: the conflict clause below does not name
         these columns. */
      ...originColumns(thread.origin),
    })
    .onConflictDoUpdate({
      target: [chatThreads.articleId, chatThreads.id],
      /* `created_at` is deliberately absent: a thread is created once. So are
         the seven origin columns, and so are
         the three anchor columns, and for the stronger version of the same
         reason — a conversation is about what it started as, and every later
         turn of an anchored thread comes through here. Naming them in `set`
         would blank the anchor on the second question, which is a mark
         disappearing from the prose rather than an error anybody sees.

         **So is `kind`, and it is the sharpest case of the three.** Every later
         turn of a Learn thread comes through here. Naming `kind` in `set`
         would let a stale tab's `kind: "chat"` turn one into a chat on its
         second question — the system prompt changes, the list tag changes, a
         new cache prefix appears, and the transcript reads as one conversation
         throughout. `withTurn` refuses a contradicting kind before we are
         reached; this is why it would not have mattered if it had not.
         docs/plans/260827ah-review-mode.md § `kind` belongs to the thread. */
      /* A stored gist describes the settled transcript before this new turn.
         Clear it as the transcript moves, rather than leave a confident stale
         line behind if this turn fails or its replacement gist cannot be made.
         Never copy `thread.gist`: that snapshot can itself be stale. */
      set: {
        title: thread.title,
        updatedAt: new Date(thread.updatedAt),
        gist: null,
        gistAt: null,
      },
    });
}

/** The partial unique index that holds a cite-check to one per work and block (src/db/schema.ts). */
export const CITE_CHECK_INDEX = "chat_threads_one_cite_check";

/**
 * **A violation of `chat_threads_one_cite_check`, as the refusal it means** —
 * `CiteCheckExists` carrying the thread that holds the identity — or `null`
 * when `err` is anything else, or the holder has gone again (then the caller
 * rethrows the original, a real failure).
 *
 * The backstop's backstop: `withTurn` already refuses a second cite-check from
 * the snapshot read under the article row lock, so this is reached only if
 * that read ever misses a committed row. Read by name, before the guard
 * scrubs the constraint away (`violatesConstraint`, src/store/db-errors.ts).
 * Plan 261024m, GPT Sol's C1: never a 500.
 */
export async function citeCheckConflictOf(
  err: unknown,
  articleId: string,
  origin: ThreadOrigin | undefined,
): Promise<CiteCheckExists | null> {
  if (origin?.mode !== "cite-check" || !violatesConstraint(err, CITE_CHECK_INDEX)) return null;
  const holder = await citeCheckHolder(articleId, origin);
  return holder === null ? null : new CiteCheckExists(holder);
}

async function citeCheckHolder(articleId: string, origin: CiteCheckOrigin): Promise<string | null> {
  /* The failed transaction has released its article lock. Check ownership in
     this read too: its old id can now belong to the transfer's recipient. */
  const [row] = await getDb()
    .select({ id: chatThreads.id })
    .from(chatThreads)
    .innerJoin(articles, eq(articles.id, chatThreads.articleId))
    .where(
      and(
        eq(chatThreads.articleId, articleId),
        eq(articles.ownerId, currentOwnerId()),
        eq(chatThreads.originMode, "cite-check"),
        eq(chatThreads.originItemId, origin.itemId),
        eq(chatThreads.originBlockId, origin.blockId),
      ),
    )
    .limit(1);
  return row?.id ?? null;
}

const rawPgChatStore: ChatStore = {
  async load(slug: string): Promise<ChatThread[]> {
    return threadsFor(await articleIdForOwned(slug));
  },

  async mentions(slug: string, threadId?: string): Promise<MentionRow[]> {
    return mentionRows(await articleIdForOwned(slug), threadId);
  },

  async begin(slug, turn, now = () => new Date().toISOString()) {
    const db = getDb();
    const at = now();
    const attempt = randomUUID();

    let out: Awaited<ReturnType<ChatStore["begin"]>>;
    /* Kept for the catch below, which runs after the transaction has gone. */
    let lockedId: string | undefined;
    try {
      out = await db.transaction(async (tx) => {
        const articleId = await lockArticleRow(tx, slug, currentOwnerId());
        lockedId = articleId;
        const threads = await threadsFor(articleId, tx);
        const { thread, user, reply } = withTurn(threads, turn, at);

        await upsertThread(tx, articleId, thread);
        /* The two new messages are the last two of the array the pure function
           produced, so their ordinals are its last two indices. Reading them off
           the array rather than counting rows is what keeps one definition of
           "where this message sits". */
        const base = thread.messages.length - 2;
        await tx
          .insert(chatMessages)
          .values([
            messageRow(articleId, thread.id, user, base),
            // Only the reply carries an attempt: the question is already written.
            messageRow(articleId, thread.id, reply, base + 1, attempt),
          ]);
        /* **The articles this question brings in**, under the question row
           just written, in this transaction: a turn and its mentions land
           together or not at all. The thread limit is decided here, against
           what the locked thread already holds, as well as by the route (which
           gives the sentence first but reads outside this lock). A mention of
           an article the thread already holds takes no new place. Plan
           docs/plans/261012d-chat-at-mention-your-own-articles.md § 2. */
        const mentions = turn.mentions ?? [];
        if (mentions.length > 0) {
          /* The route gives this refusal early, but the store owns the invariant
             too. Keep it under the article lock with the per-thread check: an
             internal caller cannot write a turn the HTTP path would refuse. */
          if (mentions.length > MENTIONS_MAX_PER_QUESTION) {
            throw new ChatTurnRefused(MENTIONS_QUESTION_FULL);
          }
          const held = await heldMentionKeys(tx, articleId, thread.id);
          for (const m of mentions) held.add(mentionKey(m.articleId, m.title));
          if (held.size > MENTIONS_MAX_PER_THREAD) throw new ChatTurnRefused(MENTIONS_THREAD_FULL);
          await insertMentions(tx, articleId, thread.id, user.id, mentions);
        }
        return { thread, user, reply, attempt };
      }, READ_COMMITTED);
    } catch (err) {
      /* The cite-check index, read by name, as the refusal the route and
         `withTurn` give (plan 261024m, C1); anything else is what it was. */
      const conflict = lockedId === undefined ? null : await citeCheckConflictOf(err, lockedId, turn.origin);
      if (conflict) throw conflict;
      throw err;
    }

    logger.info(
      { slug, threadId: out.thread.id, messageId: out.reply.id, turns: out.thread.messages.length },
      "chat turn started",
    );
    return out;
  },

  /**
   * A finished exchange, both rows, one transaction.
   *
   * The same shape as `begin` above and for the same reasons — the article is
   * locked, the pure function decides what the threads become, and the two new
   * messages are the last two of the array it produced so their ordinals are
   * its last two indices.
   *
   * **No attempt token.** An attempt exists so that a late answer from a call
   * another process declared dead cannot land on top of the retry a reader is
   * watching. Nothing is in flight here: both halves arrived together and there
   * is no second writer to fence out. The tail check in `withSpokenTurn` is
   * what fences this path, and it fences the thing that can actually go wrong —
   * a session appending to a conversation that has moved underneath it.
   */
  async appendSpoken(slug, spoken, now = () => new Date().toISOString()) {
    const db = getDb();
    const at = now();

    const out = await db.transaction(async (tx) => {
      const articleId = await lockArticleRow(tx, slug, currentOwnerId());
      const threads = await threadsFor(articleId, tx);
      const { thread, user, reply } = withSpokenTurn(threads, spoken, at);

      await upsertThread(tx, articleId, thread);
      const base = thread.messages.length - 2;
      await tx
        .insert(chatMessages)
        .values([
          messageRow(articleId, thread.id, user, base),
          messageRow(articleId, thread.id, reply, base + 1),
        ]);
      return { thread, user, reply };
    }, READ_COMMITTED);

    logger.info(
      {
        slug,
        threadId: out.thread.id,
        messageId: out.reply.id,
        turns: out.thread.messages.length,
        interrupted: spoken.interrupted === true,
      },
      "spoken turn appended",
    );
    return out;
  },

  async finish(
    slug,
    threadId,
    messageId,
    patch,
    /* Looser than `ChatStore.finish`, which requires both the options and the
       attempt: the default and the `?` are for a caller the compiler did not
       see, so that it reaches `MissingAttempt` below and not a `TypeError` on
       `undefined.now`. */
    opts: { attempt?: string; now?: (() => string) | undefined } = {},
  ): Promise<boolean> {
    const db = getDb();
    const at = new Date((opts.now ?? (() => new Date().toISOString()))());

    /* **Refused without an attempt, rather than falling back to identity.**

       A retry keeps the message id — that is what makes it a retry — so
       identity cannot say which model call is reporting. Accepting `undefined`
       here would mean a caller that dropped the token got the
       old race back in full, with nothing anywhere saying so. That is the
       failure mode this whole migration keeps meeting, so it is an error. */
    const attempt = opts.attempt;
    if (attempt === undefined) {
      throw new MissingAttempt("ChatStore.finish", "begin/retry/edit");
    }

    const landed = await db.transaction(async (tx) => {
      const articleId = await lockArticleRow(tx, slug, currentOwnerId());
      /* `id` and `role` are deliberately not settable — src/chat.ts pins both
         back after its spread, so a patch can change what an answer says but
         never whose turn it was. */
      const rows = await tx
        .update(chatMessages)
        .set({
          ...(patch.text === undefined ? {} : { text: patch.text }),
          ...(patch.status === undefined ? {} : { status: patch.status }),
          ...(patch.citations === undefined ? {} : { citations: patch.citations }),
          ...(patch.searches === undefined ? {} : { searches: patch.searches }),
          ...(patch.tools === undefined ? {} : { tools: patch.tools }),
          ...(patch.model === undefined ? {} : { model: patch.model }),
          ...(patch.effort === undefined ? {} : { effort: patch.effort }),
          ...(patch.error === undefined ? {} : { error: patch.error }),
          ...(patch.stopped === undefined ? {} : { stopped: patch.stopped }),
          /* Named here or it never reaches the row: the route has always sent it
             and this patch used to drop it on the floor —
             docs/postmortems/261009h-a-flag-the-store-did-not-keep.md. */
          ...(patch.truncated === undefined ? {} : { truncated: patch.truncated }),
          ...(patch.editedAt === undefined ? {} : { editedAt: new Date(patch.editedAt) }),
          // The attempt is over. Both columns or neither — the CHECK says so.
          attemptId: null,
          attemptStartedAt: null,
          /* **When the reply stopped being pending**, inside the fenced
             statement so a superseded attempt stamps nothing. `status` is
             optional on this patch and nothing here refuses a patch without
             one, so the time is written only when the patch really ends the
             reply: a row left `pending` has not finished. */
          ...(patch.status === undefined || patch.status === "pending" ? {} : { finishedAt: DB_NOW }),
        })
        .where(
          and(
            eq(chatMessages.articleId, articleId),
            eq(chatMessages.threadId, threadId),
            eq(chatMessages.id, messageId),
            // The fence. Three parts, exactly as for a search run.
            eq(chatMessages.status, "pending"),
            eq(chatMessages.attemptId, attempt),
          ),
        )
        .returning({ id: chatMessages.id });
      /* `updated_at` means a message was stored (schema.ts), so the attempt
         fence guards the thread clock too. A swept attempt or a duplicate
         finish can no longer reorder a conversation after its answer was
         pruned, nor jump ahead of the retry that replaced it (plan 261009o). */
      await dateLandedFinish(tx, articleId, threadId, at, rows.length > 0);
      return rows.length > 0;
    }, READ_COMMITTED);

    if (patch.status === "error") logger.warn({ slug, threadId, messageId }, "chat answer failed");
    return landed;
  },

  async retry(slug, threadId, messageId, now = () => new Date().toISOString()) {
    const db = getDb();
    const at = now();
    const attempt = randomUUID();

    const out = await db.transaction(async (tx) => {
      const articleId = await lockArticleRow(tx, slug, currentOwnerId());
      const threads = await threadsFor(articleId, tx);
      // Throws ChatConflict from inside the transaction, on purpose. See header.
      const { thread, reply, user } = withRetry(threads, threadId, messageId, at);

      await tx
        .update(chatThreads)
        /* Retrying removes a settled answer immediately. If the replacement
           fails, the old gist must not keep describing words no longer in the
           conversation. */
        .set({ updatedAt: new Date(thread.updatedAt), gist: null, gistAt: null })
        .where(and(eq(chatThreads.articleId, articleId), eq(chatThreads.id, thread.id)));

      /* Everything the replaced attempt wrote goes, and **`created_at` moves**.

         The obvious UPDATE sets `text` and `status` and stops. That leaves the
         previous answer's citations sitting under text that never mentions
         them — and leaves a `created_at` old enough that the sweep reads the
         retry the reader is watching as an abandoned message and errors it.
         The reply's `created_at` is the attempt's clock, which is exactly
         opposite to a search run, where it is the question's. */
      await tx
        .update(chatMessages)
        .set({
          text: "",
          status: "pending",
          createdAt: new Date(at),
          citations: null,
          searches: null,
          // A retry that runs no tools must not keep the last attempt's strip.
          // Same rule, same line of reasoning, as the citations above it.
          tools: null,
          model: null,
          // The model and its thinking are one fact about the attempt (Sol's F4, plan 261008c).
          effort: null,
          error: null,
          stopped: false,
          /* A finish that was not cut off omits the flag rather than sending
             `false`, so the last attempt's `true` must go here or it outlives
             the answer it was about (GPT Sol, plan 261009h F2). */
          truncated: false,
          /* Retrying is a new one-voice attempt. The row id survives, but the
             legacy instruction on an old answer does not; omitting this field
             would leave the database carrying a stance that the in-memory
             `reply` no longer has. */
          stance: null,
          /* A retry answers the same question afresh, so last attempt's
             pointers are as stale as its tool strip — and an `interrupted`
             carried over would label an answer nobody has interrupted yet. */
          passages: null,
          interrupted: false,
          /* `finish` accepts this field even though today's route never sends
             it for an assistant row. Keep the row-reuse rule complete: anything
             the old attempt could have written is removed before the new one. */
          editedAt: null,
          /* The reader opened the LAST answer's hint. The row is about to hold
             a different answer with a different hint, and that one is closed. */
          hintOpenedAt: null,
          /* The new answer is streamed text, even when the one it replaces was
             spoken in a live conversation (Sol's plan review F1, 261011z). */
          modality: "written",
          // A new attempt on the same row. This is what stops the previous
          // one's late answer landing here.
          attemptId: attempt,
          attemptStartedAt: DB_NOW,
          // A new attempt has not finished; the last one's time goes with its text.
          finishedAt: null,
        })
        .where(
          and(
            eq(chatMessages.articleId, articleId),
            eq(chatMessages.threadId, thread.id),
            eq(chatMessages.id, reply.id),
          ),
        );
      return { thread, reply, user, attempt };
    }, READ_COMMITTED);

    logger.info(
      { slug, threadId: out.thread.id, messageId: out.reply.id, turns: out.thread.messages.length },
      "chat answer retried",
    );
    return out;
  },

  async edit(slug, threadId, messageId, question, opts = {}) {
    const db = getDb();
    const at = (opts.now ?? (() => new Date().toISOString()))();
    const attempt = randomUUID();

    const out = await db.transaction(async (tx) => {
      const articleId = await lockArticleRow(tx, slug, currentOwnerId());
      const threads = await threadsFor(articleId, tx);
      /* Checked against the list read INSIDE the lock. Checking a copy read
         earlier would be checking what the client saw against what the client
         saw. See `requireTail` in src/chat.ts for why only the destructive
         operation carries this guard. */
      if (opts.expectedTailId !== undefined) {
        requireTail(threads, threadId, opts.expectedTailId);
      }
      const { thread, user, reply, discarded } = withEdit(
        threads,
        threadId,
        messageId,
        question,
        at,
      );

      await tx
        .update(chatThreads)
        /* An edit can discard several settled exchanges. Clear their gist in
           the same transaction; a failed replacement then falls back to the
           stored questions instead of advertising the discarded answers. */
        .set({ title: thread.title, updatedAt: new Date(thread.updatedAt), gist: null, gistAt: null })
        .where(and(eq(chatThreads.articleId, articleId), eq(chatThreads.id, thread.id)));

      /* **`>` and never `>=`, and the delete comes first.**

         The edited question keeps its place, so it must survive; `>=` would
         delete the message being edited and then insert a reply pointing at
         nothing. And deleting before inserting in the same transaction is what
         keeps the unique index on `(article_id, thread_id, ordinal)` from ever
         seeing two rows in the same slot. */
      const kept = thread.messages.length - 2;
      await tx
        .delete(chatMessages)
        .where(
          and(
            eq(chatMessages.articleId, articleId),
            eq(chatMessages.threadId, thread.id),
            gt(chatMessages.ordinal, kept),
          ),
        );

      await tx
        .update(chatMessages)
        .set({ text: user.text, editedAt: user.editedAt ? new Date(user.editedAt) : null })
        .where(
          and(
            eq(chatMessages.articleId, articleId),
            eq(chatMessages.threadId, thread.id),
            eq(chatMessages.id, user.id),
          ),
        );

      await tx
        .insert(chatMessages)
        .values(messageRow(articleId, thread.id, reply, kept + 1, attempt));
      return { thread, user, reply, discarded, attempt };
    }, READ_COMMITTED);

    logger.info(
      {
        slug,
        threadId: out.thread.id,
        messageId: out.reply.id,
        discarded: out.discarded,
        turns: out.thread.messages.length,
      },
      "chat question edited",
    );
    return out;
  },

  async deleteFrom(slug, threadId, messageId, opts) {
    const db = getDb();
    /* `edit`'s transaction without the insert: the same lock, the tail guard
       read inside it, the same gist clear, and `>=` where edit has `>`
       because here the question itself goes too. The list is read back inside
       the transaction, for `rename`'s reason below: a refused read must take
       the delete with it. */
    const out = await db.transaction(async (tx) => {
      const articleId = await lockArticleRow(tx, slug, currentOwnerId());
      const threads = await threadsFor(articleId, tx);
      /* Always, unlike `edit`'s optional guard: this has no old clients to
         stay compatible with (GPT Sol, plan review F1). */
      requireTail(threads, threadId, opts.expectedTailId, "deleting");
      const { thread, index, deleted } = withDeleteFrom(threads, threadId, messageId);
      await tx
        .update(chatThreads)
        /* `updated_at` back to the kept tail's (`withDeleteFrom`); the gist
           goes, as an edit's does, so the list never summarises turns that are
           not there. */
        .set({ updatedAt: new Date(thread.updatedAt), gist: null, gistAt: null })
        .where(and(eq(chatThreads.articleId, articleId), eq(chatThreads.id, threadId)));
      await tx
        .delete(chatMessages)
        .where(
          and(
            eq(chatMessages.articleId, articleId),
            eq(chatMessages.threadId, threadId),
            gte(chatMessages.ordinal, index),
          ),
        );
      return { threads: await threadsFor(articleId, tx), deleted };
    }, READ_COMMITTED);
    logger.info({ slug, threadId, messageId, deleted: out.deleted }, "chat messages deleted");
    return out;
  },

  async rename(slug: string, threadId: string, title: string): Promise<ChatThread[]> {
    const db = getDb();
    /* **`updated_at` is deliberately not touched.** The file does not touch it,
       and the panel sorts by it — so "bump the clock on every write", which is
       a habit rather than a decision, would jump a renamed conversation to the
       top of the reader's list for no reason they could see. */
    /* The lock matters here even though this is one statement, because it is
       not racing with itself — it is racing with `begin`, which reads the title
       under the lock and upserts what it read. Without this, a rename that
       lands in the middle of a turn is written back to the old name. */
    /* **The list is read back inside the transaction, not after it.** That read
       can refuse (an unknown stored kind, `storedThreadKind`), and a refusal
       that arrives after the commit tells the reader the rename failed while
       the new title stays. Thrown in here, it rolls the write back.
       tests/unknown-thread-kind-refuses-cleanly.test.ts. */
    const threads = await db.transaction(async (tx) => {
      const articleId = await lockArticleRow(tx, slug, currentOwnerId());
      await tx
        .update(chatThreads)
        /* `renamed_at` is where the rename's time goes instead — its own
           column, so the reader's act is kept and the sort is not disturbed. */
        .set({ title: titleFrom(title), renamedAt: DB_NOW })
        .where(and(eq(chatThreads.articleId, articleId), eq(chatThreads.id, threadId)));
      return threadsFor(articleId, tx);
    }, READ_COMMITTED);
    logger.info({ slug, threadId }, "chat thread renamed");
    return threads;
  },

  async setGist(slug: string, threadId: string, gist: string, basedOn: ChatThread): Promise<boolean> {
    const db = getDb();
    /* **Compare the transcript, not only its clock.** PostgreSQL timestamps
       survive the trip through node-postgres only to milliseconds, and Hint
       deliberately does not move `updated_at` (opening a hint is not adding to
       a conversation). A timestamp CAS can therefore accept two writes in one
       millisecond, and cannot see a hint opened while the gist model ran.

       The article lock makes this read/compare/write atomic with every path
       that changes messages. The normalized comparison deliberately includes
       pending messages too: rejecting a gist unnecessarily is cheap; storing
       one made from a transcript the reader no longer has is not. */
    const basis = (thread: ChatThread) =>
      JSON.stringify({
        kind: thread.kind,
        messages: thread.messages.map((message) => ({
          id: message.id,
          role: message.role,
          text: message.text,
          status: message.status,
          interrupted: message.interrupted ?? false,
          hintOpenedAt: message.hintOpenedAt ?? null,
        })),
      });
    return db.transaction(async (tx) => {
      const articleId = await lockArticleRow(tx, slug, currentOwnerId());
      const current = (await threadsFor(articleId, tx)).find((thread) => thread.id === threadId);
      if (!current || current.updatedAt !== basedOn.updatedAt || basis(current) !== basis(basedOn)) return false;
      const written = await tx
        .update(chatThreads)
        .set({ gist, gistAt: DB_NOW })
        .where(and(eq(chatThreads.articleId, articleId), eq(chatThreads.id, threadId)))
        .returning({ id: chatThreads.id });
      return written.length > 0;
    }, READ_COMMITTED);
  },

  async claimModePreparation(slug: string, threadId: string): Promise<boolean> {
    const articleId = await articleIdForOwned(slug);
    /* One conditional UPDATE: Postgres re-checks the null under the row lock,
       so two concurrent claims cannot both return a row. */
    const claimed = await getDb()
      .update(chatThreads)
      .set({ modePreparedAt: DB_NOW })
      .where(
        and(
          eq(chatThreads.articleId, articleId),
          eq(chatThreads.id, threadId),
          eq(chatThreads.kind, "guide"),
          isNull(chatThreads.modePreparedAt),
        ),
      )
      .returning({ id: chatThreads.id });
    return claimed.length > 0;
  },

  async remove(slug: string, threadId: string): Promise<ChatThread[]> {
    const db = getDb();
    // Messages go with it: `chat_messages_thread_fk` is `on delete cascade`.
    // Under the lock for the same reason as `rename`: a `begin` in flight would
    // otherwise re-create the thread it just read.
    // The list is read back inside the transaction, for `rename`'s reason: a
    // refused read must take the delete with it.
    const remaining = await db.transaction(async (tx) => {
      const articleId = await lockArticleRow(tx, slug, currentOwnerId());
      await tx
        .delete(chatThreads)
        .where(and(eq(chatThreads.articleId, articleId), eq(chatThreads.id, threadId)));
      return threadsFor(articleId, tx);
    }, READ_COMMITTED);
    logger.info({ slug, threadId, remaining: remaining.length }, "chat thread deleted");
    return remaining;
  },

  /**
   * The reader's first press on Hint, kept.
   *
   * **Checked and written under the article lock, in one transaction**, like
   * every other write here: `retry` takes the same lock, so the answer read
   * below cannot be replaced between the check and the stamp.
   *
   * **The hint's text is the fence.** A retry keeps the message id, so identity
   * cannot say which answer a late press belongs to; the stored answer's own
   * hint can. A retried row is empty, or says something else.
   *
   * `coalesce` makes it set-once, and `clock_timestamp()` is the moment of the
   * write (see `DB_NOW`).
   */
  async markHintOpened(slug, threadId, messageId, hint): Promise<HintOpened> {
    const db = getDb();
    const out = await db.transaction(async (tx): Promise<HintOpened> => {
      const articleId = await lockArticleRow(tx, slug, currentOwnerId());
      const thisMessage = and(
        eq(chatMessages.articleId, articleId),
        eq(chatMessages.threadId, threadId),
        eq(chatMessages.id, messageId),
      );
      const [row] = await tx
        .select({
          role: chatMessages.role,
          text: chatMessages.text,
          kind: chatThreads.kind,
          hintOpenedAt: chatMessages.hintOpenedAt,
        })
        .from(chatMessages)
        .innerJoin(
          chatThreads,
          and(eq(chatThreads.articleId, chatMessages.articleId), eq(chatThreads.id, chatMessages.threadId)),
        )
        .where(thisMessage);
      if (!row) return { ok: false, reason: "no-such-message" };
      if (row.kind !== "learn" || row.role !== "assistant") return { ok: false, reason: "not-a-recall-answer" };
      if (splitHint(row.text).hint !== hint) return { ok: false, reason: "hint-changed" };

      /* A repeated press returns the first time without invalidating a gist
         made since then. The first press changes `answerAsSeen`, so the old
         gist no longer describes the transcript another conversation may read. */
      if (row.hintOpenedAt) return { ok: true, hintOpenedAt: row.hintOpenedAt.toISOString() };

      const [stamped] = await tx
        .update(chatMessages)
        .set({ hintOpenedAt: DB_NOW })
        .where(thisMessage)
        .returning({ hintOpenedAt: chatMessages.hintOpenedAt });
      if (!stamped?.hintOpenedAt) return { ok: false, reason: "no-such-message" };
      await tx
        .update(chatThreads)
        .set({ gist: null, gistAt: null })
        .where(and(eq(chatThreads.articleId, articleId), eq(chatThreads.id, threadId)));
      return { ok: true, hintOpenedAt: stamped.hintOpenedAt.toISOString() };
    }, READ_COMMITTED);

    // Ids and the outcome only. Never the hint's text.
    logger.info({ slug, threadId, messageId, ok: out.ok }, "recall hint opened");
    return out;
  },

  async sweepPending(slug: string, opts: SweepOptions): Promise<ChatThread[]> {
    const db = getDb();
    const articleId = await articleIdForOwned(slug);
    const cutoff = new Date(Date.now() - opts.graceMs);

    /* No "is anything stale?" pre-check. The file has one to avoid rewriting
       itself for nothing; an UPDATE that matches no rows costs nothing here.

       `keep` is what this process is streaming — never swept, whatever the
       clock says, or a long answer gets killed by the server producing it.
       The age check is for every other process. */
    await db
      .update(chatMessages)
      // The attempt is declared dead, so its fence goes with it — otherwise the
      // row keeps a lease nobody holds and the CHECK's "both or neither" turns
      // into "a buried message still names a live attempt".
      // `finished_at` is when the sweep ended the attempt, which is the only
      // ending it had.
      .set({
        status: "error",
        error: CHAT_SWEPT,
        attemptId: null,
        attemptStartedAt: null,
        finishedAt: DB_NOW,
      })
      .where(
        and(
          eq(chatMessages.articleId, articleId),
          eq(chatMessages.status, "pending"),
          /* Age from the ATTEMPT where there is one, and from the message
             otherwise. A retry moves `created_at` too, so either would work
             today — but `created_at` is the reader's clock and the attempt's is
             the server's, and only the second is the one a lease should be
             measured against. Imported messages have no attempt at all. */
          or(
            and(isNull(chatMessages.attemptStartedAt), lt(chatMessages.createdAt, cutoff)),
            lt(chatMessages.attemptStartedAt, cutoff),
          ),
          notInArray(chatMessages.id, [...opts.keep]),
        ),
      );

    return threadsFor(articleId);
  },
};

/** Guarded where it is built, not where it is selected — src/store/db-errors.ts. */
export const pgChatStore: ChatStore = guardDbStore("chat", rawPgChatStore);

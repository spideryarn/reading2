/**
 * Nothing a database said may leave the store.
 *
 * ## What this is defending against
 *
 * `drizzle-orm` builds a failed query's error like this
 * (`node_modules/drizzle-orm/errors.js`):
 *
 *     Failed query: insert into "comments" … values ($1, $2, $3)
 *     params: <every bound value>
 *
 * The SQL half is ours and harmless. **The params half is the article**: the
 * reader's selected quote on `create`, the model's whole answer on the patch
 * that finishes a comment. And `err.cause` is the `pg` driver's own error,
 * whose message quotes the offending value back at you as well
 * (`invalid input syntax for type integer: "…"`).
 *
 * From there it went three ways at once, because src/routes.ts does all three
 * with the same object: `send(res, 500, { error: err.message })` to the client,
 * `errorFields(err)` to the log, and — on the comment and search completion
 * paths — `patch = { status: "error", error: err.message }` into the row. The
 * third is the worst: the next query then *binds* a string that already
 * contains the answer, and Drizzle flattens it in again one level deeper.
 *
 * Pino's redaction cannot reach any of it. `redact` matches key paths, and by
 * this point the values are text inside `message` and `stack`.
 *
 * ## The rule
 *
 * From docs/plans/260826p-error-boundary.md, which is GPT Sol's:
 *
 * > No arbitrary `Error`, and no arbitrary string, may cross an HTTP, SSE, log,
 * > or persisted-error boundary.
 *
 * The full version of that is a closed `PublicFailure` type at every egress,
 * and it is not built. This is the half that can be built at one seam: every
 * error leaving a Postgres store is replaced here with one of the two sentences
 * in src/messages.ts, and the original never gets past this file.
 *
 * ## Why it scrubs *everything* rather than only Drizzle's errors
 *
 * The narrow version — detect `DrizzleQueryError`, translate that, pass the
 * rest through — is the one that keeps needing a fifth round. It is a list, and
 * the whole history in docs/plans/260826p-error-boundary.md is of lists that were
 * complete when they were written. A store that one day throws
 * `new Error(\`bad row \${JSON.stringify(row)}\`)` is not on anybody's list.
 *
 * So the direction is inverted, the same way `SAFE_ERROR_PROPS` in src/log.ts
 * is: **an allowlist of what may pass through unchanged**, and everything else
 * is translated.
 *
 * Six things pass — the count has been wrong here before, so it is worth
 * recounting when you add one:
 *
 * 1. **An error carrying a numeric `status`.** That is this codebase's mark for
 *    "I chose this failure and I chose its wording" — a 404 for a slug with no
 *    article, a 501 from a seam with no Postgres implementation. Translating
 *    those would tell a reader who mistyped a slug that the app is broken.
 * 2. **`ChatConflict`.** src/routes.ts answers 409 on `instanceof`, so eating it
 *    would turn a stale second tab into a server fault. This used to add "nothing
 *    routed through the guard throws one yet — the Postgres chat store is not
 *    wired into src/store/index.ts", and went on to say that the day it was
 *    wired would not be the day anybody remembered this paragraph. Both halves
 *    turned out to be right: it is wired (`chatStore`, src/store/index.ts), it
 *    does throw (`ChatConflict`, src/store/pg-chat.ts), and the sentence saying
 *    otherwise survived until 2026-09-03. Handling it in advance is what made
 *    that harmless.
 * 3. **`StaleAttemptError`.** The same shape, found the same way — GPT Sol's
 *    review, 2026-08-27, of the change that put `pgJobStore` behind this guard.
 *    `advanceJob` in src/jobs.ts asks `err instanceof StaleAttemptError` to
 *    answer *busy, ask again* when the claim moved to another instance mid-step.
 *    Scrubbing it would turn an ordinary lost race into a 500 on the reader's
 *    ingest card, and it would do it only under `postgres` and only under
 *    contention — the hardest possible thing to reproduce.
 * 4. **`IllegalTransition`.** Found by tests/store-uploads-parity.test.ts the
 *    moment `pgUploadStore` went behind this guard: the two upload adapters
 *    stopped agreeing about what an illegal state change says, because only one
 *    of them has a database and so only one of them came through here. It is a
 *    caller's bug either way, and the whole point of it is to name the
 *    transition that was asked for.
 * 5. **`ProductRefused`.** The same shape again, and found the same way — by
 *    asking a guarded store for the message it actually produced, 2026-08-30.
 *    `checkProduct` (src/store/session.ts) refuses a step's product **before**
 *    the transaction opens, so none of its four refusals has been near a
 *    database; the transactional session goes through this wrapper, so all four
 *    came out as *"this app asked its database for something it would not
 *    do"*. That is a false sentence about a real bug, and it drops the half
 *    that says which artefact was missing — which is the whole content of the
 *    refusal, and the thing whoever is converting a stage needs.
 * 6. **An error this file already scrubbed**, arriving through a second guard
 *    because one guarded store called another. It is the only entry that needs
 *    no judgement — we wrote its message — and the reasoning is at `SCRUBBED`
 *    below.
 *
 * What the closed classes have in common is the test to apply to the next one:
 * the type is **closed** and its message is built from values *we* chose.
 * `StaleAttemptError` interpolates a job id, which is a uuid we minted, and
 * `IllegalTransition` two members of a five-literal union. The moment a
 * candidate's message can contain a URL, a title, a quote or a model's answer,
 * it does not belong on this list however well-behaved its class is.
 *
 * ## Adding another closed class: don't. Give it a `status` instead.
 *
 * Door 1 is the one to use. A refusal a *route* answers with a number should
 * carry that number as `readonly status`, the way `PublishRefused`,
 * `NotTheLiveAttempt`, `StepRunNotHeld` and `NoStoredDocument`
 * already do — then it passes here without this file learning its name, and
 * both store adapters give the reader the same answer.
 *
 * The class list below is an allowlist of *classes*, so every new refusal type
 * has to remember to join it, and two did not: `CommentIdTaken` and
 * `NotAnExplanation` were scrubbed to `StoreFailure` from the day
 * `pgCommentStore` went behind this guard, which turned a 409 and a 404 into
 * 500s in production. Nothing was red, because the tests covering them ran
 * against the filesystem store, where there is no wrapper. Both now carry a
 * `status` (src/comments.ts), and
 * docs/postmortems/260901d-a-409-and-a-404-arrived-as-500.md is why. The same
 * message test applies either way: a `status` is not a licence to leak, and
 * tests/db-error-scrub.test.ts pins that for both of them.
 *
 * **It happened a third time on 2026-09-03**, and the trigger is worth naming
 * because it will keep recurring: guarding the remaining fifteen Postgres stores
 * at their *exports* meant that tests importing an adapter directly stopped
 * seeing raw errors. They had been green about a path production never takes —
 * the route goes through `index.ts`, where the store was guarded all along. Four
 * fenced `finish`/`patch` methods refusing a write with no attempt, and three
 * refusing a patch that would not end the run, had therefore *always* reached the
 * reader as *"this app asked its database for something it would not do"*.
 * All seven now carry `status` and name the **method** rather than the slug —
 * `MissingAttempt` (src/store/contracts.ts) and its three siblings in
 * pg-searches.ts, pg-comments.ts and pg-referee-criteria.ts. The slug is dropped
 * on purpose: it is a URL path segment derived from a title, and "a `status` is
 * not a licence to leak" is the rule two paragraphs up.
 *
 * The cost is real and is worth saying out loud: a plain bug in a Postgres store
 * (a `TypeError`, say) now reaches the log without its message. **The stack
 * survives** — the frames are kept and only the message line is dropped — so
 * the file and line are still there, which is most of what a `TypeError` was
 * going to tell you. The alternative was keeping free text on the safe side of
 * a boundary because it is *probably* safe, which is the argument that has been
 * wrong four times.
 *
 * ## What is kept
 *
 * The SQLSTATE, as `code`, because that is on `SAFE_ERROR_PROPS` in src/log.ts
 * and so it lands in the log line without anybody adding a field. It is five
 * characters chosen by Postgres — `23503` says a foreign key refused the row —
 * and it carries nothing about what the row contained.
 *
 * The rest of the diagnostics (table, constraint, routine, the error's class
 * name) go out as a log line from here rather than riding on the error, because
 * they are *fields*, and a field is a thing redaction and allowlists can reason
 * about. Nothing free-form is among them: `detail`, `hint`, `where` and
 * `internalQuery` are all dropped, because the first two quote row values and
 * the last two quote query text.
 *
 * See also: docs/project/logging.md, docs/project/copy.md,
 * docs/plans/260826p-error-boundary.md.
 */

import { ChatConflict } from "../chat.js";
import { CheckpointRequestError } from "./checkpoints.js";
import { log } from "../log.js";
import { frameLines } from "../monitoring-scrub.js";
import { STORAGE_BUSY, STORAGE_FAILED } from "../messages.js";
import { StaleAttemptError } from "./jobs.js";
import { ProductRefused } from "./artifacts.js";
import { IllegalTransition } from "./uploads.js";

const logger = log("store");

/**
 * SQLSTATE classes and codes that mean "this may well work next time".
 *
 * Everything not here is treated as permanent, which is the safe direction:
 * telling a reader to try again when the same write will be refused again is
 * the mistake docs/project/copy.md is built around.
 *
 * - `08` — connection exception, the pooler or the network.
 * - `40` — serialisation failure and deadlock. One of two writers loses; the
 *   loser retrying is exactly the intended remedy.
 * - `53` — out of memory, disk or connections.
 * - `55P03` — lock not available.
 * - `57` — admin shutdown, cancelled query, crash recovery.
 * - `25006` — read-only transaction, which on a managed host means a failover
 *   is in progress rather than that the schema is wrong.
 */
const TRANSIENT_CLASSES = new Set(["08", "40", "53", "57"]);
const TRANSIENT_CODES = new Set(["55P03", "25006"]);

/** Node's own transient connection failures, which carry no SQLSTATE. */
const TRANSIENT_ERRNOS = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ENOTFOUND",
  "ETIMEDOUT",
  "EPIPE",
  "EAI_AGAIN",
]);

/**
 * A SQLSTATE is exactly five of `[0-9A-Z]`. Anything else is somebody's errno.
 *
 * **Takes `undefined` deliberately, because its own caller hands it one.**
 * `chain.find(...)` returns `undefined` when nothing in the chain carries a
 * SQLSTATE — a plain `Error`, or a `pg` connection failure that never reached
 * Postgres — and the guard clause below is what stops this whole file throwing
 * a `TypeError` of its own instead of classifying the failure.
 *
 * It did exactly that until 2026-08-26, and the tests were satisfied: they
 * asked whether the sentinel was gone, and a crash inside the scrubber removes
 * it perfectly. What went with it was the classification, the `[db-*]` code and
 * the diagnostic log. Found by a GPT Sol review; the tests now assert the
 * sentence rather than the absence.
 */
function sqlstateOf(err: unknown): string | undefined {
  if (err === null || typeof err !== "object") return undefined;
  const code = (err as { code?: unknown }).code;
  return typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) ? code : undefined;
}

/**
 * The error and everything behind it, as a list.
 *
 * Bounded at four, because a `cause` chain can be circular and this runs inside
 * a `catch` — an unbounded walk here would replace the failure being reported
 * with a stack overflow, which is the trap `safeError` in src/log.ts already
 * carries a note about.
 */
function chainOf(err: unknown, depth = 0): unknown[] {
  if (depth > 3 || err === null || typeof err !== "object") return [];
  return [err, ...chainOf((err as { cause?: unknown }).cause, depth + 1)];
}

/**
 * **Did this fail because a named unique index refused it?**
 *
 * Asked of the whole `cause` chain, not of the outermost error, and that is the
 * whole reason this is a function rather than `err.code === "23505"` written at
 * the call site. Drizzle's wrapper carries **neither the SQLSTATE nor the
 * constraint name** — from the top a unique violation looks like nothing at all
 * — so the obvious check compiles, reads correctly, and never matches. Written
 * after `pgJobStore.claim` did exactly that and let `jobs_only_one_running`
 * escape as a 500 where it should have been an ordinary `busy`. (That index was
 * dropped on 2026-08-30; the reading mistake it taught did not go with it.)
 *
 * By **name**, never by code alone: `jobs` carries five unique indexes and they
 * all raise 23505 while meaning completely different things — "somebody is
 * already claiming this name" is not "this draft is already claimed". Catching
 * the code would turn each into whichever one the call site expected.
 *
 * **And a name is not always an answer either.** `enqueueOrGet` deliberately
 * does *not* branch on one: a single insert can violate two of the queue's
 * indexes at once, and Postgres promises nothing about which of them it reports
 * — so it re-reads the rows and classifies from the data
 * (src/store/pg-jobs.ts § `tryEnqueue`). Reading a name is safe where only one
 * index could have fired; it is a guess where several could.
 */
/**
 * Did a `FOR UPDATE NOWAIT` find the row already locked?
 *
 * `55P03` is `lock_not_available`, and it is **an answer rather than a failure**
 * — the same reading `violatesConstraint` exists for, one SQLSTATE along. A
 * claimant that asks for the queue lock and is told somebody else has it should
 * back off, which is exactly what it does when told `busy`.
 *
 * By code and not by name, because unlike 23505 there is only one thing this can
 * mean at the one place that asks for it: src/store/pg-jobs.ts § `claim` is the
 * only `NOWAIT` in the repo. Note that `55P03` is already in `TRANSIENT_CODES`
 * above, which is the same judgement made for retries; this is the caller-facing
 * half of it.
 */
export function lockUnavailable(err: unknown): boolean {
  return chainOf(err).some((link) => sqlstateOf(link) === "55P03");
}

export function violatesConstraint(err: unknown, constraint: string): boolean {
  return chainOf(err).some(
    (link) =>
      sqlstateOf(link) === "23505" &&
      (link as { constraint?: unknown }).constraint === constraint,
  );
}

/** Did a named CHECK constraint refuse the value? See `violatesConstraint`. */
export function violatesCheckConstraint(err: unknown, constraint: string): boolean {
  return chainOf(err).some(
    (link) =>
      sqlstateOf(link) === "23514" &&
      (link as { constraint?: unknown }).constraint === constraint,
  );
}

/**
 * **Did a named foreign key refuse the write?** The third sibling, and the same
 * reading as `violatesConstraint`: over up to four links in the `cause` chain,
 * using `chainOf`, and by name.
 *
 * By name matters more here than anywhere. `23503` is raised from **both ends**
 * of a key — deleting a row something still points at, and writing a row that
 * points at nothing — and `comments` alone carries two of them:
 * `comments_criterion_fk` refusing is an answer a referee can act on, and
 * `comments_identity_fk` refusing means the comment names no stored block
 * identity and remains a failure (src/store/pg-comments.ts § `create`). Catching
 * the code would turn the second into the first's sentence.
 *
 * **It has to be asked before the guard**, inside the store method: once
 * `scrubDbError` has run, the SQLSTATE survives as `code` and the constraint
 * name is only in the log line.
 */
export function violatesForeignKey(err: unknown, constraint: string): boolean {
  return chainOf(err).some(
    (link) =>
      sqlstateOf(link) === "23503" &&
      (link as { constraint?: unknown }).constraint === constraint,
  );
}

/**
 * Whether waiting and asking again could plausibly give a different answer.
 *
 * Asked of the **whole chain**, not of the outermost error. Drizzle's wrapper
 * carries neither a SQLSTATE nor an errno: a connection that dropped mid-query
 * looks like nothing at all from the top, and would have been called permanent.
 */
function isTransient(chain: readonly unknown[]): boolean {
  return chain.some((link) => {
    const sqlstate = sqlstateOf(link);
    if (sqlstate) {
      return TRANSIENT_CODES.has(sqlstate) || TRANSIENT_CLASSES.has(sqlstate.slice(0, 2));
    }
    const code = (link as { code?: unknown }).code;
    return typeof code === "string" && TRANSIENT_ERRNOS.has(code);
  });
}

/**
 * A class name, if it is one, and nothing otherwise.
 *
 * `err.name` is writable, so this is not free — a thrower can put anything
 * there. The pattern is what makes it a field rather than free text: an
 * identifier-shaped name goes to the log, a sentence does not.
 */
function classNameOf(err: unknown): string | undefined {
  /* Optional, because `throw null` and `throw undefined` are legal and this
     runs inside a `catch` — see `mayPassThrough`. */
  const name = (err as { name?: unknown } | null | undefined)?.name;
  return typeof name === "string" && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(name) ? name : undefined;
}

/**
 * The frames, without the lines that carry the message.
 *
 * A `stack` begins with the whole message, and that half of it is the whole
 * problem. Keeping the frames costs nothing and is what makes a scrubbed error
 * still worth reading: it points at the query that failed. The cutting is
 * src/monitoring-scrub.ts § `frameLines`: until 2027-01-01 this took everything
 * from the first line beginning "at", which a line of a quoted value can do too.
 */
function framesOf(err: unknown): string | undefined {
  const frames = err instanceof Error ? frameLines(err) : [];
  return frames.length === 0 ? undefined : frames.join("\n");
}

/**
 * **The mark on an error this file has already replaced.**
 *
 * A guarded store that calls another guarded store is an ordinary shape — the
 * shelf store asks the article reader for a `LibraryEntry` (pg-shelf.ts §
 * `entryFor`), and the reader asks the reader-profile store for the profile
 * (pg.ts). Once every adapter is wrapped at its own export, one failed query
 * crosses two *different* wrappers, and the early return in `guardDbStore` — an
 * identity check on one object — cannot see that.
 *
 * Untreated, the second wrapper scrubs the first one's output: two
 * `database call failed` lines for one rejected query, and the second has lost
 * the `table` and the `routine` and reports `errorType: "StoreFailure"`, naming
 * our own wrapper as the thing that failed. Measured, not reasoned about, with a
 * non-uuid owner against the local database on 2026-09-03:
 *
 *     where: "reader.listArticles"  sqlstate: 22P02  routine: string_to_uuid
 *     where: "shelf.patch"          sqlstate: 22P02  errorType: "StoreFailure"
 *
 * So an error this file produced is on the allowlist below. It is the one entry
 * that needs no judgement: its message is a constant from src/messages.ts, its
 * stack is frames only, and the SQLSTATE the routes read is already copied onto
 * it. It is the same reasoning as the early return, applied at the other end —
 * tests/store-guard-idempotent.test.ts holds both.
 *
 * A symbol rather than `err.name === "StoreFailure"`, because `name` is writable
 * and a thrower could set it by accident.
 *
 * ## What this mark does and does not promise, since the first draft overclaimed
 *
 * It said *"this mark can only be put here"*, and that is **false**:
 * `Symbol.for` is a process-global registry, so any code in this process can
 * look the key up and plant it. GPT Sol demonstrated it, 2026-09-03, planting
 * both this and `GUARDED` without touching the repo and getting a raw error with
 * its stack straight through.
 *
 * **`Symbol.for` is still the right primitive, and the reason is module
 * duplication rather than security.** A private `WeakSet` would be unforgeable
 * and would break the moment this module exists twice — which is not
 * hypothetical here: a dev-server reload makes a second live copy of every
 * server module, and that duplication is the entire subject of
 * `tests/store-fs-write-chains.test.ts`. Under a `WeakSet` a store guarded by
 * copy A would be re-wrapped by copy B, which is exactly the double-diagnostic
 * bug the early return in `guardDbStore` was written to remove. A registry
 * symbol survives duplication; private state does not.
 *
 * So the honest statement is: **this mark defends against accident, not against
 * hostile code in our own process** — and against hostile code in our own
 * process there is nothing to defend, since it could read the article directly.
 * What *was* worth fixing is the check below, which used `in` and therefore
 * accepted a mark **inherited from a prototype**. It now asks for an own
 * property, so a class whose prototype happens to carry the key cannot launder
 * every instance through the boundary.
 *
 * ## And the freeze, which is what the check can actually rest on
 *
 * The mark says *this file made this*. It cannot say *and nothing has touched
 * it since*, and that second half is the one the pass-through needs: a guarded
 * outer store that caught a guarded inner store's error and hung a field on it
 * — which is exactly the shape Drizzle's `params` take — would still be
 * carrying the mark. So `scrubDbError` freezes what it builds and the check
 * asks `Object.isFrozen` as well.
 *
 * **This is a defence against accident, not against forgery**, and the
 * paragraph above is right that forgery is not worth defending against. The
 * accident is worth it: nothing in `src/` mutates a caught error today, and the
 * cost of the freeze is that a future caller which tried would get a
 * `TypeError` out of its own `catch` rather than a sentinel in a response body.
 */
const SCRUBBED = Symbol.for("spideryarn.scrubbedDbError");

/**
 * **Is this an error this file made, that nothing has touched since?**
 *
 * Both halves are load-bearing, and each was a way through until 2026-09-03:
 *
 * - `carriesMark`, which asks for an **own** property, because `SCRUBBED in err`
 *   walks the prototype chain — so `Object.create(scrubbedError)` inherits the
 *   mark and can put its own `message` over the top, no forgery required. Two
 *   agents found that hole independently on 2026-09-03 and fixed it the same
 *   way; `carriesMark` is the one that landed.
 * - `Object.isFrozen`, because the mark alone says only *this was scrubbed
 *   once*. A guarded outer store that caught an inner store's scrubbed error
 *   and rewrote its `message` — or hung an enumerable field on it, which is
 *   exactly how Drizzle's `params` reach a response body — would still be
 *   carrying the mark. `scrubDbError` freezes what it builds, so the assertion
 *   here is the one this file actually needs to make.
 */
function alreadyScrubbed(err: unknown): boolean {
  return carriesMark(err, SCRUBBED) && Object.isFrozen(err);
}

/** The mark, as an **own** property — never inherited. See `SCRUBBED`. */
function carriesMark(value: unknown, mark: symbol): boolean {
  return (
    value !== null &&
    typeof value === "object" &&
    Object.prototype.hasOwnProperty.call(value, mark)
  );
}

/** May this error go out as it is? See the header — it is an allowlist. */
function mayPassThrough(err: unknown): boolean {
  /* Something this file already scrubbed, coming back through a second guard —
     see `SCRUBBED` above. It is safe by construction and its diagnostic has
     been written, so passing it keeps one failure to one log line. */
  if (alreadyScrubbed(err)) return true;
  if (err instanceof ChatConflict) return true;
  /* The checkpoint store refusing its own arguments — a bad key, the wrong
     slug, a value that will not serialise. None of these reached the database,
     so scrubbing them would blame it for a wiring bug and drop the sentence
     saying which rule was broken. src/store/checkpoints.ts. */
  if (err instanceof CheckpointRequestError) return true;
  if (err instanceof StaleAttemptError) return true;
  if (err instanceof IllegalTransition) return true;
  /* A step's product refused before the commit ever opened a transaction —
     `checkProduct` in src/store/session.ts. Its message names a step and the
     artefact kinds it declared, both closed unions of ours. See the header. */
  if (err instanceof ProductRefused) return true;
  /* **Optional, because `throw null` and `throw undefined` are legal**, and a
     bare `.status` on either raised `TypeError: Cannot read properties of null
     (reading 'status')` from inside the scrubber until 2026-09-03 — the same
     shape of failure `sqlstateOf` documents above, and with the same result:
     the classification, the `[db-*]` code and the diagnostic line all gone,
     while a test asking only "is the sentinel absent" stays green because a
     crash removes it perfectly. Found by GPT Sol; tests/db-error-scrub.test.ts
     asserts the sentence. */
  return typeof (err as { status?: unknown } | null | undefined)?.status === "number";
}

/**
 * Whatever the store threw, as something safe to send, log and store.
 *
 * **Deliberately not exported.** A translate-this-error function on offer is a
 * function somebody calls at the fourth site and forgets at the fifth, which is
 * the habit this file replaces. The only way to use it is to wrap the store.
 */
function scrubDbError(where: string, err: unknown): unknown {
  if (mayPassThrough(err)) return err;

  const chain = chainOf(err);
  /* The SQLSTATE lives on the `pg` error underneath Drizzle's wrapper, so it is
     found by walking rather than by reading the error that was thrown. */
  const driver = chain.find((link) => sqlstateOf(link) !== undefined);
  const sqlstate = sqlstateOf(driver);
  const failure = isTransient(chain) ? STORAGE_BUSY : STORAGE_FAILED;

  const scrubbed = new Error(failure.message);
  scrubbed.name = "StoreFailure";
  /* Non-enumerable, so nothing that serialises an error — the log's own
     `safeError`, a JSON response — can see it or carry it anywhere. */
  Object.defineProperty(scrubbed, SCRUBBED, { value: true, enumerable: false });
  const frames = framesOf(err);
  /* `defineProperty` rather than `scrubbed.stack = …`, and it is not style.
     V8 gives an `Error` an own *accessor* `stack`, and `Object.freeze` below
     makes an accessor non-configurable while leaving its **setter working** —
     so a plain assignment would leave `stack` the one field of a frozen error
     somebody could still rewrite. Probed on node 26, 2026-09-03. Reading
     `scrubbed.stack` first is what keeps the no-frames case (the scrubber's own
     frames, whose message line is our constant) rather than dropping it. */
  Object.defineProperty(scrubbed, "stack", {
    value: frames ? `${scrubbed.name}: ${scrubbed.message}\n${frames}` : scrubbed.stack,
    writable: false,
    enumerable: false,
    configurable: false,
  });
  /* Only when it is a SQLSTATE. `err.code` on a `pg` connection failure can be
     `ENOENT` (a unix socket that is not there), and src/routes.ts reads exactly
     that value to answer 404 — so copying it blindly would turn "the database
     is down" into "no such article". */
  if (sqlstate) Object.assign(scrubbed, { code: sqlstate });

  /* The diagnostics, as fields, from the one place that still has them. Every
     value here is chosen by Postgres or by our own schema — a SQLSTATE, a
     constraint name, a table name, the C function that raised it. Deliberately
     absent: `message`, `detail`, `hint`, `where`, `internalQuery`, `params`. */
  const d = (driver ?? {}) as Record<string, unknown>;
  logger.error(
    {
      where,
      sqlstate,
      errorType: classNameOf(err),
      driverType: driver === undefined ? undefined : classNameOf(driver),
      table: typeof d.table === "string" ? d.table : undefined,
      constraint: typeof d.constraint === "string" ? d.constraint : undefined,
      column: typeof d.column === "string" ? d.column : undefined,
      routine: typeof d.routine === "string" ? d.routine : undefined,
      transient: failure === STORAGE_BUSY,
    },
    "database call failed",
  );

  /* **Last, and after everything is on it.** The mark above says "this file
     made this"; the freeze is what lets `alreadyScrubbed` also say "and nothing
     has changed it since", which is the claim the pass-through at the top of
     `mayPassThrough` actually rests on. Nothing downstream mutates a store's
     error — `safeError` (src/log.ts) and `sanitise` (src/monitoring-scrub.ts)
     both copy — so the cost is only that a future caller which tried would get
     a `TypeError` out of its own `catch` block. That is the loud failure, and
     it is the one we want: the quiet version is a sentinel in a response body.
     tests/store-guard-idempotent.test.ts. */
  return Object.freeze(scrubbed);
}

/**
 * The mark a guarded store carries, and the question a test can ask of it.
 *
 * **Why a brand rather than a grep.** The rule this file is about — every
 * Postgres store is wrapped — was kept by three call sites and broken by three
 * others, and the three that broke it looked exactly like ordinary code. A
 * source scan can say "this file mentions `guardDbStore`"; only the object
 * itself can say "I am wrapped". `tests/store-guarded.test.ts` asks the objects.
 *
 * Non-enumerable and a symbol, so nothing that walks a store's properties — the
 * wrapper below included — can see it or copy it by accident.
 */
const GUARDED = Symbol.for("spideryarn.guardedDbStore");

/** Whether this object came out of `guardDbStore`, and under what name. */
export function isGuardedStore(store: unknown): string | undefined {
  /* An **own** property, never an inherited one — see `SCRUBBED` above for why
     that distinction is the half of this worth defending. A store whose
     prototype carried the key would otherwise report every instance as guarded
     and `guardDbStore` would hand each one straight back unwrapped. */
  if (!carriesMark(store, GUARDED)) return undefined;
  const mark = (store as Record<symbol, unknown>)[GUARDED];
  return typeof mark === "string" ? mark : undefined;
}

/**
 * A store whose methods cannot leak, whatever they throw.
 *
 * Wrapping the object rather than each method is the point. A guard you have to
 * remember to apply is a guard that is missing from the method somebody adds
 * next year, and this migration has a written history of exactly that
 * (docs/plans/260826m-simplification-audit.md, Rule 1: *grep the genre, not the list*).
 *
 * The two casts inside are the price of doing it once: the wrapper has to take
 * every method shape in `contracts.ts` at the same time, so it is written
 * against `(...args: unknown[])` and cast back to `T` on the way out, which is
 * what keeps the caller's types exact. The alternative is one wrapper per
 * store, which is five copies of the same six lines and five chances to forget.
 *
 * ## Wrapping an already-wrapped store hands the same object back
 *
 * **And that is a rule with a bug behind it, not an optimisation.** Until
 * 2026-09-03 this function wrapped whatever it was given, so a store guarded at
 * both ends turned one rejected call into **two** `database call failed` lines:
 * the inner one carrying the real SQLSTATE, table and constraint, and an outer
 * one carrying none of them and reporting `errorType: "StoreFailure"` — a log
 * line that says the database failed and names our own wrapper as the thing
 * that failed.
 *
 * **And the caller saw it too, which is the half we first got wrong.** The
 * SQLSTATE does survive both layers — it is copied onto the scrubbed error as
 * `code`, so the 404/409 mapping in
 * docs/postmortems/260901d-a-409-and-a-404-arrived-as-500.md was never at risk
 * — and that is what made this look cosmetic. An **errno** does not survive,
 * and deliberately never did: `scrubDbError` copies `code` only when it is a
 * SQLSTATE, because an `ENOENT` would otherwise become a 404. So a second
 * scrub saw nothing transient left and turned `STORAGE_BUSY` ("wait a few
 * seconds") into `STORAGE_FAILED` ("a bug; trying again will not help"), which
 * src/jobs.ts persists as `bug` and which takes the Retry button off the
 * reader's card. Measured by GPT Sol on the parent commit, 2026-09-03.
 *
 * **Two things stop it today, and they are not symmetric** — which is worth
 * knowing before anybody "simplifies" one of them away. Measured by disabling
 * each in turn against `tests/store-guard-idempotent.test.ts`, 2026-09-03:
 *
 * - The **`SCRUBBED` mark** on the error covers both shapes on its own. Take it
 *   away and the two-different-guarded-stores test goes red; the early return
 *   cannot see that shape, because it is an identity check on one object.
 * - This **early return** covers only the same-object shape, so taking it away
 *   leaves both errno tests green. What it uniquely buys is the object itself:
 *   the caller keeps the very same store, so there is no second wrapper layer
 *   and the inner seam's name survives on the mark. That is the one test that
 *   goes red without it.
 *
 * So the mark is the load-bearing half and this is the narrower belt. Both stay.
 *
 * The docstring below the mark used to say *"so wrapping a wrapped store stays
 * harmless"*. It meant only that the wrapper's own `Object.entries` loop cannot
 * see the non-enumerable mark and so cannot copy it — and it was read as a
 * general guarantee twice on the day
 * docs/plans/260903f-delete-the-spideryarn-store-flag-and-the-filesystem-store.md
 * was written, once by that plan and once by a reviewer. It now says what it
 * means.
 *
 * **The inner name wins**, because it is the more specific one: a store guarded
 * where it is built knows which adapter it is, and a store guarded again where
 * it is selected only knows which seam asked for it.
 * `tests/store-guard-idempotent.test.ts`.
 */
export function guardDbStore<T extends object>(what: string, store: T): T {
  /* Already guarded — hand it straight back. See the docstring above: a second
     wrapper writes a second, degraded `database call failed` line, and it would
     downgrade an errno-transient failure to a permanent one — `STORAGE_BUSY` to
     `STORAGE_FAILED`, and the reader's Retry button with it. The `SCRUBBED`
     mark stops that too, and stops it in the shape this cannot reach; what only
     this can do is hand back the same object, so the inner seam's name lives. */
  if (isGuardedStore(store) !== undefined) return store;

  const guarded: Record<string, unknown> = {};
  /* The mark `isGuardedStore` reads. Non-enumerable so that nothing which walks
     a store's properties — `Object.entries`, this function's own loop included
     — can see it or copy it by accident. That is the *only* thing its
     non-enumerability buys; it is not what makes double wrapping safe, which is
     the early return above. A symbol rather than a string key for the same
     reason. */
  Object.defineProperty(guarded, GUARDED, { value: what, enumerable: false });
  let wrapped = 0;
  for (const [key, value] of Object.entries(store)) {
    if (typeof value !== "function") {
      guarded[key] = value;
      continue;
    }
    wrapped += 1;
    const call = (value as (...args: unknown[]) => unknown).bind(store);
    const where = `${what}.${key}`;
    guarded[key] = (...args: unknown[]): unknown => {
      try {
        const result = call(...args);
        /* `.then(undefined, …)` rather than `.catch(…)`, so a store that
           returns a thenable which is not a `Promise` still works. Sync throws
           are caught by the `try`, which is not redundant: a store method may
           validate its arguments before it ever awaits. */
        return result instanceof Object && typeof (result as Promise<unknown>).then === "function"
          ? (result as Promise<unknown>).then(undefined, (err: unknown) => {
              throw scrubDbError(where, err);
            })
          : result;
      } catch (err) {
        throw scrubDbError(where, err);
      }
    };
  }
  /* `Object.entries` sees **own enumerable** properties, and a class's methods
     are neither — they live on the prototype. So a store written as a `class`
     instead of an object literal would come back through here with every method
     missing, and the guard would report success having wrapped nothing. Every
     store is a literal today; this is the line that makes tomorrow's class a
     loud failure at boot rather than a `TypeError` on one route.
     docs/reusable/silent-success.md. */
  if (wrapped === 0) {
    throw new Error(
      `guardDbStore found no methods on ${what}. If it is a class instance, its methods are on the ` +
        "prototype, where Object.entries cannot see them — and an unguarded store can put the " +
        "article into a 500. See src/store/db-errors.ts.",
    );
  }
  return guarded as T;
}

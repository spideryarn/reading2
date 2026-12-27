/**
 * The shelf we already had, painted while the live one is fetched.
 *
 * `apiFetch` has been saving every `GET /api/library` body to IndexedDB since
 * 2026-08-27 ([offline-store.ts](./offline-store.ts)), and until now it read
 * one back **only when the transport failed**. So a reader on a perfectly good
 * connection, opening the homepage for the tenth time, still watched a blank
 * page for as long as the serverless cold start took — and then got
 * *"Reading the shelf…"*, which is the thing Greg actually noticed:
 *
 * > it was the delay "Reading the shelf" for a logged-in user with fewer than a
 * > dozen articles that I noticed most.
 * >
 * > — Greg, 2026-09-03
 *
 * This module is the read half of stale-while-revalidate: hand `useShelf` the
 * saved copy so it has something to draw, and let the live answer replace it.
 * See docs/plans/260903g-faster-shelf-load-and-tidier-homepage-controls.md
 * § Stage 5 for the contract this is half of; the other half — which of the two
 * answers wins — is the `issued`/`settled` pair in [useShelf.ts](../useShelf.ts)
 * and cannot live here.
 *
 * ## Deliberately not `onlyWhatWeHave`
 *
 * The offline path filters the saved shelf down to the articles whose prose is
 * still held locally, because offline every card is a promise and one that opens
 * to an error is a promise broken. **That is exactly wrong here.** We are online
 * — the live answer is in flight as this is read — so an article whose blocks
 * happened to be evicted is still perfectly openable, and filtering it out would
 * make cards vanish and then reappear a moment later. Online, the cache is a
 * *head start*; offline it is *everything we have*, and the two want different
 * answers. GPT Sol agreed when the plan was reviewed.
 *
 * ## And it is stale, which is the price
 *
 * A rename or an archive patches the React list, not the saved body — so the
 * first paint after either can show the old title, or a card the reader deleted,
 * for as long as the live answer takes. Counts and order can jump for the same
 * reason. That is accepted rather than overlooked: renames are cosmetic. Said
 * out loud in the plan too, because "it flickered an old title at me" should be
 * a known price and not a bug report.
 *
 * ## "Delete is archive, so nothing here can lose anything" — no longer true
 *
 * That sentence stood here until 2026-09-07 and was the whole reason staleness
 * was cheap: every card named something that still existed, so the worst a
 * stale one could do was be out of date about it. `DELETE /api/library/:slug`
 * ends that (docs/plans/260906h-delete-an-article-permanently.md). A card
 * painted from a body saved before a delete names an article that is **gone**,
 * and it opens a 404 — which, per `offline-store.ts` § `invalidate`, looks
 * exactly like a delete that failed.
 *
 * `forgetCachedReader` below is the answer, and it is deliberately blunt: the
 * one control that destroys an article calls it on a confirmed deletion and
 * retires this reader's whole cached set, rather than trying to name the seven
 * or eight prefixes an article's data is spread across. Per-article
 * invalidation can replace it later; nothing here may go on promising an
 * article that has been destroyed.
 */
import { publishedYearOf, type LibraryEntry } from "../../types.js";
import { forgetUser, lastKnownUser, readCached } from "./offline-store.js";
import { viewAsNonce } from "./view-as.js";

/**
 * **Whose drawer this is, asked now** — for a caller that is about to do
 * something long and must not ask again afterwards.
 *
 * A re-export with a name that says *when*, rather than a second import of
 * `lastKnownUser` at a call site that has no other business in the offline
 * store. `DeletePermanently` reads it before it sends its DELETE, because the
 * same lookup made after the round trip can have moved on to a different reader
 * — see `forgetCachedReader` below.
 *
 * An id. It selects a drawer and authorises nothing.
 */
export function cachedReaderNow(): string | null {
  return lastKnownUser();
}

/**
 * Throw away **everything** this device has cached for one reader.
 *
 * For the one caller that has destroyed something for good — `DeletePermanently`
 * in [Metadata.tsx](../Metadata.tsx). Invalidating `/api/library` and
 * `/api/article/<slug>` is not enough: metadata, comments, chat, search,
 * glossary and illustrated are all cacheable too (`api.ts` § `cacheable`), and
 * any one of them left behind is this app telling a reader that an article they
 * destroyed is still here.
 *
 * ## The reader is an argument, and it used to be a lookup
 *
 * This called `lastKnownUser()` itself, which meant *whoever is signed in by the
 * time the delete has settled* — and a direct A→B sign-in landing in that window
 * (`rememberUser(B)` with no `forgetUser(A)`, because that only runs on a null
 * session) emptied **B's** drawer while leaving A's holding a card for an
 * article that no longer exists. Two failures out of one line: B loses a head
 * start they did not need to lose, and A comes back to a shelf that paints a
 * card which opens a 404 — the thing this module says at the top nothing here
 * may go on doing. GPT Sol found it reviewing the built control, 2026-09-08.
 *
 * So the caller captures the reader **before** it starts, and hands it in. The
 * honest limit, said out loud: that capture is still a lookup of its own rather
 * than the `owner` that travelled with the token `apiFetch` actually used
 * (`api.ts` § `Credential`), so it narrows the window from a whole round trip to
 * the moment before one rather than closing it. Closing it would mean letting a
 * caller pass a credential into `apiFetch`, which that file deliberately does
 * not allow.
 *
 * **Never throws.** `forgetUser` already gives up quietly where IndexedDB is
 * missing or refuses (a private window, Node), and a cache we could not clear
 * must not stop the reader being taken to their library — the delete has
 * happened either way, and the live answer is one request behind.
 *
 * `null` — nobody was signed in — is not an error: there is no drawer to empty
 * and this does nothing.
 */
export async function forgetCachedReader(reader: string | null): Promise<void> {
  if (!reader) return;
  try {
    await forgetUser(reader);
  } catch {
    /* Deliberately swallowed — see above. */
  }
}

/** The one URL this module is about. Kept in step with `useShelf`'s own fetch. */
const SHELF_URL = "/api/library";

/**
 * The saved shelf for this reader, or `null` if there isn't a usable one.
 *
 * Never throws and never rejects: this is an optimisation, and an optimisation
 * that can break the homepage is not one. `readCached` already swallows
 * everything IndexedDB can do (missing in Node, throwing in a Safari private
 * window), and the validation below turns anything surprising into `null`.
 */
export async function readCachedShelf(readerId: string | null): Promise<LibraryEntry[] | null> {
  /* `readerId` is the administrator in a tab viewing as another reader, and
     their saved shelf must not be drawn as the subject's for a frame (plan
     261019n § Part 3, Client 3). */
  if (!readerId || viewAsNonce() !== null) return null;
  try {
    const saved = await readCached(SHELF_URL, readerId);
    if (!saved) return null;
    return shelfFromCachedBody(saved.body);
  } catch {
    return null;
  }
}

/**
 * The entries inside a saved body, or `null` if it is not a shape we can draw.
 *
 * **This is the check that stops an old deployment crashing today's homepage.**
 * The body comes back off IndexedDB as `unknown` and it was written by whatever
 * version of the app was deployed on the day it was saved — a month ago, or
 * before a field existed. Until now that risk lived only on the offline path,
 * where a reader with no network was already having a bad time; this stage runs
 * the same body through the same components on **every repeat visit**, so an
 * entry missing `words` would take the whole shelf down with
 * `entry.words.toLocaleString is not a function` (ShelfEntry.tsx).
 *
 * So: every field the card and the table actually read is checked, and one bad
 * entry discards the whole body rather than being dropped on its own. A shelf
 * silently missing an article is the failure mode this app writes postmortems
 * about; a shelf that simply loads a beat later is not a failure at all.
 * `null` means *paint nothing yet*, which is precisely where we were before.
 */
export function shelfFromCachedBody(body: unknown): LibraryEntry[] | null {
  const current = withRenamedFields(body);
  if (!isRecord(current)) return null;
  const { articles } = current;
  if (!Array.isArray(articles)) return null;
  if (!articles.every(isDrawableEntry)) return null;
  /* A saved response from before tags existed is valid, but from this boundary
     onward a LibraryEntry has today's shape. Normalize once instead of making
     every shelf consumer remember the historical optionality. */
  return articles.map((entry) => {
    /* The write strips `readBand` (§ `withoutReadBands`), so no kept body
       should have one; stripping on the way out too means a body saved by
       anything else still cannot replay yesterday's progress. */
    const saved = entry as Record<string, unknown> & { tags?: LibraryEntry["tags"] };
    const { readBand: _band, ...rest } = saved;
    return { ...rest, tags: saved.tags ?? [] };
  }) as LibraryEntry[];
}

/**
 * **A saved shelf in today's words**: `has.tweets`, the thread's flag until
 * 2026-12-27, read as `has.thread` (plan
 * docs/plans/261227e-finish-three-renames-thread-dig-deeper-bibliography-tool.md,
 * GPT Sol's F3). Without it every shelf saved before the rename fails
 * `isDrawableEntry`, and the first visit after the deploy waits on a blank page.
 *
 * Asked wherever a saved shelf is read: `shelfFromCachedBody` above, and the
 * offline answer (api.ts § `onlyWhatWeHave`'s caller). Never on a live answer.
 */
export function withRenamedFields(body: unknown): unknown {
  if (!isRecord(body) || !Array.isArray(body.articles)) return body;
  return {
    ...body,
    articles: body.articles.map((entry: unknown) => {
      if (!isRecord(entry) || !isRecord(entry.has) || !("tweets" in entry.has)) return entry;
      const { tweets, ...has } = entry.has;
      return { ...entry, has: { thread: tweets, ...has } };
    }),
  };
}

/**
 * **A shelf body as it may be kept: with no read-so-far bands.** The band is
 * worked out on the server from the owner's reading as of that answer (plan
 * 261025l), and a kept copy is painted before the next answer arrives, and is
 * all there is offline. A day-old pie saying "about half" over an article
 * finished since is the pie lying, so a kept shelf draws none and the live
 * answer draws them. The one place a `/api/library` body is written to the
 * cache calls this (api.ts § the copy), and the reads strip it again
 * (api.ts § stale-first, `shelfFromCachedBody`) whatever wrote the body.
 */
export function withoutReadBands(body: unknown): unknown {
  if (!isRecord(body) || !Array.isArray(body.articles)) return body;
  return {
    ...body,
    articles: body.articles.map((entry: unknown) => {
      if (!isRecord(entry) || !("readBand" in entry)) return entry;
      const { readBand: _band, ...rest } = entry;
      return rest;
    }),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Present and a string. */
const str = (v: unknown): boolean => typeof v === "string";
/** A real number — `NaN` and `Infinity` both print as themselves on a card. */
const num = (v: unknown): boolean => typeof v === "number" && Number.isFinite(v);
/** Absent, or the right type. Optional fields are still fields somebody renders. */
const maybe = (v: unknown, is: (x: unknown) => boolean): boolean => v === undefined || is(v);

/**
 * Everything `ShelfEntry.tsx` and `library-columns.tsx` read off one entry.
 *
 * Derived by reading both files rather than by copying `LibraryEntry`, because
 * the compiler cannot help at this seam and the question is not "is this the
 * current type" but "will drawing this throw". A field the type has gained
 * since the body was saved matters only if something renders it.
 */
function isDrawableEntry(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const e = value;
  const has = e.has;
  return (
    str(e.slug) &&
    str(e.title) &&
    str(e.addedAt) &&
    num(e.words) &&
    num(e.minutes) &&
    num(e.blocks) &&
    num(e.parts) &&
    num(e.sections) &&
    num(e.comments) &&
    num(e.opens) &&
    isRecord(has) &&
    typeof has.arc === "boolean" &&
    typeof has.thread === "boolean" &&
    typeof has.glossary === "boolean" &&
    typeof e.sourceReusable === "boolean" &&
    maybe(e.byline, str) &&
    /* Plan 261003d: absent on a body saved before tags existed, read as none. */
    maybe(e.tags, (v) => Array.isArray(v) && v.every(str)) &&
    maybe(e.siteName, str) &&
    maybe(e.url, str) &&
    maybe(e.gist, str) &&
    /* Absent on a body saved before 2026-10-02; voice.ts § `gistVoice` draws
       that in the app's face rather than refusing the whole shelf over it. */
    maybe(e.gistVoice, (v) => v === "ai" || v === "author") &&
    maybe(e.lastOpenedAt, str) &&
    /* Absent on most entries, and on every body saved before plan 261003m. */
    maybe(e.publishedAt, str) &&
    /* A whole year inside the column's own bounds, or not a shelf (plan 261004h). */
    maybe(e.publishedYear, (v) => publishedYearOf(v) !== undefined) &&
    maybe(e.archivedAt, str) &&
    maybe(e.fixture, (v) => typeof v === "boolean") &&
    maybe(e.titleOverridden, (v) => typeof v === "boolean") &&
    maybe(e.visibility, (v) => v === "public") &&
    maybe(e.privateLinkOn, (v) => typeof v === "boolean")
  );
}

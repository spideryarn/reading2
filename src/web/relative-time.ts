/**
 * `3 days ago` — a timestamp said the way a reader thinks about it.
 *
 * Greg asked for these on 2026-08-26, and they are worth more than an absolute
 * date on exactly the fields the shelf sorts by: *when did I last open this* is
 * a question about distance from now, and "20 Aug 2026" makes you do the
 * subtraction yourself.
 *
 * **Relative only while it is still relative.** Past about a month, "43 days
 * ago" is worse than the date — nobody counts in days at that range — so it
 * hands back to an absolute date. That switch is the one decision in here.
 *
 * The exact time is never lost: everything that prints one of these keeps the
 * full timestamp in a tooltip or a `title`.
 *
 * Pure, and takes `now` as an argument, because a function that reads the clock
 * is a function nothing can test.
 *
 * The client's one relative-time formatter, paired with `useNow` for the clock
 * — web-client.md#shared-code-client. (Metadata.tsx had a private `ago` until
 * 2026-10-04; its `whenSaid` now puts "on" before this file's date.)
 */

import { publishedYearOf } from "../types.js";

/** How far past which a date reads better as a date. */
const ABSOLUTE_AFTER_DAYS = 30;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * `numeric: "auto"` is what turns -1 day into "yesterday" rather than "1 day
 * ago". It is the only reason to use `Intl.RelativeTimeFormat` over arithmetic
 * and a string, and it is also the reason this cannot be tested against exact
 * English: a different locale says something else, correctly.
 */
const relative = {
  long: new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }),
  /* `3d ago`, `3h ago` — Greg's own examples for the changelog, 2026-09-30,
     and the form that fits its contents list's fixed-width date column.
     **English, not the viewer's locale**, unlike `long`: locales are free to
     have no narrow form, and `en-GB` — Greg's own — says "3 days ago" and
     "3 hr ago", which neither matches what he asked for nor fits the column.
     The page it is for is written in English anyway. GPT Sol, 2026-09-30. */
  narrow: new Intl.RelativeTimeFormat("en", { numeric: "auto", style: "narrow" }),
};

export type RelativeStyle = keyof typeof relative;

/** `12 Aug 2026`. */
function absolute(t: number): string {
  return new Date(t).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/**
 * How long ago, or the date if that is too long ago.
 *
 * `undefined` for absent and for unparseable alike — the two are the same thing
 * to a reader, and collapsing them here means no caller has to check for `NaN`.
 * That matters more than it looks: `Date.parse("soon")` is `NaN`, `NaN` in a
 * comparison is `false` in both directions, and a sort built on it silently
 * does nothing.
 */
export function timeAgo(iso: string | undefined, now: number): string | undefined {
  const ago = relativeAgo(iso, now);
  if (ago !== undefined || !iso) return ago;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? undefined : absolute(t);
}

/**
 * `timeAgo`'s relative half: `undefined` past the threshold, where `timeAgo`
 * would hand back a date.
 *
 * For a caller whose absolute date is not `timeAgo`'s. The changelog's is UTC,
 * so that a release's date does not depend on who is reading it
 * (ChangelogPage.tsx § `formatVersionStamp`), where `timeAgo`'s is the viewer's
 * own zone. Exposing the threshold as an absence keeps it decided in one place.
 */
export function relativeAgo(
  iso: string | undefined,
  now: number,
  style: RelativeStyle = "long",
): string | undefined {
  if (!iso) return undefined;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return undefined;

  /* A timestamp in the future is a clock disagreeing with itself — the server's
     against the browser's — not a fact about the article. Clamped rather than
     rendered, because "in 4 seconds" next to an article you just opened reads
     as a bug in a way that "just now" does not. */
  const ago = Math.max(0, now - t);
  const format = relative[style];

  if (ago < MINUTE) return "just now";
  if (ago < HOUR) return format.format(-Math.round(ago / MINUTE), "minute");
  if (ago < DAY) return format.format(-Math.round(ago / HOUR), "hour");
  if (ago < ABSOLUTE_AFTER_DAYS * DAY) return format.format(-Math.round(ago / DAY), "day");
  return undefined;
}

/** `25 Aug 2026` for an instant — the day alone, where the hour is noise (*"by OpenAlex's count on …"*). */
export function dayOf(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? undefined : absolute(t);
}

/** `25 Aug 2026, 14:02` — where precision is the point, and the tooltip has room. */
export function exactly(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const t = Date.parse(iso);
  return Number.isNaN(t)
    ? undefined
    : new Date(t).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/**
 * **A calendar day somebody else stated**, as a number to sort on and the words
 * to print — `{ t, label: "12 Mar 2024" }` — or `undefined` when the string
 * does not start with a real day.
 *
 * For `LibraryEntry.publishedAt`, the publisher's own ISO string. Unlike every
 * other date in this file it is **not an instant**: the day in the publisher's
 * own frame is the whole content (src/db/schema.ts § `publishedAt`). So only
 * the first ten characters are read, and both halves are built in UTC from
 * them — `Date.parse` on the whole string would turn 23:30 on the 11th at
 * UTC-5 into the 12th, order two pieces published on one day by their time of
 * day, and print a different day to a reader in another zone.
 *
 * One function for the number and the words, so the order the shelf is in and
 * the date a card prints cannot disagree about what counts as a date.
 */
export function calendarDay(iso: string | undefined): { t: number; label: string } | undefined {
  const day = /^(\d{4}-\d{2}-\d{2})(?:$|T)/.exec(iso ?? "")?.[1];
  if (!day) return undefined;
  /* The day alone, at UTC midnight — the check src/extract.ts §
     `publicationDate` makes when it writes the field. `2026-02-31` has the
     right shape and is not a day, and some engines roll it over into March
     rather than refusing it, so it has to come back as the day it went in.
     (Not `Date.UTC(y, m, d)`: that reads a year under 100 as 19xx.) */
  const t = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(t) || !new Date(t).toISOString().startsWith(`${day}T`)) return undefined;
  const date = new Date(t);
  const label = date.toLocaleDateString(undefined, {
    /* Localise the words, while keeping the ISO calendar the publisher used.
       The locale may otherwise choose Persian, Buddhist, etc. ISO year zero
       is 1 BC; without its era it prints identically to year one. */
    calendar: "gregory",
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(date.getUTCFullYear() === 0 ? { era: "short" as const } : {}),
    timeZone: "UTC",
  });
  return { t, label };
}

/**
 * **When a piece was published, at the precision we were told**: a day
 * (`publishedAt`) or a year alone (`publishedYear`), as a number to sort on and
 * the words to print. `undefined` when it has neither.
 *
 * The one reader of the pair, for the shelf and both Metadata pages, so no
 * caller decides for itself what a year-only paper prints or where it sorts.
 * A day reads exactly as `calendarDay` reads it. A year prints as `2011` and
 * sorts at the start of that year, so it sits among the pieces dated in 2011
 * (and ties with one dated 1 January). That start-of-year number is a sort key
 * only: it is never stored and never printed as a day. Plan 261004h.
 */
export function publishedOf(piece: {
  publishedAt?: string | undefined;
  publishedYear?: number | undefined;
}): { t: number; label: string; precision: "day" | "year" } | undefined {
  const day = calendarDay(piece.publishedAt);
  if (day) return { ...day, precision: "day" };
  const year = publishedYearOf(piece.publishedYear);
  if (year === undefined) return undefined;
  return { t: Date.parse(`${year}-01-01T00:00:00Z`), label: String(year), precision: "year" };
}

/**
 * **"Published 31 May 2024", or `undefined`**, from an owner's `Meta` or a
 * visitor's `PublicMeta` alike.
 *
 * The two name the day differently on purpose (public-types.ts §
 * `PublicMeta.published`): the owner's `publishedAt` is the publisher's own
 * string, the visitor's `published` is its calendar day alone. The reading
 * view's masthead is handed either under one type, so this reads whichever is
 * there. One spelling for the masthead and both Metadata pages, so the three
 * cannot print a date differently. The word stays: a bare `2011` beside a word
 * count reads as a number. Plan 261015c.
 */
export function publishedLabel(meta: {
  publishedAt?: string | undefined;
  published?: string | undefined;
  publishedYear?: number | undefined;
}): string | undefined {
  const label = publishedOf({
    publishedAt: meta.publishedAt ?? meta.published,
    publishedYear: meta.publishedYear,
  })?.label;
  return label ? `Published ${label}` : undefined;
}

/**
 * `640ms`, `6.1s`, `1m 12s` — a duration in the unit a person would have used.
 *
 * The other half of this file's job: `timeAgo` says *when*, this says *how
 * long*. Both are wall-clock milliseconds turned into the sentence somebody
 * would have said, and both are pure so a test can pin them.
 *
 * **It lived in the thread's component from 2026-08-26 to 2026-09-08**, where it showed
 * how long a thread took to write. The metadata page's step rows wanted the same
 * string ("how long it took" —
 * docs/plans/260908a-exact-time-and-duration-on-the-metadata-step-rows.md) and
 * a second copy was written before anybody noticed the first, which is exactly
 * the *"two ways to do one thing"* CLAUDE.md warns about. This is the one, and
 * the two behaviours below are what the merge settled.
 *
 * **Milliseconds below a second**, which the thread's copy did not have — it said
 * `0.5s`. The difference between 30ms and 900ms is the difference between a
 * copied row and a real read, and on this page it is the thing worth seeing.
 * No thread has ever been fast enough for that branch to change what the thread
 * shows.
 *
 * **`an unknown time` for a non-finite or negative input**, which the metadata
 * copy did not have — it is why the thread shows this at all. Greg's original asked
 * the SDK for its own timings, got empty values back, and rendered them as
 * `0ms`: a duration that reads as *instant* rather than as *we don't know*. The
 * metadata card never reaches this branch, because `tookFor` returns `null`
 * first (`Metadata.tsx`) — a card that said "took an unknown time" beside a
 * timestamp it is certain of would be worse than one that says nothing.
 *
 * **Every boundary is decided on the rounded number, not the raw one.** Rounding
 * after the comparison gives `1000ms`, `60.0s` — the thread's copy had that one —
 * and `3m 60s`, from a 239.6s run whose minutes were floored before its seconds
 * were rounded up.
 */
export function howLong(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "an unknown time";
  const whole = Math.round(ms);
  /* `16ms`, not `16 ms`, unlike SI and unlike `weight` in Metadata.tsx: the
     card there is 22rem and its line already carries a full date with a
     timezone, so a space here is a place the quantity can break across two
     lines — seen in a browser, with `16` above and `ms` below. The two units
     under it have no space either. */
  if (whole < 1000) return `${whole}ms`;
  const tenths = Math.round(ms / 100) / 10;
  if (tenths < 60) return `${tenths.toFixed(1)}s`;
  const seconds = Math.round(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${seconds - minutes * 60}s`;
}

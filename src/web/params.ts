/**
 * Every piece of view state, expressed as a query-string parameter.
 *
 * Greg, 2026-08-25:
 *
 * > if I, for example, scroll down to a particular place in the doc for example
 * > (or changed something else, etc etc), that should update the URL somehow
 *
 * > if I reload the page, I'd like it to return to the same location … Or if I
 * > send someone a url
 *
 * Both of those fall out of one rule: **the URL is always current**. Nothing is
 * kept in `useState` that the address bar doesn't also know, so reloading and
 * copy-pasting are the same operation, and neither needs any storage of its own.
 *
 * The library is [nuqs](https://nuqs.dev) — see docs/project/url-state.md for
 * why, and for the two options that carry the whole design (`history` and
 * `limitUrlUpdates`).
 *
 * A note on where position is *not* kept: not `localStorage`, and not the hash.
 * (`last-view.ts` keeps a *copy* of this query string per slug since
 * 2026-09-05, so that reopening an article at a bare address puts you back where
 * you were. It is read once, before anything paints, to choose the address you
 * arrive at — and never again, so nothing here has a second source of truth to
 * reconcile with.)
 * The hash would make the browser jump to the block itself, before our own
 * offset-for-the-sticky-bars scroll runs, so you would see it land twice. It
 * would also mean two unsynchronised state systems — `hashchange` for position,
 * `popstate` for everything else. One query string, one listener.
 */
import { createParser, debounce } from "nuqs";
import type { SourcesClaimsBears, SkimDepth } from "../types.js";
import { isSpideryarnId } from "../ids.js";
import { DIAGRAMS, type DiagramKind } from "./diagram.js";
import type { ScatterAxis, ScatterHue } from "./scatter.js";
import { DEFAULT_BY } from "./library-columns.js";
import { sameList } from "./lib/table-sort.js";
import { searchWithout } from "./router.js";
/* Type-only: a value import would put faq-order.ts on the reader's startup
   path (tests/eager-client-graph.test.ts). faq-order.ts § FaqOrder. */
import type { FaqOrder } from "./faq-order.js";
/* The same, for Explanations' orders: a type-only import, erased. */
import type { ExplanationOrder } from "./explanations-order.js";
/* Type-only, for the same reason: reception-order.ts § ReceptionOrder. */
import type { ReceptionOrder } from "./reception-order.js";
import type { ShelfFilter, ShelfView } from "./ShelfControls.js";

/* Which article is NOT in here. It is the path — `/read/<slug>` — and has been
   since the library landed, 2026-08-25. The rule the two halves divide on:
   **the path says which article, the query string says how you are looking at
   it.** See router.ts, and docs/project/url-state.md#which-article-is-the-path.

   Old `/?slug=x` links still work; main.tsx rewrites them on the way in. */

/**
 * How long the reader has to stop scrolling before the URL catches up.
 *
 * Debounce rather than throttle, at Greg's suggestion: mid-flick the URL is of
 * no use to anybody, so there is nothing to gain by keeping it live through the
 * movement, and something to lose — browsers rate-limit `replaceState` (~50ms
 * in Chrome, ~120ms in Safari) and will warn if you push past it. Waiting for
 * the reader to settle also means the URL records where they *landed*, not
 * every section they flew over on the way.
 */
export const POSITION_SETTLE_MS = 300;

/**
 * A block id, validated on the way in.
 *
 * Returning `null` for anything else is what makes a hand-mangled or stale link
 * degrade to "top of the article" instead of scrolling to nothing — see
 * docs/project/block-ids.md for the character set and why it excludes `l`/`i`/`o`.
 */
export const parseAsBlockId = createParser<string>({
  parse: (value) => (isSpideryarnId(value) ? value : null),
  serialize: (value) => value,
});

/** `1` / `0` — the spelling `?text=` used, kept for every boolean parameter. */
export const parseAsBit = createParser<boolean>({
  parse: (value) => (value === "1" ? true : value === "0" ? false : null),
  serialize: (value) => (value ? "1" : "0"),
});

/* ------------------------------------------------------------ the params --
   `history` is the whole argument. Greg, 2026-08-25:

   > scrolling should replace rather than adding to history because we don't
   > need the back button to change scrolling

   So position replaces, and the deliberate acts — switching mode, opening an
   article from the library — push. Back then undoes the last thing you *did*,
   and never crawls you back up the page one screen at a time. */

/**
 * Whether the bird's-eye rail down the left is on screen — see Spine.tsx.
 *
 * **No default, deliberately.** Absent means *nobody has touched this*, which
 * since 2026-09-05 resolves to *on* (layout.ts § `spine`): the pill that used to write this went with the
 * rest of the controls bar, so a rail nobody can ask for has to be there by
 * default. `?spine=0` is the only thing that takes it away, and the third state
 * survives because App.tsx puts `null` back — not `true` — when Search or Ideas
 * opens with the rail hidden, and "nobody has touched this" is what that means.
 *
 * It only says on or off; there is one rail, 12px wide at every window size.
 *
 * `push`: hiding a whole column of the view is a deliberate act, and Back
 * should undo it. Nothing in the UI writes it any more, so in practice it
 * arrives in the URL — docs/project/url-state.md.
 */
export const spineParam = parseAsBit.withOptions({ history: "push" });

/**
 * Reading position, as a block id. Ordinary scrolling writes the first block of
 * the section in view; a deliberate jump may name a finer block, which the spy
 * then preserves — position.ts § positionToWrite.
 */
export const atParam = parseAsBlockId.withOptions({
  history: "replace",
  limitUrlUpdates: debounce(POSITION_SETTLE_MS),
});

/**
 * The current `?at=`, read straight from `location` rather than subscribed to.
 *
 * A few components need this value at render time without paying for a second
 * subscription: `?at=` is already tracked by `useReadingPosition` further up
 * the tree, so whichever ancestor holds that subscription re-renders whenever
 * `?at=` changes, and every descendant's render sees a current
 * `location.search` for free. Calling this here is the same "read, never
 * written, not a subscription" trick as `carriedSearch(location.search)` in
 * Dock.tsx, just for a single parameter instead of the whole query string.
 *
 * Deliberately not run through `parseAsBlockId`: the callers that used to
 * inline this read never validated it either, and folding validation in here
 * would be a second change riding on a dedup.
 */
export function currentAt(): string | null {
  return new URLSearchParams(location.search).get("at");
}

/**
 * **`?probe=1` — the viewport diagnostic, and nothing else in the app reads it.**
 *
 * `ViewportProbe.tsx` records what a phone's visual viewport does to the mode
 * band while the keyboard opens, because stage 4 of
 * docs/plans/260906f-the-active-mode-gets-one-surface-and-one-way-to-fit-the-screen.md
 * refuses to choose the arithmetic without a measurement off a real iPhone.
 *
 * **Read, never written, and never subscribed to** — `currentAt()` above is the
 * same trick for the same reason, and here the reason is sharper: the probe
 * must cost an ordinary reader *nothing*, and a `useQueryState` is a
 * subscription and a re-render on every address change for a component that
 * renders `null`. A diagnostic switched on by a link has no reason to react to
 * the URL changing under it either.
 *
 * **One way in of three since 2026-10-30**, and the only one that needs a
 * reload: the administrator's command bar starts the probe on the page as it
 * stands (probe-switch.ts), and ViewportProbe.tsx § Off unless asked for says
 * why that had to exist.
 *
 * `parseAsBit` rather than `=== "1"` so the spelling is the app's — `probe=0`
 * means off rather than "some string I did not recognise", the same as `text`
 * and `spine`.
 */
export function currentProbe(): boolean {
  const raw = new URLSearchParams(location.search).get("probe");
  return raw === null ? false : parseAsBit.parse(raw) === true;
}

/**
 * Which explanation dialog is open — see docs/project/comments.md.
 *
 * A comment id is a block id by construction (both come from `mintId`), so the
 * same parser validates it and the same "mangled link degrades to nothing"
 * behaviour falls out.
 *
 * `replace`, not `push`, even though opening a dialog is a deliberate act.
 * Pushing would put *two* entries on the stack for every open-then-close, so
 * Back would walk the reader through a history of panels they had already
 * finished with. The link still works when pasted, which is the part that
 * matters.
 */
export const noteParam = parseAsBlockId.withOptions({ history: "replace" });

/**
 * Which drawer panel is open, or nothing — see Dock.tsx and
 * docs/plans/260825c-bottom-bar.md.
 *
 * **One value, where there were two.** `about` is gone: the article's details
 * outgrew a drawer and became a page, `/read/<slug>/metadata`
 * (docs/plans/260825e-metadata-page.md). So this parameter now has exactly one legal
 * value, and it stays a parameter rather than becoming a flag because the next
 * panel will want the same shape.
 *
 * That leaves **two** superseded spellings of the same thing, and main.tsx
 * rewrites both to the metadata page on the way in: `?about=1`, which was the
 * masthead's ▾ disclosure, and `?panel=about`, which was this drawer. Same
 * trick the old `/?slug=` links get, and for the same reason — one spelling
 * reaches React and every old link keeps working.
 *
 * `replace`, for the same reason as `note`: opening and closing a panel twice
 * would otherwise cost four presses of Back to undo. It is in the URL at all so
 * that a link can arrive with the panel already showing, which is the one time
 * anybody wants it.
 *
 * An unknown value parses to null — a closed drawer — rather than throwing, so
 * a link from a future version that has more panels degrades to the article
 * instead of to an error. Same rule as `parseAsBlockId`. Note that `about=`
 * therefore degrades safely too, for any link main.tsx did not catch.
 */
const PANELS = ["questions"] as const;
export type Panel = (typeof PANELS)[number];

export const panelParam = createParser<Panel>({
  parse: (v) => (PANELS.includes(v as Panel) ? (v as Panel) : null),
  serialize: (v) => v,
}).withOptions({ history: "replace" });

/**
 * Which **mode** the middle band is in — the columns between the spine and the
 * prose. **Absent means `plain`**, the default since 2026-08-31: the article on
 * its own, no band and no gist columns. It was the table of contents before
 * that, which was also the only mode there was until 2026-08-25.
 *
 * Greg's framing, which is the reason this is a mode rather than a panel:
 *
 * > I'm thinking that this might be a common pattern, that when we switch into
 * > a mode (e.g. Chat, Glossary, etc) we'll want to keep the spine and article,
 * > but reuse the middle sections. In fact, the current "Table of Contents"
 * > middle sections are just such a mode that can be chosen from the bottom-bar
 * > (the default).
 *
 * So `hierarchy` was a real value with a real name, even though it was the default
 * (retired into `structure` on 2026-09-29 — src/modes.ts § `RETIRED_MODES`).
 * Naming it is what makes the next mode an addition to a list rather than a
 * second special case.
 *
 * **The default does appear in URLs, and a first draft of this file's rename
 * said it did not.** `withMode` in src/web/Dock.tsx wrote the parameter
 * unconditionally, default included, so links carrying the old `?mode=toc` are
 * real and shared. `withMode` omits the parameter when the mode is the default
 * now, so URLs made from here on are canonical. GPT Sol caught this, 2026-08-29.
 *
 * Those old links **no longer land where they meant**, and that was decided
 * rather than overlooked: `toc` survived only because the default happened to be
 * the view it named, and the default is `plain` since 2026-08-31. Greg, asked
 * directly: *"Can we tidy up/get rid of `toc` altogether. I'm not worried about
 * breaking urls — we're in alpha and have no users yet."*
 *
 * **`push`, unlike `?panel=`.** A drawer is a glance; a mode is where you are.
 * Switching to chat and pressing Back should put the article back — and unlike opening and closing a panel,
 * you do not do it twice in ten seconds, so it will not fill the history.
 *
 * An unknown value parses to the **default** rather than throwing, so a link
 * from a future version with a mode this one has not got degrades to the article
 * instead of to an error. Same rule as `parseAsBlockId` and `panelParam`. `toc`
 * is one such unrecognised value among many now, with no story attached — see
 * above.
 *
 * The Glossary that paragraph used to name as hypothetical arrived on
 * 2026-08-25 (docs/project/glossary.md), which is the first evidence that the
 * slot was the right shape: it cost this list one word. Search arrived the day
 * after (docs/project/search.md) and cost it one more, which is now enough
 * evidence to stop calling it evidence. Summary is the fourth
 * (docs/project/summaries.md). Diagram is the fifth
 * (docs/project/diagram.md), and it cost this list one word as well.
 */
/* **Moved to src/modes.ts on 2026-08-30**, and re-exported here so that every
   importer of this file is unchanged. The server composes the same titles now
   and cannot import anything under `src/web/`; the reasoning and the history of
   the list are in that file's header. */
import { isMode } from "../modes.js";
export { isMode };
/* Imported as well as re-exported: `export … from` creates no local binding, and
   `modeParam` below uses all three. */
import { type BandMode, DEFAULT_MODE, MODES, type Mode, isMarginaliaModeWord, modeFromParam } from "../modes.js";
export { type BandMode, DEFAULT_MODE, MODES, type Mode };

/* Referee's sub-modes, from src/web/referee-views.ts and re-exported here
   for the same reason the three above are: this file is where a component looks
   for the vocabulary a parameter is drawn from. Unlike `modes.js` above, that
   module lives *inside* src/web/ — nothing on the server reads a sub-mode, and
   the file header says what putting it outside cost. */
import {
  DEFAULT_REFEREE_VIEW,
  isRefereeView,
  REFEREE_VIEWS,
  type RefereeView,
} from "./referee-views.js";
export { DEFAULT_REFEREE_VIEW, isRefereeView, REFEREE_VIEWS, type RefereeView };

/* The two diverging ramps, from the file that owns the vocabulary — see
   `refScaleParam` at the foot of this file. */
import {
  DEFAULT_DIVERGING_SCALE,
  type DivergingScale,
  isDivergingScale,
} from "../referee-criteria.js";

export const modeParam = createParser<BandMode>({
  /* `isMode` and not a second `MODES.includes` here. The serverless function
     that composes a shared article's `<title>` asks the same question of the
     same query string (`readMode` in src/vercel.ts), and this file used to
     answer it independently — so "one place decides what a mode is" was a claim
     rather than a fact, and no test paired the two on an invalid input. GPT Sol,
     2026-08-30.

     `modeFromParam` since 2026-09-10, which is `isMode` plus the retired names —
     `?mode=outline` and `?mode=hierarchy` open Structure (src/modes.ts §
     `RETIRED_MODES`). */
  parse: (v) => modeFromParam(v),
  serialize: (v) => v,
})
  .withDefault(DEFAULT_MODE)
  .withOptions({ history: "push" });

/**
 * **Whether Marginalia's column of notes is on, right of the prose** — since
 * 2026-10-01 a switch of its own beside `?mode=`, so the notes can sit beside
 * a band. docs/plans/261001i-annotations-column-beside-a-band-mode.md.
 *
 * `margin` and not `notes`: `?note=` is the explanation dialog, one letter away.
 *
 * **No default**: absent is off. `push`, as `mode` is: turning a column of the
 * view on or off is a deliberate act, and Back should undo it.
 */
export const marginParam = parseAsBit.withOptions({ history: "push" });

/**
 * **Does this query string ask for the notes?** `?margin=1`, or a
 * `?mode=marginalia` link, or an old `?mode=annotations` one from the day the
 * mode was called Annotations and was a value of `?mode=` (2026-10-01) — both
 * of which `modeParam` reads as Plain (`isMarginaliaModeWord`, src/modes.ts).
 * The Reader rewrites either spelling on arrival; this is the one statement of
 * what they mean, for that rewrite and for the Dock's links off the reading
 * view.
 */
export function marginInSearch(search: string): boolean {
  const query = new URLSearchParams(search);
  return query.get("margin") === "1" || isMarginaliaModeWord(query.get("mode"));
}

/**
 * Which conversation is open in chat mode, or none for the list of them.
 *
 * A thread id is minted by `mintId`, so it is a block id by construction and
 * the same parser validates it — and the same "a mangled link degrades to
 * nothing" behaviour falls out, which here means the thread list rather than an
 * error.
 *
 * `replace`, not `push`. Stepping between conversations while you read is
 * browsing, not navigating, and `mode` above already put one entry on the stack
 * for the trip into chat — which is the entry Back should use.
 */
export const threadParam = parseAsBlockId.withOptions({ history: "replace" });

/**
 * **`?guide=1`: open this article's guide in Chat, whether or not it exists
 * yet** — plan 261007j. The guide is one conversation per article (src/types.ts
 * § `SINGLE_THREAD_KINDS`), so a link that means *the guide* cannot name an id:
 * there may be none until the first question is sent.
 *
 * A flag beside `?thread=` rather than a sentinel in it, so `threadParam`
 * stays a block id for every reader of it. Chat's band reads it once its list
 * has answered, opens the stored guide or begins one, then replaces the
 * address with that conversation's id in `?thread=` and drops this — so the
 * address round-trips to the ordinary `?mode=chat&thread=<id>`
 * (`ConversationBand`, src/web/modes/conversation/ConversationModes.tsx).
 * Acted on only while `mode=chat`, and never put back by a restore
 * (last-view.ts § `NEVER_REMEMBERED`).
 */
export const guideParam = parseAsBit.withOptions({ history: "replace" });

/**
 * **Which conversations Chat's list is narrowed to, by where they came from**
 * — `?chatfrom=chats`, a mode (`sources`, `glossary`, `ideas`, `summary`), `learn` or
 * `passage`. Since 2026-10-05
 * the list shows every conversation about the article (report `spya-hyfqkq`,
 * docs/plans/261005i-chats-started-from-a-mode-a-thread-remembers-where-it-began.md
 * D5), and this is its filter.
 *
 * **No parser default**: absent is *All*. An unknown word parses to `null`,
 * which is All too. A word whose source this article has no conversation from
 * is replaced with All by the band, once the list has answered
 * (`ConversationBand`), so a filter cannot hide everything with nothing on
 * screen to say why. `replace`, like `?debatethread=`: it narrows a list
 * rather than moving to a new view.
 *
 * `learn` is one word for Recall and Explore together. Which
 * conversation belongs to which word is `chatFrom` in thread-source.ts; the
 * words are here so this eager file does not import that one. It was
 * `remember` until 2026-10-06 and is not aliased: an old `?chatfrom=remember`
 * is an unknown word, which reads as All. **`sources` is one word for
 * Bibliography, Reception and Claims** since 2026-10-09; the old
 * `?chatfrom=debate` and `?chatfrom=citations`, and `?chatfrom=peer-review`
 * from the day the mode was called Peer review, are lifted to it before
 * anything reads them (router.ts § `liftLegacySources`), as GPT Sol's F5 on plan
 * 261009l asked.
 */
export const CHAT_FROM_WORDS = ["chats", "sources", "glossary", "ideas", "summary", "learn", "passage"] as const;
export type ChatFrom = (typeof CHAT_FROM_WORDS)[number];

export const chatFromParam = createParser<ChatFrom>({
  parse: (v) => (CHAT_FROM_WORDS.includes(v as ChatFrom) ? (v as ChatFrom) : null),
  serialize: (v) => v,
}).withOptions({ history: "replace" });

/**
 * Which glossary term is selected, or none for a list nobody has picked from.
 *
 * A term id is minted by `mintId` (src/glossary.ts), so it is a block id by
 * construction and the same parser validates it — the same trick `?thread=`
 * uses, and the same "a mangled link degrades to nothing" behaviour falls out,
 * which here means an unselected list rather than an error.
 *
 * **It is in the URL because it changes what the article looks like.** A
 * selected term underlines every one of its occurrences in the prose beside the
 * panel, so "the article as I am currently looking at it" is not fully
 * described without it — which is the whole rule this file exists to keep
 * (url-state.md). Sending someone a link to a term is sending them the
 * underlines too.
 *
 * `replace`, not `push`. Stepping between terms while you read is browsing, not
 * navigating, and `mode` above already put one entry on the stack for the trip
 * into the glossary — which is the entry Back should use. Same call as
 * `?thread=`.
 */
export const termParam = parseAsBlockId.withOptions({ history: "replace" });

/**
 * Which idea is selected, and therefore whose passages are marked in the prose
 * and painted down the rail.
 *
 * An idea's id is minted by `mintId`, so it is a block id by construction and
 * the same parser validates it for free — and the same "a mangled link degrades
 * to nothing" behaviour falls out, which here means the list with nothing
 * selected.
 *
 * `replace`, exactly like `?term=` beside it: stepping between ideas while you
 * read is browsing rather than navigating, and `mode` already put one entry on
 * the stack for the trip into the mode, which is the entry Back should use.
 */
export const ideaParam = parseAsBlockId.withOptions({ history: "replace" });

/**
 * Which quote is selected, and therefore which marked passage wears the ring.
 *
 * **Not which passage is marked**, since 2026-09-05: every quote the panel is
 * showing is washed in the prose and drawn in the rail, and the selection is
 * only which of them the reader pressed (`mark.hit[data-hit-open]`).
 * docs/project/quotes.md § Every visible quote is marked.
 *
 * A quote's id is minted by `mintId`, so it is a block id by construction and
 * the same parser validates it for free — and the same "a mangled link degrades
 * to nothing" behaviour falls out, which here means the list with nothing
 * selected.
 *
 * `replace`, exactly like `?term=` and `?idea=` beside it: stepping between
 * quotes while you read is browsing rather than navigating, and `mode` already
 * put one entry on the stack for the trip into the mode, which is the entry
 * Back should use.
 */
export const quoteParam = parseAsBlockId.withOptions({ history: "replace" });

/**
 * Which timeline event is open, and therefore which passages are marked in the
 * prose.
 *
 * An event's id is minted by `mintId`, so it is a block id by construction and
 * the same parser validates it for free — and a mangled link degrades to the
 * list with nothing selected, like the three above.
 *
 * **The id survives a re-run, which is what makes this link worth having.** It
 * is inherited on the cited block set plus the date rather than on the label —
 * measured, because the labels paraphrase on every regeneration: 26 of 27 ids
 * survived a re-run where only 7 of 26 labels did, so a label-keyed link would
 * have died nineteen times over. src/timeline.ts § `evidenceKey`.
 *
 * `replace`, exactly like `?term=`, `?idea=` and `?quote=` beside it: stepping
 * between events while you read is browsing rather than navigating, and `mode`
 * already put one entry on the stack for the trip into the mode.
 */
export const eventParam = parseAsBlockId.withOptions({ history: "replace" });

/**
 * **Skim's depth** — `depth=1|2|3`, Gist · More · Most, or `depth=figures`
 * (`SkimPart`, below). Absent is Gist, the first pass. docs/plans/260928a-trajectory-mode-skim-a-paper-at-increasing-depth.md
 * § URL.
 *
 * `push`: changing depth is choosing a different walk through the piece, and
 * Back should undo it. It is always written **together with `?stop=`**, in one
 * `useQueryStates` update (`useSkimMode`), so a depth change and the stop
 * it lands on are one history entry rather than two.
 *
 * A depth the route does not offer is not refused here — this parser cannot see
 * the route — but `effectiveDepth` (src/web/skim-route.ts) draws the
 * deepest offered pass below it. **A `?stop=` on the route wins over this**
 * (`locate`): the asked pass is drawn only when the stop is walked in it, and
 * otherwise the stop's own — the shallowest it is in. A stop is in one pass
 * (plan 260929e) unless the route carries it into a deeper one too (`again`,
 * plan 261003l), so on a route with no carried stop the depth never matters
 * once a stop is named.
 */
export const depthParam = createParser<SkimPart>({
  parse: (v) => (v === "1" ? 1 : v === "2" ? 2 : v === "3" ? 3 : v === "figures" ? "figures" : null),
  serialize: (v) => String(v),
}).withOptions({ history: "push" });

/**
 * **What `?depth=` can name**: one of the route's passes, or `figures` — the
 * walk through the article's figures, tables and media (plan 261011b § Half 1,
 * spya-sb0c7e). Client-only: the stored route's `SkimDepth` is unchanged, so
 * nothing on the server can be handed `"figures"` as a pass (GPT Sol's plan
 * review F4). Under `figures`, `?stop=` is the figure's own block id.
 */
export type SkimPart = SkimDepth | "figures";

/**
 * **The Skim stop the reader is on** — the quote's id, which is minted
 * by `mintId` and so validated by `parseAsBlockId` like `?quote=`; under
 * `?depth=figures`, the figure's block id, which is the same shape. The depth
 * says which of the two it is. A figure stop naming no figure falls back to
 * the first (FiguresWalk.tsx).
 *
 * `replace`: stepping along the route is traversal, and twenty stops must not
 * cost twenty presses of Back — comment-jump.ts's argument for its arrows. A
 * stop on the route draws the asked pass when it is walked there, else its own
 * (see `depthParam`); one on no pass (a stale link, a quote chosen again) falls
 * back to the asked pass's first stop, in `locate`.
 */
export const stopParam = parseAsBlockId.withOptions({ history: "replace" });

/**
 * **Which Skim route is drawn** — an added brief's id, absent for the default
 * (the reader profile with the article's *why you're reading*). Minted by
 * `mintId` on the client (src/web/skim-briefs.ts), so it validates as a block
 * id the way `?thread=` does. Plan 261027d.
 *
 * `replace`, like `?thread=`: choosing a route narrows what one mode shows.
 * `?stop=` and `?depth=` mean a place **on this route**, so the three are one
 * position: written together when the route changes, and remembered together
 * (last-view.ts), so one route's stop is never applied to another (GPT Sol's
 * F7). Like them it outlives a mode switch, so leaving Skim and coming back
 * reopens the brief you left. An id the owner has no brief for falls back to
 * the default and is cleared (SkimMode.tsx § `SkimBand`). A visitor's Skim
 * reads only the default and ignores it.
 */
export const briefParam = parseAsBlockId.withOptions({ history: "replace" });

/**
 * How the quote list is ordered.
 *
 * **`document` is the default, and that is Greg's own instruction rather than
 * an inherited convention.** He asked for this mode in one sentence — *"By
 * default, display them in order. But also have a sub-mode for ordering them by
 * importance, and a sub-mode for ordering by how memorable/interesting/striking
 * /lyrical/etc. And add a threshold UI bar, and a Prioritised mode"* — and the
 * first clause settles it. The glossary defaults to `prioritised`, and copying
 * that here was the first version of this parameter; a cross-family review
 * pointed out that the glossary's later override is not permission to override
 * an explicit decision about a different feature. GPT Sol, 2026-08-31.
 *
 * So the ranked orders are all things the reader asks for. `importance` and
 * `striking` are the model's two judgments straight; `prioritised` is the
 * gentler shape the glossary arrived at — the two scores decide only which of
 * two groups a quote is in, and inside a group the order is first appearance,
 * so the model chooses nothing there.
 *
 * **Not called `sort`.** That name is the glossary's and `order` is the search
 * results', both on `/read/<slug>`, and url-state.md § The library's own five
 * records what distinct names are worth: a link should be readable without
 * knowing which mode it is for.
 *
 * `push`, like `sort` and `order`: changing the order of a list is a deliberate
 * act on the view, and Back should undo it.
 *
 * An unknown value parses to the default, so a link written by a version with
 * more orders still shows a list.
 */
export const RANKS = ["document", "prioritised", "importance", "striking"] as const;
export type QuoteRank = (typeof RANKS)[number];

export const rankParam = createParser<QuoteRank>({
  parse: (v) => (RANKS.includes(v as QuoteRank) ? (v as QuoteRank) : null),
  serialize: (v) => v,
})
  .withDefault("document")
  .withOptions({ history: "push" });

/**
 * How high a quote has to score to stay on screen in the prioritised order —
 * the reader's hand on the threshold, which is the second thing Greg asked for
 * by name.
 *
 * The number is `max(importance, striking)`, the same value `priorityOf` in
 * QuotesPanel.tsx computes, so `?bar=0.75` says *show the quotes the model
 * called at least 0.75 on one of the two axes*, and hide the ones below it.
 *
 * **`max`, where the glossary's `?gate=` is a product**, and Greg chose it:
 * the glossary's two scores are factors of one quantity (the cost of not
 * knowing a term), where these two are separate reasons to keep a line. A
 * product would push the essay's thesis sentence below the fold for being
 * plainly written. docs/plans/260831j-quotes-mode.md § Two scores.
 *
 * **No default, deliberately** — the same call `gateParam` and `confParam` make
 * above, for the same reason. Absent means *nobody has touched this*, and the
 * panel resolves it to `QUOTE_BAR_DEFAULT`.
 *
 * **The URL preserves the raw stop**, rather than rounding it to a hundredth.
 * Quotes' stops are the model's scores and are deliberately not on a grid; two
 * distinct stops can sit inside one hundredth. A lossy URL would let the thumb
 * land on one stop and reload on another, changing both the count and the
 * prose marks. The number printed beside the control is still rounded to two
 * decimals; the URL is state, not display copy.
 *
 * `replace` and debounced, exactly as `?gate=` is: a range input fires on every
 * pixel of a drag, browsers rate-limit history writes, and a Back button that
 * walked back through a drag one step at a time would be useless. Back should
 * undo the *decision*, which is the `?rank=` push that got you here.
 */
export const barParam = createParser<number>({
  parse: (v) => {
    const n = Number.parseFloat(v);
    return Number.isFinite(n) && n >= 0 && n <= 1 ? n : null;
  },
  serialize: (v) => String(v),
}).withOptions({ history: "replace", limitUrlUpdates: debounce(200) });

/**
 * How the glossary list is ordered.
 *
 * `document` — first use in the article first — is what the **artefact** stores
 * and was the default until 2026-08-26. `difficulty` and `centrality` are the
 * reader asking for the model's own judgment, which is the whole condition
 * attached to keeping those scores at all: Greg's call, 2026-08-25, was *keep
 * both, but never sort by them silently*. A sort the reader chose is not
 * silent; a sort that is simply how the list arrives is.
 *
 * **`prioritised` is now the default, and it is an override of that condition
 * rather than an exception the condition allows for.** Greg, 2026-08-26, asked
 * for an order that combines the two scores with first appearance and for it to
 * arrive without being asked for. It is the gentlest ranked order we could
 * build: the two scores only decide whether an entry is shown, and the order of
 * what is shown is still first use, so the model chooses nothing about the
 * sequence. Both scores are on every row, and a foot line says how many the bar
 * is holding back — see docs/plans/260826b-glossary-prioritised-order.md for
 * the four designs and `sortEntries` in GlossaryPanel.tsx for what it does now.
 *
 * It is also **self-cancelling**: when no position of the bar would hide
 * anything (`canPrioritise`), the panel falls back to `document` and does not
 * offer the control. So an old glossary with no scores behaves exactly as it
 * did before, and the default never labels an order that isn't one.
 *
 * `push`, like `text` (and the retired `?cols=`) and unlike `term`: changing the order of a
 * list is a deliberate act on the view, and Back should undo it.
 *
 * An unknown value parses to the default, so a link written by a version with
 * more sorts still shows a list.
 */
export const TERM_SORTS = ["prioritised", "document", "difficulty", "centrality"] as const;
export type TermSort = (typeof TERM_SORTS)[number];

export const sortParam = createParser<TermSort>({
  parse: (v) => (TERM_SORTS.includes(v as TermSort) ? (v as TermSort) : null),
  serialize: (v) => v,
})
  .withDefault("prioritised")
  .withOptions({ history: "push" });

/**
 * How high a term has to score to stay on screen in the prioritised order — the
 * reader's own hand on the threshold, added 2026-08-26 at Greg's request for "a
 * small threshold-slider ... set to a sensible default".
 *
 * The number is `difficulty × centrality`, the same product `priorityOf` in
 * GlossaryPanel.tsx computes, so `?gate=0.45` says *show the terms the model
 * called at least 0.45 hard-and-load-bearing*, and hide the ones below it. Two
 * decimal places on the way
 * out, and anything outside 0–1 parses to null rather than throwing, which is
 * the same rule every other parser in this file follows.
 *
 * **No default, deliberately.** Absent means *nobody has touched this*, and the panel resolves it
 * to `PRIORITY_GATE`. Giving it a default here would put the constant in two
 * files and make "the reader chose 0.30" indistinguishable from "the reader
 * chose nothing", which matters because the second is the one the condition on
 * these scores is about.
 *
 * `replace` and debounced, for exactly the reason `?at=` and `?find=` are: a
 * range input fires on every pixel of a drag, browsers rate-limit history
 * writes, and a Back button that walked back through a drag one step at a time
 * would be useless. Back should undo the *decision*, which is the `?sort=` push
 * that got you here.
 */
export const gateParam = createParser<number>({
  parse: (v) => {
    const n = Number.parseFloat(v);
    return Number.isFinite(n) && n >= 0 && n <= 1 ? Math.round(n * 100) / 100 : null;
  },
  serialize: (v) => v.toFixed(2),
}).withOptions({ history: "replace", limitUrlUpdates: debounce(200) });

/* ---------------------------------------------------------- citations mode --
   Two parameters, shaped exactly like the glossary's `sort` and `gate` above
   and **named apart from them on purpose**. Every parameter survives a mode
   switch (`withMode` in src/web/Dock.tsx rewrites only `mode`), and `Reader`
   reads `?gate=` and `?sort=` in every mode to reveal a glossary term from the
   prose (`gateToReveal`). So a citations bar written to `?gate=` would arrive in
   the Glossary as its threshold — a `(2r + i) / 3` read as a `difficulty ×
   centrality` — and lower or raise it behind the reader's back. Quotes made the
   same call for the same reason (`rank`, `bar`). docs/project/bibliography.md. */

/**
 * How the list of cited works is ordered — `?citeby=`.
 *
 * `prioritised` is the default, as the glossary's is: the two scores decide
 * only whether a work is shown, and what is shown stays in the order the piece
 * first cites it. `document` is that order with nothing hidden — "first cited"
 * on the button, and the artefact's own order. `relevance` and `influence` are
 * the reader asking for the model's judgment, descending, unscored last.
 * `date` is publication year, oldest first, undated last (spya-xpxmjn).
 * docs/plans/260911g-citations-mode.md § Scores, and the prioritised order.
 *
 * `push`, like `sort`: changing the order is a deliberate act on the view. An
 * unknown value parses to the default, so a link written by a version with
 * more orders still shows a list.
 */
export const CITE_ORDERS = ["prioritised", "document", "relevance", "influence", "date"] as const;
export type CiteOrder = (typeof CITE_ORDERS)[number];

export const citeOrderParam = createParser<CiteOrder>({
  parse: (v) => (CITE_ORDERS.includes(v as CiteOrder) ? (v as CiteOrder) : null),
  serialize: (v) => v,
})
  .withDefault("prioritised")
  .withOptions({ history: "push" });

/**
 * How high a work has to score to stay on screen in the prioritised order —
 * `?citebar=`, `priorityOf` in BibliographyPanel.tsx on 0–1: weighted when both
 * scores are known, relevance alone when influence is unknown.
 *
 * **No default, deliberately**, for `gateParam`'s reason: absent means nobody
 * has touched it, which the panel resolves to `CITATION_BAR_DEFAULT`
 * (BibliographyPanel.tsx), so the default stays one number in one file. `replace`
 * and debounced, because a range input fires on every pixel of a drag.
 */
export const citeBarParam = createParser<number>({
  parse: (v) => {
    const n = Number.parseFloat(v);
    return Number.isFinite(n) && n >= 0 && n <= 1 ? Math.round(n * 100) / 100 : null;
  },
  serialize: (v) => v.toFixed(2),
}).withOptions({ history: "replace", limitUrlUpdates: debounce(200) });

/**
 * **How the FAQ is ordered** — `?faqby=`, since 2026-09-29. `prioritised` is
 * the default: what survives the bar, the most central and approachable
 * questions first; `document` is reading order, the order the FAQ had before;
 * `centrality` and `difficulty` (since 2026-09-30, SPIDERYARN-READING2-67) are
 * the two scores the prioritised order is built from, each highest first.
 * src/web/faq-order.ts; docs/plans/260929g-faq-difficulty-centrality-and-a-threshold.md.
 * `push` and an unknown value falls back to the default, as `?citeby=`.
 */
export const FAQ_ORDERS = ["prioritised", "document", "centrality", "difficulty"] as const satisfies readonly FaqOrder[];
/* And the other way: every `FaqOrder` is in the list, or this line stops compiling. */
const _everyFaqOrderListed: Exclude<FaqOrder, (typeof FAQ_ORDERS)[number]> extends never ? true : never = true;
void _everyFaqOrderListed;

export const faqOrderParam = createParser<FaqOrder>({
  parse: (v) => (FAQ_ORDERS.includes(v as FaqOrder) ? (v as FaqOrder) : null),
  serialize: (v) => v,
})
  .withDefault("prioritised")
  .withOptions({ history: "push" });

/**
 * How high a question has to score to stay on screen in the prioritised order
 * — `?faqbar=`, `centrality × (1 − difficulty)` on 0–1. No default, for
 * `gateParam`'s reason: absent is *nobody has touched it*, which the panel
 * resolves to `FAQ_BAR_DEFAULT` (faq-order.ts). `replace` and debounced.
 */
export const faqBarParam = createParser<number>({
  parse: (v) => {
    const n = Number.parseFloat(v);
    return Number.isFinite(n) && n >= 0 && n <= 1 ? Math.round(n * 100) / 100 : null;
  },
  serialize: (v) => v.toFixed(2),
}).withOptions({ history: "replace", limitUrlUpdates: debounce(200) });

/**
 * **How Explanations is ordered** — `?explby=`, since 2026-10-29, the FAQ's
 * pattern. `prioritised` is the default: what survives the bar, in reading
 * order; `document` is reading order; `difficulty` (*hardest*) and
 * `centrality` (*most central*) are each score, highest first.
 * src/web/explanations-order.ts; plan 261029e § 2b. `push`, and an unknown
 * value falls back to the default.
 */
export const EXPLANATION_ORDERS = [
  "prioritised",
  "document",
  "difficulty",
  "centrality",
] as const satisfies readonly ExplanationOrder[];
/* And the other way: every `ExplanationOrder` is in the list, or this stops compiling. */
const _everyExplanationOrderListed: Exclude<ExplanationOrder, (typeof EXPLANATION_ORDERS)[number]> extends never
  ? true
  : never = true;
void _everyExplanationOrderListed;

export const explanationOrderParam = createParser<ExplanationOrder>({
  parse: (v) => (EXPLANATION_ORDERS.includes(v as ExplanationOrder) ? (v as ExplanationOrder) : null),
  serialize: (v) => v,
})
  .withDefault("prioritised")
  .withOptions({ history: "push" });

/**
 * How high an explanation has to score to stay on screen in the prioritised
 * order — `?explbar=`, `difficulty × centrality` on 0–1. No default, for
 * `gateParam`'s reason: absent is *nobody has touched it*, which the panel
 * resolves to `EXPLANATIONS_BAR_DEFAULT`. `replace` and debounced.
 */
export const explanationBarParam = createParser<number>({
  parse: (v) => {
    const n = Number.parseFloat(v);
    return Number.isFinite(n) && n >= 0 && n <= 1 ? Math.round(n * 100) / 100 : null;
  },
  serialize: (v) => v.toFixed(2),
}).withOptions({ history: "replace", limitUrlUpdates: debounce(200) });


/* ------------------------------------------------------------- search mode --
   Six parameters, because one mode holds a literal matcher and a saved
   meaning-search pipeline. See docs/project/search.md § The URL for the table.

   `match` chooses the matcher; `find` holds literal words; `runs` names the
   saved quick or thorough answers showing (`run` is its legacy spelling);
   `order` and `conf` describe the shared results view. */

/**
 * Which way the box matches: on the letters you typed, or on what they mean.
 *
 * These are not two settings of one search, they are two different questions —
 * the finding the version this is borrowed from recorded and then acted on
 * (docs/project/original-version/search-and-chat.md): *text search and
 * meaning-based search answer different questions, and their version ran both,
 * side by side.* One box, two matchers, and the reader says which.
 *
 * **`meaning` is the default**, changed by Greg on 2026-08-26. It was `words`
 * before, and the argument for that was that `words` is the free one — a reader
 * who opens the panel and types should get instant highlights, not a bill.
 *
 * That argument was about the wrong thing. At the time, nothing in `meaning`
 * spent anything until the reader pressed **find**; the free-ness of `words`
 * was never at risk, because the cost was attached to the submit and not to the
 * mode. What the old default actually decided was which *question* the panel
 * opened on, and the interesting one — describe what you are looking for — is
 * the one this app exists to offer. Find-on-page is the thing every reader
 * already has a key for. Meaning has searched on a pause since the 2026-10-12
 * fold described below.
 *
 * The one URL that relied on the old default is the library's passage
 * deep-link, which carries `?find=` and nothing else. It now says `match=words`
 * out loud (Library.tsx). Nothing else produces a bare `?find=`: reaching words
 * mode by hand pushes `match=words` on the way.
 *
 * `push`, like `text` (and the retired `?cols=`): switching matcher changes what the article
 * looks like, and Back should undo it.
 *
 * **`meaning` asks the quick search first, and swaps in the thorough one**
 * (2026-10-12, docs/plans/261012e-search-meaning-is-quick-then-thorough-one-toggle.md,
 * Greg's `spya-sy4rn0`). From 2026-10-02 there was a third matcher, `quick`,
 * between these two, and `meaning` was the thorough search alone, asked on
 * **find**. They were folded into one: the meaning matcher searches as you
 * pause, as `quick` did, and `auto-thorough.ts` replaces each settled quick
 * answer with the thorough one. So the matcher is no longer the run's kind —
 * `kindFor` below says which kind it asks with.
 *
 * **`?match=quick` still parses, as `meaning`**, because every pasted link,
 * bookmark, history entry and chat card written before the fold says it.
 * (The remembered last view never replays search parameters, so it needs
 * nothing.) Nothing rewrites the URL; the next matcher write says `meaning`.
 */
export const MATCHERS = ["words", "meaning"] as const;
export type Matcher = (typeof MATCHERS)[number];

/** The matcher folded into `meaning` on 2026-10-12, still read from old URLs. */
const FORMER_MATCHERS: Readonly<Record<string, Matcher>> = { quick: "meaning" };

export const matchParam = createParser<Matcher>({
  parse: (v) => (MATCHERS.includes(v as Matcher) ? (v as Matcher) : (FORMER_MATCHERS[v] ?? null)),
  serialize: (v) => v,
}).withOptions({ history: "push" });

/**
 * **Which kind of run a matcher asks the server for.** The meaning matcher
 * asks a `quick` run first; the thorough `meaning` run that replaces it is
 * asked by auto-thorough.ts (or the row's *thorough* button), never by the box.
 */
export function kindFor(matcher: Exclude<Matcher, "words">): "quick" {
  switch (matcher) {
    case "meaning":
      return "quick";
  }
}

const DEFAULT_MATCHER: Matcher = "meaning";

/**
 * **Does this matcher ask the server, and save what comes back?** True for
 * `meaning`; false for `words`, which is answered in the browser on every
 * keystroke and saves nothing. When it is true, `kindFor` says which `kind`
 * the run is asked and saved with.
 *
 * A named question rather than `matcher === "meaning"` at each call site,
 * because there were three matchers from 2026-10-02 to 2026-10-12, and a
 * comparison spelt for one of them would quietly have treated another as
 * `words` — no saved list, no draft, no find button.
 */
export function asksTheServer(matcher: Matcher): matcher is Exclude<Matcher, "words"> {
  return matcher !== "words";
}

/**
 * Which matcher a URL is asking for, when it may not say.
 *
 * **No `withDefault`, because absence has to stay visible.** The rule is one
 * line and it is the whole reason this function exists rather than a constant:
 * a URL that carries `?find=` and no `?match=` is a *words* search, whatever the
 * default is today.
 *
 * That URL was the only spelling of a words search before 2026-08-26, so every
 * one that was pasted into a message, bookmarked, or left in somebody's history
 * is of that shape. Flipping the default without this would not have broken
 * them loudly — it would have opened them in meaning mode with the words they
 * were sent for sitting unread in a parameter nothing looks at, which is the
 * quiet kind of wrong. Found by a GPT Sol review of this change, which is also
 * where the point that updating `Library.tsx` is not the same as covering the
 * URLs already in the world came from.
 *
 * It is safe in the other direction because **`?find=` is cleared on the way
 * into meaning mode** (SearchPanel.tsx § Box): a live meaning search never has
 * one set, so "has `find`" cannot mean anything but words.
 */
export function resolveMatcher(match: Matcher | null, find: string | null): Matcher {
  if (match !== null) return match;
  return find !== null && find.trim() !== "" ? "words" : DEFAULT_MATCHER;
}

/**
 * The literal text being matched, in `words` mode.
 *
 * **It is in the URL because it changes what the article looks like** — every
 * occurrence is washed while it is set — which is the rule this whole file
 * exists to keep (url-state.md). A pasted link to a search is a link to the
 * highlights it draws.
 *
 * `replace` and debounced, for exactly the reason `?at=` is: this is written on
 * every keystroke, browsers rate-limit history writes, and a Back button that
 * walked backwards through a half-typed word one letter at a time would be
 * useless. The debounce is shorter than the scroll one because a search is
 * *finished* sooner than a scroll settles — you stop typing when you mean it.
 *
 * No validation beyond emptiness: any string is a legitimate thing to look for,
 * and a matcher that refused some of them would be refusing prose the article
 * might contain. An empty value is `null`, which is "not searching" rather than
 * "searching for nothing" — the difference between an unmarked article and one
 * where every gap between characters is a match.
 */
export const findParam = createParser<string>({
  parse: (value) => (value.trim() === "" ? null : value),
  serialize: (value) => value,
}).withOptions({ history: "replace", limitUrlUpdates: debounce(200) });

/**
 * Which saved meaning-search is showing, or none for the list of them.
 *
 * A run id is minted by `mintId`, so it is a block id by construction and the
 * same parser validates it — the trick `?thread=` and `?term=` both use, and
 * the same "a mangled link degrades to nothing" behaviour falls out, which here
 * means the list of saved searches rather than an error.
 *
 * `replace`, not `push`. Stepping between saved searches while you read is
 * browsing, not navigating, and `mode` already put one entry on the stack for
 * the trip into search — which is the entry Back should use. Same call as
 * `?thread=` and `?term=`.
 */
export const runParam = parseAsBlockId.withOptions({ history: "replace" });

/**
 * **Which saved meaning-searches are switched on** — `runs=k3m9qt,p7x2vb`.
 *
 * The plural is the parameter that matters now; `?run=` above is kept only so
 * that a link written before 2026-08-26 still opens the search it names. The
 * reconciliation is `resolveRuns`, one function below, and it is the same shape
 * as `resolveMatcher`: a rule about what an *absent* parameter means, written
 * once, rather than a default that would erase the distinction.
 *
 * Comma-separated and spelled out, exactly like the retired `?cols=` was, and for the reason
 * given there — these URLs get pasted to people, and a reader should be able to
 * see what a link is going to show them. Ids are already URL-safe by
 * construction (docs/project/block-ids.md), so nothing needs encoding.
 *
 * **Order is preserved rather than sorted.** the retired `?cols=` sorted because a set of
 * depths has a natural order and two spellings of one view should be one
 * string; a set of ids does not. Sorting them would order the reader's searches
 * by a random six characters, which is not an order — so the order kept is the
 * one thing here that means anything, which is the order they switched them on
 * in. Nothing downstream depends on it (the marks stack by palette slot, and
 * the results list sorts by place or confidence), so this is about the URL
 * being readable rather than about the view.
 *
 * Duplicates are dropped, because two ticks of one box is one tick.
 *
 * **The empty set serializes to `runs=none`, and that is load-bearing.** It is
 * the same trick `?cols=` played with `none` until it retired, and here it is not merely
 * tidy — without it the legacy fallback below resurrects a search the reader
 * has switched off. An empty list joined with commas is `""`, `""` parses back
 * to "no valid ids", and "no valid ids" is indistinguishable from *absent*, at
 * which point `resolveRuns` reads the old `?run=` and switches it on again. So
 * `?run=a` → untick → reload → `a` is back, with no way for the reader to make
 * it stop. Found by a GPT Sol review, 2026-08-26.
 *
 * A *mangled* value still degrades to nothing, which is the right answer for a
 * hand-edited URL. `none` is the only spelling of "deliberately empty".
 *
 * `replace`, like `?run=` before it and for the same reason: switching a saved
 * search on while you read is browsing, not navigating, and `?mode=` already
 * put the entry on the stack that Back should use.
 */
/** The empty set, which would otherwise serialize to an empty string. */
const NO_RUNS = "none";

export const parseAsIdList = createParser<string[]>({
  parse(value) {
    if (value === NO_RUNS) return [];
    const parts = value.split(",").filter((p) => p !== "");
    /* Every id validated, and a single bad one drops **only itself**. The retired `?cols=`
       took the opposite view and rejected the whole value, which is right there
       because a depth list is short and hand-written; a run list is machine-
       written and long-lived, and the id most likely to be wrong in one is a
       search the reader deleted on another machine. Throwing away the other
       four searches because of it would be the worst available answer. */
    const ids = [...new Set(parts.filter((p) => isSpideryarnId(p)))];
    return ids.length === 0 ? null : ids;
  },
  serialize: (value) => (value.length === 0 ? NO_RUNS : [...new Set(value)].join(",")),
  eq: (a, b) => a.length === b.length && a.every((id, i) => id === b[i]),
});

export const runsParam = parseAsIdList.withOptions({ history: "replace" });

/**
 * Which saved searches a URL is asking to switch on, when it may not say.
 *
 * **No `withDefault`, because absence has to stay visible** — the same sentence
 * `resolveMatcher` above is built on, and the same reason. A URL carrying
 * `?run=<id>` and no `?runs=` was written when a search panel could show
 * exactly one search at a time, and it means *switch that one on*. There are
 * such URLs in messages and bookmarks and browser histories; flipping to the
 * plural without this would open every one of them on an article with no marks
 * on it and a parameter nothing reads, which is the quiet kind of wrong rather
 * than the loud kind.
 *
 * It is safe in the other direction because **`?run=` is never written any
 * more**: the panel serializes the plural only, so a live URL that has one can
 * only have got it from an old link.
 *
 * And note what `runs` being *present but empty* has to mean, because getting
 * this wrong is a bug the reader cannot escape from: `?runs=none` is the reader
 * saying "none of them", and it must beat a leftover `?run=`. That is why the
 * empty set has a spelling of its own rather than serializing to nothing —
 * `parseAsIdList` above has the full account.
 *
 * The default is the **empty** set, which is Greg's ask on 2026-08-26 that the
 * boxes start unticked. Landing on an article in search mode therefore paints
 * nothing until the reader says so — the rule the glossary and the summaries
 * both already follow: *the article acquires marks when the reader asks for
 * them and at no other time.*
 */
export function resolveRuns(runs: string[] | null, run: string | null): string[] {
  if (runs !== null) return runs;
  return run !== null ? [run] : [];
}

/**
 * How the results list is ordered.
 *
 * **`prioritised` is the default since 2026-09-15** — Greg, 2026-09-12: *"Make
 * prioritized the default submode for search."* It was `document`, the ordering
 * the reader already has in their head, and prioritised *is* that ordering with
 * the weakest answers held back under `?conf=` — whose starting position came
 * down to 30 at the same time, so on the runs we have it holds back nothing.
 * Two consequences, both accepted (search.md § Prioritised): a link written
 * while `document` was the default carries no `?order=` (nuqs leaves a default
 * out) and now opens prioritised; and a leftover `?conf=` in such a link, which
 * filtered nothing, now filters.
 *
 * `document` — where each passage sits in the article, nothing hidden — is
 * still one press away. `confidence` is the reader asking for the model's own judgment about
 * its own answers, which is worth offering and is never worth doing silently:
 * the same condition Greg attached to the glossary's scores on 2026-08-25, and
 * for the same reason.
 *
 * A separate parameter from `?sort=`, which belongs to the glossary, rather
 * than one shared one with five legal values. Two modes' orderings have nothing
 * in common but the word, and `sort=difficulty` arriving in search mode would
 * be a value with no meaning that something would eventually have to guess at.
 *
 * `prioritised` is the third, added 2026-08-26 at Greg's request, and it is the
 * only one of the three that is not purely an ordering:
 *
 * > add a "Prioritised" ordering/filtering (kinda like how we do with Glossary)
 * > that orders by place but thresholds by confidence, and a threshold slider
 *
 * So it sorts exactly as `document` does and **hides** what falls under
 * `?conf=`. The word is spelt as the glossary spells it (`TERM_SORTS` above),
 * because it is the same idea in the reader's hands and two spellings of one
 * idea is a thing to have to remember.
 *
 * `push`: changing the order of a list is a deliberate act on the view.
 */
const HIT_ORDERS = ["document", "confidence", "prioritised"] as const;
export type HitOrder = (typeof HIT_ORDERS)[number];

export const orderParam = createParser<HitOrder>({
  parse: (v) => (HIT_ORDERS.includes(v as HitOrder) ? (v as HitOrder) : null),
  serialize: (v) => v,
})
  .withDefault("prioritised")
  .withOptions({ history: "push" });

/**
 * How much confidence a result needs to stay on screen in `?order=prioritised`
 * — the reader's own hand on the bar, the counterpart of `?gate=` above.
 *
 * **0–100 integer, the same unit `SearchHit.confidence` is in everywhere**, and
 * that is deliberate rather than incidental: docs/project/search.md § the unit
 * that changed silently is about a confidence that meant 0–1 on one side of a
 * boundary and 0–100 on the other. A threshold in a different unit from the
 * numbers printed on the rows it hides would be that bug wearing a slider.
 *
 * **No default, deliberately**, exactly as `gateParam` has none: absent has to
 * keep meaning *nobody has touched this*, and the panel resolves it to
 * `PRIORITY_CONF`. A default here would put the constant in two files.
 *
 * `replace` and debounced, for the same reason `?gate=` is: a range input fires
 * on every pixel of a drag, and a Back button that walked back through a drag
 * would be useless. Back should undo the `?order=` push that got you here.
 */
export const confParam = createParser<number>({
  /* Digits only, and that is not pedantry. `Number.parseInt` stops at the first
     character it does not like, so `?conf=0.5` would parse to **0** — a bar at
     zero, hiding nothing, with no error anywhere. And `0.5` is exactly the
     value a person would try, because `?gate=` two parsers above this one IS a
     0-1 fraction and they sit side by side in the same URL. `Number()` is no
     better on its own: `Number("")` is 0. So the shape is checked before the
     range, and anything else is nobody's choice rather than a guess at one. */
  parse: (v) => {
    if (!/^\d{1,3}$/.test(v)) return null;
    const n = Number(v);
    return n <= 100 ? n : null;
  },
  serialize: (v) => String(v),
}).withOptions({ history: "replace", limitUrlUpdates: debounce(200) });

/* ---------------------------------------------------------- summary mode --
   One control: `summary`, which of Summary's three views is open — two
   plain-words lengths and the thread.

   There used to be more. A `len` control chose between three generated lengths
   until 2026-08-31 (docs/plans/260831s-gist-only-summaries.md); a `gists` view
   drew the tree's gists as an outline, with `deep` choosing Parts or Sections,
   until 2026-10-01 — Greg: *"let's just get rid of parts and sections"*
   (spya-b3ggv4, docs/plans/261001p-summary-loses-parts-and-sections-a-touch-wider.md).
   An old link carrying either degrades to the default below. */

/**
 * Which picture the Diagram mode is drawing.
 *
 * Five of them, and the toggle is not a skin — see src/web/diagram.ts for what
 * each one is honest about, and for why there were eight until 2026-08-27 and
 * four until 2026-08-30. Short version: `force` is the relationships an outline
 * cannot hold, `drift` and `trail` are the article as paragraphs placed by
 * meaning, and `sketch` and `illustrated` are a model's drawing of the
 * argument. That is a real choice a reader makes, so it belongs in the URL like
 * every other bit of view state (docs/project/url-state.md).
 *
 * **`sketch` is the default since 2026-09-04**, and the reason is not the one
 * the default used to be chosen on. It is the only picture of the five that is
 * good enough to put in front of every reader — a reader said so
 * (SPIDERYARN-READING2-13), the other four went behind the experimental-features
 * switch, and a default nobody can see would be an odd thing to keep. It is
 * `sketch` whether that switch is on or off: one default rather than two, so a
 * link and a fresh arrival land on the same picture and nobody has to reason
 * about which reader they are.
 *
 * **This costs nothing to arrive at.** `sketch` is never drawn until it is
 * asked for — and since 2026-09-06 it is also what a press on the bar's Diagram
 * button *starts*, because this parser is what decides which picture that press
 * lands on (src/web/activation.ts § MODE_TARGET). An owner who arrives without
 * pressing — a pasted link, a Back step — still meets the invitation carrying
 * what it does and the wait (SketchView.tsx § the empty state), and spends nothing
 * until they press. The old default, `force`, was chosen for the
 * opposite property — it was the only one that drew something real *before* its
 * model call landed — which was the right rule while it was the picture
 * everybody saw.
 *
 * `push`, like the retired `?cols=`. Switching picture is a deliberate act on
 * the view and Back should undo it — and unlike stepping between glossary terms,
 * you do not do it twice in ten seconds.
 *
 * **A cut picture's name degrades to the default** rather than throwing, the
 * same rule as every other parser in this file — which is what stops a link
 * somebody pasted in August, saying `?diagram=strata` or `?diagram=tree`, from
 * opening a broken page.
 */
/**
 * **Sketch**, named once so that `diagramParam` and `diagramInSearch` below
 * cannot come to disagree about what a missing or unrecognised `?diagram=`
 * means. Why it is Sketch rather than Force is
 * [diagram.md](../../docs/project/diagram.md#why-force-was-the-default-and-why-sketch-is-now).
 */
const DEFAULT_DIAGRAM: DiagramKind = "sketch";

export const diagramParam = createParser<DiagramKind>({
  parse: (v) => (DIAGRAMS.includes(v as DiagramKind) ? (v as DiagramKind) : null),
  serialize: (v) => v,
})
  .withDefault(DEFAULT_DIAGRAM)
  .withOptions({ history: "push" });

/**
 * **Which picture a reader with this query string is looking at**, degraded the
 * way `diagramParam` degrades it — the same rule, from the same two constants,
 * for a caller that has a search string rather than a mounted `useQueryState`.
 *
 * One caller: the bottom bar, which arms the picture a press on Diagram is about
 * to open ([`Dock.tsx`](./Dock.tsx), `src/web/activation.ts` §
 * `activationForDiagram`). It cannot use the hook — it is not inside the
 * mode, and the value it needs is the one that *will* apply after the press.
 *
 * **It exists because reading the raw parameter is wrong in a way that is easy
 * to miss.** A link from August saying `?diagram=tree` names a picture that was
 * cut; `diagramParam` opens the Sketch, and a bar that armed the raw word armed
 * nothing at all — so the mode opened on an empty state and the press did
 * nothing, which is the behaviour this whole change exists to remove. GPT Sol,
 * reviewing the built code, 2026-09-06.
 */
export function diagramInSearch(search: string): DiagramKind {
  const named = new URLSearchParams(search).get("diagram");
  return named !== null && DIAGRAMS.includes(named as DiagramKind)
    ? (named as DiagramKind)
    : DEFAULT_DIAGRAM;
}

/**
 * What sideways means on the Drift picture.
 *
 * `spread` puts every paragraph on one sliding scale — the first principal
 * component of its embedding, which is honest about *degree*: two dots at the
 * same height and nearly the same x really are talking about nearly the same
 * thing. `lanes` groups them into a handful of topics and gives each topic a
 * column, which is legible at a glance and says nothing about how far apart two
 * topics are.
 *
 * Both, because Greg asked for both: *"maybe add a toggle so we can choose
 * between dimension reduction algorithms"* (2026-08-27). It is one of the two
 * things this round is trying to find out.
 *
 * Trail ignores this — it spends both axes on components — and the control is
 * hidden there rather than disabled, because a control that is visibly present
 * and does nothing is worse than one that is not there.
 *
 * `replace`, unlike `?diagram=`: this is a way of looking at one picture rather
 * than a different picture, and a reader flicking between the two to compare
 * them should not have to press Back eight times.
 */
export const diagramAxisParam = createParser<ScatterAxis>({
  parse: (v) => (v === "spread" || v === "lanes" ? v : null),
  serialize: (v) => v,
})
  .withDefault("lanes")
  .withOptions({ history: "replace" });

/**
 * What a dot's colour means on the two scatter pictures.
 *
 * `section` is the default and matches the other two pictures — the same eight
 * hues, meaning the same thing. `progress` is a sequential ramp from the start
 * of the article to the end, and it is the one that matters on **Trail**, whose
 * vertical axis is no longer position: without it nothing in that picture says
 * which end of the piece a dot came from. `topic` colours by the model's own
 * grouping, which is what makes a lane's membership visible when the lanes
 * themselves are switched off.
 *
 * Greg's call, 2026-08-27, when the trade-off was put to him with the two
 * palettes drawn out.
 *
 * `replace`, for the same reason as the axis above.
 */
export const diagramHueParam = createParser<ScatterHue>({
  parse: (v) => (v === "section" || v === "progress" || v === "topic" ? v : null),
  serialize: (v) => v,
})
  .withDefault("section")
  .withOptions({ history: "replace" });

/**
 * **Summary's three views**, in the order the band's control draws them: the
 * piece in plain words at two lengths, and the piece as a numbered thread.
 * Greg, 2026-10-03 (spya-thpsnd): *"it could just be briefer, fuller, and tweet
 * thread as three buttons somehow."*
 * docs/plans/261003l-fewer-top-level-modes-tweets-become-summary-s-thread.md.
 *
 * A vocabulary of its own rather than `SIMPLE_LEVELS` (src/types.ts), which
 * names what the `simple` step **writes**: Brief and Fuller, and since
 * 2026-10-04 no middle level (plan 261004f). The thread is a different step's
 * artefact altogether.
 */
export const SUMMARY_VIEWS = ["brief", "fuller", "thread"] as const;
export type SummaryView = (typeof SUMMARY_VIEWS)[number];

/** The view Summary opens on, named once for the parser and `summaryInSearch`. */
const DEFAULT_SUMMARY_VIEW: SummaryView = "brief";

const isSummaryView = (v: string | null): v is SummaryView =>
  v !== null && (SUMMARY_VIEWS as readonly string[]).includes(v);

/**
 * Which view Summary shows — `brief`, `fuller` or `thread`
 * (docs/plans/260930i-simple-summaries-eli15-sub-mode.md,
 * docs/plans/261001b-summary-controls-in-one-row-and-two-plain-words-levels-shaped-by-profile-and-goal.md,
 * docs/plans/261003l-fewer-top-level-modes-tweets-become-summary-s-thread.md).
 * *Which thing, within this mode*, so the shape of `?learn=` and
 * `?referee=`: in the URL, because it changes the whole band, and pushed,
 * because switching is a deliberate act Back should undo.
 *
 * **`brief` is the default**, and is omitted from the address: Greg,
 * 2026-10-01 (8N, spya-zw479b), *"In summary mode, default to the brief summary
 * when it opens for the first time"* — Fuller and Thread are written out, while
 * Brief stays absent; `last-view.ts` remembers the resulting view
 * (docs/plans/261002c-summary-opens-on-brief.md).
 * `simple` was the default until then, and a value until 2026-10-03; `gists`,
 * the outline this mode drew until 2026-10-01, went before it. An old
 * `?summary=simple` or `?summary=gists` reads as `brief` — the same
 * degrade-to-the-default rule as every other parser here.
 *
 * **Writing it never spends on the plain-words side.** Only a press on Brief or
 * Fuller (the band's control or a command-bar row) arms that run; Back, a
 * pasted link and a last-view restore arrive here and buy nothing. **`thread`
 * is the exception, and a deliberate one**: its band writes the thread when its
 * owner arrives and there is none (useAutoRun.ts § `useAutoRunOnArrival`), so
 * a restore never opens it (last-view.ts).
 */
export const summaryParam = createParser<SummaryView>({
  parse: (v) => (isSummaryView(v) ? v : null),
  serialize: (v) => v,
})
  .withDefault(DEFAULT_SUMMARY_VIEW)
  .withOptions({ history: "push" });

/**
 * **Which view a carried `?summary=` names**, degraded as `summaryParam`
 * degrades it — `diagramInSearch`'s twin, for the one caller that has no React
 * state to read: the bar on the metadata page (Dock.tsx). On the reading view
 * the bar is handed the parsed state instead, because the address lags a press
 * (activation.ts § `PressContext`).
 */
export function summaryInSearch(search: string): SummaryView {
  const asked = new URLSearchParams(search).get("summary");
  return isSummaryView(asked) ? asked : DEFAULT_SUMMARY_VIEW;
}

/* ---------------------------------------------------------- structure mode --
   docs/plans/261001q-structure-fisheye-expanded-and-arrow-keys.md. */

/**
 * Structure's four views: the fisheye, which opens up around the part you are
 * reading (both faces, StructureMode.tsx § `structureFace`); Expanded, every
 * part and section with its gist, in one list that scrolls; Figures, a list of
 * its figures, tables and media (spya-tkxu4g, plan 261224f); and Hover, the
 * fisheye where a mouse resting on a row goes there — an experiment, behind
 * the switch (Greg, 2026-10-23, spya-kaxamm;
 * docs/plans/261024k-structure-hover-submode.md).
 */
export const STRUCTURE_VIEWS = ["fisheye", "expanded", "figures", "hover"] as const;
export type StructureView = (typeof STRUCTURE_VIEWS)[number];

/**
 * Which of Structure's views is open — `fisheye` is the default, and omitted.
 * Greg, 2026-10-01 (spya-gxyhcc): "Add a toggle to Structure mode
 * to switch between the Fisheye submode (which should be the default …) and
 * Expanded mode". The shape of `?learn=` and `?summary=`: in the URL because
 * it changes the whole band, pushed because switching is a deliberate act Back
 * should undo, and an unknown value opens the default. Nothing to generate, so
 * writing it never spends.
 */
export const structureParam = createParser<StructureView>({
  parse: (v) => (STRUCTURE_VIEWS.includes(v as StructureView) ? (v as StructureView) : null),
  serialize: (v) => v,
})
  .withDefault("fisheye")
  .withOptions({ history: "push" });

/** Structure's view in a query string — `learnInSearch`'s shape, for the command bar (CommandBar.tsx § `subModeRows`). */
export function structureInSearch(search: string): StructureView {
  const named = new URLSearchParams(search).get("structure");
  return (named === null ? null : structureParam.parse(named)) ?? structureParam.defaultValue;
}

/* ------------------------------------------------------------ referee mode --
   The mode for somebody who has been asked to peer-review the piece. One
   parameter, and it names which of the six sub-modes is open.
   docs/plans/260831an-referee-mode-for-peer-reviewers.md. */

/**
 * Which of Referee's six sub-modes is open.
 *
 * `criteria` is the referee's own criteria run over the piece, `claims` is what
 * it promises against where it delivers, `mirror` is the model reading the
 * referee's own comments rather than the paper, `notes` sorts the referee's
 * own words for their report, `candidates` is the editor's question of who
 * should review it, and `hidden` is the check of the
 * document's own source for text hidden from the reader. Genuinely different things to be
 * looking at rather than skins on one, so it belongs in the URL like every
 * other bit of view state (docs/project/url-state.md).
 *
 * **Diagram's `?diagram=` is the precedent, deliberately and exactly** — same
 * parser shape, same `push`, same degrade-to-the-default. Switching sub-mode is
 * a deliberate act on the view and Back should undo it, and unlike stepping
 * between glossary terms you do not do it twice in ten seconds.
 *
 * `isRefereeView` and not a second `REFEREE_VIEWS.includes` here, for the
 * reason `modeParam` above gives: one place decides what a sub-mode is, so the
 * answer cannot drift, and an unknown value opens the default rather than an
 * error page. The vocabulary itself is in src/web/referee-views.ts, which
 * imports nothing.
 */
export const refereeParam = createParser<RefereeView>({
  parse: (v) => (isRefereeView(v) ? v : null),
  serialize: (v) => v,
})
  .withDefault(DEFAULT_REFEREE_VIEW)
  .withOptions({ history: "push" });

/* ---------------------------------------------- Learn's three sub-modes --
   docs/plans/260831al-review-quiz-sub-mode.md. The key was `?remember=` until
   2026-10-06 and is not aliased: an old link opens Learn at Recall
   (docs/plans/261006a-remember-identifiers-become-learn-all-the-way-down.md;
   last-view.ts § `NEVER_REMEMBERED` keeps such a link a link). */

/** Free recall, or the questions the piece asks you back. */
/* In the order the chips are drawn: Recall, Explore (since 2026-10-03,
   docs/plans/261003l-reader-notes-chat-tool-and-explore-sub-mode-of-remember.md),
   Quiz. The two conversations sit together and the one that is not a
   conversation comes last. Tutorial sat between Recall and Explore from
   2026-10-02 until 2026-10-20, when Recall absorbed it; an old
   `?learn=tutorial` is lifted to Recall before anything reads it (router.ts §
   `liftLegacyLearnTutorial`), and would read as Recall here anyway.
   docs/plans/261020m-recall-and-tutorial-become-one-recall.md. */
export const LEARN_VIEWS = ["recall", "explore", "quiz"] as const;
export type LearnView = (typeof LEARN_VIEWS)[number];

/**
 * Which part of Learn is open — `recall` (the default, omitted), `explore` or
 * `quiz`. Explore is a conversation like Recall, with its own one thread, so `?thread=` follows them exactly as it follows
 * Recall; only Quiz clears it.
 *
 * **This does not break url-state.md's rule the way `?stance=` would have.** A
 * stance changes nothing on screen and is therefore component state; a sub-mode
 * changes the entire band, and a reader who lands on a shared link must land
 * where the link-maker was. Same shape as `?diagram=` and `?referee=` — *which
 * thing, within this mode* — and it pushes history for the same reason:
 * switching is a deliberate act on the view and Back should undo it.
 *
 * **Its collision with `?thread=` is defined rather than left to fall out**,
 * because `?mode=learn&learn=quiz&thread=<id>` would otherwise leave a
 * Learn conversation selected and invisible. The three rules are implemented
 * in `LearnBand` (src/web/App.tsx), not here, because they are navigations
 * rather than parsing:
 *
 * - switching to Quiz sets `learn=quiz` **and clears `thread`, in one
 *   navigation** — two would put a half-state on the Back stack;
 * - opening a Learn conversation sets `learn=recall` and `thread=<id>`,
 *   also in one;
 * - a pasted URL carrying both: **Quiz wins**, and `thread` is dropped with a
 *   *replace*, so the reader's Back button does not land them on the broken
 *   combination they were just rescued from.
 *
 * **Which question is open, and whether the list is expanded, stay OUT of the
 * URL** — a deliberate exception, decided rather than overlooked. The rule
 * those parameters serve is that a shared link lands you where the link-maker
 * was; here the thing a link would frame is an answer that does not survive a
 * reload anyway, so the parameter would promise a continuity v1 does not have.
 * It arrives with stored attempts, which is what would make it true.
 *
 * An unknown value degrades to the default rather than throwing, the same rule
 * as every other parser in this file.
 */
export const learnParam = createParser<LearnView>({
  parse: (v) => (LEARN_VIEWS.includes(v as LearnView) ? (v as LearnView) : null),
  serialize: (v) => v,
})
  .withDefault("recall")
  .withOptions({ history: "push" });

/**
 * **Which part of Learn a query string names**, through `learnParam`, so
 * an unknown word is Recall here as it is on the reading view — `diagramInSearch`'s
 * reason. For the metadata page's Learn link, which has no nuqs state to ask
 * (Dock.tsx § `modeLinkHref`).
 */
export function learnInSearch(search: string): LearnView {
  const named = new URLSearchParams(search).get("learn");
  return (named === null ? null : learnParam.parse(named)) ?? learnParam.defaultValue;
}

/* -------------------------------------------------------------- sources -- */

/**
 * **Which of Sources' ten sub-mode addresses the band draws** — `?sources=`,
 * since 2026-10-09 (docs/plans/261009l-peer-review-mode-merges-citations-and-debate.md).
 * It was `?peer-review=` while the mode was called Peer review, earlier that
 * day, and an old one is lifted to this before anything reads it (router.ts §
 * `liftLegacySources`; docs/plans/261009w-peer-review-becomes-sources-all-the-way-down.md).
 *
 * `where` is *Where it sits*, the owner's default since 2026-10-25 (plan
 * docs/plans/261025h-sources-becomes-three-chips-a-cost-ladder-and-experiments.md,
 * decision 7): the papers that came after the piece, the works it leans on,
 * and the literature search;
 * `digest` is the sources digest, one text on what the piece cites and who
 * cites it, for the owner only and behind the experimental switch (since
 * 2026-10-30, plan 261030b);
 * `bibliography` is what the piece cites (the Citations mode until 2026-10-09);
 * `not-cited` is papers close to it that its bibliography does not list, from
 * OpenAlex, for the owner only (since 2026-10-11, plan 261011ac);
 * `links` is the web addresses in the article's own markup;
 * `reception` is what others have written about the piece itself; `claims` is
 * the list of the claims the piece rests on (since 2026-10-08, plan 261008i
 * § 2), with an older search's claim sources under it; `investigate` is the owner's
 * launcher of questions for Chat (since 2026-10-20, plan 261020n Stage 2).
 * Reception and Claims were
 * Debate's `?debate=` from 2026-10-03, which this replaced: an old
 * `?mode=debate&debate=claims` is lifted to `?mode=sources&sources=claims`
 * before anything reads it (router.ts § `liftLegacySources`). *Which thing, within this
 * mode*, so the shape of `?summary=` and `?referee=`: in the URL, because it
 * changes the whole band, and pushed, because switching is a deliberate act
 * Back should undo.
 *
 * **These are the addresses, not the chips.** Since plan 261025h the owner's
 * chip row is four (`SOURCES_CHIPS`), and Reception, Claims, Not cited and
 * Investigate are tools reached from inside *Where it sits*, at the addresses
 * they always had; `chipOf` says which chip each address lights.
 *
 * **`where` is the default** and is omitted from the address; an unknown
 * value reads as it. It was `bibliography` until 2026-10-25 (Greg: "this
 * should be the first submode", 2026-10-09), so an old address that meant
 * Bibliography is lifted to an explicit `sources=bibliography` (router.ts §
 * `liftLegacySources`), while a bare `?mode=sources` gets the new default on
 * purpose. A visitor has no *Where it sits* and reads `where` as Bibliography
 * (`visitorSourcesView`), so a visitor's default is unchanged.
 *
 * **Writing it never spends.** Each sub-mode's work starts on its owner's
 * press and only then — the mode's button, the sub-mode's command-bar row or
 * its chip: a press landing on *Where it sits* or Bibliography arms the
 * `bibliography` list, and nothing else does (activation.ts §
 * `activationForSources`). Reception's search and Claims' list are their
 * panels' own buttons since plan 261025h. Links, the article's own
 * hyperlinks (since 2026-10-11, plan 261011d), has no work to arm: it is read
 * off the blocks in the browser. Not cited arms nothing either: its search is
 * the panel's own button, because it sends the piece's words to OpenAlex. Investigate
 * arms nothing: each of its rows is one press that sends one chat question.
 * Back, a pasted link and a last-view restore arrive here and buy nothing.
 *
 * **`guess-first` and `evidence-first` are the two experiments** (plan
 * 261025h, Stage 4; `SOURCES_EXPERIMENTS`): reached from *Where it sits*'
 * tools row with the experimental switch on, free, reading the stored dossier
 * and arming nothing.
 */
export const SOURCES_VIEWS = [
  "where",
  "digest",
  "bibliography",
  "not-cited",
  "links",
  "reception",
  "claims",
  "investigate",
  "guess-first",
  "evidence-first",
] as const;
export type SourcesView = (typeof SOURCES_VIEWS)[number];
/**
 * **Sources' two experiments** (plan 261025h, Stage 4, GPT Sol's F12 and
 * F13): *Guess first* and *Evidence first*, each a way of meeting the
 * literature search's findings before reading the model's verdict. Behind the
 * experimental switch, and offered only on *Where it sits*' tools row: no
 * chip, and no command-bar row (sub-modes.ts § `subModesOf`). Hidden from the
 * controls, not unreachable: a pasted address draws the experiment whatever
 * the switch says, and its crumb leads back to *Where it sits*
 * (docs/project/experimental-features.md § The four rules).
 */
export const SOURCES_EXPERIMENTS = ["guess-first", "evidence-first"] as const satisfies readonly SourcesView[];
export type SourcesExperiment = (typeof SOURCES_EXPERIMENTS)[number];
export function isSourcesExperiment(view: SourcesView): view is SourcesExperiment {
  return (SOURCES_EXPERIMENTS as readonly SourcesView[]).includes(view);
}
/**
 * **The owner's chip row** (plan 261025h, decision 7 and GPT Sol's F2): four
 * chips, *Where it sits* first because it is the default, and since plan
 * 261030b *Digest* beside it, drawn only with the experimental switch on or on
 * its own address (SourcesMode.tsx § `SourcesViews`). The other four
 * addresses are tools inside *Where it sits* (`chipOf`).
 */
export const SOURCES_CHIPS = ["where", "digest", "bibliography", "links"] as const satisfies readonly SourcesView[];
export type SourcesChip = (typeof SOURCES_CHIPS)[number];
/**
 * **Which chip an address lights** — one exhaustive answer for the chip row's
 * `aria-checked`, its `.on` and `useRevealChosen`, so exactly one radio is
 * checked for every legal `?sources=` (GPT Sol's F2 on plan 261025h). The four
 * tools are reached from *Where it sits* and carry its link back, so they
 * light it. The owner's row only: a visitor's chips are their views.
 */
export function chipOf(view: SourcesView): SourcesChip {
  switch (view) {
    case "where":
    case "reception":
    case "claims":
    case "not-cited":
    case "investigate":
    /* The experiments are reached from *Where it sits* and carry its crumb back. */
    case "guess-first":
    case "evidence-first":
      return "where";
    case "digest":
      return "digest";
    case "bibliography":
      return "bibliography";
    case "links":
      return "links";
    default: {
      const unhandled: never = view;
      throw new Error(`unhandled Sources view: ${String(unhandled)}`);
    }
  }
}
/**
 * **The sub-modes a visitor's band draws**: all but *Where it sits*, the
 * Digest, Not cited and Investigate, which are the owner's. The Digest is
 * written with the owner's profile and quotes strangers' pages their press
 * fetched (plan 261030b, F3), so it has no public projection. *Where it sits* reads the owner's citer
 * list, which has no public projection yet (plan 261025h, GPT Sol's F3); Not
 * cited's route is owner-only, and a visitor's search would spend our OpenAlex
 * allowance (plan 261011ac § Who sees it); Investigate's every row hands a
 * question to Chat, and a visitor has no chat (plan 261020n § Visitors). A
 * visitor's chip row is these four, unchanged by plan 261025h. The two
 * experiments read the owner's dossier, which has no public projection either.
 */
export const VISITOR_SOURCES_VIEWS: readonly SourcesView[] = SOURCES_VIEWS.filter(
  (v) => v !== "where" && v !== "digest" && v !== "not-cited" && v !== "investigate" && !isSourcesExperiment(v),
);
/**
 * **What a visitor's band draws for `?sources=`**: the view it names, or
 * Bibliography for one the visitor does not have, so a bare Sources address
 * (the owner's *Where it sits*) or a shared `?sources=not-cited` or
 * `?sources=investigate` link opens the visitor's default list rather than an
 * empty band.
 */
export function visitorSourcesView(view: SourcesView): SourcesView {
  return VISITOR_SOURCES_VIEWS.includes(view) ? view : "bibliography";
}
/**
 * **The two sub-modes the shared Sources panel draws** — Reception and Claims.
 * Bibliography, Not cited, Links and Investigate have a panel each. A positive union
 * rather than Sources' views minus the others, so a new sub-mode cannot widen
 * it by being added (GPT Sol's F5 on plan 261020n): both SourcesMode
 * controllers route each view with an exhaustive `switch`.
 */
export type ReceptionAndClaimsView = "reception" | "claims";

export const sourcesParam = createParser<SourcesView>({
  parse: (v) => ((SOURCES_VIEWS as readonly string[]).includes(v) ? (v as SourcesView) : null),
  serialize: (v) => v,
})
  .withDefault("where")
  .withOptions({ history: "push" });

/**
 * **Which sub-mode a carried `?sources=` names**, degraded as
 * `sourcesParam` degrades it — `summaryInSearch`'s twin, for the bar off
 * the reading view (Dock.tsx), which has no React state to read. On the
 * reading view the bar is handed the parsed state, because the address lags a
 * press (activation.ts § `PressContext`).
 */
export function sourcesInSearch(search: string): SourcesView {
  const asked = new URLSearchParams(search).get("sources");
  return (asked === null ? null : sourcesParam.parse(asked)) ?? sourcesParam.defaultValue;
}

/* ------------------------------------------------------------ Reception -- */

/**
 * **How Reception's list is ordered** — `?receptionby=` (`?debateby=` before 2026-10-09), since 2026-09-29
 * (SPIDERYARN-READING2-5P, docs/plans/260929h-debate-mode-clearer-sources-and-orders.md).
 *
 * `prioritised` (*as found*, the default and absent), `date` or `stance`. The
 * panel draws what the rows can support (reception-order.ts §
 * `effectiveReceptionOrder`), which is Glossary's `?sort=` arrangement. An
 * unknown value parses to the default. **Claims ignores it**: that sub-mode is
 * always grouped by claim.
 *
 * `claim` was a fourth value until 2026-10-03, when *by claim* became the
 * Claims sub-mode. An old `?debateby=claim` never reaches this parser: it is
 * rewritten to `?debate=claims` first (router.ts § `liftLegacyDebateBy`), and that to
 * `?sources=claims` (§ `liftLegacySources`).
 *
 * **Its own key**, for `citeby`'s reason: every parameter survives a mode
 * switch, so a shared `?sort=` would carry one mode's order into another. `push`,
 * like `?citeby=`: changing the order is a deliberate act on the view, and Back
 * should undo it.
 */
export const RECEPTION_ORDERS = ["prioritised", "date", "stance"] as const satisfies readonly ReceptionOrder[];
/* And the other way: every `ReceptionOrder` is in the list, or this line stops compiling. */
const _everyReceptionOrderListed: Exclude<ReceptionOrder, (typeof RECEPTION_ORDERS)[number]> extends never ? true : never =
  true;
void _everyReceptionOrderListed;

export const receptionOrderParam = createParser<ReceptionOrder>({
  parse: (v) => (RECEPTION_ORDERS.includes(v as ReceptionOrder) ? (v as ReceptionOrder) : null),
  serialize: (v) => v,
})
  .withDefault("prioritised")
  .withOptions({ history: "push" });

/**
 * **How directly a page has to bear on its claim to stay on Claims' list** —
 * `?bears=loosely`, `?bears=partly` or `?bears=directly`; the relevance bar,
 * shown in Claims when some row carries the judgment.
 *
 * **The word, not a number**: these are three named stops of one model
 * judgment, and a number would read as a measurement. **No parser default**,
 * the call `?gate=`, `?bar=` and `?conf=` all make: absent is *nobody has
 * touched it*, which the panel resolves to `RELEVANCE_DEFAULT` in
 * reception-order.ts (`loosely`, which hides nothing), so the constant stays in
 * one file and *the reader chose the default* stays distinguishable from *the
 * reader chose nothing* — which is what the slider's reset button is drawn
 * from. An unknown word parses to `null`. `replace` and not debounced: there
 * are three stops, so a drag writes at most twice, but Back should still undo
 * the `?mode=debate` that got you here rather than a step of the slider.
 * docs/plans/260929h-debate-mode-clearer-sources-and-orders.md F5, F7.
 */
export const SOURCES_CLAIMS_BEARS_WORDS = ["directly", "partly", "loosely"] as const satisfies readonly SourcesClaimsBears[];
/* And the other way: every `SourcesClaimsBears` is in the list, or this stops compiling. */
const _everyBearsListed: Exclude<SourcesClaimsBears, (typeof SOURCES_CLAIMS_BEARS_WORDS)[number]> extends never ? true : never =
  true;
void _everyBearsListed;

export const bearsParam = createParser<SourcesClaimsBears>({
  parse: (v) => (SOURCES_CLAIMS_BEARS_WORDS.includes(v as SourcesClaimsBears) ? (v as SourcesClaimsBears) : null),
  serialize: (v) => v,
}).withOptions({ history: "replace" });

/**
 * **Which of Reception's threads narrows the list** — `?receptionthread=<theme id>` or
 * `?receptionthread=key` for the key sources (plan 260930j, SPIDERYARN-READING2-6M).
 *
 * Not `?thread=`, which is the open conversation. A reader's switch of mode
 * clears it unless the destination is Chat or deliberately chooses its own
 * conversation (Reader.tsx § `leaveTheChat`). A theme id is a `mintId`, so anything that is neither
 * that shape nor `key` parses to `null`. A well-formed id this debate does not
 * have — a link from before a re-run — gets through here and is read as *no
 * filter* by `selectedThread` (reception-threads.ts). `replace`, like `?bears=`:
 * it narrows a list rather than moving to a new view.
 */
/** `?receptionthread=key` — the key sources. A theme is its own id, which never spells this. Here rather than in reception-threads.ts so this eager file does not pull that one into every reader's first download (tests/eager-client-graph.test.ts). */
export const KEY_THREAD = "key";

export const receptionThreadParam = createParser<string>({
  parse: (v) => (v === KEY_THREAD || isSpideryarnId(v) ? v : null),
  serialize: (v) => v,
}).withOptions({ history: "replace" });

/**
 * **Which criteria are painting the prose** — `?crits=a,b` and `?crits=none`.
 *
 * `parseAsIdList` unchanged, which is the whole point of it being a value
 * rather than a shape to copy: the empty set's own spelling, the drop-one-bad-
 * id rule, the preserved order and the `replace` history are all decisions
 * `?runs=` already argued through, and a second list parser would be a second
 * place for `?crits=` and `?runs=` to disagree about what an empty one means.
 *
 * **The default is the empty set, and it is a rule rather than a nicety.**
 * Marks are default-off, exactly as saved searches are and for the reason the
 * glossary and the summaries already follow: *the article acquires marks when
 * the reader asks for them and at no other time.* Here it earns its keep twice
 * over, because it is also the cheap 80% of the anchoring problem the plan's
 * § 1 is about — the referee reads the paper before the model paints on it.
 *
 * **Two acts write into it without a tick being pressed**, and neither weakens
 * that: a criterion that has just *run* switches itself on, and pressing one of
 * its result rows switches it on (`CriteriaPanel`'s `onShow`). Both are the
 * referee asking — the rule is about *arriving* at a paper with nothing painted
 * on it, not about the tick being the only door. The visible sentence above the
 * list says so, because the first draft of it said the opposite and was read as
 * a promise the panel then broke.
 *
 * No legacy singular to reconcile, so there is no `resolveCrits` beside
 * `resolveRuns`: this parameter was born plural.
 */
export const critsParam = parseAsIdList.withOptions({ history: "replace" });

/**
 * **Which diverging ramp the whole of Referee mode is drawn with** —
 * `?refscale=rg` (the default, omitted) or `?refscale=br`.
 *
 * One scale for the mode rather than one per criterion, and that is a bug fix
 * rather than a tidy-up. The composer used to let each criterion pick, and the
 * two ramps put red at **opposite ends of the truth**: `valenceStep` sends
 * −100 → 0 and +100 → 8, `--div-rg-0` is red for *against* and `--div-8` is red
 * for *favour*. In the panel the words rescue it. In the prose, which since
 * 2026-09-02 is painted by valence too, there are no words — so one red
 * underline would have meant opposite verdicts in one document.
 *
 * In the URL rather than in a column, for what
 * [url-state.md](../../docs/project/url-state.md) says view state does here: it
 * needs no migration, it is what a shared link should carry, and it makes the
 * colour-vision switch work **retroactively** over criteria that were already
 * run — which a per-criterion column never could.
 * `referee_criteria.scale` is still written by new rows so the column does not
 * start lying, and is no longer read for display.
 *
 * `replace`, which is the precedent every display switch in this file follows
 * (`?axis=`, `?hue=`): it changes how one thing is painted rather than which
 * thing you are looking at, and a Back button that walked back through a
 * colour choice would be undoing the wrong act.
 *
 * An unrecognised value falls back to `rg` rather than throwing — a
 * hand-edited URL is not an error, and every other parser here treats it the
 * same way. `isDivergingScale` and not a second list of the two spellings, for
 * the reason `?mode=` and `?referee=` give: one place decides the vocabulary,
 * so the client and the database cannot drift apart about what `br` is.
 *
 * **There is no control for it yet.** It is honoured if present; the switch
 * arrives with the explainer card.
 */
export const refScaleParam = createParser<DivergingScale>({
  parse: (v) => (isDivergingScale(v) ? v : null),
  serialize: (v) => v,
})
  .withDefault(DEFAULT_DIVERGING_SCALE)
  .withOptions({ history: "replace" });

/* -------------------------------------------------------- the library --- */

/**
 * The shelf's own five parameters — `/?q=seth&by=length,title&dir=desc,asc&view=table`.
 *
 * These live on `/`, and every parameter above lives on `/read/<slug>`.
 *
 * **They are given names of their own rather than reusing `sort` and `order`,
 * and that turns out to be load-bearing rather than tidy.** An ordinary link
 * off the shelf is a bare path (`readHref`) and `carriedSearch` only runs
 * between one article's own views — but `main.tsx` rewrites the superseded
 * `/?slug=x` spelling to `/read/x` **keeping every other parameter it arrived
 * with**, so `/?slug=x&by=length` really does land on an article page carrying
 * `by=length`. Distinct names are what make that harmless. A cross-family
 * review found an earlier version of this comment claiming the boundary was
 * sealed, 2026-08-26. Beyond that: a URL should be readable without knowing
 * which page it is for, and a doc table with two rows called `sort` meaning
 * different things is a doc that has to apologise for itself.
 */

/**
 * What is in the search box.
 *
 * `replace` and debounced, the same call as `?find=` and for the same reasons:
 * written on every keystroke, browsers rate-limit history writes, and a Back
 * button that walked backwards through a half-typed word would be useless.
 *
 * No validation. Any string is a legitimate thing to look for; empty is `null`,
 * which is "not searching" rather than "searching for nothing".
 */
export const libraryQueryParam = createParser<string>({
  parse: (value) => (value.trim() === "" ? null : value),
  serialize: (value) => value,
}).withOptions({ history: "replace", limitUrlUpdates: debounce(200) });

/**
 * **A `?by=` parser, for one sortable table with its own default.**
 *
 * Which keys a table is ordered by, coarsest first — `by=length,title`.
 *
 * **A list rather than one value**, because since the move to TanStack Table a
 * shift-click adds a second key, and a compound order that the URL cannot carry
 * is an order you cannot reload into or send to anybody. One key is just a list
 * of one.
 *
 * The vocabulary is validated against the columns themselves rather than a list
 * repeated here — `sortingFromUrl` drops any id the table does not have, so a
 * mangled link degrades to the ordinary page rather than to an empty sort
 * that looks deliberate. This parser only has to get the *shape* right.
 *
 * `eq` is written out because `===` on two arrays is always false, and without
 * it nuqs never recognises the default and stamps `?by=added&dir=desc` onto
 * every link to the homepage.
 *
 * **One factory, because the default is the only page-specific half.** The
 * shelf's and the admin users list's were two copies of the same eleven lines
 * until 2026-10-21, and `/admin/articles` would have been the third (plan
 * 261021i § Stage 1). The default sits beside each call, in this eager file,
 * as a bare constant — never imported from a column module, for the reason
 * `ADMIN_DEFAULT_BY` gives below.
 */
export function byParam(defaults: string[]) {
  return createParser<string[]>({
    parse: (v) => {
      const ids = v.split(",").filter((s) => s !== "");
      return ids.length ? ids : null;
    },
    serialize: (v) => v.join(","),
    eq: sameList,
  })
    .withDefault(defaults)
    .withOptions({ history: "push" });
}

/** What `byParam` makes — the shape lib/useUrlSortedTable.ts takes. */
export type ByParam = ReturnType<typeof byParam>;

/** The shelf's — what you last opened, first (library-columns.tsx § DEFAULT_BY). */
export const libraryByParam = byParam(DEFAULT_BY);

/**
 * Which way round each key goes — `dir=desc,asc`, paired with `by` by position.
 *
 * **It has no default, and that is the whole point of it.** Absent means "each
 * key goes whichever way it naturally goes" — newest first for a date, longest
 * first for a length, A-to-Z for a title (`sortDescFirst` on the column, read
 * through `naturalDirections`). That is what lets `?by=title` be a link
 * somebody can type.
 *
 * **This had `.withDefault(["desc"])` for about an hour and it was a real bug**:
 * with a default, the parameter is never absent, so `sortingFromUrl`'s
 * per-column fallback never ran and `?by=title` gave Z-to-A — the exact
 * behaviour the fallback exists to prevent, in the exact link the fallback was
 * written for. nuqs's `clearOnDefault` cannot express this, because the default
 * here is *per column* rather than one value; so the shelf leaves the parameter
 * out itself when `isAllNatural` says it would add nothing. Found by a
 * cross-family review, 2026-08-26.
 *
 * **Named for the job rather than for the shelf**, and read by every page that
 * has a sortable table — the shelf and the admin lists. There is nothing
 * page-specific in it: unlike `by`, whose default names a column, this one is
 * the same three lines whatever the columns are, and two copies of it would be
 * two places for the paragraph above to be forgotten. It was `libraryDirParam`
 * until 2026-08-27.
 */
export const sortDirParam = createParser<("asc" | "desc")[]>({
  parse: (v) => {
    const parts = v.split(",");
    return parts.every((p) => p === "asc" || p === "desc")
      ? (parts as ("asc" | "desc")[])
      : null;
  },
  serialize: (v) => v.join(","),
  eq: sameList,
}).withOptions({ history: "push" });

/**
 * The admin users table's default sort: **who signed up most recently, first.**
 *
 * A list of accounts is a list of things that arrived, which is the one shape
 * where "newest first" is not a preference but the question — *who is new?*
 * The shelf moved off that default because a shelf is not an inbox
 * (library-columns.tsx § DEFAULT_BY); that page is.
 *
 * Single-key, for the same reason the shelf's is: a compound default lights two
 * chips on a page nobody has clicked, which reads as somebody else's sort left
 * behind.
 *
 * **It lives here rather than beside the columns it sorts**, which is where it
 * was until 2026-09-05. This file is eager — the reader imports it to read an
 * article — and `admin-columns.tsx` is 497 lines of administrator's table, so
 * one three-word import held the whole thing in every reader's startup. Moving
 * the page behind `React.lazy` without moving this would have changed nothing
 * at all, which is the trap
 * docs/plans/260905i-lazy-load-admin-and-design-routes.md is built around and
 * tests/eager-client-graph.test.ts now watches for.
 */
export const ADMIN_DEFAULT_BY = ["signedUp"];

/** What the admin users table is sorted by — `?by=signedUp`. */
export const adminByParam = byParam(ADMIN_DEFAULT_BY);

/**
 * The admin articles table's default sort: **added most recently, first** —
 * the order the page had before it could be sorted at all, and the same
 * "what arrived" question as the users list. Here, not beside its columns,
 * for `ADMIN_DEFAULT_BY`'s reason above.
 */
export const ADMIN_ARTICLES_DEFAULT_BY = ["added"];

/** What the admin articles table is sorted by — `?by=cost`. */
export const adminArticlesByParam = byParam(ADMIN_ARTICLES_DEFAULT_BY);

/**
 * The *Given* table's default sort on `/admin/vouchers`: **created most
 * recently, first** — the order the server sends and the table had before it
 * could be sorted. Here for `ADMIN_DEFAULT_BY`'s reason above.
 */
export const ADMIN_VOUCHERS_DEFAULT_BY = ["created"];

/** What the *Given* table is sorted by — `?tab=given&by=status`. */
export const adminVouchersByParam = byParam(ADMIN_VOUCHERS_DEFAULT_BY);

/**
 * Cards or the dense table — `view=table`.
 *
 * `push`, because switching how the whole shelf is painted is a thing Back
 * should undo. Absent is cards, which is the shelf as it was.
 */
export const libraryViewParam = createParser<ShelfView>({
  parse: (v) => (v === "cards" || v === "table" ? v : null),
  serialize: (v) => v,
})
  .withDefault("cards")
  .withOptions({ history: "push" });

/**
 * Everything, or only what you have never opened — `show=unread`.
 *
 * A filter rather than an end of the "last opened" sort, because a missing
 * value is not a small one — TanStack's `sortUndefined: "last"` keeps unopened
 * articles at the foot of that sort in *both* directions precisely so this chip
 * is the only way to ask the question.
 */
export const libraryShowParam = createParser<ShelfFilter>({
  parse: (v) => (v === "unread" || v === "all" ? v : null),
  serialize: (v) => v,
})
  .withDefault("all")
  .withOptions({ history: "push" });

/**
 * Which of the shelf's topics are chosen — `topics=neural network,memory`.
 *
 * Keys, not labels: the key is lowercased and plural-folded, so it survives a
 * label changing surface form between two loads (docs/project/shelf-terms.md).
 * Keys are words joined by spaces and never hold a comma — the extractor splits
 * at punctuation — so a comma is a safe separator.
 *
 * **No validation against the topics here**, because the topics are not known
 * when the URL is read. A key that is no longer among them is not applied while
 * they load and is dropped once they have (useShelfTerms.ts § `useChosenTopics`),
 * which is the only place that knows both halves.
 *
 * `push`, like `show`: choosing a topic is the same kind of act as pressing
 * Unread, and Back should undo it. The drop of a stale key is written with
 * `replace` at its call site, since it is a correction rather than an act.
 */
export const libraryTopicsParam = createParser<string[]>({
  parse: (v) => {
    const keys = [...new Set(v.split(",").filter((s) => s.trim() !== ""))];
    return keys.length ? keys : null;
  },
  serialize: (v) => v.join(","),
  eq: sameList,
})
  .withDefault([])
  .withOptions({ history: "push" });

/**
 * The reader's own tags chosen in the shelf's Tags row — `tags=ai,memory`.
 *
 * `libraryTopicsParam`'s shape and history, for its reasons; its own key so a
 * tag and a topic can never be mistaken for each other. **Never rewritten by
 * the page**: a tag that is not on any article in scope is ignored rather than
 * dropped, so an edit in flight or a shelf still loading cannot eat a filter
 * (plan 261003d § After GPT Sol's plan review, 4). Tags hold no comma
 * (src/tags.ts).
 */
export const libraryTagsParam = libraryTopicsParam;

/**
 * Whether the archived half of the shelf is in view — `archived=1`.
 *
 * It was `useState` inside the "Show archived" disclosure until 2026-09-28,
 * which was fine while nothing but that disclosure cared. The topics row does:
 * with this on, topics are chosen over active **and** archived articles, and the
 * archived list is narrowed by the same search, Unread and topics as the shelf
 * (docs/project/shelf-terms.md § Archived). A fact two components read belongs
 * in the URL, and it makes "my archive, narrowed to *memory*" a link.
 *
 * `push`: opening the archive is a deliberate act, and Back closes it.
 */
export const libraryArchivedParam = parseAsBit.withDefault(false).withOptions({ history: "push" });

/**
 * `?public=1`: the **Include public** chip — what other readers have shared,
 * in its own section under the shelf and narrowed by the same search box.
 * `push` for the archive's reason. Greg, spya-yy5x66; plan 261002b § Part A.
 */
export const libraryPublicParam = parseAsBit.withDefault(false).withOptions({ history: "push" });

/**
 * How the Topics row is drawn — pills on one line (absent), or one row per
 * topic with its colour, a count bar and its top articles: `topicsView=detail`.
 *
 * Greg, 2026-09-28: *"there should be a different way to show 'More detail' or
 * similar, that turns them into per-row-with-extra-detail rather than
 * pills-on-the-same-row"* (plan 260928d § Stage 2). In the URL rather than
 * `useState` because it is how the reader is looking at the shelf, and that is
 * what a reload or a pasted link should keep (docs/project/url-state.md).
 *
 * `push`, like `view`: repainting a whole row is a thing Back should undo.
 * Absent is pills, so a bare shelf address is the shelf as it was.
 */
export const libraryTopicsViewParam = createParser<"detail">({
  parse: (v) => (v === "detail" ? v : null),
  serialize: (v) => v,
}).withOptions({ history: "push" });

/**
 * **The Metadata sections a link may open** — `?section=ai-processing`.
 *
 * Since 2026-10-02, for the command bar's *Run again* rows: a run accepted on
 * the reading view lands on the Metadata page with its *AI processing* section
 * opened and flashed, where that step's row shows the run
 * (docs/plans/261002c-commands-do-more-and-an-interface-model-vision.md).
 *
 * **A closed list, not any section's id.** A section is otherwise local state
 * — open or shut is not worth linking to (PageSection.tsx § Section says why) —
 * so this is an address only for the places something in the app sends a
 * reader, and each one is a decision. The value is the section's id without
 * its `sec-` prefix (PageSection.tsx § `sectionId`), which
 * tests/metadata-section-param.test.tsx holds against the page itself, so a
 * renamed heading cannot leave a value here that opens nothing. Anything else
 * parses to `null` and does nothing, as a mangled `?at=` does.
 *
 * **`access-sharing` joined it later the same day**, for the bar's *Access &
 * sharing* row (stage B of the same plan; command bar rows in
 * src/web/article-commands.ts). That section mounts only once the page knows
 * there is a shelf row, which is the late arrival `useRevealOnArrival` waits
 * for rather than consuming the address before it can be carried out.
 *
 * **`what-it-cost` since 2026-10-24**, for the administrator's *What it cost*
 * row (src/web/admin-commands.ts, plan 261024n). The section is drawn only for
 * the administrator, so for anybody else the value finds nothing and is left
 * where it is, as an unknown one would be.
 */
export const METADATA_SECTIONS = ["ai-processing", "access-sharing", "what-it-cost"] as const;
export type MetadataSection = (typeof METADATA_SECTIONS)[number];

/**
 * `replace`: it is an instruction the page carries out once and then takes off
 * the address (Metadata.tsx § `useSectionOnArrival`), so neither writing it
 * nor removing it is a step Back should retrace. Never remembered
 * (last-view.ts), for the same reason.
 */
export const sectionParam = createParser<MetadataSection>({
  parse: (v) => (METADATA_SECTIONS.includes(v as MetadataSection) ? (v as MetadataSection) : null),
  serialize: (v) => v,
}).withOptions({ history: "replace" });

/**
 * A carried query string with `section=` set to this one — any earlier
 * `section` pair dropped, everything else kept byte for byte. Textual, for
 * `carriedSearch`'s reason (router.ts): a round trip through
 * `URLSearchParams` re-encodes `?crits=a,b` into something nobody can read.
 */
export function withSection(search: string, section: MetadataSection): string {
  const kept = searchWithout(search, "section");
  return kept ? `${kept}&section=${section}` : `section=${section}`;
}

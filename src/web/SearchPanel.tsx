/**
 * The search panel — the fourth **mode** in the band between the spine and the
 * prose. See docs/project/search.md, and docs/plans/260826a-chat-mode.md for where the
 * band came from.
 *
 * ## One box, two matchers
 *
 * The whole panel is arranged around a decision Greg made on 2026-08-26: the
 * literal matcher and the meaning matcher share one box and one results list,
 * and a toggle says which is running. The version this is borrowed from reached
 * the same arrangement and wrote down why —
 *
 * > Text search and meaning-based search answer different questions and their
 * > version ran both, side by side.
 *
 * — and its own summary of the relationship is the one this file implements:
 * *one place to look for things, two ways of matching.*
 *
 * The practical difference the reader has to feel, and which the panel is at
 * pains to make obvious, is **what pressing the key does**. In `words` the
 * results are already there as you type: free, instant, no round trip. In
 * `meaning` nothing happens until you submit, because submitting spends a model
 * call and about ten seconds, sometimes twenty or more. A box that quietly billed you per keystroke would be
 * the worst possible version of this feature.
 *
 * ## Why the results list is not a summary
 *
 * Every row is an **index into the article**: press it and the page goes there.
 * That is the same contract chat's citation chips hold, and it is what keeps
 * this on the augment side of the line in docs/project/product-vision.md — the panel
 * points at the prose, it does not stand in for it. Hence the two snippet
 * lengths rather than one: enough in the row to recognise a passage, enough on
 * hover to judge it, and never enough to save you the trip.
 *
 * ## Several searches at once, each with a colour — 2026-08-26
 *
 * Greg: *"assign a categorical colour to each of the Search highlights. And
 * then add a checkbox by each of them (default-false), and allow multiple to be
 * active, showing their results overlaid somehow. And a box at the top of the
 * Search column for select/deselect-all."*
 *
 * Three things follow, and each of them removed something rather than adding to
 * it.
 *
 * **There is no "open" search any more.** A saved search used to be a thing you
 * opened, which replaced the list with its results; `?run=` named the one that
 * was open. Now every saved search is on screen all the time with a box beside
 * it, and the results of every ticked one are in a single list underneath. So
 * the state is a *set* — `?runs=` (params.ts) — and the list-or-results ternary
 * this component used to be built around is gone. The rule the merged list has
 * to keep is the one the colour is for: every row says which question found it.
 *
 * **The box is now only ever a draft.** With no open search there is no
 * criterion arriving from the server to put into it, so the effect that did
 * that, and the `dirty` ref that guarded the effect against a fetch landing
 * while the reader typed, are both gone. The feature they existed for is not:
 * the ↺ button on a saved row puts its question back in the box, and it does it
 * from a click rather than from an effect, so there is nothing left to race.
 *
 * **Default-false is the same rule the glossary and the summaries follow.** A
 * reader who opens search mode sees an unmarked article until they say
 * otherwise. Asking a *new* question is the one thing that ticks a box for you,
 * because a search you just paid for and cannot see is not a result.
 *
 * ## The row and the box are not the same control — 2026-08-27
 *
 * Greg: *"if I click on a row, select that and deselect all the others (since
 * usually we care about just one at a time). If I want multiple-selection,
 * I'll use a checkbox."*
 *
 * The set stayed; what changed is which gesture builds it. Several-at-once is
 * the thing this panel *can* do, not the thing a reader usually wants, and the
 * `<label>` wrapping the whole row made the rare case the only case — every
 * press added or removed, so getting to "just this one" from four ticked was
 * four presses. Now the row is a button that sets the set to itself, and the
 * box beside it is the one that adds. See `Saved` for the two of them.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import {
  FloatingFocusManager,
  FloatingPortal,
  autoUpdate,
  flip,
  offset,
  shift,
  useClick,
  useDismiss,
  useFloating,
  useInteractions,
  useRole,
} from "@floating-ui/react";
import {
  AlertTriangle,
  LoaderCircle,
  Palette,
  RotateCcw,
  Sparkles,
  Trash2,
  Type,
  X,
  Zap,
} from "lucide-react";
import { worthRetrying } from "../messages.js";
import type { BlockId, SearchKind, SearchRun } from "../types.js";
import type { SavedSearch } from "./useSearch.js";
import type { Found } from "./search-hits.js";
import {
  applyConf,
  CONF_STEP,
  MIN_FIND_CHARS,
  PRIORITY_CONF,
} from "./search-hits.js";
import { StopRange } from "./StopRange.js";
import { hiddenNote, thresholdStops } from "./threshold.js";
import { asksTheServer, type HitOrder, kindFor, type Matcher } from "./params.js";
import { PALETTE_BY_HUE } from "./hit-colours.js";
import { ModeSurface } from "./ModeSurface.js";
import { Tooltip, TooltipGroup } from "./Tooltip.js";
import { Button } from "@/components/ui/button";
import { useRevealChosen } from "./useRevealChosen.js";
import { useRenderCount } from "./perf.js";
import { BandWaiting } from "./BandWaiting.js";
import { StaleNotice } from "./StaleNotice.js";
import { useStaleNotice } from "./useStaleNotices.js";
import { searchNoticeIdentity } from "../stale-notice.js";
import { putKeyboardAway } from "./useVisualViewport.js";
import { isImeComposing } from "./key-chord.js";
import { media } from "./media.js";
import { createSearchDraft, type SearchDraft, useDraftText } from "./search-draft.js";
import { PrivateCopy, type PrivateCopyFacts } from "./PublicChrome.js";
import { Excerpt } from "./Excerpt.js";
import { useFollowRow } from "./list-step.js";
import { DictationButton, DictationStrip } from "./DictationStrip.js";
import { keepDictation } from "./dictation-keep.js";
import { type DictationContext, useReaderTranscriber } from "./dictation-upload.js";
import { dictationReporter } from "./dictation-report.js";
import { useDictationField } from "./useDictationField.js";

/**
 * **Whose searches these are, and therefore what may be done to them.**
 *
 * Greg, 2026-09-04:
 *
 * > Only owner can create new searches. Everyone else can see the ones they
 * > have already created.
 *
 * So the four verbs live on the owner's arm and a visitor reaches none of them,
 * because there are none to reach — the same shape `CommentAccess`,
 * `TimelineAccess` and `DiagramAccess` already have, and the same reason:
 * a `readOnly` boolean leaves every button in the tree with a disabled
 * attribute somebody can delete, while an absent function cannot be called.
 *
 * **The three request fields are on the owner's arm too**, which is the part
 * worth noticing. `loaded` and `loadError` describe `useSearch` fetching
 * `/api/search/:slug`; `error` describes one of its writes. A visitor makes
 * none of those requests: their list arrived inside the page. Modelling the
 * fields on both arms would have meant the visitor band inventing
 * `loaded={true}` every render, which is a true value standing for a question
 * nobody asked.
 * docs/plans/260904c-more-modes-on-a-shared-link.md § Stage 4.
 */
/**
 * **Meaning search as you type** — what the box tells the typing session
 * (`useTypingSession` in src/web/modes/search/SearchMode.tsx, the rules in
 * src/web/quick-session.ts). The meaning matcher asks a quick run first;
 * words never calls these.
 */
export interface TypingControls {
  /** The reader changed the box. */
  edit(text: string): void;
  /** Enter or *find*: flush changed words into the row, and end the session. */
  flush(text: string): void;
  /** Does the open session own the quick row for these exact words? */
  ownsWords(text: string): boolean;
  /** ↺, or anything else that starts the next words afresh. */
  end(): void;
  blur(): void;
  focus(): void;
}

export type SearchAccess =
  | {
      kind: "owner";
      /**
       * Search-as-you-type for meaning's quick first pass (plan 261002h,
       * folded into meaning by 261012e). Absent, the quick run asks on Enter
       * and *find* only — which is what a test mounting the panel alone gets.
       */
      typing?: TypingControls;
      /**
       * **The draft this box shares with the bar's box** (plan 261002h stage
       * 3, src/web/search-draft.ts). Absent — a test mounting the panel on its
       * own — the box gets a private draft of the same shape, so there is one
       * code path either way.
       */
      draft?: SearchDraft;
      /** False until the first fetch has answered, either way — `SearchApi.loaded`. */
      loaded: boolean;
      /**
       * …and why it failed, if it did — `SearchApi.loadError`. Kept until a
       * reload, so a search run afterwards does not wipe it.
       */
      loadError: string | null;
      /** A transport failure on a write. Model failures live on the run that failed. */
      error: string | null;
      /** Requests this tab started and still has in flight, by run id. */
      running: ReadonlySet<string>;
      /**
       * **Quick rows whose thorough search is out and will replace them**
       * (plan 261004l). Such a row says so in place of its *thorough* button.
       */
      upgrading?: ReadonlySet<string>;
      /**
       * Those thorough searches' own rows, which are **not** in `runs` until
       * they are complete. Here so the one meaning button refuses the same
       * quick-then-thorough pipeline while its thorough half is hidden
       * (plan 261004l, review F6).
       */
      hidden?: readonly SavedSearch[];
      /**
       * Ask a question. `sourceId` is *thorough*'s: the quick row this
       * meaning search replaces, which the owner of the rows deletes.
       */
      onAsk(criterion: string, kind: SearchKind, sourceId?: string): void;
      onRetry(id: string): void;
      /**
       * Pin one saved search to a palette slot — `null` hands it back to the hash.
       *
       * Greg, 2026-08-27: *"In Search mode, I'd like to be able to change the
       * colour for a given row."* The panel deals in slot numbers only; see
       * `ColourPicker` at the foot of this file for why there is no library
       * behind it and why a colour value never reaches TypeScript.
       */
      onRecolour(id: string, colour: number | null): void;
      onDelete(id: string): void;
    }
  | {
      kind: "visitor";
      /**
       * Who this visitor is, for the private-copy offer drawn where the
       * owner's box is (plan 261007m). Search is the mode Greg's report was
       * about, so it is the dead end the offer most needs to reach.
       */
      copy: PrivateCopyFacts;
    };

interface Props {
  access: SearchAccess;
  /**
   * Which of the two matchers is running.
   *
   * **Pinned to `meaning` for a visitor**, upstream in `useSearchMode` — the
   * words matcher is free and would work, and it is out of v1 because its input
   * lives in the composer this reader does not get.
   * docs/plans/260904c-more-modes-on-a-shared-link.md § Stage 4.
   */
  matcher: Matcher;
  onMatcher(next: Matcher): void;
  /** The literal query, in words mode. Live-bound to `?find=`. */
  find: string | null;
  onFind(next: string | null): void;
  /**
   * Every saved meaning-search for this article, each carrying whether the
   * article has moved since it was answered — `SavedSearch` in useSearch.ts.
   */
  runs: SavedSearch[];
  /** Which of them are switched on — `?runs=`. Possibly none, which is the default. */
  active: string[];
  /** Its palette slot, for every saved run. `assignSlots` in hit-colours.ts. */
  slots: Map<string, number>;
  onToggle(id: string, on: boolean): void;
  /**
   * Show this one and nothing else — pressing the row rather than its box.
   * Greg, 2026-08-27: *"if I click on a row, select that and deselect all the
   * others (since usually we care about just one at a time). If I want
   * multiple-selection, I'll use a checkbox."*
   */
  onSolo(id: string): void;
  /** Every box at once — the control at the top of the list. */
  onToggleAll(on: boolean): void;
  /** The results of whichever matcher is running, already ordered and merged. */
  found: Found[];
  order: HitOrder;
  onOrder(next: HitOrder): void;
  /**
   * The same results *before* the prioritised bar, so the slider has a
   * denominator and its stops (every confidence a hit carries). `found` is
   * what survives; this is what there was.
   */
  all: Found[];
  /** Where the bar is, resolved — `?conf=` or `PRIORITY_CONF`. */
  gate: number;
  /** Whether the reader has actually moved it, so the reset can stay hidden. */
  gateMoved: boolean;
  onGate(gate: number | null): void;
  /** The row the reader last pressed, so the list and the prose agree. */
  openKey: string | null;
  onOpen(key: string, blockId: BlockId): void;
  /**
   * The article, for the stale banner's × (plan 261010a), which an owner's
   * dismissal is stored against. Visitors pass it too so their in-memory
   * dismissal cannot leak across client-side navigation to another article.
   * Absent only in a test that mounts the panel alone.
   */
  slug?: string;
}

export function SearchPanel({
  access,
  slug,
  matcher,
  onMatcher,
  find,
  onFind,
  runs,
  active,
  slots,
  onToggle,
  onSolo,
  onToggleAll,
  found,
  all,
  order,
  onOrder,
  gate,
  gateMoved,
  onGate,
  openKey,
  onOpen,
}: Props) {
  useRenderCount("SearchPanel");
  /* Narrowed once, so every guard below is the compiler checking one fact —
     the same move `CommentDialog` makes with `own` and `Dock` with its owner
     half. A visitor reaches none of the four verbs because there are none to
     reach. */
  const own = access.kind === "owner" ? access : null;
  /* **A visitor's list is loaded, and it never failed**, because it came with
     the page rather than from a request. Resolved here, once, so that `Saved`
     and `Results` below ask the same question of the same value — the two used
     to take the flag as a prop each, and this is the seam where the union turns
     back into the booleans they were written against. */
  const loaded = own === null || own.loaded;
  const loadFailed = own !== null && own.loadError !== null;
  /**
   * The draft question, lifted out of `Box`.
   *
   * It lives here rather than in the input because two things now write it: the
   * reader typing, and the ↺ on a saved row. Keeping it in `Box` and pushing the
   * second one in through a prop would need an effect to notice the prop
   * changed — which is the shape of the bug this component used to carry, where
   * a criterion arriving from a fetch overwrote what the reader was typing. A
   * click is not a race; an effect watching a value is.
   *
   * **Since plan 261002h stage 3 it lives in a store shared with the bar's
   * box** (src/web/search-draft.ts), because Search mode closing takes this
   * component with it and the bar's box needs the words to outlive that. The
   * rule above is unchanged: only a reader's edit or ↺ writes it.
   */
  const [ownDraft] = useState(createSearchDraft);
  const store = own?.draft ?? ownDraft;
  const draft = useDraftText(store);
  const setDraft = store.set;
  const box = useRef<HTMLInputElement>(null);
  /* Sol F2: opened from the bar's box, the panel leaves focus where the reader
     is typing. Read once, at mount, which is the only moment it matters.

     **Nor on a touch screen, when it mounts for a search already sent** — an
     `enter` handoff, which there is the command bar's *Quick search “X”* row
     (plan 261005i, Sol's F4). There is nothing left to type, and focus would
     raise the keyboard over the hits; `putKeyboardAway` is what the box's own
     Enter does for the same reason. The ⚡ (`quick`) asks for the box and
     still gets it, and at a desk the caret is here as it always was. */
  const [quietMount] = useState(
    () => store.barFocused() || (store.handoff()?.type === "enter" && media("(pointer: coarse)")),
  );
  /* The ⚡ in the bar focuses this box inside its own tap, when it is here. */
  useEffect(() => store.registerBox(() => box.current?.focus({ preventScroll: true })), [store]);

  /** Put a saved question back in the box, ready to be edited into the next one. */
  function reuse(criterion: string) {
    // The words put back are the start of the next search, not a revision of
    // the one being typed.
    own?.typing?.end();
    setDraft(criterion);
    /* Focus, because the only reason to press ↺ is to change the words. Without
       it the text appears somewhere the reader is not, and they have to click
       into it before they can do the thing they asked for. */
    box.current?.focus();
  }

  /* Whether *any* switched-on search is still out. In words mode there is
     nothing to wait for, so the spinner never shows: a literal match is
     already done by the time you have finished the keystroke. */
  const searching = runs.some((r) => active.includes(r.id) && r.status === "pending");

  /* Questions this tab still has out, ticked or not, as `ask` sends them —
     trimmed. A persisted `pending` is not enough: after the opening GET it may
     be another process's work or an orphan, and this tab receives no event
     when either finishes. SearchMode owns the in-flight ids it started. */
  const running = new Set(
    [...runs, ...(own?.hidden ?? [])]
      .filter((r) => r.status === "pending" && own?.running.has(r.id))
      .map((r) => runningKey(r.criterion, r.kind)),
  );

  return (
    <ModeSurface label="Search this article" feature="srch" mode="search">
      {/* **No head slot, and therefore no title row**, for the reason
          SummaryMode.tsx § `SummarySurface` gives at length: it said the mode's own name and the
          Dock is already saying it (Greg, 2026-09-05). The search box below is
          the mode, and it explains itself better than a word above it did. The
          `label` above — `aria-label` on the `<aside>` — names the region. */}

      {/* **Absent for a visitor, not disabled**, and it takes the words matcher
          with it — the box is one input over both, so there is no half of it to
          leave behind (the ternary in `Box` is the whole of that design). A
          reader following a shared link gets the list and the marks, and the
          two things they cannot have — asking a new question, and typing a
          literal one — are simply not on the screen.
          docs/plans/260904c-more-modes-on-a-shared-link.md § Stage 4. */}
      {own && (
        <Box
          ref={box}
          matcher={matcher}
          onMatcher={onMatcher}
          find={find}
          onFind={onFind}
          draft={draft}
          onDraft={setDraft}
          busy={asksTheServer(matcher) && searching}
          running={running}
          loaded={loaded}
          onAsk={own.onAsk}
          typing={own.typing}
          quietMount={quietMount}
          slug={slug}
        />
      )}
      {/* **And in its place, for a signed-in visitor, their own copy**, in
          which the box works. On a phone this band covers the banner that
          also carries it, so without this line a visitor in Search sees no way
          out at all (browser check, plan 261007m). Nothing for anyone else. */}
      {access.kind === "visitor" && (
        <PrivateCopy {...access.copy} className="srch-copy" />
      )}

      {/* Two slots, because a search clears only the second — useSearch.ts §
          `loadError`, plan 260908f § A. */}
      {own?.loadError && <p className="srch-error">{own.loadError}</p>}
      {own?.error && <p className="srch-error">{own.error}</p>}

      {/* The saved list and the results are on screen together now, rather than
          one replacing the other. That is the whole of the multi-search change
          seen from here: the ticks are the control and the list below is what
          they add up to, so a reader can watch one appear as they tick it.
          Words mode has no saved searches to tick, so it gets the results
          alone. The quick and meaning run kinds share the one list. */}
      {asksTheServer(matcher) && (
        <Saved
          access={access}
          runs={runs}
          loaded={loaded}
          loadFailed={loadFailed}
          active={active}
          running={running}
          slots={slots}
          onToggle={onToggle}
          onSolo={onSolo}
          onToggleAll={onToggleAll}
          onReuse={reuse}
        />
      )}
      {/* Above the results and below the ticks, because it is about the marks
          in the article as much as about the list: a stale run's passages are
          drawn wherever their quotes still match, and where the words have
          moved they land on the wrong ones or on nothing at all. Only for
          searches that are actually switched on — a warning about a run whose
          box is unticked is a warning about nothing on screen. */}
      <StaleNote runs={asksTheServer(matcher) ? runs : []} active={active} own={own !== null} slug={slug} />

      <Results
        found={found}
        all={all}
        order={order}
        onOrder={onOrder}
        gate={gate}
        gateMoved={gateMoved}
        onGate={onGate}
        openKey={openKey}
        onOpen={onOpen}
        matcher={matcher}
        slots={slots}
        runs={runs}
        loaded={loaded}
        active={active}
        typed={(find ?? "").trim().length}
        own={own !== null}
      />
    </ModeSurface>
  );
}

/**
 * How a request still out from this tab is told apart from another: its
 * trimmed words **and its stored run kind**. The one meaning matcher owns a
 * quick-then-thorough pipeline; saved rows still use the two kinds so a quick
 * row's *thorough* control can guard its own request. `useSearch.isRunning`
 * keys its ref the same way.
 */
function runningKey(criterion: string, kind: SearchKind): string {
  return `${kind}\u0000${criterion.trim()}`;
}

/**
 * The box, the two-way toggle, and the one submit.
 *
 * One `<input>` over **two sources of truth**. In words mode the text *is*
 * `?find=`, because a literal search changes what the article looks like and
 * therefore lives in the URL; in meaning mode it is a local draft that becomes a
 * saved run on submit, because writing the URL on every keystroke would either
 * cost history entries or spend model calls. The element is controlled in both —
 * `value` is always supplied — and which state it is controlled *by* is the
 * ternary below.
 *
 * (It used to be keyed on the matcher, with a comment claiming one mode was
 * uncontrolled. Neither was true: `value` was never undefined, so the remount
 * bought nothing except throwing the cursor position away. Caught by a GPT Sol
 * review, 2026-08-26.)
 *
 * ## What the toggle must not do, and used to
 *
 * Greg, 2026-08-26: *"if I have text in the input box when I switch from words
 * to meaning or vice versa, preserve it."*
 *
 * Two lifecycles is an implementation detail, and before this the reader could
 * see it: the words they had typed lived in `?find=` and the meaning draft lived
 * in `useState`, so pressing the other matcher emptied the box. That is the
 * worst moment to lose it — switching matcher is precisely the act of saying
 * *"try this same thing the other way"*, and the reader who does it has to
 * retype what they were looking at.
 *
 * So `switchTo` hands the text across the seam, in whichever direction it is
 * crossing, and does it **before** telling the parent, so the parent's own
 * clean-up (which drops `?run=` on the way into words mode) cannot land first
 * and wipe the value we are about to copy.
 *
 * `?find=` is cleared on the way *into* meaning mode rather than left behind.
 * A literal query sitting in the URL while a meaning-search is on screen would
 * be a parameter nothing is reading — and, worse, it is exactly the shape
 * `resolveMatcher` reads as "this URL is a words search" (params.ts).
 *
 * ## The effect that used to be here, and is not any more
 *
 * A saved run's criterion arrived from the server, not from the first render,
 * so this component carried an effect that put it in the box when it landed —
 * and a `dirty` ref to stop that effect deleting what the reader had typed in
 * the meantime, because landing on `?mode=search&run=<id>` focuses the box a
 * whole request before the criterion exists. That was a real race and the guard
 * was a real fix (found by a GPT Sol review, 2026-08-26).
 *
 * Both are gone as of the multi-search change, because the thing they were
 * guarding stopped existing: no search is "open", so nothing arrives from the
 * server that wants to be in the box. Putting a saved question back is now the
 * ↺ button on its row, which is a click, and a click cannot arrive while the
 * reader is halfway through a word. Worth writing down rather than deleting
 * silently — the guard looked like defensive coding and was not, and the reason
 * it is safe to remove is that its cause went, not that it was unnecessary.
 */
const Box = forwardRef<
  HTMLInputElement,
  {
    matcher: Matcher;
    onMatcher(next: Matcher): void;
    find: string | null;
    onFind(next: string | null): void;
    /** The meaning-mode draft, owned by `SearchPanel` — see the note there. */
    draft: string;
    onDraft(next: string): void;
    /** The spinner: a ticked search is still out. It no longer holds Find. */
    busy: boolean;
    /**
     * Questions still being searched for, as `runningKey`s — the one question
     * Find refuses to ask again is the same words *as the same kind*.
     */
    running: ReadonlySet<string>;
    /**
     * **Has the saved list come back — answered, failed or given up on?** Find
     * waits for it: `SearchApi.loaded` says why. Quick session controls hold
     * submission until then, so Enter/find can still record the intent.
     */
    loaded: boolean;
    onAsk(criterion: string, kind: SearchKind): void;
    /** Search-as-you-type, for the meaning matcher — see `TypingControls`. */
    typing: TypingControls | undefined;
    /** Do not take focus on mount: the bar's box has it (Sol F2). */
    quietMount: boolean;
    /** The article, for the microphone's vocabulary and its kept copy. */
    slug: string | undefined;
  }
>(function Box(
  { matcher, onMatcher, find, onFind, draft, onDraft, busy, running, loaded, onAsk, typing, quietMount, slug },
  ref,
) {
  /* The parent needs this to focus the box from ↺, and the input needs it for
     the focus-on-mount below and for `switchTo`. `useImperativeHandle` would
     hand back a narrowed object; there is nothing to narrow, so the ref is
     simply shared. */
  const box = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => box.current as HTMLInputElement, []);
  /* The matchers' bar, kept with its chosen one in view (useRevealChosen.ts). */
  const matchers = useRef<HTMLDivElement>(null);
  useRevealChosen(matchers, matcher);

  /* The box takes focus when the mode opens. A search panel you have to click
     into before typing is a search panel that costs two actions instead of one,
     and this one is only ever on screen because the reader asked for it.

     On mount only. Focus after a matcher switch is handled in `switchTo`, and
     it is handled there rather than here because it must depend on *how* the
     matcher was switched: a pointer click means "I want to type now", and a
     keyboard press inside the radio group means "I am still using this group".
     Same distinction, and the same `e.detail` test, as Dock.tsx § DockModes.

     **Except when the bar's box opened the mode** (plan 261002h, Sol F2): the
     reader is mid-word down there, and pulling focus up here would put the
     rest of their question somewhere they are not looking. */
  // biome-ignore lint/correctness/useExhaustiveDependencies: on mount only, as above — `quietMount` is read once.
  useEffect(() => {
    if (!quietMount) box.current?.focus({ preventScroll: true });
  }, []);

  const setDraft = onDraft;
  const value = matcher === "words" ? (find ?? "") : draft;
  /* Not `!busy` any more: several searches may run at once. Only an exact
     repeat of this meaning pipeline is refused; the quick and thorough halves
     still have separate stored kinds. See `running` in SearchPanel. */
  const asking = asksTheServer(matcher) ? kindFor(matcher) : null;
  /* Meaning, as you type: the session owns the asking, and Enter or *find*
     flushes the words into its quick row and ends it — **even when that row
     is still running**, if this open session owns it. That is exactly the
     state a pause leaves, and the flush starts the thorough search as soon as
     the quick answer lands (auto-thorough.ts § `submitted`). A closed or
     different session cannot make an exact repeat do anything, so it is
     refused visibly below. */
  const session = asksTheServer(matcher) ? typing : undefined;
  const ownsQuick = session?.ownsWords(draft) ?? false;
  const repeat = asking !== null && (
    running.has(runningKey(draft, "meaning")) ||
    (running.has(runningKey(draft, asking)) && !ownsQuick)
  );
  const ready =
    asking !== null && (loaded || session !== undefined) && draft.trim().length > 0 && !repeat;
  const ask = () => {
    if (!ready || asking === null) return;
    /* These words are being asked now; the dictation's hand-off below must
       not edit them into a second session. */
    heard.current = null;
    if (session) session.flush(draft);
    else onAsk(draft, asking);
    /* Enter and find share the accepted search: let go of a soft keyboard
       so the hits can be read. A refused search keeps the caret. */
    putKeyboardAway(box.current);
  };

  /**
   * **The microphone** (plan 261103a; Greg, spya-ubbygh: *"Search should have
   * a microphone dictation button"*) — the shared field, as every other box
   * has it (dictation.md § Adding it to a box). Both matchers, because the box
   * is one input over both.
   *
   * **Its writes never reach the typing session while it is listening.** On
   * Chromium the live phrases arrive through `onChange`, and an edit is what
   * asks a paid quick search after a pause — so a half-heard phrase would be
   * searched for. The session hears the words once, when a transcript lands
   * (`onCommit` tells us whether delivery succeeded), and from there they are
   * typed words: a quick search after the pause, revised by later edits.
   * `heard` carries them to the effect below, which runs once the dictation
   * is over and only if a transcript landed — a failed transcription leaves
   * Chromium's rough guesses in the box, and those are not to be searched for
   * unless the reader edits them (or Retry replaces them, which lands here
   * again). Keys typed while the microphone is on wait in `heard` too.
   *
   * `onDone` is Enter's own function, so a double press on Stop — and Enter or
   * *find* pressed while the microphone is busy — searches the landed words
   * (`finishThenDone`), as Feedback's Send does. `doneKey` is the matcher: a
   * wish made in words mode, where Enter only puts the keyboard away, must not
   * become a paid search because the toggle moved before the words arrived
   * (GPT Sol's plan review).
   */
  const heard = useRef<string | null>(null);
  const transcribe = useReaderTranscriber();
  const dictate = useDictationField<DictationContext>({
    value,
    onChange: (next) => {
      if (matcher === "words") onFind(next || null);
      else {
        heard.current = next;
        setDraft(next);
      }
    },
    onCommit: (delivered) => {
      // No transcript, or the span check refused it: rough guesses stay inert.
      if (!delivered) heard.current = null;
    },
    onDone: () => {
      if (matcher === "words") putKeyboardAway(box.current);
      else ask();
    },
    doneKey: matcher,
    box,
    context: slug === undefined ? { kind: "profile" } : { kind: "article", slug },
    transcribe,
    report: dictationReporter("search"),
    keep: keepDictation(`search:${slug ?? ""}`),
  });
  /* The words reach the session once the microphone is done with the box.
     After the field's own effects, so a double press's `ask` (which clears
     `heard`) has already flushed them and this asks nothing twice. */
  const dictationBusy = dictate.busy;
  const handoffMatcher = useRef<Matcher | null>(null);
  const wasDictating = useRef(false);
  useEffect(() => {
    if (dictationBusy && !wasDictating.current) handoffMatcher.current = matcher;
    else if (handoffMatcher.current !== matcher) handoffMatcher.current = null;
    wasDictating.current = dictationBusy;
  }, [dictationBusy, matcher]);
  /* Changing matcher keeps the text, but withdraws automatic submission too:
     cancelling onDone with doneKey alone still let a words-mode Enter become
     a paid quick search through edit(). Going away and back stays cancelled. */
  // biome-ignore lint/correctness/useExhaustiveDependencies: on the busy edge only; `session` and `matcher` are read as of that render.
  useEffect(() => {
    if (dictationBusy) return;
    const words = heard.current;
    heard.current = null;
    if (words !== null && handoffMatcher.current === matcher && matcher !== "words") session?.edit(words);
  }, [dictationBusy]);
  /** Enter's and *find*'s press: while the microphone is busy, search once its words land. */
  const press = () => {
    if (dictate.busy) dictate.submit();
    else ask();
  };
  /**
   * **Empty the box, and nothing else** — Escape's body, and the cross's
   * (plan 261005i). It used to also close the open search, back when there was
   * one; now the ticks own what is showing, and a clear that silently unticked
   * them would undo work the reader can see they did.
   */
  const clear = () => {
    heard.current = null;
    if (matcher === "words") onFind(null);
    else {
      setDraft("");
      session?.edit("");
    }
  };

  /**
   * Change matcher, taking whatever is in the box along with it.
   *
   * `toBox` is whether to move focus into the input afterwards — true for a
   * pointer click, false for a key press, so arrow-stepping the group does not
   * throw the reader out of it on the first press.
   */
  function switchTo(next: Matcher, toBox: boolean) {
    if (next !== matcher) {
      /* A crossing between words and meaning moves the text: one reads
         `?find=`, the other the draft. */
      if (matcher === "words") {
        setDraft(value);
        onFind(null);
      } else if (next === "words") {
        onFind(draft.trim() === "" ? null : draft);
      }
      onMatcher(next);
    }
    if (toBox) box.current?.focus();
  }

  return (
    <div className="srch-box">
      {/* The field and its microphone side by side, so the cross and the
          spinner keep their places inside the field (search.css). */}
      <div className="srch-line">
      <div className={`srch-field${value === "" ? "" : " srch-field--filled"}${busy ? " srch-field--busy" : ""}`}>
        <input
          ref={box}
          className="srch-input"
          type="search"
          /* The soft keyboard's Enter key says **Search**, and Enter does
             search: in meaning mode it asks, and in words mode — where the hits
             are already following every keystroke — it puts the keyboard away so
             the reader can see them. A key that promises something and then does
             nothing is worse than a key with no promise on it.
             docs/project/touch.md § What the Enter key promises. */
          enterKeyHint="search"
          value={value}
          readOnly={dictate.readOnly}
          placeholder={
            matcher === "words" ? "find these words…" : "describe what to look for…"
          }
          aria-label={
            matcher === "words" ? "Find these words" : "Describe what to look for"
          }
          onChange={(e) => {
            if (matcher === "words") onFind(e.target.value || null);
            else {
              setDraft(e.target.value);
              /* Typed while the microphone is on: held for its ending, as
                 its own words are, so no pause asks about a half-heard box. */
              if (dictate.busy) heard.current = e.target.value;
              else session?.edit(e.target.value);
            }
          }}
          onFocus={() => session?.focus()}
          onBlur={() => session?.blur()}
          onKeyDown={(e) => {
            /* Not the Enter that ends an IME composition: a reader typing
               Japanese or Chinese presses it to pick a word, not to ask half a
               question (keyboard.md § Enter in a text box; Sol's D9). */
            if (e.key === "Enter" && !isImeComposing(e)) {
              e.preventDefault();
              if (dictate.busy) dictate.submit();
              else if (ready) {
                ask();
              }
              /* Words mode has nothing to ask — the hits arrived as the reader
                 typed — so Enter dismisses the keyboard instead. On a phone that
                 is the whole point of the press; on a desktop it hands the arrow
                 keys back to the article, which is where they belong
                 (docs/project/keyboard.md). */
              else if (matcher === "words") e.currentTarget.blur();
            }
            /* Escape clears the search rather than closing the mode. The mode
               has a button of its own in the bar, and a key that sometimes
               empties a box and sometimes throws you out of the panel is a key
               nobody trusts. And not the Escape that dismisses an input
               method's candidate list, which is the IME's as its Enter is:
               that one is still cancelled, because a `type="search"` box is
               emptied by the browser itself on Escape (measured in Chrome,
               2026-10-07), but it clears nothing. */
            if (e.key === "Escape") {
              e.preventDefault();
              if (!isImeComposing(e)) clear();
            }
          }}
        />
        {busy && <LoaderCircle size={14} className="srch-spin" aria-label="Searching" />}
        {value !== "" && (
          /* **The cross that empties the box** (plan 261005i; Greg,
             2026-10-04: *"Q-panel-box-cross yes"*) — Escape's clear for a
             screen with no Escape, and for a hand already on the mouse. The
             cursor goes to the box, since the only reason to wipe is to type
             the next words; mousedown keeps it there if it already was, so a
             quick session does not see a blur in between. The bar's box has
             the same cross (DockQuickSearch.tsx § `dock-qs-clear`). */
          <button
            type="button"
            className="srch-clear"
            aria-label="Clear the search"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              clear();
              box.current?.focus({ preventScroll: true });
            }}
          >
            <X size={14} aria-hidden />
          </button>
        )}
      </div>
      {/* Hidden where the browser cannot open a microphone, as in every other box. */}
      {dictate.dictation.supported && (
        <DictationButton
          dictation={dictate.dictation}
          toggle={dictate.toggle}
          sendingAfter={dictate.sendingAfter}
          doubleStop={dictate.doubleStop}
          done="enter"
        />
      )}
      </div>
      <DictationStrip dictation={dictate.dictation} sendingAfter={dictate.sendingAfter} unsent={dictate.unsent} done="enter" />

      <div className="srch-modes">
        {/* A radio group and not two toggles: these are one of two, not two
            independent switches, and the difference is what a screen reader
            announces. Dock.tsx makes the opposite call for its mode buttons and
            says why — there, two is not enough to be worth the arrow-key
            behaviour a radiogroup promises; here the two sit inside one control
            with one label, which is exactly the case the role is for.

            **The group is its own element, and `find` is outside it.** A
            radiogroup's children are its radios; a submit button sitting among
            them is both an ARIA lie and a live bug, because the arrow handler is
            on the container and a reader who tabbed to `find` and pressed → would
            have switched matcher from a button that has nothing to do with the
            choice. */}
        <div
          ref={matchers}
          /* The part-switcher every mode shares (mode-band.css § the
             part-switcher, plan 261007h § F2). */
          className="srch-matchers summ-views"
          role="radiogroup"
          aria-label="How to match"
        >
          {/* biome-ignore lint/a11y/useSemanticElements: a radiogroup of <button>s is the documented ARIA pattern, and the same call Dock.tsx makes for the mode switcher — a real <input type="radio"> cannot carry an icon beside its label, and styling one to match means hiding the input and faking every state it already had */}
          <button
            type="button"
            role="radio"
            aria-checked={matcher === "words"}
            /* **A tab stop each, and no arrow keys.** The roving tabindex and
               the `onModeKey` handler that made it navigable went on
               2026-08-31: the arrows belong to the article (↑ / ↓ step it,
               ← / → choose the stride — keyboard.md), and this handler
               deliberately called `stopPropagation`, so all four died while a
               matcher had focus. Dock.tsx § DockModes has the reasoning, the
               cost, and why the ARIA authoring practice is being departed from;
               tests/arrows-belong-to-the-article.test.tsx holds it. */
            tabIndex={0}
            className={`srch-mode summ-view-btn${matcher === "words" ? " on" : ""}`}
            onClick={(e) => switchTo("words", e.detail > 0)}
            data-tip="Match the letters you type. Instant, and free."
          >
            <Type size={12} /> words
          </button>
          {/* biome-ignore lint/a11y/useSemanticElements: as above — one of two, in one group, with one label */}
          <button
            type="button"
            role="radio"
            aria-checked={matcher === "meaning"}
            tabIndex={0}
            className={`srch-mode summ-view-btn${matcher === "meaning" ? " on" : ""}`}
            onClick={(e) => switchTo("meaning", e.detail > 0)}
            /* Quick and meaning were two buttons until 2026-10-12 (plan
               261012e): now one, which asks the quick search as you pause and
               replaces each settled answer with the thorough one. */
            data-tip="Describe what you are looking for: a fast first pass in about a second, then a thorough search that replaces it."
          >
            <Sparkles size={12} /> meaning
          </button>
        </div>
        {/* Only in meaning, because only it has a moment of
            submission. In words mode there is nothing to press: the results are
            already there. Saying so with the absence of a button is clearer
            than a disabled one, which invites a reader to wonder what they did
            wrong. */}
        {asking !== null && (
          /* The run button every mode shares (plan 261007h § F3): it was a
             24px chip of its own, 12px shorter than the box above it. */
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="srch-go"
            /* `aria-disabled`, not `disabled`, because the card is what says
               *why* it will not run — "Waiting for your saved searches", "Already
               searching for this" — and the house Button drops pointer events
               when natively disabled, and a disabled button takes no focus
               (IconButton.tsx § `disabled`; plan 261017g). So the refusal is
               the handler's: `ask` checks `ready` first, which it did anyway,
               because `disabled` lands on the next render and the handler is
               what a press actually reaches. The Enter key asks the same. */
            aria-disabled={(!ready && !dictate.busy) || undefined}
            onClick={press}
            data-tip={
              !loaded
                ? "Waiting for your saved searches to load"
                : repeat
                  ? "Already searching for this — change the words to ask something else"
                  : "Search now — a fast first pass, then the thorough search"
            }
          >
            find
          </Button>
        )}
      </div>
    </div>
  );
});

/**
 * The saved meaning-searches, most recent first, each with a box and a colour.
 *
 * This list is the answer to the criticism the version this is borrowed from
 * earned: *theirs vanished on reload, which quietly makes the feature a toy —
 * nothing you produce with it can be returned to*
 * (docs/project/original-version/highlighting.md). Ticking a row here repaints
 * the whole article with no model call and no wait, because the saved answer
 * has already been fetched.
 *
 * ## Four targets on a row, and the two that look alike do different things
 *
 * The box and the words used to be one `<label>`, so pressing either toggled.
 * Since 2026-08-27 they are two controls, because Greg asked for the ordinary
 * reading of a list —
 *
 * > if I click on a row, select that and deselect all the others (since usually
 * > we care about just one at a time). If I want multiple-selection, I'll use a
 * > checkbox.
 *
 * — so **the box adds** (this search as well as whatever is already marked) and
 * **the row replaces** (this search and nothing else). Then ↺, which puts the
 * question back in the box so it can be edited into the next one, and 🗑, which
 * deletes.
 *
 * That is one more hit area than there was, and it is the arrangement
 * library.md § What you can do to a card describes giving up on — a nested
 * button inside a clickable row is a target that does two things depending on a
 * few pixels. What makes it survivable here and not there is that neither of
 * these two is destructive and both are one press from undoing: a mis-hit marks
 * the wrong searches for as long as it takes to press the right thing. The
 * pixels still matter, so the box keeps its own padding rather than sharing the
 * row's (search.css § .srch-saved-tick).
 *
 * ## The dot is not the only thing saying which colour this is
 *
 * It is the box, a swatch beside the words **and** the row's own left edge, in
 * the same hue; the swatch and the edge are at full strength whether or not
 * the row is ticked (2026-10-03, `spya-fwcwun`). One is easy to
 * miss at 11px, and colour discrimination in a small field is exactly where
 * this fails first — the same reason the former granularity columns' tints ran down
 * lightness as well as chroma (src/web/styles/tokens.css § --depth-1). Neither is load-bearing
 * on its own: the criterion is printed in full beside them, so a reader who
 * cannot tell two hues apart has still lost nothing but a shortcut.
 */
/**
 * The wait before the saved searches, and nothing at all if the wait is short.
 *
 * Behind `useSlow` since 2026-08-27. It used to draw the moment the panel
 * opened, so on a warm cache it was a spinner that appeared and vanished inside
 * 100ms — which reads as breakage, and is the failure the whole
 * empty-versus-loading rule is trying to avoid rather than a second copy of it.
 * useSlow.ts, and docs/project/web-client.md § Empty is not the same as not
 * asked yet.
 *
 * Its own component because `useSlow` is a hook and `Saved` returns early.
 */
function SavedLoading() {
  return (
    <div className="srch-empty">
      {/* The shared wait line (BandWaiting.tsx), in Search's own hue.
          `srch-waiting` holds the line's height across the first 600ms, so
          the panel does not grow when the sentence lands. */}
      <BandWaiting className="srch-working srch-waiting" spinnerClassName="srch-spin">
        Fetching your saved searches…
      </BandWaiting>
    </div>
  );
}

/**
 * A finished quick row's *thorough* control: the button — **unless the
 * thorough search is already out by itself** (plan 261004l). A settled quick
 * answer starts it, and the row then says so, quietly, where the button was.
 * Not a button in that state: there is nothing to press, and the row is
 * replaced when the answer lands.
 */
function Thorough({
  upgrading,
  running,
  onAsk,
}: {
  /** This row's own thorough search is out and will replace it. */
  upgrading: boolean;
  /** A thorough search for the same words is out from this tab, for any row. */
  running: boolean;
  onAsk(): void;
}) {
  if (upgrading) {
    return (
      /* **Exactly the button's width**: the word is still there, unseen, and
         the spinner sits over it. Spelled out beside the spinner it was 22px
         wider, and in a phone's row that wrapped the line under the words and
         made the row 17px taller for as long as the search ran (the browser
         check of plan 261004l). */
      <span
        className="srch-upgrading"
        role="status"
        aria-label="Thorough search running"
        data-tip="A thorough search for these words is running. It will replace this quick search when it finishes."
      >
        <span className="srch-upgrading-word" aria-hidden>thorough</span>
        <LoaderCircle size={11} className="srch-spin" aria-hidden />
      </span>
    );
  }
  return (
    <button
      type="button"
      className="srch-thorough"
      disabled={running}
      data-tip={
        running
          ? "Already running the thorough search for this"
          : "Run the thorough (meaning) search for these words: exact quotes and reasons, usually about ten seconds. It replaces this quick search."
      }
      onClick={() => {
        if (!running) onAsk();
      }}
    >
      thorough
    </button>
  );
}

function retryTip(run: SearchRun, alreadyRunning: boolean): string {
  if (alreadyRunning) return "Already searching for this question";
  return run.error ?? "This search failed. Try it again.";
}

function Saved({
  access,
  runs,
  loaded,
  loadFailed,
  active,
  running,
  slots,
  onToggle,
  onSolo,
  onToggleAll,
  onReuse,
}: {
  access: SearchAccess;
  runs: SavedSearch[];
  /** Already resolved by `SearchPanel` — a visitor's list is always loaded. */
  loaded: boolean;
  loadFailed: boolean;
  active: string[];
  /** Questions this tab is already searching for, as `runningKey`s. */
  running: ReadonlySet<string>;
  slots: Map<string, number>;
  onToggle(id: string, on: boolean): void;
  onSolo(id: string): void;
  onToggleAll(on: boolean): void;
  onReuse(criterion: string): void;
}) {
  /* The same single narrowing the panel above makes, and it is what takes ↺,
     the colour picker, the retry and the delete off a visitor's rows. */
  const own = access.kind === "owner" ? access : null;
  const sorted = [...runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  /* Not "nothing searched for yet" until we know that. An empty list means two
     different things for the length of one request, and the wrong one is a
     claim about the article rather than about our own fetch — see
     `SearchApi.loaded`. It is also the only thing a reader following a shared
     link sees, and for a legacy `?run=` link it directly contradicts the URL. */
  if (!loaded && sorted.length === 0) {
    return <SavedLoading />;
  }

  /* And the state one beat later, which the fix above did not cover. `loaded`
     is true either way by design (SearchApi.loaded), so a request that gave up
     dropped straight out of the spinner into the sentence below — the same
     claim about the article, arrived at from the other side. GPT Sol found it
     in the equivalent chat fix, 2026-08-27. The error itself is printed above
     by `srch-error`; this only refuses to make the claim. */
  const couldNotLoad = loadFailed && (
    <div className="srch-empty">
      <p>Couldn't load your saved searches. Reload to try again.</p>
    </div>
  );
  if (couldNotLoad && sorted.length === 0) return couldNotLoad;

  if (sorted.length === 0) {
    /* **Two empty states, because the owner's is an instruction a visitor
       cannot follow.** *"Describe what you are after"* is the right thing to
       say to somebody with a box to type it in, and a dead end for somebody
       without one — the shape docs/project/copy.md keeps warning about, where
       the true half of a sentence carries a false half along with it. The
       visitor's says what the absence means and stops. The wording is the
       comments drawer's, deliberately: it is the same fact about the same
       person, and `Dock` § Questions already chose how to name them without
       naming them. */
    return (
      <div className="srch-empty">
        {own ? (
          <>
            <p>Nothing searched for yet.</p>
            <p className="srch-empty-hint">
              Describe what you are after — <em>arguments against the main claim</em>, <em>anywhere
              he gives numbers</em> — and the passages that match get marked in the article,
              strongest first. Searches are kept, so coming back to one costs nothing, and you can
              switch several on at once — each gets a colour of its own.
            </p>
          </>
        ) : (
          <>
            <p>Whoever added this article hasn't searched it.</p>
            <p className="srch-empty-hint">
              A search is a question somebody asked of the piece — <em>anywhere he gives
              numbers</em> — and the passages that answered it stay marked in the article. They
              come with the link, so there is nothing to wait for; this one has none.
            </p>
          </>
        )}
      </div>
    );
  }

  const on = sorted.filter((r) => active.includes(r.id)).length;

  return (
    <div className="srch-saved-wrap">
      {/* **Over the list too, not only in place of an empty one**: a search run
          after a failed load is a list of one, and without this it read as the
          whole of what the reader had saved. Plan 260908f § A. */}
      {couldNotLoad}
      <AllBox count={sorted.length} on={on} onToggleAll={onToggleAll} />
      <ul className="srch-saved">
        {sorted.map((run) => {
          const checked = active.includes(run.id);
          const slot = slots.get(run.id);
          const retryAlreadyRunning = running.has(runningKey(run.criterion, run.kind));
          /* *Thorough*: the same words as a full meaning search, on a quick
             row that has finished. Refused while that meaning search is
             already out from this tab, the same rule as Find. */
          const thoroughRunning = running.has(runningKey(run.criterion, "meaning"));
          return (
            <li
              key={run.id}
              className={`srch-saved-row${checked ? " on" : ""}`}
              /* The hue, as a slot reference rather than a colour — the same
                 seam annotate.ts keeps, and for the same reason: a palette
                 change should be one edit in colourscales.css. `undefined`
                 rather than a fallback colour when a run somehow has no slot,
                 so the row falls back to the neutral rule in styles.css instead
                 of to a hue that means a different search. */
              style={
                slot === undefined
                  ? undefined
                  : ({ "--cat-rgb": `var(--cat-${slot}-rgb)` } as React.CSSProperties)
              }
            >
              {/* The box on its own, no longer wrapping the words beside it.
                  The two targets now say two different things — the box adds
                  this search to whatever is already marked, pressing the row
                  marks this one and nothing else — and a `<label>` around both
                  would have made the second impossible to express. Its name is
                  therefore on an `aria-label` rather than in visible text: the
                  criterion is right there, but it belongs to the button now. */}
              <label className="srch-saved-tick">
                <input
                  type="checkbox"
                  checked={checked}
                  aria-label={`Also mark: ${run.criterion}`}
                  data-tip="Mark this search as well as the ones already showing"
                  onChange={(e) => onToggle(run.id, e.target.checked)}
                />
              </label>
              {/* A button, so the keyboard reaches it and Enter does what the
                  click does. Deliberately not a toggle: pressing the row that
                  is already the only one on leaves it on, because "show me
                  just this" is a place to arrive at rather than a switch, and
                  a second press emptying the article would be the panel
                  punishing a reader for pressing twice. Unticking is what the
                  box is for. */}
              <button
                type="button"
                className="srch-saved-body"
                data-tip={`${run.criterion}\n\nMark only this search`}
                onClick={() => onSolo(run.id)}
              >
                {/* **The colour key** — Greg, `spya-fwcwun`, 2026-10-03: *"it's
                    not obvious enough next to the search terms which color
                    they correspond to."* A solid swatch beside the words, at
                    full strength whether or not the row is ticked: the tick's
                    accent only shows when ticked, and a reader choosing which
                    search to switch on is looking at the unticked ones.
                    Decoration inside the row's own button, not a control. */}
                <span className="srch-saved-words">
                  <span className="srch-saved-swatch" aria-hidden />
                  <span className="srch-saved-criterion">{run.criterion}</span>
                </span>
                <span className="srch-saved-meta">
                  {/* Which matcher answered it, for a visitor as much as for
                      the owner: a quick row's passages are whole paragraphs
                      with a score and no reasons, and a reader comparing it with
                      a meaning row needs to know why they look different. */}
                  {run.kind === "quick" && (
                    <span
                      className="srch-saved-kind"
                      data-tip="A quick search: every paragraph scored by a fast model. Whole paragraphs, no reasons."
                    >
                      <Zap size={10} aria-hidden /> quick
                    </span>
                  )}
                  {run.status === "pending" ? (
                    <>
                      <LoaderCircle size={11} className="srch-spin" /> searching…
                    </>
                  ) : run.status === "error" ? (
                    <>
                      <AlertTriangle size={11} /> failed
                    </>
                  ) : (
                    <>
                      {run.hits.length} passage{run.hits.length === 1 ? "" : "s"}
                      {/* Said on the row, not only in a banner, because with
                          several searches on there is no longer one run for a
                          shared area to be about — the same reason the retry
                          moved down here. The words are the tweet thread
                          page's, deliberately: this is the same fact about
                          the same article and it should not need a second
                          vocabulary (docs/plans/260825g-tweet-thread-page.md). */}
                      {run.stale && (
                        <span
                          className="srch-saved-stale"
                          /* **The last clause is the owner's alone**, since
                             2026-09-04: it names ↺, and a visitor has neither
                             the button nor a box to put a question into.
                             GPT Sol found it reviewing the built code — the
                             same shape as the empty state two screens up, where
                             the true half of a sentence carries a false half
                             along with it (docs/project/copy.md). */
                          data-tip={STALE_ROW + (own ? ` ${STALE_ASK_AGAIN}` : "")}
                        >
                          <AlertTriangle size={11} /> older version
                        </span>
                      )}
                    </>
                  )}
                </span>
              </button>
              {/* Retry lives on the row now rather than in the results area.
                  It had to move: the results area is shared by every switched-on
                  search, so it can no longer show one run's error with one run's
                  button under it. A failure belongs to the search that failed,
                  and this is where that search is. */}
              {/* Two shapes, and which one appears is decided by the stored
                  message: a button while running it again could work, and the
                  same warning sign as plain text when it could not. The mark
                  stays either way — the reader still needs to see that this
                  search failed and to be able to read why. What goes is the
                  invitation to spend another model call on the same refusal.
                  src/messages.ts § worthRetrying. */}
              {/* `own &&` on the whole thing, not only on the button half: a
                  failed run never reaches a visitor at all, because the public
                  read takes finished runs only (`PUBLIC_SEARCHES_WHERE`). So
                  this is the compiler agreeing with a SQL predicate rather than
                  a second filter — and if the predicate is ever widened, this
                  branch is where somebody has to decide what a stranger is
                  shown about a failure of ours. */}
              {own && run.status === "error" &&
                (worthRetrying(run.error) ? (
                  <button
                    type="button"
                    className="srch-icon"
                    disabled={retryAlreadyRunning}
                    data-tip={retryTip(run, retryAlreadyRunning)}
                    aria-label="Try this search again"
                    onClick={() => own.onRetry(run.id)}
                  >
                    <AlertTriangle size={13} />
                  </button>
                ) : (
                  <span className="srch-icon srch-icon-dead" data-tip={run.error ?? "This search failed."}>
                    <AlertTriangle size={13} />
                    <span className="tw:sr-only">{run.error ?? "This search failed."}</span>
                  </span>
                ))}
              {/* Fourth control on a row that already had three, in a band
                  288px wide — so it is an icon in the same group rather than a
                  coloured dot to press. A pressable dot was rejected on two
                  counts, and one of them has since been overturned: *the row
                  already says its colour twice, so a third coloured thing is
                  noise* — Greg's report `spya-fwcwun` (2026-10-03) is the
                  evidence that twice was not enough, and the row now carries a
                  swatch beside its words (above). The other count stands, which
                  is why that swatch is decoration and the picker is still this
                  icon: a swatch pressed to *open* a menu sits a few pixels from
                  a box that means something else entirely, which is the
                  arrangement .srch-saved-tick's own comment warns about. */}
              {/* **All three go for a visitor**, and each for its own reason
                  rather than for one blanket one. The colour is a choice
                  written to `search_runs.colour`, so it is a write. ↺ puts the
                  question in a box that is not on their screen. Delete is
                  somebody else's row. What is left is the tick and the row
                  itself, which is exactly *see the ones they have already
                  created*. */}
              {/* **Thorough** — the owner's, on a finished quick row only. It
                  asks the same words as a meaning search, a new row with quotes
                  and reasons, which **replaces** this one: this row is deleted
                  at the press and the new one wears its colour (plan 261003i
                  B2; it was *flesh out*, and kept both rows, until 2026-10-03).
                  A visitor has no way to ask anything, so no button (plan
                  261002e, review F6). */}
              {own && run.kind === "quick" && run.status === "done" && (
                <Thorough
                  upgrading={own.upgrading?.has(run.id) ?? false}
                  running={thoroughRunning}
                  onAsk={() => own.onAsk(run.criterion, "meaning", run.id)}
                />
              )}
              {own && (
                <>
                  <ColourPicker
                    slot={slot}
                    chosen={run.colour}
                    criterion={run.criterion}
                    onPick={(colour) => own.onRecolour(run.id, colour)}
                  />
                  <button
                    type="button"
                    className="srch-icon"
                    data-tip="Put this question back in the box"
                    data-tip-describes="off"
                    aria-label="Put this question back in the box"
                    onClick={() => onReuse(run.criterion)}
                  >
                    <RotateCcw size={13} />
                  </button>
                  <button
                    type="button"
                    className="srch-icon danger"
                    data-tip="Delete this search"
                    data-tip-describes="off"
                    aria-label="Delete this search"
                    onClick={() => own.onDelete(run.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * **What *stale* actually licenses us to say**, which is less than the first
 * wording of it claimed.
 *
 * `isStale` (src/search-stale.ts) answers `true` in **two** states: the run's
 * fingerprint differs from the article's, and *we cannot tell* — a run imported
 * before runs recorded one, or an article whose blocks could not be read.
 * Unknown counting as stale is the right call and it is the safe way round to
 * be wrong; what was wrong was the sentence built on top of it, which asserted
 * a cause — *"The text was re-fetched or re-extracted afterwards"* — that in
 * the second state nobody knows. GPT Sol, 2026-09-04.
 *
 * So the wording says what we know: this may no longer match, and here is the
 * thing that would have caused it. That is true in both states and loses
 * nothing in the common one. It was already wrong for owners; publishing saved
 * searches on 2026-09-04 is what made it worth fixing rather than noting.
 */
const STALE_ROW =
  "This search may no longer match the article as it is now. The text may have been re-fetched or " +
  "re-extracted since it was answered, so its passages may have moved — or gone.";

/**
 * **The owner's half of it**, appended only for them.
 *
 * ↺ is one of the four controls a visitor's rows do not have
 * (`SearchAccess`), so on a shared link this sentence names a button that is
 * not on the screen and a box that is not either.
 */
const STALE_ASK_AGAIN = "↺ puts the question back in the box so you can ask it again.";

/** The banner's version of `STALE_ROW`, about the marks rather than the row. */
const STALE_WHY =
  "The text may have been re-fetched or re-extracted since it was answered, so the marks may sit " +
  "on words that have moved — or be missing where the words have gone.";
const STALE_WHY_MANY =
  "The text may have been re-fetched or re-extracted since they were answered, so the marks may " +
  "sit on words that have moved — or be missing where the words have gone.";

/**
 * The article moved and these searches did not.
 *
 * The same fact the tweet thread page and the glossary panel already state, in
 * the same words — *"describes an older version of the article"* — because it
 * is the same fact about the same article and a second vocabulary for it would
 * make a reader learn twice (docs/plans/260825g-tweet-thread-page.md,
 * src/web/GlossaryPanel.tsx).
 *
 * **What it deliberately does not offer is a button.** Every other stale banner
 * in this app offers to rewrite the artefact, because there is exactly one of
 * them and rewriting it is what the reader wants. A saved search is not an
 * artefact of the article: it is the reader's own question, several of them can
 * be stale at once, and "run them all again" would spend a model call per row
 * on questions the reader may no longer be asking. So the offer is the ↺ that
 * is already on every row — it puts the question back in the box, and pressing
 * **find** is the second click. That is the same two-clicks-not-one rule
 * `Rewrite` on the thread page settled on, arrived at from the other direction.
 *
 * **And a visitor is offered nothing at all**, which is not a lesser version of
 * that: they have no ↺, no box and no permission to ask, so naming the button
 * would be an instruction they cannot follow. The banner still appears, because
 * the *warning* is exactly as true for them — the marks in their prose may be
 * on words that have moved.
 *
 * Counted rather than named. With eight ticked and three stale, listing three
 * criteria here would be a paragraph; the ⚠ on each row says which.
 */
function StaleNote({
  runs,
  active,
  own,
  slug,
}: {
  runs: SavedSearch[];
  active: string[];
  /** Whether ↺ is on the rows below — see `STALE_ASK_AGAIN`. */
  own: boolean;
  slug: string | undefined;
}) {
  /* `done` only. A pending run has no passages to be wrong about yet, and a
     failed one has none at all — flagging either would put a warning on a row
     that is already saying something truer about itself. */
  const stale = runs.filter((r) => active.includes(r.id) && r.status === "done" && r.stale);
  /* **The × sends away every run it counted** (plan 261010a), each by its id
     and the answer it holds (`searchNoticeIdentity`): a run answered again
     keeps its id, and its new answer's notice is a new one. A run that goes
     stale afterwards brings the banner back, counting only itself. The ⚠ on
     each row stays: it labels the row rather than giving notice. A visitor's
     dismissal is held for the page view. */
  const notice = useStaleNotice({
    slug: own ? (slug ?? null) : (slug ?? "visitor-page"),
    mode: "search",
    identities: stale.map(searchNoticeIdentity),
    owner: own,
  });
  const count = notice.showing.length;

  return (
    <StaleNotice
      notice={notice}
      className="srch-stale"
      action={
        <p className="srch-stale-hint">
          {count === 1 ? STALE_WHY : STALE_WHY_MANY}
          {own ? " ↺ on a row puts its question back in the box." : ""}
        </p>
      }
    >
      {count === 1
        ? "This search describes an older version of the article."
        : `${count} of these searches describe an older version of the article.`}
    </StaleNotice>
  );
}

/**
 * The box at the top of the list — Greg's *"select/deselect-all"*.
 *
 * One checkbox rather than two buttons, because it is the same question every
 * row below is asking and it should look like it. Three states, and the third
 * is the one that earns the element: `indeterminate` when *some* are on, which
 * is a thing a checkbox can say and a pair of buttons cannot.
 *
 * **`indeterminate` is a DOM property with no HTML attribute**, so React cannot
 * set it from JSX and there is no prop for it. A ref callback is the whole fix,
 * and it is a ref callback rather than an effect because it has to run on every
 * render that changes the count — an effect with the right dependency array
 * would do the same thing later and cost a second paint.
 *
 * What it does when pressed is decided by whether *everything* is on, not by
 * its own visual state: from indeterminate it switches the rest on, which is
 * the reading of a half-filled box that nobody is surprised by. Deselect-all is
 * then one more press.
 */
function AllBox({
  count,
  on,
  onToggleAll,
}: {
  count: number;
  on: number;
  onToggleAll(next: boolean): void;
}) {
  const all = on === count;
  return (
    <div className="srch-all">
      <label className="srch-all-tick">
        <input
          type="checkbox"
          checked={all}
          ref={(el) => {
            if (el) el.indeterminate = on > 0 && !all;
          }}
          onChange={() => onToggleAll(!all)}
        />
        <span>
          {on === 0
            ? `${count} saved search${count === 1 ? "" : "es"}`
            : `${on} of ${count} showing`}
        </span>
      </label>
    </div>
  );
}

/**
 * The results, and everything that can be true instead of results.
 *
 * There are five of those and each gets its own sentence, because "no results"
 * is the one place a search feature can lie to you without appearing to: an
 * empty list looks the same whether nothing matched, nothing was typed, the
 * model failed, or the request never left the building. Telling them apart is
 * the whole of this function's length.
 */
/**
 * The count and the three order buttons.
 *
 * Extracted from `Results` when the prioritised bar arrived, and not only for
 * tidiness: the filtered-empty state below renders this too. Without that, a
 * reader who dragged the bar until nothing cleared it lost the order buttons
 * along with the rows and could not leave prioritised mode except by finding
 * the slider again — the controls were only in the branch that had results to
 * show. GPT Sol's review, 2026-08-26. Keeping one component means the two
 * branches cannot drift.
 */
function SortBar({
  found,
  all,
  waiting,
  matcher,
  order,
  onOrder,
}: {
  found: number;
  all: number;
  waiting: number;
  matcher: Matcher;
  order: HitOrder;
  onOrder(next: HitOrder): void;
}) {
  return (
    <div className="srch-sort">
      <span className="srch-count">
        {/* `3 of 11` while the bar is hiding some of them. A bare `3` beside a
            threshold slider is the ambiguity this whole feature has to avoid: a
            filter that hides eight things must never look like a search that
            found three. */}
        {found < all ? `${found} of ${all}` : found} passage{all === 1 ? "" : "s"}
        {/* One search of three has answered and two are still out: the count is
            real but it is not final, and a list that grows under the reader
            with no warning reads as a bug. Same honesty rule as the five empty
            states above — the emptiness, or the partialness, has to say which
            one it is. */}
        {waiting > 0 && (
          <>
            {" "}
            <LoaderCircle size={11} className="srch-spin" aria-hidden />{" "}
            <span className="srch-count-more">{waiting} still searching</span>
          </>
        )}
      </span>
      {/* Only offered where there is something to order by. In words mode every
          result has the same (absent) confidence, so a confidence sort would be
          a control that visibly does nothing — the honest version of which is
          not to draw it. */}
      {asksTheServer(matcher) && (
        /* **A named group, and each button says whether it is pressed**, as the
            five sibling rows do through `OrderGroup` ("Order the … by"). This
            row stays its own markup, since moving onto that component would
            change how it wraps and scrolls on a touch screen (plan 261007a §
            K4). `display: contents` in search.css, so the wrapper is in the
            accessibility tree and not in the layout. Until 2026-10-07 the
            pressed order was a colour and nothing a screen reader could hear. */
        /* biome-ignore lint/a11y/useSemanticElements: toggle buttons that order a list, not form controls; `role="group"` with a name is what ARIA has for that, as OrderGroup.tsx says */
        <div className="srch-sort-group" role="group" aria-label="Order the passages by">
          <button
            type="button"
            className={`srch-sort-btn${order === "document" ? " on" : ""}`}
            aria-pressed={order === "document"}
            onClick={() => onOrder("document")}
            data-tip="In the order they appear in the article"
          >
            by place
          </button>
          <button
            type="button"
            className={`srch-sort-btn${order === "confidence" ? " on" : ""}`}
            aria-pressed={order === "confidence"}
            onClick={() => onOrder("confidence")}
            data-tip="Strongest matches first — the model's own judgment about its answers"
          >
            by confidence
          </button>
          <button
            type="button"
            className={`srch-sort-btn${order === "prioritised" ? " on" : ""}`}
            aria-pressed={order === "prioritised"}
            onClick={() => onOrder("prioritised")}
            data-tip="In the order they appear in the article, with the weakest matches hidden — and hidden from the article too, not just from this list"
          >
            prioritised
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * The foot line: how many passages the bar is holding back, and the way back.
 *
 * The same sentence the other thresholds print, with this panel's noun. The
 * original three switched from grouping to hiding on 2026-09-03, later modes
 * inherited that rule, and threshold.ts holds the copy and the argument for
 * it. It replaced a `confNote` that spoke only when the bar had hidden
 * everything or nothing, which made an absent line ambiguous.
 *
 * **It takes the counts, not the list**, so the sentence and the `N of M` above
 * it come out of the same `applyConf` call rather than two passes that could
 * disagree.
 */
function confNote(hidden: number, total: number): string {
  return hiddenNote(hidden, total, { one: "passage", many: "passages" });
}

/**
 * The bar the prioritised order hangs on, and the reader's hand on it.
 *
 * Greg, 2026-08-26: *"a 'Prioritised' ordering/filtering ... that orders by
 * place but thresholds by confidence, and a threshold slider to the UI"*. It is
 * deliberately the glossary's `GateSlider` in every respect that can be shared
 * — the same shape, the same reset, the same refusal to be a mystery dial — and
 * differs only where the two features differ:
 *
 * - **the number is on screen**, and here it is already meaningful, because
 *   0–100 confidence is the number printed on every row it is hiding. That is
 *   the whole reason `?conf=` is in the same unit rather than a 0–1 fraction;
 * - **the count is on screen**, `3 of 11`, which is the only feedback a drag
 *   that happens to move nobody still gives;
 * - **no part of the track is dead**: the thumb moves only between the
 *   confidences the hits carry, each ticked under the track (`StopRange`,
 *   plan 261017f). The track itself is a fixed 0–100, said beside `max`;
 * - **it says how many it has hidden** (`hiddenNote`), in every state including
 *   none and all — the same foot line every other threshold mode prints
 *   (threshold.ts);
 * - **it can be put back** without the reader having to remember the default.
 *
 * A native `<input type="range">` for the reasons the glossary's is one:
 * draggable, announced, touch-friendly, and `accent-color` is the whole of the
 * styling — `StopRange`, which every numeric threshold slider shares.
 */
function ConfSlider({
  all,
  gate,
  moved,
  onGate,
}: {
  all: Found[];
  gate: number;
  moved: boolean;
  onGate(gate: number | null): void;
}) {
  /* **One pass, and every number below comes out of it.** The rows, the
     `N of M` and the foot line have to agree, and the way they cannot disagree
     is for there to be one result rather than a filter beside a counter. */
  const { visible, hiddenCount } = applyConf(all, gate);
  const count = `${visible.length} of ${all.length}`;
  const note = confNote(hiddenCount, all.length);

  return (
    <div className="gloss-gate">
      <div className="gloss-gate-row">
        <label className="gloss-gate-label" htmlFor="srch-gate">
          confidence
        </label>
        <span className="gloss-gate-value">
          {gate} · {count}
        </span>
        {/* Only once there is something to undo — the same call the glossary's
            reset makes. */}
        {moved && (
          <button
            type="button"
            className="gloss-gate-reset"
            data-tip={`Back to ${PRIORITY_CONF}`}
            aria-label={`Reset the threshold to ${PRIORITY_CONF}`}
            onClick={() => onGate(null)}
          >
            <RotateCcw size={11} />
          </button>
        )}
      </div>
      <StopRange
        id="srch-gate"
        min={0}
        /* A fixed 0–100, deliberately unlike the glossary's `gateMax`. Ending
           the track at the data's own top makes sense for a product of two
           model scores that has no natural ceiling; confidence has one, it is
           printed on every row, and readers know it. And a moving `max` on a
           live range input is a real bug rather than a nicety: hits stream in,
           so the top score can rise under the reader's hand mid-drag and remap
           the pointer beneath it. GPT Sol, 2026-08-26. */
        max={100}
        step={CONF_STEP}
        value={gate}
        /* Every confidence a hit carries, so the thumb jumps between the
           values that change the list and a new hit streaming in adds a tick
           without moving anything (plan 261017f). */
        stops={thresholdStops(all, (f) => f.confidence, Math.floor)}
        tip="How sure the model has to be for a passage to stay on screen. Left keeps more, right keeps fewer. Hidden passages lose their marks in the article too."
        /* A thumb position is a number nobody can hear, and the count is what
           the reader is actually aiming at. */
        valueText={`${gate} out of 100, showing ${count} passages`}
        onChange={onGate}
      />
      {/* Only when the bar is hiding something. It used to be printed always,
          "Nothing is hidden by this threshold." included; Greg, 2026-10-03
          (spya-eqcbay): *"We can get rid of that, I think, because the, you
          know, n of m above kind of answers that."* On a landscape iPad the
          line was room the results did not have. When something IS hidden the
          sentence stays, because it is what tells "Nothing matched" from "you
          hid it all" and names the way back. The other thresholds still print
          theirs in every state (threshold.ts § hiddenNote). */}
      {hiddenCount > 0 && <p className="gloss-gate-note">{note}</p>}
    </div>
  );
}

function Results({
  found,
  all,
  order,
  onOrder,
  gate,
  gateMoved,
  onGate,
  openKey,
  onOpen,
  matcher,
  slots,
  runs,
  loaded,
  active,
  typed,
  own,
}: {
  found: Found[];
  order: HitOrder;
  onOrder(next: HitOrder): void;
  /**
   * The same results *before* the prioritised bar, so the slider has a
   * denominator and its stops (every confidence a hit carries). `found` is
   * what survives; this is what there was.
   */
  all: Found[];
  /** Where the bar is, resolved — `?conf=` or `PRIORITY_CONF`. */
  gate: number;
  /** Whether the reader has actually moved it, so the reset can stay hidden. */
  gateMoved: boolean;
  onGate(gate: number | null): void;
  openKey: string | null;
  onOpen(key: string, blockId: BlockId): void;
  matcher: Matcher;
  slots: Map<string, number>;
  runs: SearchRun[];
  loaded: boolean;
  active: string[];
  typed: number;
  /** The reader owns these searches, so a failed row's ⚠ may be a retry button. */
  own: boolean;
}) {
  /* Empty in words mode, whatever is ticked. The ticks deliberately survive a
     trip to the words matcher and back (App.tsx § onMatcher), so `active` is
     very often non-empty here while the results on screen came from `find` —
     and every state below that reasons about saved searches has to be scoped
     to the matcher that has them. Without this, typing two letters into the
     words box while a meaning search happened to be running showed "Reading the
     article for you…" over a literal search that had already finished. */
  const switchedOn = asksTheServer(matcher) ? runs.filter((r) => active.includes(r.id)) : [];
  const waiting = switchedOn.filter((r) => r.status === "pending");

  /* **The open row follows into view** when it changes — by ← / →
     (keyboard.md § ← / → in Search) above all, since a press already has the
     row on screen — and again when a band that stepped aside comes back:
     list-step.ts § `useFollowRow`, Quotes' rule. Compared as a value rather
     than built into a selector, so a key needs no escaping. Above the early
     returns, as hooks must be. */
  const listRef = useFollowRow<HTMLUListElement>(openKey, (list, key) =>
    [...list.children].find(
      (el): el is HTMLElement => el instanceof HTMLElement && el.dataset.hitKey === key,
    ),
  );

  /* Sixth state, and it is new with the ticks: searches exist, none is on. The
     article is unmarked and that is *correct*, so this says why rather than
     saying "nothing matched" — which would be a lie about an article nobody has
     asked a question of yet. Only when there is a list to tick: with no saved
     searches at all, `Saved` above is already explaining that, and two empty
     states stacked is one too many. */
  /* Nothing to say about saved searches until we know whether there are any.
     `Saved` above is already showing a spinner; two of them stacked is noise,
     and "Nothing matched" underneath it would be a second wrong answer. */
  if (asksTheServer(matcher) && !loaded) return null;

  /* **And nothing to say when there are none**, which the paragraph above this
     block has claimed since it was written — *"with no saved searches at all,
     `Saved` above is already explaining that, and two empty states stacked is
     one too many"* — and which nothing implemented. The guard was `!loaded`
     alone, so an article nobody had searched fell through every case here to
     the last one and printed *"Nothing matched. The model found nothing in this
     article that matches."* underneath *"Nothing searched for yet."*: two empty
     states saying different things about one article, the second of them an
     answer to a question nobody asked.

     Found in a signed-out browser pass on 2026-09-04, where the two read as a
     flat contradiction — *"Whoever added this article hasn't searched it"*
     followed by a report on the search's results. **It was there for owners
     too**, and had been since the ticks landed; a visitor's screen is only
     where somebody finally looked. An intention written in a comment and left
     unimplemented is the exact shape docs/reusable/silent-success.md is about,
     with the comment standing in for the check. */
  if (asksTheServer(matcher) && runs.length === 0) return null;

  if (asksTheServer(matcher) && runs.length > 0 && switchedOn.length === 0) {
    return (
      <div className="srch-empty">
        <p className="srch-empty-hint">
          Tick a search above to mark its passages in the article. Several at once is fine — each
          one has a colour, and a passage that two of them found wears both.
        </p>
      </div>
    );
  }

  /* Something is still out, and nothing has come back yet. Once *one* of
     several has answered the results are worth showing, so this is only the
     all-pending case; the partial case falls through to the list, which carries
     the spinner in its count line instead. Waiting on an answer you already
     have half of is not waiting. */
  /* `all`, not `found`: this guard is about whether anything has come back,
     which is what its comment says and what the spinner claims. Written against
     `found` it also fired when results HAD arrived and the reader's own bar was
     hiding them — the panel then said "Reading the article for you…" over a
     finished search and took the slider off the screen. GPT Sol, 2026-08-26. */
  if (waiting.length > 0 && all.length === 0) {
    return (
      <div className="srch-empty">
        {/* Find has just been pressed: this line acknowledges that request,
            like a turn already sent, rather than an opening read. */}
        <BandWaiting className="srch-working srch-waiting" spinnerClassName="srch-spin" delayMs={0}>
          Reading the article for you…
        </BandWaiting>
        <p className="srch-empty-hint">
          The whole piece goes to the model, so this takes a few seconds. You can carry on reading —
          the answer is saved either way.
        </p>
      </div>
    );
  }

  /* A failure is reported on the row that failed, with its own retry button
     (see `Saved`), because with several searches on there is no longer one
     failure for this area to be about. What is left here is the case where
     every switched-on search failed — in which case there is nothing to list
     and the reader deserves to be told that the emptiness has a cause. */
  const broken = switchedOn.filter((r) => r.status === "error");
  if (broken.length > 0 && broken.length === switchedOn.length) {
    /* **How many of those rows have a ⚠ that is a button.** `Saved` draws one
       only for the owner and only while `worthRetrying` says another go could
       work; on the rest the ⚠ is plain text. The hint said "tries it again" of
       every row until 2026-10-07, which is false for those. The count is of
       ticked searches only, and every ticked search here failed; an unticked
       row above can have either kind of ⚠, so each sentence names the ticked
       rows. And none says another go *would* fail: the refusal's own
       sentence says "most likely" (GPT Sol, K4-F4 and K4-F8). */
    const retryable = own ? broken.filter((r) => worthRetrying(r.error)).length : 0;
    return (
      <div className="srch-empty">
        <p className="srch-failed">
          <AlertTriangle size={13} />{" "}
          {broken.length === 1
            ? (broken[0]?.error ?? "The search failed.")
            : `All ${broken.length} of these searches failed.`}
        </p>
        <p className="srch-empty-hint">
          {retryable === broken.length
            ? "The ⚠ on each ticked row above tries it again."
            : retryable === 0
              ? "The ⚠ on each ticked row above only marks the failure. It is not a button, because " +
                "running the same search again is unlikely to go differently."
              : "On the ticked rows above, the ⚠ tries the search again where that could work. On " +
                "the others it only marks the failure."}
        </p>
      </div>
    );
  }

  if (matcher === "words" && typed < MIN_FIND_CHARS) {
    return (
      <div className="srch-empty">
        <p className="srch-empty-hint">
          {typed === 0
            ? "Type to find words in the article. Every match is marked as you go."
            : `A few more letters — one is not enough to search for.`}
        </p>
      </div>
    );
  }

  /* An empty list has two completely different causes once there is a
     threshold, and they want opposite things done about them: the search found
     nothing, or the reader's own bar hid everything it found. Saying "Nothing
     matched" for the second is a lie, and worse, it hides the one control that
     would undo it — the early return below would have taken the slider off the
     screen along with the results. So this case keeps the slider and says what
     actually happened. */
  if (found.length === 0 && all.length > 0) {
    return (
      <>
        {/* The order buttons come too. Without them a reader who dragged the
            bar until nothing cleared it could not get back out of prioritised
            order — the way out was the very control the empty state had just
            removed. */}
        <SortBar
          found={0}
          all={all.length}
          waiting={waiting.length}
          matcher={matcher}
          order={order}
          onOrder={onOrder}
        />
        <ConfSlider all={all} gate={gate} moved={gateMoved} onGate={onGate} />
      </>
    );
  }

  if (found.length === 0) {
    return (
      <div className="srch-empty">
        <p>Nothing matched.</p>
        <p className="srch-empty-hint">
          {matcher === "words"
            ? "Those exact letters are not in the article. Try the meaning matcher — it finds passages that mean what you asked for without using your words."
            : "The model found nothing in this article that matches. That is an answer, not a failure — try describing it differently if you think it is in here."}
        </p>
      </div>
    );
  }

  return (
    <>
      <SortBar
        found={found.length}
        all={all.length}
        waiting={waiting.length}
        matcher={matcher}
        order={order}
        onOrder={onOrder}
      />
      {/* Only in the order it belongs to, the same call GlossaryPanel.tsx makes
          about its own gate: a number that means nothing in the other two
          orders would be furniture. */}
      {asksTheServer(matcher) && order === "prioritised" && (
        <ConfSlider all={all} gate={gate} moved={gateMoved} onGate={onGate} />
      )}
      <TooltipGroup delay={{ open: 350, close: 120 }} timeoutMs={400}>
        <ul className="srch-hits" ref={listRef}>
          {found.map((f) => (
            <Hit
              key={f.key}
              found={f}
              slot={f.runId === null ? undefined : slots.get(f.runId)}
              /* The question that found it, for the hover card. Only worth
                 saying when more than one search is on: with one, the criterion
                 is in the box three inches above and repeating it on every row
                 is noise. */
              criterion={
                switchedOn.length > 1
                  ? (runs.find((r) => r.id === f.runId)?.criterion ?? null)
                  : null
              }
              /* Which matcher scored it — looked up on its run, because the
                 list merges runs of both kinds and a quick score is a
                 different number from a meaning one (plan 261002e, F9).
                 `null` for a literal match, which has no run. */
              kind={f.runId === null ? null : (runs.find((r) => r.id === f.runId)?.kind ?? null)}
              open={f.key === openKey}
              onOpen={onOpen}
            />
          ))}
        </ul>
      </TooltipGroup>
    </>
  );
}

/**
 * Where in the article a result falls, drawn as a bar that fills up to it.
 *
 * A fill and not a dot, because "how far through" is a *progress* question and
 * a filling bar is the answer everybody already knows how to read. The
 * left-hand gutter is around 44px wide, which is well below the size at which a
 * mark's exact position can be read off — so this is deliberately a **zone**
 * indicator: near the start, halfway, near the end. The number that says
 * exactly is in the tooltip and in the accessible name.
 *
 * Not in the search hue. The hue means *a match* everywhere else in this app —
 * the wash in the prose, the selected matcher, the confidence chip — and a
 * second thing wearing it would be a reader having to learn that this
 * particular blue means something else. Place is neutral grey; confidence is
 * the hue. Two channels, two colours, and neither is carrying meaning by colour
 * alone: the number is printed and the bar has a label.
 */
function Place({ at, decorative }: { at: number; decorative?: boolean }) {
  const pct = Math.round(Math.min(1, Math.max(0, at)) * 100);
  return (
    <span
      className="srch-place"
      /* Decorative in a row's gutter, where the button round it already says
         the same number in its own name (`Hit` § about). */
      {...(decorative
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": `${pct}% of the way through the article` })}
      style={{ "--at": `${pct}%` } as React.CSSProperties}
    >
      <span className="srch-place-fill" />
    </span>
  );
}

/**
 * What the hover card says, under the passage itself.
 *
 * Greg, 2026-08-26: *"make it clearer what the confidence number means."* The
 * number had a `title` before, and all it said was that the number was a
 * confidence — which is the word already printed on it. What a reader actually
 * needs to know is **whose** judgement it is and how much weight to put on it,
 * and that is two sentences rather than a label.
 *
 * The honest framing matters more than the wording: this is the model scoring
 * its own answer, so it is not a probability and there is nothing behind it that
 * was measured. Saying so is the same rule the glossary follows about the
 * model's difficulty scores — offer them, label them, never present them as
 * fact.
 */
function HitCard({
  found,
  criterion,
  kind,
}: {
  found: Found;
  criterion: string | null;
  kind: SearchKind | null;
}) {
  const pct = Math.round(Math.min(1, Math.max(0, found.at)) * 100);
  return (
    <>
      <p className="tip-hit-quote">
        {/* The article's own words, drawn from the block's markup (Excerpt.tsx, plan 261009k). */}
        <Excerpt blockId={found.blockId} words={found.long} near={found.longStart ?? found.start} />
      </p>
      <p className="tip-hit-meta">
        {/* Which question found it, in words. The dot on the row is the glance
            version and this is the one that actually answers it — a hue is a
            handle for something you already know, not a way of learning it. */}
        {criterion !== null && (
          <>
            Found by <b className="tip-hit-criterion">{criterion}</b>.
            <br />
          </>
        )}
        {/* A quick score is a different number, so it gets its own sentence
            (plan 261002e, F9): a fast model's yes-score for the whole
            paragraph, times a hundred. Still not a measured accuracy. */}
        {found.confidence !== null && kind === "quick" && (
          <>
            <b>Quick score {found.confidence} out of 100</b> — how sure the fast model is that this
            whole paragraph matches what you asked for. It is a fast first pass with no reasons
            behind it, not a measurement of anything: read it as <em>worth a look</em>, not as a
            probability.
            <br />
          </>
        )}
        {found.confidence !== null && kind !== "quick" && (
          <>
            <b>{found.confidence} out of 100</b> — how strongly the model thinks this passage
            matches what you asked for. It is the model's own judgement about its own answer, not a
            measurement of anything: read it as <em>worth a look</em> against <em>probably</em>,
            not as a probability.
            <br />
          </>
        )}
        <b>{pct}% in</b> — how far through the article this passage sits, first word to last.
        {/* The keys that step these rows — tooltips.md § A shortcut is named
            on its card. The row's words have no card of their own (Greg,
            2026-09-12), so this is the row's. */}
        <br />
        While reading, press ← or → for the previous or next passage.
      </p>
    </>
  );
}

/**
 * One result.
 *
 * The confidence is **printed as well as drawn**. Their version encoded it only
 * as opacity, and the note we took from that was that *confidence should be
 * visible, not just used* — a reader cannot tell 40% from 55% by looking at two
 * washes, and the number is the part that lets them decide whether to bother.
 * It is also the visible half of the unit-drift alarm described on
 * `SearchHit.confidence`: a run whose numbers all read "1%" is a run whose
 * model has started answering in fractions.
 *
 * Beside it, and under it in the gutter, is **where in the article the passage
 * falls** — Greg's ask on 2026-08-26 that *each result shows both confidence and
 * place*. It is on a literal result too, where it is the only thing besides the
 * words that the row can tell you: a words-search has no confidence to report,
 * and "the fourth of nine matches" is a fact about the list, not about the
 * piece.
 *
 * There is **no `title` on the number**. A native tooltip underneath a floating
 * one is two panels fighting over the same pointer; the explanation lives in the
 * card (`HitCard`) where there is room to say something worth reading.
 *
 * ## Two buttons: the score explains, the words go there
 *
 * Greg, 2026-09-12: *"I think it should only show that rich tooltip (that
 * explains what the bar and the score is) if I click on the bar and the score,
 * not on the entry itself, because I want to be able to click on the entry to be
 * taken to that place in the text."*
 *
 * Until then the card was on the whole row, and a click opened it twice over —
 * the pointer entering the row, and the button taking focus — right over the
 * prose the jump had just scrolled to; on a touch screen it then stayed. So the
 * gutter is **its own button, beside the row's and never inside it** (a button
 * in a button is invalid HTML), which is the quotes row's ⓘ shape
 * (QuotesPanel.tsx). It costs a second tab stop per row, which `ScoreBars`
 * argues against for a decoration — and this is not a decoration any more but a
 * second thing the row does, which is what a tab stop is for. It is also what
 * gives the card back a keyboard route. docs/plans/260915c-….
 */
function Hit({
  found,
  slot,
  criterion,
  kind,
  open,
  onOpen,
}: {
  found: Found;
  /** The palette slot of the search that found it; absent for a literal match. */
  slot: number | undefined;
  /** The question that found it, when there is more than one to tell apart. */
  criterion: string | null;
  /** Which matcher scored it — `null` for a literal match. See `HitCard`. */
  kind: SearchKind | null;
  open: boolean;
  onOpen(key: string, blockId: BlockId): void;
}) {
  /**
   * The card is **controlled**, for the reason the quotes row's ⓘ is: a touch
   * screen has nothing to hover with, so without the button's own click there
   * would be no tap route to it at all. Being controlled also makes `Tooltip`
   * hover mouse-only, so a tap's synthesised `mouseenter` cannot open it.
   *
   * The click **sets** it open rather than toggling it. A mouse hovers before it
   * clicks, so by the time the click lands the card is usually open already, and
   * a toggle would shut it on the very press that asked for it. It closes the way
   * every card here does: the pointer leaving, Escape, or a press anywhere else.
   */
  const [card, setCard] = useState(false);
  const pct = Math.round(Math.min(1, Math.max(0, found.at)) * 100);
  /* Everything the gutter draws, in words — the button's name. The marks inside
     it are `aria-hidden` so a screen reader hears this once rather than each
     mark's own label after it. WCAG 1.4.1 is why *found by* is in here: eight
     hues is at the edge of what anybody can hold in their head, so the row has
     to be able to say which search it came from to a reader who has stopped
     trying to remember. */
  const about = [
    criterion !== null ? `found by ${criterion}` : null,
    found.confidence === null
      ? null
      : kind === "quick"
        ? `quick score ${found.confidence} out of 100, how sure the fast model is that this paragraph matches`
        : `the model's confidence ${found.confidence} out of 100`,
    `${pct}% of the way through the article`,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <li
      className={`srch-hit${open ? " on" : ""}`}
      data-hit-key={found.key}
      /* The row wears its search's hue: a left edge, and the dot in the gutter.
         Both from one custom property, so a slot that somehow does not resolve
         leaves the row plainly uncoloured rather than half-coloured. On the
         `<li>` rather than on either button, because the two buttons are one row
         to the eye.

         `data-hue` beside it is what the stylesheet *selects* on. The custom
         property alone would have meant a `[style*="--cat-rgb"]` attribute
         selector — matching a substring of an inline style attribute, which is
         a rule that depends on how React chooses to serialise it and would
         break silently if that ever changed. An attribute is a fact; a
         substring of another attribute is a guess. */
      {...(slot === undefined
        ? {}
        : {
            "data-hue": slot,
            style: { "--cat-rgb": `var(--cat-${slot}-rgb)` } as React.CSSProperties,
          })}
    >
      <Tooltip
        placement="right"
        className="tip-hit"
        open={card}
        onOpenChange={setCard}
        content={<HitCard found={found} criterion={criterion} kind={kind} />}
      >
        <button
          type="button"
          className="srch-gutter"
          aria-label={`About this match: ${about}`}
          aria-expanded={card}
          onClick={() => setCard(true)}
        >
          {slot !== undefined && <span className="srch-hit-dot" aria-hidden />}
          {found.confidence !== null && (
            <span
              className="srch-conf"
              /* The same number the wash is drawn from, so the bar beside the
                 row and the mark in the prose cannot disagree. */
              style={{ "--hit-a": found.confidence / 100 } as React.CSSProperties}
              aria-hidden
            >
              {found.confidence}
            </span>
          )}
          <Place at={found.at} decorative />
        </button>
      </Tooltip>
      <button
        type="button"
        className="srch-hit-btn"
        onClick={() => onOpen(found.key, found.blockId)}
        aria-current={open ? "true" : undefined}
      >
        <span className="srch-hit-body">
          <span className="srch-hit-quote">
            {/* `lazy`: a common word lists hundreds of these, and only the rows
                near the screen are worth formatting (plan 261009r). */}
            <Excerpt blockId={found.blockId} words={found.short} near={found.shortStart ?? found.start} lazy />
          </span>
          {found.reasoning && <span className="srch-hit-why">{found.reasoning}</span>}
          {/* Said out loud rather than left to look like a styling bug. A
              result whose quote could not be found on the page marks the
              whole paragraph, and a reader who cannot see why one result is a
              slab and the rest are phrases will assume the feature is
              broken. */}
          {found.whole && (
            <span className="srch-hit-whole">whole paragraph — the exact words have moved</span>
          )}
        </span>
      </button>
    </li>
  );
}

/**
 * **Pick this search's colour** — the palette in a popover, and *automatic*.
 *
 * Greg, 2026-08-27: *"In Search mode, I'd like to be able to change the colour
 * for a given row."* And, once it existed: *"add more colours, arranged more
 * naturally."* So it is sixteen hues in hue order, in a 4×4 grid, and the
 * ninth choice under them.
 *
 * **The palette the picker offers is bigger than the one the hash uses** —
 * `PALETTE_SLOTS` against `CATEGORICAL_SLOTS`, hit-colours.ts, which is where
 * the reasoning for the split is. From in here the only consequence is that
 * `PALETTE_BY_HUE` is what to iterate, never `CATEGORICAL_SLOTS`.
 *
 * ## Why there is no colour-picker library here
 *
 * A survey on the day (react-colorful, react-color, @uiw/react-color, React
 * Aria's `ColorSwatchPicker`) came back recommending none of them, and the
 * reason is not weight or maintenance — react-colorful is 5.9M downloads a
 * week, zero dependencies and 4.8KB. It is that **every one of them is a
 * picker for an arbitrary colour**, and an arbitrary colour is the one thing
 * this control must not offer. The hues were chosen *together*: lifted off
 * Okabe–Ito for a near-black page, checked against each other for colour-blind
 * safety, and extended along the gaps in that set's hue circle rather than by
 * taste (docs/project/colour-scales.md). A spectrum wheel invites a reader to
 * pick a seventeenth colour nobody vetted, and the first thing they would
 * reach for on a black page is a dark one.
 *
 * Note that "more colours" did **not** become "a wheel" — it became sixteen
 * vetted ones. That is the same answer as before with a bigger number in it,
 * and it is worth saying because the obvious reading of Greg's second ask is
 * that the survey's conclusion had expired. It had not: the reason for a fixed
 * set is that every hue has to survive a near-black ground and stand apart from
 * its neighbours, and that is no less true of the sixteenth than of the eighth.
 *
 * React Aria's `ColorSwatchPicker` *is* shaped right — a listbox of fixed
 * swatches, real keyboard semantics, explicit React 19 support — and was
 * rejected for a different reason: it takes a parsed `Color`, so the eight RGB
 * triplets would have to be mirrored out of colourscales.css into TypeScript.
 * That is precisely the seam hit-colours.ts exists to keep, and a palette
 * change would then mean editing two files that cannot be checked against each
 * other. It would also be a third UI-toolkit family for eight `<button>`s.
 *
 * So: Floating UI, which is already here for `Tooltip`, with `useClick` where
 * the tooltip has `useHover`. Nothing in the panel ever handles a colour value
 * — a swatch is `var(--cat-${i}-rgb)` and a choice is the number `i`.
 *
 * ## What the popover has to get right
 *
 * - **A grid of buttons, keyboard-reachable, with focus returned afterwards.**
 *   `FloatingFocusManager` at `modal={false}`, so focus is *not* trapped, and
 *   — measured in a browser rather than assumed — **a real mouse click does
 *   not move focus into the panel at all**: the trigger keeps it, one Tab
 *   lands on the first swatch, and picking one puts focus back on the trigger.
 *   That is the right behaviour for a small non-modal menu beside a row (a
 *   mouse user is not yanked somewhere they did not ask to be) and it is not
 *   what this paragraph claimed twice: it said "focus trapped" until GPT Sol
 *   pointed out that `modal={false}` means the opposite, and then "focus moved
 *   into it" until a browser pass showed the trigger still holding it after a
 *   real click. Opened any other way — programmatically, or from the keyboard
 *   — focus *does* land on the first swatch, because Floating UI branches on
 *   whether the opening event carried pointer coordinates. Both paths reach
 *   the same place; only the first keystroke differs.
 * - **`useDismiss` rather than our own outside-click listener**, so it closes on
 *   Escape and on a press anywhere else without a second mechanism to keep in
 *   step with the panel's other dismissals.
 * - **Automatic is a choice, not a reset button in the corner.** It is the ninth
 *   cell in the same list and it can be *current*, because "whichever colour it
 *   would have had" is a state the row is genuinely in, not the absence of one.
 * - **Two facts, two marks.** A row on automatic is still *wearing* a hue, so
 *   the panel says both things: a faint ring on the swatch the row is showing
 *   today, and the strong `current` mark on what the reader actually chose —
 *   which in automatic mode is the ninth cell. `aria-pressed` follows the
 *   *choice* rather than the drawn hue, because a reader who cannot see the
 *   rings needs the answer to "have I pinned this?", and the derived hue
 *   announcing itself as pressed answers a question nobody asked. GPT Sol's
 *   review, 2026-08-27.
 * - **No arrow keys.** The app has a global ↑/↓ listener (keynav.ts) and the
 *   band's own steppers, so a roving-focus grid would be a third claimant on
 *   two keys. Tab reaches all nine cells; that is enough for nine targets.
 */
function ColourPicker({
  slot,
  chosen,
  criterion,
  onPick,
}: {
  /** The hue the row is wearing right now, chosen or derived. */
  slot: number | undefined;
  /** The reader's stored choice, if there is one — `undefined` means automatic. */
  chosen: number | undefined;
  /** For the labels, so a screen reader is told which search this is about. */
  criterion: string;
  onPick(colour: number | null): void;
}) {
  const [open, setOpen] = useState(false);
  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: setOpen,
    placement: "left-start",
    whileElementsMounted: autoUpdate,
    /* `flip` before `shift`, and both with padding: the trigger sits in a
       288px band against the left edge of the reading column, so the panel
       has to be free to swing to the other side rather than be squeezed. */
    middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 })],
  });
  const { getReferenceProps, getFloatingProps } = useInteractions([
    useClick(context),
    useDismiss(context),
    useRole(context, { role: "dialog" }),
  ]);


  return (
    <>
      <button
        type="button"
        ref={refs.setReference}
        className="srch-icon"
        data-tip="Change this search's colour"
        aria-label={`Change the colour of: ${criterion}`}
        {...getReferenceProps()}
      >
        <Palette size={13} />
      </button>
      {open && (
        <FloatingPortal>
          <FloatingFocusManager context={context} modal={false}>
            <div
              ref={refs.setFloating}
              style={floatingStyles}
              className="srch-picker"
              /* `useRole` puts the same role in `getFloatingProps()`, so this
                 is written out only because a static check cannot see through
                 a spread — and without it `aria-label` on a bare `<div>` is a
                 lint error, which is the rule being right about every case
                 except this one. */
              role="dialog"
              aria-label="Choose a colour for this search"
              {...getFloatingProps()}
            >
              <div className="srch-picker-grid">
                {/* **In hue order, not slot order** — Greg, 2026-08-27:
                    *"arranged more naturally"*. Slot numbers record when a hue
                    was added, not where it sits on the wheel, so laying the
                    grid out by index would scatter the spectrum: the eight
                    Okabe–Ito hues first in their own arbitrary order, then the
                    eight that fill their gaps. `PALETTE_BY_HUE` in
                    hit-colours.ts is the ordering, and a test pins it against
                    the stylesheet's actual hue angles so it cannot rot. */}
                {PALETTE_BY_HUE.map((i, position) => (
                  <button
                    key={i}
                    type="button"
                    className={
                      `srch-picker-swatch${chosen === i ? " current" : ""}` +
                      // The hue the row is showing right now — the same swatch
                      // as `current` whenever the reader has chosen one, and a
                      // different one when they have not.
                      (slot === i ? " showing" : "")
                    }
                    /* The hue as a palette reference, never a colour — the
                       same seam every other file here keeps. This is the only
                       component in the app that shows a reader the palette
                       itself, and it still does not know what is in it. */
                    style={{ "--cat-rgb": `var(--cat-${i}-rgb)` } as React.CSSProperties}
                    /* Numbered from one, and by **where it is in the grid**
                       rather than by its slot: the reader is counting swatches
                       left to right, and a slot number is an implementation
                       detail they have no way to see — "Colour 9" on the second
                       swatch would be describing the database. The number is
                       here at all because a position is the only name these
                       hues have; calling them "blue" and "vermilion" would be a
                       second vocabulary that goes wrong the day a hue moves. */
                    aria-label={`Colour ${position + 1}`}
                    aria-pressed={chosen === i}
                    onClick={() => {
                      onPick(i);
                      setOpen(false);
                    }}
                  />
                ))}
              </div>
              {/* The ninth cell, and deliberately a full-width one with words
                  on it. It is the only choice here that cannot be shown as a
                  colour, because it *is* the absence of a choice — and it is
                  the one a reader arrives at wanting after they have changed
                  their mind, which is when a control with no label is worst. */}
              <button
                type="button"
                className={`srch-picker-auto${chosen === undefined ? " current" : ""}`}
                aria-pressed={chosen === undefined}
                onClick={() => {
                  onPick(null);
                  setOpen(false);
                }}
              >
                Automatic
              </button>
            </div>
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </>
  );
}

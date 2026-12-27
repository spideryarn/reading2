/**
 * The bottom bar, and the drawer that rises out of it.
 *
 * The app's furniture: the things that are about *this article* but are not the
 * article — the questions you have asked, where it came from, what else it can
 * be turned into. Everything here is one click from the reading view and none
 * of it is in the way of it.
 *
 * ## The way home is back, and the honest reason is not the one first offered
 *
 * It was the leftmost button until 2026-08-26, when Greg took it out —
 * *"the way out of a document is not one of the things the document can be"* —
 * and it became the wordmark fixed in the very top-left of the window
 * (HomeLogo.tsx). Since 2026-09-06 it is `DockHome`, at the left-hand end of
 * this bar again, and the corner is being abolished
 * (docs/plans/260905g-move-the-wordmark-and-feedback-button-into-the-dock.md).
 *
 * **The tempting argument for that is wrong and is written down here so nobody
 * reaches for it again.** I first said a wordmark is a different kind of thing
 * from a `Home` button; Fable called that half invented, and it is. It is still
 * a link out of the article, in the slot Greg emptied.
 *
 * What has actually changed is **the bar**. It had one kind of button then and
 * has three now, one of them explicitly app-level (the experimental switch,
 * which is a setting rather than a view of this article — it was *the only*
 * button in the bar not about the article when this was written, and stopped
 * being when `DockHome` and `DockFeedback` moved in. GPT Sol, 2026-09-07).
 * And the article controls have grown hairline frames of their own —
 * `.dock-modes` now holds the mode switch, Marginalia and Comments. The mode
 * switch inside it is what says *these are the things the document can be*.
 * The markup says the way home is different three ways: outside both that
 * segment and its `role="radiogroup"`, a `Link` rather than an `aria-checked`
 * button, and never `.dock-btn.on`. Meanwhile the better place that took the way
 * home off this bar — a free top-left corner — stops existing on these pages.
 *
 * The Feedback button makes the same move at the other end, and both are drawn
 * only where there is a bar to draw them in: every page without a `Dock` keeps
 * its corners exactly as they were.
 *
 * ## Why the bottom
 *
 * This started as a left-hand sidebar, modelled on the original version's icon
 * rail (docs/project/original-version/reading-view-ui.md). Greg, 2026-08-25:
 *
 * > What's the alternative? I suppose we could put it at the bottom? Would that
 * > be simpler to implement? If so, let's do that for now.
 *
 * It is simpler, and for one reason worth stating plainly: **this view's hard
 * problem is horizontal and the bottom edge is vertical.** layout.ts spends its
 * whole length negotiating width — between the prose, mode band and marginalia today,
 * and until 2026-09-29 by shrinking the gist columns and then dropping
 * levels. Anything permanent down the left joins that negotiation: a new
 * `--rail-w` term in five CSS rules, a new
 * constant beside `SPINE_W`, a new interaction with the spine's on/off,
 * and changes to the widths where panels can sit beside the prose. A bar
 * at the bottom takes height; the page can scroll vertically. `fitView` never
 * hears about this file.
 *
 * Full reasoning, and the right-hand edge that was offered and turned down:
 * docs/plans/260825c-bottom-bar.md.
 *
 * ## The three things that had to move over
 *
 *  - `.cmt-dialog` sits bottom-right and would have been half under the bar.
 *  - the "there is more over here" fade ran to `bottom: 0`.
 *  - `.tooltip` was at z-index 80, under the drawer at 95. It is 100 now, and
 *    the reasoning is beside the rule in styles/tooltip.css § `.tooltip-anchor`
 *    rather than "the note on Z below", which this line pointed at until
 *    2026-09-07 and which is not in this file.
 *
 * ## Three kinds of button, said out loud
 *
 * The bar used to be uniform: every button opened a drawer. It isn't any more.
 * `Metadata` navigates; `Comments` opens a drawer *on the
 * reading view* and navigates everywhere else; the modes (`Summary`,
 * `Glossary`, `Search`, `Chat` and the rest of `MODES_UI`)
 * choose what the middle of the page **is**. That is three real differences and
 * the markup has to tell the truth about each — a link gets
 * `aria-current="page"`, a drawer trigger gets `aria-expanded`, and the mode
 * switch is a `role="radiogroup"` of `aria-checked` buttons, because exactly one
 * of the three is always true. Using any one of them for another kind announces
 * the wrong thing to a screen reader while looking identical on screen. Hence
 * `DockLink`, `DockTab` and `DockModes` below rather than one component with
 * flags.
 *
 * **The bar looks the same on every page that draws it and is not the same component
 * twice.** What varies is whether a `drawer` was handed in. Only the reading
 * view has the comments, because only it pays for them: `useComments(slug)`
 * fetches on mount, and a visit to the metadata page should not buy a drawer
 * nobody opened. So off the reading view, Comments is a link back to it with
 * `?panel=questions` — which is also where a question is worth opening, since
 * clicking one scrolls to the passage it is about.
 *
 * The button was `About` and became a link on 2026-08-25, when its drawer panel
 * grew into a page of its own at `/read/<slug>/metadata`. It is labelled
 * `Metadata` now, after the page it opens, rather than after the panel it was.
 * Greg, on what should happen to the panel once the page existed:
 *
 * > We can get rid of the panel, and move all its contents into the new page.
 *
 * So there is no About panel here any more, and the markup it used to render
 * lives in Metadata.tsx. See docs/plans/260825e-metadata-page.md.
 *
 * ## The order, which Greg set by hand
 *
 * Left to right: Hierarchy, Summary, Glossary, Search, Chat, Questions, Tweets,
 * Metadata. Greg, 2026-08-26 — *"Rearrange the buttons in the bottom-bar. It
 * should be Hierarchy, Summary, Glossary, Search, Chat, Questions, Thread
 * (renamed to 'Tweets'), Metadata."*
 * (Hierarchy has since become Structure, and Tweets is Summary's Thread view.)
 *
 * That was the seed of the bar rather than a permanent enumeration. The mode
 * list has since grown and been regrouped; `MODES_UI` below is the current
 * source of truth, and a literal-order test makes order changes deliberate. A
 * new mode goes there, and the compiler asks for it — a `Mode` with no row is a
 * typecheck error, not a button nobody notices is missing
 * (`ModesMissingFromDock`). Article actions follow the modes; the home link
 * precedes them.
 *
 * **Since 2026-09-29 the modes are also in runs, with a line between runs** —
 * Greg reordered them and asked for *"subtle vertical separator lines between
 * groups of related modes"* (SPIDERYARN-READING2-4E). A new mode joins a run
 * (`ModeGroup`, a required field on its row), and the order and the runs are
 * written out by hand in tests/dock-mode-order.test.ts.
 *
 * ## And a second rule, which is *whether* a button is drawn at all
 *
 * Order is the only question a `MODES_UI` row answers, but it is not the only
 * question the bar asks. Some modes are behind the experimental-features
 * switch, so the bar draws the ones that are not experimental **plus whichever
 * mode the reader is in**. Every mode carries a required `experimental: boolean`
 * — on the row here from 2026-09-03, and in `MODE_CATALOG` (src/mode-catalog.ts)
 * since 2026-09-07 — so mode fifteen cannot be added without somebody deciding
 * which side of that line it is on.
 *
 * **Which modes are on which side is not written down here at all any more**,
 * and moving one is that boolean and nothing in this file. The membership and the
 * reason for each is docs/project/experimental-features.md; the independent
 * copy that stops a flag moving unnoticed is
 * tests/dock-experimental-modes.test.tsx § BEHIND_THE_SWITCH. This paragraph
 * named the four and gave a count until 2026-09-06, when promoting Quotes
 * meant editing five comments that were arithmetic rather than reasoning.
 *
 * **Diagram came back out on 2026-09-04, and went back in on 2026-09-29.** In
 * between, the gate was one level down: the mode in the default bar and four of
 * its five pictures behind the switch — `KIND_UI` in DiagramPanel.tsx, which
 * carries the same required flag and shares this file's rule
 * (experimental-visibility.ts). Then Greg: *"Move all of Diagram mode into the
 * 'Experimental features'. It's just not good enough yet."*
 * (SPIDERYARN-READING2-4R). The chip gate stays inside the mode.
 *
 * The rule itself, and why the current mode is retained rather than dropped, is
 * `visibleModes` below. The manual is
 * docs/project/experimental-features.md; the checklist is
 * docs/project/mode.md.
 *
 * `Thread` became `Tweets` in the same breath, matching the page's own name
 * (`/read/<slug>/tweets`) and the route the button already pointed
 * at. The label was the only place the old word survived.
 */
/* `useRef` and React's aliased `KeyboardEvent` both went with the mode
   segment's arrow keys on 2026-08-31 — the ref array was the roving tabindex's
   focus-follow, and the aliased type was that handler's parameter. The only
   keyboard listener left in this file is the drawer's Escape, which is on
   `window` and takes the DOM's own type. See `DockModes`.

   `useRef` came back on 2026-09-06, for the drawer's focus rather than the
   bar's — see § the drawer takes focus, and gives it back. The aliased type
   has not. */
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useId,
  useState,
  type ReactNode,
} from "react";
import { trackFocusWithin, useRootFlag } from "./root-flags.js";
import {
  Check,
  Command,
  ChevronUp,
  Ellipsis,
  FlaskConical,
  FileCog,
  type Info,
  LifeBuoy,
  MessageSquareText,
  TriangleAlert,
  X,
} from "lucide-react";
/* The one name each mode has, and the one sentence about what it is — and the
   bar is one of four places that used to spell the name out for itself. Both
   modules import nothing under src/web/, so this direction is safe: the server
   composes a page title from the same record, and src/mode-catalog.ts is
   written to be readable by both runtimes for the same reason. See `ModeUi`
   below for what a row here still holds, which is layout and nothing else. */
import { MODE_CATALOG } from "../mode-catalog.js";
import { MODE_ICON } from "./mode-icons.js";
import { MODE_LABEL } from "../title-text.js";
import type { BlockId, Comment } from "../types.js";
import { type AskedQuestion, type DrawerEntry, MARK_KIND_LABEL, commentKind, orderDrawer, passageOf } from "./comment-nav.js";
import { HighlightDot } from "./HighlightSwatches.js";
import { armActivationForMode, armActivationForSubMode, type PressContext } from "./activation.js";
import { returnToSubMode, withSubMode, withSubModeParams, type SubMode } from "./sub-modes.js";
/* **This direction only.** `CommandBar` deliberately imports nothing from this
   file — the visible list and the one activation callback go down as props —
   because an import back the other way would close a cycle. GPT Sol, F3 on
   docs/plans/260906h-mode-catalog-and-a-command-bar.md. */
import { CommandBar, type CommandBarArticle, type CommandBarExperimental, type ShelfRow } from "./CommandBar.js";
import type { Original } from "./SourceLink.js";
import type { CommandExecutor } from "./command-proposal.js";
import { MORE_HOME_ATTR, useDockFit } from "./dock-fit.js";
/* Plain data and no React (help-anchors.ts says so on purpose), so the bar
   links into Help without pulling the page's words into its own chunk. */
import { helpHref, modeAnchor } from "./help/help-anchors.js";
/* Type only: the bar is *handed* the switch, it does not subscribe to the store
   — see the `experimental` prop. A type import cannot become a subscription. */
import type { ExperimentalSetting } from "./experimental-store.js";
/* The same two sentences the checkbox on /profile says, because there are two
   controls for one setting now. experimental-copy.ts. */
import {
  EXPERIMENTAL_HOW,
  EXPERIMENTAL_IS_OFF,
  EXPERIMENTAL_NAME,
  EXPERIMENTAL_WHAT,
  experimentalIsOn,
  experimentalOffline,
} from "./experimental-copy.js";
/* The one rule both this bar and Diagram's picture chips draw by — see
   `visibleModes` below. experimental-visibility.ts. */
import { shownBehindTheSwitch } from "./experimental-visibility.js";
/* Type only, for `useActivateMode` below: the picture a Diagram press would land
   on, already degraded by `diagramInSearch`. */
import type { DiagramKind } from "./diagram.js";
import {
  type BandMode,
  DEFAULT_MODE,
  diagramInSearch,
  marginInSearch,
  type Mode,
  sourcesInSearch,
  type SourcesView,
  type Panel,
  learnInSearch,
  summaryInSearch,
  type SummaryView,
} from "./params.js";
import { isMarginaliaModeWord, modeFromParam } from "../modes.js";
import { cn } from "@/lib/utils";
import { Link } from "./Link.js";
import { LogoLetters, LogoMark } from "./LogoGlyphs.js";
import { useLogoAnimation } from "./logo-animation.js";
/* The trigger only — the dialog and the `open` state stay mounted at the
   signed-in `App` level, where a `Dock` unmounting cannot destroy a draft.
   FeedbackButton.tsx § One dialog, two triggers. */
import { FeedbackTrigger } from "./FeedbackButton.js";
import {
  type ArticleView,
  carriedSearch,
  LIBRARY_HREF,
  navigate,
  readHref,
} from "./router.js";
/* **Is the reader writing, and is this our chord?** This file kept its own
   copy of `isTyping` until 2026-09-29, because the only shared one lived in
   keynav.ts and importing that drags the article's geometry into the bar's
   import graph. key-chord.ts imports nothing, so that argument is answered. */
import { isImeComposing, isModChord, isTyping } from "./key-chord.js";
import { ControlTip, Tooltip, TooltipGroup } from "./Tooltip.js";
import { Excerpt } from "./Excerpt.js"; // quotes drawn from the block's markup (plan 261009k)
import { BandWaiting } from "./BandWaiting.js";
import { InstallHint } from "./InstallHint.js";
import { DropdownMenu } from "radix-ui";
import { MENU_ITEM, MENU_SURFACE, useFingerPressMenu } from "./menu.js";
import { DockQuickSearch } from "./DockQuickSearch.js";

/**
 * **The experimental-features switch, as the bar sees it.**
 *
 * It was one field until 2026-09-03 — *is it on* — because all the bar did with
 * the answer was filter `MODES_UI`. The bar now draws the switch itself, so it
 * needs everything that decides how a control is drawn: whether there is a
 * reader to draw it for, whether we have an answer yet, and each of the three
 * ways the answer can be wrong. `since` is the only field of
 * `ExperimentalSetting` left out, and it is left out because *when* you turned
 * it on is a sentence and the bar is eighteen icons — `/profile` says it
 * (SettingsSection.tsx).
 *
 * **Derived from the store's interface rather than restated.** Nine documented
 * fields copied into this file would be a second copy that nothing keeps in
 * step, which is the mistake CLAUDE.md § One source of truth names. Naming them
 * means a renamed field breaks this line, loudly, instead of drifting.
 *
 * **`Pick`, not `Omit`** — the two are the same set today and will not stay
 * that way. `Omit<…, "since">` makes every field the store grows in future
 * automatically part of the bar's required contract, so a field added for
 * `/profile` would start failing four mount sites that have no use for it. This
 * list is what the bar actually reads. (GPT Sol, reviewing stage 3.)
 *
 * A structural type either way, so a mount site hands the hook's result straight
 * over and the compiler checks the fields that are read.
 */
export type DockExperimental = Pick<
  ExperimentalSetting,
  "on" | "signedIn" | "loaded" | "stale" | "saving" | "error" | "loadError" | "set" | "reload"
>;

/** The owner drawer's questions — `drawer.asked`. */
export interface AskedList {
  /** Any order; the drawer puts them in reading order with the comments. */
  questions: AskedQuestion[];
  /**
   * Has the chat summaries' first fetch come back? The drawer does not say
   * *"Nothing marked yet"* until both lists have — a reader with only questions
   * would otherwise be told they have none while the list is in the air.
   */
  loaded: boolean;
  /**
   * The chat summaries' failed load, said in the drawer — otherwise a failure
   * would read as *no questions asked*, which is this report's bug again.
   */
  error: string | null;
  /** The article's blocks, for reading order. Index, never id (block-ids.md). */
  blocks: { id: BlockId }[];
  /** Open that conversation and bring its passage into view. */
  onOpen(threadId: string): void;
}

interface Props {
  /**
   * The slug from the *path*, not `article.meta.slug`.
   *
   * They differ for the committed fixture, whose meta.json names the full
   * article it is an excerpt of — so building a link out of the meta slug would
   * send you to a different article, and one that exists, so nothing would look
   * broken.
   */
  slug: string;
  /** Which of the article's pages this bar is sitting on. */
  view: ArticleView;
  /**
   * Which mode owns the middle band, and how to change it — the reading view
   * only. See params.ts § modeParam and docs/plans/260826a-chat-mode.md.
   *
   * Optional for the same reason `drawer` is: the metadata page (and the thread page until 2026-09-29)
   * has no middle band to put a mode in, so their Chat button is a link back
   * to the reading view rather than a switch that would have nothing to switch.
   */
  mode?: BandMode;
  /**
   * `sub` is given only by the command bar's sub-mode rows (since 2026-10-01,
   * SPIDERYARN-READING2-77): open `next` **with that chip chosen**, writing the
   * mode and the sub-mode's parameters as one history entry
   * (`subModeParams` in sub-modes.ts). The press has already been armed for the
   * sub-mode by then — `useActivateSubMode` — so the receiver arms nothing for it.
   */
  onMode?(next: Mode, sub?: SubMode, toggle?: boolean): void;
  /**
   * **Whether Marginalia's column is on** (`?margin=1`) — the reading view
   * passes it; off it, the carried query string says (`marginInSearch`).
   * docs/plans/261001i-annotations-column-beside-a-band-mode.md.
   */
  margin?: boolean;
  /**
   * **Which of Summary's views is showing** (`?summary=`), as the reading view
   * has parsed it — the same React state that picks the band. Off the reading
   * view the carried query string says (`summaryInSearch`).
   *
   * **The reading view must pass it, and must not let this fall back to the
   * address.** nuqs moves React first and `location` up to ~50ms later, and a
   * Summary press armed from the stale address leaves a `simple` token with
   * the thread mounted, for Back to spend (activation.ts § `PressContext`; GPT
   * Sol, F1 of the 261003l review). tests/summary-thread-press.test.tsx holds
   * it.
   */
  summary?: SummaryView;
  /**
   * **Which picture Diagram is showing** (`?diagram=`), as the reading view has
   * parsed it — `diagramParam`'s value, which is the one `diagramInSearch`
   * gives for a settled address (params.ts § `DEFAULT_DIAGRAM`). Off the
   * reading view the carried query string says.
   *
   * **The same rule as `summary` above, for the same reason**, and it was the
   * older of the two: a Diagram press armed from the stale address left a
   * `sketch` token with Force mounted, and Back to the Sketch spent it on a
   * drawing nobody pressed for (GPT Sol, F8 of the 261003l review;
   * docs/postmortems/261003f-activation-targets-read-from-delayed-urls-can-outlive-their-presses.md).
   * tests/every-mode-draws-its-surface.test.tsx holds it.
   */
  diagram?: DiagramKind;
  /**
   * **Which of Sources' sub-modes is showing** (`?sources=`), as the
   * reading view has parsed it — off the reading view the carried query string
   * says (`sourcesInSearch`). A Sources press arms only the work of the
   * sub-mode it lands on (activation.ts § `activationForSources`; Debate's
   * since 2026-10-08), so this is read for `summary`'s reason above: from the
   * state, not the lagging address.
   */
  sources?: SourcesView;
  /**
   * **Whether this reader sees the modes that are still being built** — and
   * therefore how many buttons the bar draws at all. `visibleModes` is the rule.
   *
   * Since 2026-09-03 it also decides **whether the bar draws the switch itself**,
   * and how: `toggleVariant` below turns these fields into the one appearance
   * the button wears. `experimental.signedIn`, not the `signedIn` prop, answers
   * *is there a reader to draw it for* — see that prop for why the two spellings
   * are not interchangeable.
   *
   * **Required, and the bar is told rather than going and getting it.** The
   * store behind `useExperimental()` is shared, so a hook call in here would be
   * safe; it would still be the wrong shape. This file's own header says the
   * page owns the fetches and the bar is handed what it needs — `drawer` is a
   * prop precisely so a visit to the metadata page does not buy a drawer nobody
   * opened — and `signedIn`, `visitor` and `marked` are all passed in the same
   * way. A subscription here would be the first thing in this file to go
   * looking. Fable arbitrated the fork; the reasoning and its cost are in
   * docs/plans/260903c-… § `Dock` is told the answer.
   *
   * The cost, named there and real: four mount sites can each hand-roll
   * `{ on: true }`, so the compiler checks that *a* value arrived and not that it
   * came from the hook. Required-ness is what makes the omission loud instead of
   * silent — see the read of `experimental.on` below, which must never become
   * `experimental?.on`.
   */
  experimental: DockExperimental;
  /**
   * **Play the entrance: absent for a second, then fade and rise** (plan
   * 261007c, D7). The reading view passes it, for the first `Reader` mount of
   * the page's lifetime and no other (reader/dock-entrance.ts); the Metadata
   * page and the visitor pages never do.
   *
   * **Told, not inferred**, like everything else this bar is handed: a guard
   * read in here would make every mount site a candidate, and the bar on the
   * Metadata page would spend the Reader's entrance or play its own.
   *
   * All it does is put `dock-enter` on `.dock` and on the install hint above
   * it — styles/dock.css § the entrance.
   */
  entrance?: boolean;
  /**
   * The drawer, on the one page that has one.
   *
   * **Absent everywhere else, and that is the point.** `useComments(slug)`
   * fetches on mount, so a Dock that always took comments would charge a visit
   * to the metadata page a request for a drawer nobody opened. Without this,
   * the Questions button becomes a link back to the reading view with
   * `?panel=questions` — same button, same place, and the questions open where
   * they are useful, which is beside the prose they are about.
   *
   * One object rather than four optional props, so the four cannot be passed
   * apart: they are meaningless individually.
   */
  /**
   * Mode buttons drawn dimmed, because this reader will meet a boundary in
   * them — a visitor on somebody's shared document. Empty for the owner.
   *
   * **They stay pressable, and that is the design rather than an oversight.**
   * The reason a mode is marked must not live only in a hover tooltip: NN/G's
   * rule is that a tooltip may never be the only carrier of information a
   * person needs, and a hover tooltip is unreachable by touch and by keyboard.
   * So pressing a marked mode opens its band and the band carries the sentence
   * in visible text — see `VisitorBand` in PublicChrome.tsx. The dimming and
   * the tooltip line below are the supplement, never the message.
   * docs/research/260828a-public-access-how-others-do-it.md § 2.
   */
  marked?: ReadonlyMap<Mode, string> | undefined;
  /**
   * **There is no `signedIn` prop any more, and this is the note saying so.**
   *
   * It existed to tell the visitor drawer's call to action whether to offer an
   * account, and that call to action went on 2026-09-04 when a shared link
   * began carrying the owner's comments: the drawer shows the comments now, and
   * there is nothing left in it that an account would change.
   * docs/plans/260904c-more-modes-on-a-shared-link.md § Stage 3.
   *
   * **The distinction it recorded is worth keeping**, because the remaining
   * spelling is easy to reach for wrongly. `experimental.signedIn` comes from
   * the store, which knows the session, so it has one answer on every page. The
   * deleted prop was *optional visitor-copy input*, and `Metadata.tsx` and
   * `ArticleThreadPanel.tsx` (then a page) mounted the bar without it — so any control drawn on it
   * vanished the moment an owner pressed Metadata, present on one page of their
   * own article and gone on the next. (GPT Sol, finding 2; Fable reached the
   * same conclusion independently.) If something here ever needs *is somebody
   * signed in* again, take it from the store, not from a prop the callers may
   * forget.
   */
  /**
   * **Whether this article is theirs**, which is a different question from
   * `signedIn` and the one every other piece of chrome keys on.
   *
   * Needed separately from `drawer` because the drawer's *shape* is not a
   * reliable proxy for footing: the metadata page (and the thread's page until 2026-09-29) mounts the bar
   * without one, and they exist for both readers. Inferring from its absence is
   * what left two of the three visitor pages saying "Your comments".
   */
  visitor?: boolean | undefined;
  /**
   * **The reader's own shelf row, for the command bar's Archive and Export
   * rows** — since 2026-10-02 (plan 261002c, stage B). Straight through to
   * the bar; the Dock draws nothing from it. Absent means neither row, and
   * CommandBar.tsx § `CommandBarArticle.shelfRow` says which pages hand one in
   * and why its absence is a statement about the request.
   */
  shelfRow?: ShelfRow | undefined;
  /**
   * **What the bar's argument rows can do here** — jump, and open or ask the
   * glossary — since 2026-10-03 (plan 261003f). The reading view's alone, and
   * straight through to the bar like `shelfRow`: CommandBar.tsx §
   * `CommandBarArticle.executor`.
   */
  executor?: CommandExecutor | undefined;
  /**
   * **What the bar's *Open the original* opens** — the page's `originalOf`
   * answer, straight through like `shelfRow`: CommandBar.tsx §
   * `CommandBarArticle.original`. Plan 261019f.
   */
  original?: Original | undefined;
  drawer?: {
    /** Comments in reading order — App already sorts them, see comment-nav.ts. */
    comments: Comment[];
    /**
     * Each block's text, so a whole-block bookmark can show the paragraph's
     * opening in the list — it has no quote of its own. `passageOf`.
     */
    paragraphs: ReadonlyMap<string, string>;
    /**
     * Has the comments fetch come back, and did it work? `CommentsApi`.
     *
     * The empty state needs both: an empty list is what this panel holds
     * *before* the request lands, *after* it came back with nothing, and
     * *after* it failed — and only the middle one of those is "nothing asked
     * yet". docs/project/web-client.md § Empty is not the same as not asked yet.
     * A failed load is also said over a list that is not empty, because a
     * comment saved since is not all the reader had (plan 260908f § A).
     *
     * `loadError` rather than a `loadFailed` boolean, because the drawer also
     * prints why — its `[code]` is what a reader reporting it can quote, as
     * Search and Criteria print theirs. `CommentsApi.loadError`.
     */
    loaded: boolean;
    loadError: string | null;
    /**
     * **A refused write, retry or delete** — `useComments`'s `error`, and it is
     * a different fact from `loadFailed` beside it. `loadFailed` is about the
     * one fetch that fills the list and is drawn by `Questions`; this carries
     * every *change* that did not land, including one whose row has already
     * scrolled off the reader's screen — and, since 2026-09-11, one made after
     * a failed load, which the load no longer shares a field with.
     *
     * **It is here because the controls bar stopped existing.** It was a chip
     * in `.controls` on the reading view until 2026-09-08 — and that bar is now
     * drawn only when it has something in it, so leaving the chip there would
     * have made a failed delete summon 44px of chrome and push the article
     * down. It belongs on this button anyway: this is the control the failure is
     * about. GPT Sol refused deleting it (finding G3 on
     * docs/plans/260905g-move-the-wordmark-and-feedback-button-into-the-dock.md),
     * and was right to; docs/plans/260908a-the-top-bar-stops-being-drawn-when-it-has-nothing-in-it.md
     * § Stage 2.
     *
     * `null` when everything has saved. **Not on the visitor arm**, which has no
     * writes to fail.
     */
    error: string | null;
    /** Which panel is open, or null for a shut drawer. From `?panel=`. */
    panel: Panel | null;
    onPanel(next: Panel | null): void;
    /** Open a question's dialog and bring its passage into view. */
    onOpenComment(id: string): void;
    /**
     * **The questions the reader asked from a passage**, listed beside the
     * comments and marked *Question* — the gutter's "?" and *Chat about this*.
     * They are chats, stored as chats; this is only where they are shown.
     * docs/plans/260930f-gutter-questions-listed-in-the-comments-drawer.md.
     *
     * Optional so a bar with no reading view behind it (and every test that
     * paints one) is exactly what it was. Owner-only by being absent from the
     * visitor arm, not by a visitor's list happening to be empty.
     */
    asked?: AskedList | undefined;
    /** Never set on this arm — see the visitor arm below. */
    visitor?: false;
  } | {
    /**
     * The drawer a **visitor** gets, and since 2026-09-04 it has the owner's
     * comments in it rather than a sentence about them.
     *
     * Greg's decision: a shared link carries them.
     * docs/plans/260904c-more-modes-on-a-shared-link.md § Stage 3.
     *
     * **Still a separate member of the union**, and the two fields it does not
     * have are the reason. There is no `loaded` and no `loadFailed`, because
     * there was no request: the comments arrived inside the page's own payload,
     * so there is nothing to be waiting for and nothing to have failed.
     * `useComments` is still mounted nowhere on a shared document. That is the
     * same shape `PublicArtefactSet` has against the owner's hooks —
     * src/web/reader-capability.ts § what "visitor" means.
     */
    visitor: true;
    /** The owner's, read-only, in reading order. `visitorComments` derives them. */
    comments: Comment[];
    /** As the owner's arm: for a whole-block bookmark's opening words. */
    paragraphs: ReadonlyMap<string, string>;
    panel: Panel | null;
    onPanel(next: Panel | null): void;
    /** Open one, exactly as the owner's arm does. Reading is the whole verb. */
    onOpenComment(id: string): void;
  };
}

/**
 * ## The dimmed placeholders are gone, and where the last one went
 *
 * This file used to end with a `SOON` list — ideas built once in the original
 * version, kept as dimmed buttons with a tooltip saying the one thing that
 * project learned the hard way. Greg, 2026-08-25: *"Also see
 * docs/project/original-version/overview.md for ideas - for now, add extra
 * ideas as placeholders with rich tooltips."* The "for now" ran out. Search
 * and Highlights became the Search mode; the last one standing was **Reading
 * time**, and Greg, 2026-08-26:
 *
 * > And get rid of "Reading time" - that should be part of "Metadata".
 *
 * It already was: the metadata page has read time as one of its six stat cards
 * (Metadata.tsx § At a glance), with a tooltip that said it was words ÷ 230 and
 * a flat rate (ReadTimeCard.tsx since 2026-10-05, at 238). So the bar was offering a button for something a page already
 * answered. The one thing the placeholder carried that the page did not — that
 * the original version dropped the readability formulas for a model's
 * judgement, then scaled the estimate by how confident the model was — is now
 * written into that card's tooltip, which is where somebody wondering about
 * the number will actually meet it.
 *
 * The convention is not dead: Metadata.tsx keeps its own `SOON` list in the
 * same shape, for things *that page* should say and cannot yet. What died here
 * is the idea that the bar is a good place to advertise unbuilt features — a
 * bar is for pressing.
 *
 * **Both of the features that list used to say we would never build are now
 * buttons in this bar**, and that is worth reading before writing a third
 * refusal anywhere. Threads were "simply not what this is", written a
 * few hours before Greg asked for them. Chat was the stronger objection — its
 * own docs single it out as the one to be most suspicious of, and it sits
 * closest to our anti-goals (product-vision.md). Neither objection was waved away;
 * both are answered at length, in
 * docs/plans/260825g-tweet-thread-page.md#say-the-awkward-thing-first and in
 * docs/plans/260826a-chat-mode.md#say-the-awkward-thing-first. The chat that was built
 * is not the one that was refused: every claim it makes carries a block id and
 * the article stays on screen beside it.
 */

/**
 * Everything the middle band can be, in the order they sit in the bar.
 *
 * A table rather than hand-written buttons, because order and grouping are
 * properties of the set rather than of an individual button. Adding another is
 * a row here — which is exactly what Search and then Summary cost
 * (docs/project/summaries.md).
 *
 * The order is deliberate and is not alphabetical: **Plain first, because it
 * is the default** and the one you come back to — Hierarchy held that place
 * until 2026-08-31. The `group` values are the semantic grouping as well as the
 * source of the separators. The literal-order test pins both order and group.
 *
 * **A new mode is a row here, and the compiler asks for it** — see
 * `ModesMissingFromDock` below. Until 2026-09-02 nothing did: this was annotated
 * `{ mode: Mode; … }[]`, which widened every row's `mode` to the whole union and
 * said only that each entry *is* a mode, never that every mode *is* an entry.
 * The word on the button is not a row here at all any more; it comes from
 * `MODE_LABEL`.
 */
/**
 * **The runs of related modes in the bar**, left to right, and what makes each
 * one a run — so the next mode knows which to join. Greg asked for lines
 * between them on 2026-09-29 (SPIDERYARN-READING2-4E); the membership is ours,
 * read off his reordering of the same day, and
 * docs/plans/260929c-mode-bar-order-and-groups-experimental-switch-gutter-icons-diagram-behind-the-switch-reading-time-line-explained.md
 * § 1 has the reasoning.
 *
 *  - `exit` — Plain, alone: the way out of a mode.
 *  - `shape` — the article's shape, restated, and the way through it at
 *    increasing depth (Structure, Summary, Skim, Diagram). Skim joined on
 *    2026-10-08 (below).
 *  - `guides` — ways through the piece, each drawn from it along one line: the
 *    quotes, questions it answers, its terms, its ideas, its dates (Quotes,
 *    Glossary, FAQ, Ideas, Timeline). Not "contents": several of these are a
 *    model's reading of the piece rather than things literally in it (GPT Sol,
 *    2026-09-29). Since 2026-10-07 every one of them is under More, so the run
 *    is drawn only while one of them is open.
 *  - `critical` — reading it critically and against other work (Sources,
 *    Referee; Citations, Referee, Debate until the first and last merged into
 *    Sources on 2026-10-09).
 *  - `input` — modes that wait on the reader's own words: a word to find, a
 *    conversation, what they took from it (Search, Chat, Learn) — the
 *    same category docs/project/mode.md already names.
 *
 * Six runs became five later the same day, when Greg moved Glossary, Ideas
 * and Timeline in with Skim and Search in with Chat
 * (SPIDERYARN-READING2-57,
 * docs/plans/260929f-mode-bar-regroup-glossary-ideas-timeline-with-trajectory-search-with-chat.md).
 * The two runs that changed were renamed for what they now hold.
 *
 * Inside two runs the order changed on 2026-10-04, when Greg moved Glossary
 * and Citations one place left each (spya-tnqt2t,
 * docs/plans/261004j-bottom-bar-citations-and-glossary-one-left-and-help-leaves-the-bar.md).
 * No run gained or lost a mode.
 *
 * Skim moved from `guides` to `shape` on 2026-10-08, Greg: *"move the skim
 * mode icon into the same group after structure and summary"* (spya-wm5gu2,
 * docs/plans/261008d-bottom-bar-groups-skim-and-more-join-structure-and-summary-comments-joins-marginalia.md).
 * The More button stands in the same run straight after Skim since 2026-10-18
 * (`MORE_AFTER`). Diagram follows it when offered since 2026-10-26, so the
 * button keeps the same place when the experimental switch is turned on.
 */
type ModeGroup = "exit" | "shape" | "guides" | "critical" | "input" | "margin";

interface ModeUi {
  mode: Mode;
  /* No `icon`: the glyph is `MODE_ICON[mode]` (mode-icons.ts) since 2026-10-05,
     so Chat's list can wear a mode's icon without importing the bar. The
     notes on why each glyph was chosen stay beside the rows below. */
  /* **A row holds no per-mode words at all any more, and no policy either.**
     The **name** is `MODE_LABEL[mode]` (src/title-text.ts) — a total,
     compiler-checked record the tab title and the shared-inventory dialog
     already read, so renaming a mode is one edit and cannot leave the bar and
     the tab saying different words. It had a `label` field of its own until
     2026-09-02, and all thirteen pairs matched, which is what a copy looks like
     right up until it does not
     (docs/plans/260902o-adding-a-mode-the-recurring-edits-and-how-to-make-them-one.md § T1.2).
     The **sentence** and the **experimental flag** left on 2026-09-07 for
     `MODE_CATALOG` (src/mode-catalog.ts), which is where the reasoning for both
     now lives: they are facts about the mode rather than about the bar, and a
     second reader of them was arriving that could not import this file.
     docs/plans/260906h-mode-catalog-and-a-command-bar.md.
     What is left here is layout, and only layout. */
  /**
   * **Which run of related modes this one belongs to**, so the bar can draw a
   * line between runs. Greg, 2026-09-29: *"Add subtle vertical separator
   * lines between groups of related modes"* (SPIDERYARN-READING2-4E).
   *
   * Required, like the catalog's `experimental`, so mode eighteen has to say
   * which run it joins. Rows of one group must be adjacent in `MODES_UI` —
   * tests/dock-mode-order.test.ts holds that, since a group split in two
   * would draw two lines for one run. What each group is for is the comment
   * on `ModeGroup`.
   */
  group: ModeGroup;
  /**
   * **Keep the word when every other button loses one.**
   *
   * The labels are dropped as soon as the row stops fitting, and again when
   * even the icons are tight, because they are said twice — in the tooltip and
   * in the `aria-label` — so dropping them costs a sighted reader a hover and a
   * screen-reader user nothing (dock-fit.ts, dock-fit.css § the bar's fit
   * ladder). Exactly one button is worth the width anyway: the one
   * that gets you *out*, which a reader is reaching for precisely when they do
   * not want to hover every icon to find it. In compact fits the other mode
   * labels go and this word stays: it is the exit.
   */
  keepLabel?: true;
  /**
   * **Gathered under the More button rather than drawn in the bar** — Greg,
   * 2026-10-06 (spya-dest8x): *"there's a whole bunch of modes in the middle
   * that people probably don't need to open that often. I'm thinking of the
   * glossary, FAQ, ideas, timeline, quotes … I wonder if we could maybe gather
   * them together and create either a dot dot dot or a more button in their
   * place."*
   *
   * Layout, like everything else on a row: the mode is as reachable as it was
   * (`visibleModes` still lists it, so the command bar does), and only where
   * its button stands has changed. `splitForMore` reads this and nothing else
   * does. Which modes, and why no others:
   * docs/plans/261007c-bottom-bar-rises-in-on-first-load-and-a-more-button-gathers-the-lesser-modes.md § D2.
   */
  more?: true;
}

/* `satisfies` and deliberately **not** `as const satisfies`, which is what
   `STEP_ORDER` in src/step-order.ts uses for the same check. `satisfies` alone
   already keeps each row's `mode` as its literal — that is the only field
   `ModesMissingFromDock` reads — while `as const` would additionally make the
   element type a union of thirteen distinct shapes, twelve of which have no
   `keepLabel` key at all, so `m.keepLabel` below would stop compiling. */
const MODES_UI = [
  /* **First among the modes, because it is the way out of one.** Greg asked for
     it in those terms —
     *"the first (and largest?) icon in the bottom-bar, to make it easy for the
     user to use that to get out of a mode to the text"*, 2026-08-31 — and it is
     also the default, which is the rule this list already followed when
     Hierarchy was leftmost.

     **"The way out" now means out of a *mode*, not out of the article.** Since
     2026-09-06 the way off this page is `DockHome`, to the left of the segment
     and outside it — so this row is the first of the things the document can
     be, and the exit from the document is not one of them. See the header.

     Not drawn larger, and that is a deliberate departure from the ask. A
     radiogroup of peers with one of them enlarged reads as a mistake before
     it reads as emphasis. What it gets instead is its label, kept at narrow
     widths where every other button loses one (dock-fit.css § the bar's fit ladder) —
     so the compact mode segment has icons and one word, and the word is the exit.
     Cheap to change to a size bump if it does not read.

     **And since 2026-09-05 it is the only way out**, the `×` in the controls
     bar having gone with the rest of that bar. It inherits the contract the `×`
     was written to keep (GPT Sol, 2026-08-31): closing a band goes to `plain`
     *by name*, never to `DEFAULT_MODE`. They are the same mode today and they
     are different questions — *where a reader lands with no instructions* and
     *what closing a panel means* have no reason to agree — so this row says
     `"plain"` as a literal, and moving the default cannot silently redirect it.

     It is also **not the fix for the problem Greg hit**, and that is worth
     saying here so nobody thinks it was: on a phone the bar this button sits in
     is exactly what an on-screen keyboard covers, and what slides away when you
     scroll. narrow-window.css § a small device keeps the dock visible while
     a band covers the article; beside the article it can still hide on scroll.
     docs/plans/plain-mode-and-the-way-out.md. */
  {
    mode: "plain",
    group: "exit",
    keepLabel: true,
  },
  /* First of the shape run: what shape is this piece, and where am I in it —
     linked columns, or a nested list where there is no room for them. Greg set
     this order by hand and it runs from the article's own words outwards. It
     sat straight after Hierarchy until that mode retired into it on 2026-09-29
     (docs/plans/260929d-remove-hierarchy-mode-and-heading-numbers.md).

     **This is Outline's slot.** Outline stood here from 2026-08-28 and
     Structure sat after it behind the experimental switch; on 2026-09-10
     Structure took Outline's list as its narrow face, Outline left the bar,
     and Structure came out from behind the switch into this place.

     `Columns2` rather than a tree or list glyph: what distinguishes this mode
     where there is room is the pair of linked columns. Outline's `Focus`
     went with it. docs/plans/260910g-structure-mode-subsumes-outline.md. */
  {
    mode: "structure",
    group: "shape",
  },
  {
    mode: "summary",
    group: "shape",
  },
  /* The thread stood here, as Tweets, from 2026-09-29 to 2026-10-03, with `ListOrdered`. The
     thread is Summary's Thread view now, one button fewer on the bar — Greg:
     *"I would like to have fewer modes"* (spya-thpsnd,
     docs/plans/261003l-fewer-top-level-modes-tweets-become-summary-s-thread.md). */
  /* **First of the guides run, just before Quotes, since 2026-09-29** —
     Greg: *"Move Trajectory one further left, before Quotes"* (Skim was called
     Trajectory until 2026-10-01, plan 261001r)
     (SPIDERYARN-READING2-4E). It is a walk through the article's own Quotes,
     so it sits beside them; on 2026-09-28 it went straight after them (the
     sentence quoted on the Quotes row below), and before that after FAQ, where
     the plan first put it and Greg had not yet placed it by hand.

     `Route`, used nowhere else — a path with stops on it, which is the mode.
     Not `ListOrdered`, which was the numbered thread's, when it was a mode.
     docs/plans/260928a-trajectory-mode-skim-a-paper-at-increasing-depth.md § 5c.

     **In the shape run, straight after Summary, since 2026-10-08** — Greg: *"move the
     skim mode icon into the same group after structure and summary"*
     (spya-wm5gu2). More was drawn straight after it until
     2026-10-11, after Summary until 2026-10-18 (spya-hdde62, plan 261011x),
     and straight after it again since (`MORE_AFTER`, spya-c0va9e).
     docs/plans/261008d-bottom-bar-groups-skim-and-more-join-structure-and-summary-comments-joins-marginalia.md. */
  {
    mode: "skim",
    group: "shape",
  },
  /* **In the shape run, after Skim and so after More, since 2026-10-26** —
     Greg: *"move the three dots when we're in experimental features mode to be
     in roughly the same position they are in the main mode"* (spya-d0pyzt,
     docs/plans/261026d-more-button-keeps-its-place-with-experimental-on-diagram-after-more.md).
     Before Skim, this experimental row pushed More one button right with the
     switch on, and off a phone's edge, where More jumped to the front of the
     frame (`bandsInOrder`). After Skim, More has the same neighbours either way.

     **Just after Summary from 2026-09-29**, because it is
     the same move Summary makes — the article restated — with a picture
     instead of prose. It had sat between Referee and Chat, and Greg's reorder
     that day (SPIDERYARN-READING2-4E) put Citations, Referee and Debate
     together, which left there it would have split. His sentences did not
     name it; the plan (260929c § 1) says why it moved.

     **Experimental again since 2026-09-29** — the whole mode, at Greg's
     request (SPIDERYARN-READING2-4R). From 2026-09-04 until then the flag had
     moved down a level rather than gone: one of its five pictures was good
     enough for everybody and four were not, so the switch hid the four
     (`KIND_UI` in DiagramPanel.tsx), which it still does inside the mode.

     **Pressing this button draws the Sketch, since 2026-09-06.** It used to buy
     nothing — the mode landed on an invitation with the price on it and waited
     for a second press — and Greg asked for the second press to go
     (docs/plans/260906b-opening-a-mode-starts-it-generating.md). So it was, until
     2026-09-29, the most expensive button in the bar in front of *every*
     reader: one model call and about a minute. It is still that press for a reader
     with the switch on. Only the Sketch; Illustrated is still its own
     chip inside the mode. activation.ts § MODE_TARGET has the reasoning, and the
     empty state still says the wait for anyone who arrives without pressing
     (the dollar figure went on 2026-09-30: AI cost is the administrator's alone).

     Its description (src/mode-catalog.ts) names the picture a default reader
     will actually meet. It used to list the three geometries, which are now the
     hidden ones. */
  {
    mode: "diagram",
    group: "shape",
  },
  /* **After Skim, since 2026-09-29**; straight after Summary, with
     Skim after it, on 2026-09-28, when Greg moved both: *"move Quotes mode and Trajectory mode further towards
     the left (after Summary)"*. It stood after Ideas before that, on the
     argument that the bar runs outwards from the article's own words and this
     is the mode *closest* to them — every row is a sentence out of the piece
     rather than something a model wrote about it. The move keeps the argument
     and takes it further: ahead of Glossary, Ideas and Timeline, which since
     SPIDERYARN-READING2-57 share its run.
     docs/project/quotes.md.

     **Not experimental since 2026-09-06**, on Greg's call that the mode is
     valuable enough to show everybody — so pressing it starts a paid run
     (activation.ts § MODE_TARGET) for a reader who asked for nothing, as
     Glossary and Ideas already did. Why, in
     docs/project/experimental-features.md. */
  {
    mode: "quotes",
    group: "guides",
    more: true,
  },
  /* **Straight after Quotes, ahead of FAQ, since 2026-10-04** — Greg: *"move
     the glossary one to the left"* (spya-tnqt2t, plan 261004j). It had stood
     after FAQ since 2026-09-29. */
  {
    mode: "glossary",
    group: "guides",
    more: true,
  },
  /* **Straight after Glossary, under More, since 2026-10-28** — the places a
     reader is likely to get stuck, each with the missing piece. Glossary's
     neighbour because it is the same help pointed at a different unit: a term
     you look up, against a step or an assumption you trip on. Behind the
     experimental switch. `Puzzle`: the missing piece.
     docs/plans/261028c-explanations-of-confusing-passages-and-sources-feeding-the-margin.md. */
  {
    mode: "explanations",
    group: "guides",
    more: true,
  },
  /* **In the guides run since 2026-09-29** — Greg: *"Move FAQ
     and Search a little bit further left"* (SPIDERYARN-READING2-4E) — and
     after Glossary since 2026-10-04, when Glossary moved one place left past
     it (spya-tnqt2t, plan 261004j); until then it stood straight after Quotes. Every row
     is a question answered by passages of the piece itself, which is what the
     piece contains. It had stood after Citations, at the end of the "one dimension
     pulled out" group, where Greg had not yet placed it by hand.

     `BadgeQuestionMark`, used nowhere else. Not `MessageCircleQuestionMark`,
     which is Quiz's run button — the article asking *you* is the mode this one
     must not be mistaken for — nor `CircleHelp`, the gutter's.
     docs/plans/260916d-faq-mode.md. */
  {
    mode: "faq",
    group: "guides",
    more: true,
  },
  /* After FAQ since Glossary moved left past it on 2026-10-04. It still
     follows Glossary in the run because these two are the same kind of thing
     pointed at different units: a term is a word you look up, an idea is a
     proposition you hold. FAQ now sits between them (see Glossary's row).
     Greg set this order by hand, so a new mode goes where it belongs in his
     reasoning rather than on the end. */
  {
    mode: "ideas",
    group: "guides",
    more: true,
  },
  /* **Last of the guides run, after Glossary and Ideas.** Greg placed it
     after Ideas on 2026-08-31, asked for it *"further right"* on 2026-09-29
     (SPIDERYARN-READING2-4E), and later the same day moved Glossary, Ideas and
     Timeline *"left into the bottom-bar separator-section with Trajectory"*
     (SPIDERYARN-READING2-57) — so the three are one dimension of the piece
     pulled out each, at the far end of the guides run and no longer a run of
     their own.
     docs/plans/260831i-timeline-mode.md § 3. */
  {
    mode: "timeline",
    group: "guides",
    more: true,
  },
  /* **Sources, first of the critical run — Sources, Referee — since
     2026-10-10.** Greg (spya-eyaf3n): *"Sources should be to the left of
     referee in the bottom bar."* It had come out of the switch the day before
     (spya-vcvxu5: *"let's move this out of experimental, this combined
     mode"*) as Citations and Debate in one button, in Debate's place after
     Referee. Its chips are Bibliography, Not cited (the owner's), Links, Reception and Claims.
     Bibliography's list is the piece's own references, Reception's is the web's,
     and Referee beside it is somebody weighing the piece: the run reads it
     critically. Sources first also puts the run's line before Sources, the
     member every reader is offered, while Referee remains behind the switch.

     It inherited Debate's place because most of what it adds is **not in the
     article at all**. Moving it one place left changes that inherited order,
     not the account of what the mode adds.

     Its icon is Bibliography's `BookText` (mode-icons.ts), because the button
     opens on Bibliography; Debate's `Globe` stays on Reception's search button.
     docs/plans/261011a-sources-left-of-referee-in-the-bottom-bar.md;
     docs/plans/261009l-peer-review-mode-merges-citations-and-debate.md;
     Bibliography's row: docs/plans/260911g-citations-mode.md; Debate's:
     docs/plans/260905f-debate-mode-what-the-web-says-about-this-piece.md. */
  {
    mode: "sources",
    group: "critical",
  },
  /* **Referee, last of the critical run and before the input run, since
     2026-10-10**, when Sources moved to its left (spya-eyaf3n). It was the
     run's first from 2026-10-09, when Citations, which stood before it from
     2026-10-04 (spya-tnqt2t, plan 261004j), became one of Sources' sub-modes.
     The run is Greg's grouping, 2026-09-29: *"Move Citations further right,
     next to Debate and Reviewer"* (SPIDERYARN-READING2-4E). Before the run existed it sat
     straight after Search, because it is Search's kind of thing — a pass
     over the piece looking for passages — pointed at somebody who has been
     asked to peer-review it rather than at somebody reading it for themselves.
     Its first sub-mode is very nearly a saved search, which is the argument for
     the placement and also the thing the plan says to watch: if Criteria turns
     out to be Search with extra steps, the honest move is to fold it back.
     docs/plans/260831an-referee-mode-for-peer-reviewers.md.

     `ClipboardCheck` rather than the three other candidates, and the reason is
     the one rule this whole mode obeys: **no verdict, ever.** `Gavel` and
     `Stamp` both draw a judgement being handed down, which is the single thing
     this mode refuses to produce, and an icon that promises it would be the
     mode's own anti-goal sitting in the bar. `ScanSearch` would be too easily
     confused with Search elsewhere in the same bar. A clipboard with a tick is
     the referee *form* the venue sends you — the criteria you were asked about
     — which is what the mode is actually for. docs/project/icons.md. */
  {
    mode: "referee",
    group: "critical",
  },
  /* **First of the input run — Search, Chat, Learn — since 2026-09-29.**
     Greg: *"move Search into section with Chat"* (SPIDERYARN-READING2-57).
     First in it rather than after Chat, because the same day he had asked for
     Chat *"just before Recall"*. It is the reader coming to the article with
     a word of their own to find, which is what the run has in common.

     Search was **two** dimmed placeholders in the `SOON` list this file used to
     carry — `Search` and `Highlights`, side by side — and is one mode now. That
     is the design rather than a tidy-up: highlighting is what search *does to
     the page*, not a separate thing to press. Greg's call; see
     docs/project/search.md.

     The `Highlights` placeholder's note has not been lost. It said overlapping
     highlights need the CSS Custom Highlight API because a library that wraps
     matches in tags cannot nest them — which turned out to be about a wall we
     had already gone round, and the account of that is now at the top of
     annotate.ts where somebody adding a fifth kind of mark will meet it. */
  {
    mode: "search",
    group: "input",
  },
  {
    mode: "chat",
    group: "input",
  },
  /* Last, straight after Chat — the end of the input run (Search, Chat,
     Learn), and Greg put Chat *"just before Recall"* on 2026-09-29
     (SPIDERYARN-READING2-4E). The ordering runs from the article restated,
     through the ways into it, to the conversation about it. Learn
     is the only mode whose content comes from the READER — it cannot be used at
     all until they have read the piece — so it belongs past the point where the
     article's own words run out. docs/plans/260827ah-review-mode.md.

     **Its description is doing more work than any other in the catalog**
     (src/mode-catalog.ts), and it has to keep doing it. *Learn* can suggest a
     course, while this is four small ways to take one piece in and think it
     through; the description names the parts and denies a course or
     flashcards. It was *Remember* from 2026-09-01 to 2026-10-05; both names'
     trade-offs are in the two rename plans, 260901d and 261005l. */
  {
    mode: "learn",
    group: "input",
    /* `Brain`, not `Speech`, from 2026-09-05. `Speech` was the mode's method — the
       reader talks — and Greg asked for its subject instead: what they kept.
       SPIDERYARN-READING2-25. It is the only brain in the bar, and Lucide has
       exactly one, so there is no second thing it could be confused with. */
  },
  /* **Marginalia, 2026-10-01** — a run of its own at the right-hand end since
     the same day, when its column became a switch beside whichever band is
     open rather than one of the bands (`MarginToggle`). Last because its
     column is the rightmost thing on the page, and because the toggle is drawn
     outside the radiogroup, after it, so the bar and the command bar list it in
     the same place. It had sat in the shape run beside Summary, for what it
     draws: each part's question and where the argument has got to. Behind the
     experimental switch until 2026-10-05 (plan 261005d). `PanelRight`: the column on the right.
     docs/plans/261001d-annotations-mode-marginalia-in-a-right-hand-column.md,
     docs/plans/261001i-annotations-column-beside-a-band-mode.md. */
  {
    mode: "marginalia",
    group: "margin",
  },
] satisfies readonly ModeUi[];

/**
 * **Every `Mode` that `MODES_UI` above does not give a button.** Always `never`.
 *
 * Add a mode to `MODES` (src/web/params.ts) and forget the row above, and this
 * line goes red naming the mode you forgot: `T extends never` is a constraint,
 * and the default it is checked against stops being `never` the moment a mode
 * has no row. Same idiom, same reasoning as `StepsMissingFromOrder` in
 * src/pipeline.ts.
 *
 * What goes wrong without it is silent rather than loud: the mode is reachable
 * by URL, `MODE_LABEL` names it in the tab title, and the bar simply has no
 * button for it — a mode nobody can press and nothing complains about. The only
 * thing that noticed was a runtime pairing assertion in a *visitor-trace* test.
 *
 * **That test stays**, and this does not replace it: a union discards
 * multiplicity and order, so a duplicated row and Greg's hand-set order are
 * both invisible here. tests/public-network-trace.test.tsx is what holds those.
 *
 * **Exported only so it survives.** `noUnusedLocals` deletes an unreferenced
 * type alias, which would take the check with it; nothing imports this and
 * nothing should.
 */
export type ModesMissingFromDock<
  T extends never = Exclude<Mode, (typeof MODES_UI)[number]["mode"]>,
> = T;

/** A mode's glyph at the bar's size, from the one map every drawer of it reads. */
function ModeIcon({ mode }: { mode: Mode }) {
  const Icon = MODE_ICON[mode];
  return <Icon size={15} />;
}

/**
 * **Which of them this reader's bar offers** — drawn as a button, or listed
 * under More (`splitForMore` below decides which). Two rules, and the second
 * is the one that is easy to lose.
 *
 * 1. Every row that is not experimental.
 * 2. **Plus whatever mode the reader is in**, experimental or not.
 *
 * The second is not politeness. The mode segment is a `role="radiogroup"` and
 * exactly one button must be checked, so `?mode=timeline` with the switch off
 * and no Timeline button would leave a group announcing *one of these* with
 * none of them on — and the reader stranded in a mode with no way back that the
 * bar could show them. It holds on the links arm too (the metadata page; the thread's page too until 2026-09-29),
 * which is where a first draft of the plan stopped short: `carriedSearch`
 * strips only `?panel=`, so `?mode=` is still in the string those links are
 * built from, and the bar there can read it back. GPT Sol, finding 9.
 *
 * It follows that turning the switch **off** while in an experimental mode
 * leaves the reader where they are, with their button still drawn. The
 * operating manual allows falling back to the default mode instead; staying put
 * is less surprising and costs nothing.
 *
 * **Hidden means hidden from the controls, not unreachable** — `MODES`, the URL
 * parser, `MODE_LABEL`, `POLICY` and the band's own switch all stay total, which is
 * what makes that sentence true.
 * docs/project/experimental-features.md.
 *
 * Exported for tests/dock-experimental-modes.test.tsx, which is the only way to
 * ask this question without a DOM.
 *
 * **The rule itself lives in experimental-visibility.ts since 2026-09-04**,
 * because Diagram's picture chips now obey the same one and a shared link has to
 * survive both of them — `visibleKinds` in DiagramPanel.tsx is the other caller.
 */
export function visibleModes(
  on: boolean,
  current: BandMode | undefined,
  /* Marginalia's column is on (`?margin=1`). Its button is a toggle rather than
     the current mode since 2026-10-01, and it is kept for the same reason the
     current mode is: the one control that turns the notes off must not vanish
     with the switch. */
  margin = false,
): readonly ModeUi[] {
  return MODES_UI.filter((m) =>
    shownBehindTheSwitch({
      experimental: MODE_CATALOG[m.mode].experimental,
      on,
      current: m.mode === current || (m.mode === "marginalia" && margin),
    }),
  );
}

/**
 * **The bar's modes, split into what it draws and what its More menu holds.**
 * Only `splitForMore` should build one: `fitSignature`, the two arms and the
 * coarse-pointer counts all take this rather than a bare list, so the reachable
 * set (`visibleModes`) cannot be handed to something that means *drawn*.
 */
export interface DockBar {
  /** The rows drawn as buttons or links, in the bar's order. */
  readonly drawn: readonly ModeUi[];
  /** The rows listed under More. Empty means the bar draws no More button. */
  readonly menu: readonly ModeUi[];
}

/**
 * **`visibleModes`' reachable set, split for the bar** (plan 261007c, D3 and
 * D5).
 *
 * - `drawn`: every row that is not gathered, **plus a gathered row that is the
 *   mode the reader is in**. That is `visibleModes`' rule 2 applied to a second
 *   reason for hiding, and for the same reason: the radiogroup must have one
 *   button checked, a second press on the open mode must still close it, and
 *   the reader must be able to see where they are.
 * - `menu`: every gathered row in the reachable set, the open one included, so
 *   the list does not shuffle as modes open and close.
 *
 * The reachable set itself still feeds the command bar, whose mode rows are
 * what the bar offers **directly or under More**.
 *
 * Exported for tests/dock-more.test.tsx.
 */
export function splitForMore(reachable: readonly ModeUi[], current: BandMode | undefined): DockBar {
  return {
    drawn: reachable.filter((m) => m.more !== true || m.mode === current),
    menu: reachable.filter((m) => m.more === true),
  };
}

/** One More button, or none: 261007c's "draws nothing when there is nothing gathered". */
const moreCount = (bar: DockBar): number => (bar.menu.length > 0 ? 1 : 0);

/**
 * **How many buttons the bar's mode segment draws**: the drawn rows, the More
 * button where there is one, and Comments, which stands in Marginalia's frame
 * since 2026-10-08. `--dock-mode-count`, the share a coarse pointer spreads the
 * row by (narrow-window.css).
 */
function drawnCount(bar: DockBar): number {
  return bar.drawn.length + moreCount(bar) + 1;
}

/**
 * **The row More stands straight after: Skim**, the last of the shape run
 * with the experimental switch off. Diagram, the run's one experimental row,
 * stands after More rather than before Skim since 2026-10-26, so More has the
 * same neighbours with the switch on or off (spya-d0pyzt, plan 261026d).
 * Greg, 2026-10-17 (spya-c0va9e): *"Move the three dots mode one to the right
 * in the bottom bar after Skim but still in the same group"*. It is still
 * inside that run, so no line stands between Skim and More. With Diagram
 * offered, the shape run continues after More and its line stands after
 * Diagram; otherwise the line stands after More.
 * docs/plans/261018f-glossary-new-list-reason-behind-an-info-button-and-more-after-skim.md.
 * History: after Skim from 2026-10-08 (spya-mcs4gb, plan 261008d), after
 * Summary from 2026-10-11 (spya-hdde62, plan 261011x), and after Skim again
 * since 2026-10-18.
 * **Wherever that place can be seen** — on a phone with Diagram drawn before
 * Skim it was off the edge (plan 261009c measured x 354–398), and More led the
 * frame instead (`bandsInOrder`). With Diagram after More that no longer
 * happens on today's bar; the guard stays for a bar that grows.
 */
const MORE_AFTER: Mode = "skim";

/**
 * **The bands' frame, cut where More goes**: everything up to the drawn row of
 * `MORE_AFTER`, and everything after it. With that row not drawn — no bar
 * today — More goes at the end rather than vanishing, so the gathered modes
 * stay reachable. Both arms cut here, so they cannot disagree.
 *
 * Exported for tests/dock-groups.test.tsx.
 */
export function cutForMore(bands: readonly ModeUi[]): readonly [readonly ModeUi[], readonly ModeUi[]] {
  const at = bands.findIndex((m) => m.mode === MORE_AFTER);
  if (at < 0) return [bands, []];
  return [bands.slice(0, at + 1), bands.slice(at + 1)];
}

/** `MORE_HOME_ATTR` on the row More's home follows, spread into its props. */
const moreHomeAttr = (on: boolean) => (on ? { [MORE_HOME_ATTR]: "" } : {});

/**
 * **The bands' frame's children, in order, with More where it stands** — after
 * `cutForMore`'s lead, or first of all when `moreLeads` (its own place is off
 * the edge of a phone; dock-fit.ts § `moreOffTheEdge`, plan 261009c). Both arms
 * draw through this, so they cannot disagree about where More is.
 *
 * `draw`'s second argument is true for the row More's home follows, which must
 * carry `MORE_HOME_ATTR` in **either** order — it is how the measurement finds
 * More's home without caring where More is drawn.
 *
 * **One flat array**, every child keyed (More by `"more"`), so a re-order moves
 * the nodes rather than remounting them: a lead and a rest drawn as two arrays
 * either side of More would remount every row that crossed between them,
 * dropping focus and an open tooltip (GPT Sol, plan review 3).
 */
export function bandsInOrder<T>(
  bands: readonly ModeUi[],
  moreLeads: boolean,
  draw: (m: ModeUi, moreHome: boolean) => T,
  more: T,
): T[] {
  const [lead, rest] = cutForMore(bands);
  const home = lead[lead.length - 1];
  const rows = lead.map((m) => draw(m, m === home));
  const after = rest.map((m) => draw(m, false));
  return moreLeads ? [more, ...rows, ...after] : [...rows, more, ...after];
}

/**
 * **Which drawn buttons begin a new run of related modes** — and so carry the
 * separator line (`ModeGroup`; dock-fit.css § lines between runs).
 *
 * Worked out from the list **as drawn**, never from `MODES_UI`: with the
 * switch off whole runs disappear, and a line computed from the full list
 * would either sit beside nothing or be missing where two surviving runs
 * meet. The first drawn button never carries one — a line at the very end of
 * the frame separates nothing.
 *
 * Exported for tests/dock-mode-order.test.ts.
 */
export function groupStarts(visible: readonly ModeUi[]): ReadonlySet<Mode> {
  const starts = new Set<Mode>();
  visible.forEach((m, i) => {
    const before = visible[i - 1];
    if (before && before.group !== m.group) starts.add(m.mode);
  });
  return starts;
}

/**
 * The mode named in a carried query string, if it names one this bar has a row
 * for.
 *
 * Off the reading view there is no `mode` prop — the band is elsewhere — so this
 * is how the links arm knows which mode the reader came from. Matched
 * against `MODES_UI` rather than against `MODES` so that an unrecognised word in
 * the URL simply draws nothing extra, the same way `modeParam` falls back to the
 * default rather than throwing (params.ts § modeParam).
 */
function modeInSearch(search: string): BandMode | undefined {
  /* Through `modeFromParam`, so a carried `?mode=outline` names Structure here
     exactly as it does on the reading view. */
  const named = modeFromParam(new URLSearchParams(search).get("mode"));
  if (named === null) return undefined;
  return MODES_UI.some((m) => m.mode === named) ? named : undefined;
}

/**
 * **The one appearance the bar's own switch wears**, or `null` when it is not
 * drawn at all.
 *
 * Seven of them, and they are exclusive on purpose: one state, one look, so
 * `fitSignature` can carry *which* button is drawn rather than merely that there
 * is one. GPT Sol, reviewing stage 2: keying the fit on presence alone leaves
 * the bar mis-measured when the warning marker appears, because the marker is a
 * second icon and the row got wider without the signature moving.
 *
 * **The order is the precedence, and `saving` is first.** `SettingsSection.tsx`
 * reports a failed load above a save in flight, which is right for a line of
 * prose: it is telling you what happened. This is a button, and the only
 * question it has to answer is *may I take a press* — so a write in flight wins
 * over everything, because pressing during one is the race the store's
 * one-write-at-a-time rule exists to prevent, and because it is about to resolve
 * the rest anyway.
 *
 * **`!loaded` is last, and cannot be first.** A failed load leaves `loaded`
 * false, and so does an offline copy (experimental-store.ts) — so a `!loaded`
 * test at the top would swallow both, and the reader would get a permanently
 * disabled button with no way to ask again. That is the mistake this ordering
 * is written down to prevent.
 *
 * Exported for tests/dock-experimental-switch.test.tsx, which holds the table.
 */
export type ExperimentalVariant =
  /** A write is in flight. Disabled — and every other state is about to change. */
  | "saving"
  /** The load failed. Enabled, marked, and a press asks again rather than toggling. */
  | "load-failed"
  /** The save failed. The value has already sprung back; the button says so. */
  | "save-failed"
  /** The save failed before any value was read. Marked, but still no toggle value. */
  | "save-failed-waiting"
  /** What we last knew, from the offline cache. Disabled, and it says why. */
  | "stale"
  /** No answer yet. Disabled — a switch drawn from a default is a value nobody chose. */
  | "waiting"
  /** A switch, working. */
  | "ready";

/**
 * **What pressing the switch does**, which is three different things and not
 * two.
 *
 * This is the record `aria-pressed` keys on, and that is the point of it rather
 * than a tidiness. The APG rule — written down in this repo already, at
 * `DictationStrip.tsx` § *The button is an action, not a toggle* — is that a
 * control may have a **moving accessible name** or a **fixed name plus
 * `aria-pressed`**, and never both. So `aria-pressed` is drawn exactly where
 * pressing toggles something, and a `retry` press is honestly an action rather
 * than a toggle.
 *
 * **`stale` is `retry`, and getting that wrong was a real dead end.** It was
 * `nothing`: a reader whose page loaded from the offline cache got a disabled
 * switch, and nothing ever asked again — `offline.ts` listens for *going*
 * offline and not for coming back, so the button stayed dead through every
 * navigation until a full page reload or an account change. GPT Sol reproduced
 * it with a one-off test: pressing a stale switch called `reload` zero times.
 * The store has offered `reload()` for a failed **or offline** load all along.
 */
const PRESS = {
  saving: "nothing",
  waiting: "nothing",
  "save-failed-waiting": "nothing",
  "load-failed": "retry",
  stale: "retry",
  "save-failed": "toggle",
  ready: "toggle",
} as const satisfies Record<ExperimentalVariant, "toggle" | "retry" | "nothing">;

/**
 * **Do we know this reader has no library?** — which is not `!e.signedIn`.
 *
 * The store opens on `{loaded: false, signedIn: false}` and writes
 * `loaded: true` only when its auth callback lands (experimental-store.ts §
 * `base`), so the bare negation calls a signed-in reader signed out for a
 * frame — the same frame tests/dock-corner-controls.test.tsx documents from the
 * other side, where `useSession` knows the reader before this store does.
 *
 * One caller, `DockHome`, whose card would otherwise tell an owner they have no
 * library to go back to. A function rather than a `const` in `Dock` because the
 * `&&` counts against Biome's cognitive-complexity score wherever it sits in
 * that function, and `Dock` is already over the ceiling — same reason
 * `toggleVariant` below is one. GPT Sol, 2026-09-08.
 */
function knownSignedOut(e: DockExperimental): boolean {
  return e.loaded && !e.signedIn;
}

export function toggleVariant(e: DockExperimental): ExperimentalVariant | null {
  /* Nobody to save it for. Not a disabled button either: a signed-out reader is
     forcibly off by decision, and a control they cannot use is an advertisement
     for an account, which is not what the bottom bar is for. */
  if (!e.signedIn) return null;
  if (e.saving) return "saving";
  if (e.loadError !== null) return "load-failed";
  /* A failed save holds a value only if there was one before the press: the
     store puts back what it had, and before the first answer that is the
     placeholder `off`, with a read already on its way (experimental-store.ts §
     `set`). Toggling it would write the opposite of a value nobody read. It is
     still a failure, though: calling it plain `waiting` hid the failed save
     behind "Loading…" for as long as that recovery read took. */
  if (e.error !== null) return e.loaded || e.stale ? "save-failed" : "save-failed-waiting";
  if (e.stale) return "stale";
  if (!e.loaded) return "waiting";
  return "ready";
}

/**
 * What the bar has in it, as one string, so `useDockFit` re-measures when the
 * row's width could have changed and not on every render of the page it sits on.
 *
 * The five things that vary: the modes are buttons on the reading view and
 * links in the same frames elsewhere; Comments is a drawer trigger here and a
 * link elsewhere; its count grows a digit; the bar's own experimental switch is
 * absent, or drawn in one of seven appearances; and the Feedback trigger at the
 * end of the row is there for a signed-in reader and not for a stranger.
 *
 * **Feedback is its own term even though it moves with the switch's**, and that
 * is worth saying rather than leaving a reader to notice the redundancy and
 * delete it. `toggleVariant` returns `null` exactly when `signedIn` is false,
 * which is the same condition the Feedback trigger is gated on, so today the
 * two terms cannot disagree. They are two different gates that happen to agree:
 * one is *is there an account to save a setting to*, the other is *is there an
 * account for a report to belong to*. If either moves, the row's width still
 * has a term that follows it.
 *
 * **The switch goes in by variant, not by presence.** `null` for a signed-out
 * reader and one word otherwise, because the seven do not draw the same width: a
 * failed load and a failed save each add a warning triangle beside the flask.
 * A signature that only said *there is a toggle* would leave the row overflowing
 * for as long as the marker was up. GPT Sol, reviewing stage 2.
 *
 * **The modes go in by name, not by count.** It was `MODES_UI.length` until
 * 2026-09-03, when the first modes went behind the experimental switch: the bar
 * retains whichever experimental mode the reader is in, so moving between two
 * of them leaves the count unmoved and changes the row's
 * width, because two mode names are not the same width. A signature that
 * counted would not re-run the fit, leaving the bar overflowing after a move to
 * a wider label or its labels dropped with room to spare after a narrower one.
 * GPT Sol, finding 4.
 *
 * **If a change makes the row wider without changing this string, add it here.**
 * There is no backstop for content: the `ResizeObserver` in dock-fit.ts watches
 * the bar's own box, which is `100vw` and does not move when the row inside it
 * grows. What catches the mistake instead is the floor — the bar scrolls rather
 * than clipping — so the cost of forgetting is a draggable row, not a button
 * nobody can press.
 *
 * Its own function rather than four ternaries in `Dock`, which is already at
 * Biome's cognitive-complexity ceiling. Exported for
 * tests/dock-experimental-modes.test.tsx, which is where the identities-not-count
 * rule is held; nothing else imports it.
 */
export function fitSignature(
  /** What the bar draws — `splitForMore`'s answer, never the reachable list. */
  bar: DockBar,
  mode: BandMode | undefined,
  onMode: Props["onMode"],
  drawer: Props["drawer"],
  /**
   * Structural rather than `Props["drawer"]`'s owner arm, so the tests can pose
   * one without building a drawer. `error` is optional here for the same
   * reason: a caller that does not model failed writes should not have to say
   * it has none.
   */
  own: {
    comments: Comment[];
    error?: string | null;
    /**
     * The number the chip draws, when it is not just the comments — the asked
     * questions are counted too (plan 260930f). GPT Sol, finding 5.
     */
    count?: number;
  } | null,
  variant: ExperimentalVariant | null,
  feedback: boolean,
  /**
   * **Whether Marginalia's toggle is pressed** (261001i). Pressed is `.on`, and
   * § the bar's fit ladder gives an `.on` button its word back at rung 2, so
   * turning the notes on draws one more label with nothing else here changed —
   * the reason `active` below is in the string, for the second axis.
   */
  margin = false,
  /**
   * **Whether the quick-search control is drawn** (plan 261002h,
   * DockQuickSearch.tsx) — a 14rem box at rung 0 is the widest thing in the
   * row. Whether its box, its ⚡ or nothing shows follows the rung (CSS) and `mode`
   * (already here). The one thing this string cannot see is the box keeping
   * its width while it has focus in Search mode; that only ever makes the row
   * narrower when focus leaves, so the cost is a label dropped with room to
   * spare until the next measure, never an overflow.
   */
  quickSearch = false,
): string {
  const shape = mode !== undefined && onMode ? "seg" : "links";
  /* **The drawn rows, and whether More is drawn after them** (plan 261007c).
     A gathered mode that opens takes a place in the bar, so its name arrives
     here by the rule above; `+more` is the More button's own width, which is
     there or not with the menu. It cannot collide with a mode's name. */
  const modes = [...bar.drawn.map((m) => m.mode), ...(bar.menu.length > 0 ? ["+more"] : [])].join(",");
  /**
   * **The chip in the Comments button, by what it draws rather than by what it
   * counts.** A failed write replaces the number with a `!` (§ the Comments
   * button), so `12` → `!` is a real change of width with no change of count,
   * and a signature that only knew the count would leave the row on the rung it
   * was measured for. The reverse — an error clearing while a comment arrives —
   * is the same problem in the other direction.
   */
  const count = own ? (own.error ? "!" : (own.count ?? own.comments.length)) : "";
  /**
   * **Which mode is on, and not only which are drawn.**
   *
   * The identities rule above catches a *different* set of modes. This catches
   * the same set with a different one of them selected, which changed the row's
   * width on 2026-09-05 and had nothing watching it: § the bar's fit ladder
   * gives the open mode its word back at rung 2, so Plain → Summary draws one
   * more label than it did — same `visible` list, same count, same everything
   * else this string knew about. The bar stayed on the rung it was measured for
   * and scrolled where it should have stepped down.
   *
   * **No `shape` guard on it, and the guard was written and then removed.**
   * The obvious version was `shape === "seg" ? mode : ""`, on the reasoning
   * that a link in the links arm is never `.on` so its mode cannot change the
   * row. That is true and the guard is still dead code: `shape` is `"links"`
   * exactly when `mode` is absent in every arrangement `Dock`'s four mount sites
   * produce, so both spellings return the same string for every bar that exists.
   * The test written to defend it could not be made to fail — which is the tell this
   * repo keeps meeting (docs/reusable/silent-success.md) — so the branch went
   * rather than the test being contorted into an unreachable arrangement to
   * justify it. GPT Sol, S1, reviewing the built code.
   *
   * **And the guard would have been actively wrong later**, which is the
   * argument that settles it rather than merely permits it. If the links arm
   * ever gains an `.on` state of its own, the term this string wants is the
   * bar's *effective* mode — `mode ?? modeInSearch(search)` — on both shapes,
   * and a `shape === "seg"` guard would be the thing standing in the way. GPT
   * Sol, second pass.
   */
  const active = mode ?? "";
  return `${modes}|${shape}|${active}|${drawer ? "drawer" : "link"}|${count}|${
    variant ?? "none"
  }|${feedback ? "fb" : "no-fb"}|${margin ? "margin" : "no-margin"}|${quickSearch ? "qs" : "no-qs"}`;
}

/**
 * **Does this bar get the quick-search control?** Only where `SearchBand` —
 * the owner's band, which can ask — would answer it (plan 261002h, Sol F8): the
 * reading view (`onMode`, so a band to open) of an article whose drawer is the
 * owner's arm. A visitor's band is read-only, and the metadata page has no
 * band at all. Reader.tsx § `case "search"` makes the same owner/visitor cut.
 */
export function hasQuickSearch(
  view: Props["view"],
  own: unknown,
  onMode: Props["onMode"],
): boolean {
  return view === "article" && own !== null && onMode !== undefined;
}

/**
 * **⌘-K on a Mac, Ctrl-K everywhere else, and the four presses it refuses.**
 *
 * One `window` listener holding whether the command bar is open. A hook rather
 * than an effect inside `Dock` because `Dock` was already over Biome's
 * cognitive-complexity ceiling before this landed (27 of a permitted 25 —
 * `DockFeedback` was split out for the same reason and says so), and five
 * guarded branches is exactly the kind of thing that belongs in a named piece.
 *
 * The chord was verified free before it was taken: a grep of `src/web/` and
 * `tests/` for `metaKey`/`ctrlKey` with `"k"` returned nothing, 2026-09-06.
 *
 *  - **Not on a repeat.** A held ⌘-K would otherwise reopen the bar every few
 *    milliseconds under whatever the reader had already typed. The same rule
 *    the arrows keep — docs/project/keyboard.md § auto-repeat is ignored.
 *  - **A text field is not a refusal**, since 2026-10-04. It was — "⌘-K is a
 *    text-editing chord in several editors" — and Greg, spya-szdjek: *"I want
 *    to be able to hit Command-K at more or less any time from within the
 *    reading view."* None of our fields binds it; the bar is a modal dialog,
 *    so the field keeps its text and gets its focus back when the bar closes.
 *  - **Not over another native modal.** `showModal()` on a dialog while another
 *    modal dialog is showing stacks two in the top layer and traps focus in the
 *    newer one — the Feedback dialog, the Lightbox and the comment dialogs are
 *    all `<dialog>`s, so one query answers for every one of them.
 *  - **Not before the drawer is shut.** The drawer's Escape handler is on
 *    `window` in the **capture** phase and calls `stopImmediatePropagation`, so
 *    with both open one Escape would close the drawer the reader cannot see and
 *    the bar in front of them would never hear the key at all. Closing the
 *    drawer first is the whole fix — and it is the reason this listener is in
 *    the `Dock` rather than in `CommandBar`, which has no way to reach
 *    `onPanel`. GPT Sol's F6 on
 *    docs/plans/260906h-mode-catalog-and-a-command-bar.md.
 *
 * `preventDefault()` **only when the press is claimed**: Firefox focuses the
 * address bar on ⌘-K, and a listener that suppressed that without opening
 * anything would be a chord that quietly breaks a browser feature.
 *
 * **In the capture phase, and a claimed press goes no further.** Capture is
 * what makes "from anywhere" a fact: the live conversation's status and button
 * stop every keydown from bubbling (LiveStatus.tsx, LiveButton.tsx), and a
 * bubble listener here never hears a press made inside them. And
 * `stopPropagation()` keeps the press from the field it was typed in, so a
 * claimed ⌘-K means the bar and nothing else — on a Mac, Ctrl-K in a text
 * field is otherwise "delete to the end of the line". A press that is not
 * claimed is not touched.
 * docs/plans/261004h-escape-leaves-metadata-cmd-k-from-inside-text-fields-and-a-metadata-icon-of-its-own.md § 2.
 */
/**
 * **The two text fields' presses ⌘/Ctrl-K still leaves alone**, both GPT Sol's
 * on the plan (261004h, findings 3 and 5):
 *
 *  - **Ctrl-K without ⌘, in a text field, on a Mac.** There it is "delete to
 *    the end of the line", a real editing key, and Greg asked for Command-K.
 *    ⌘-K opens the bar there; Ctrl-K opens it everywhere off a Mac.
 *  - **A field that asks to be left alone**, `data-command-bar="off"`. The
 *    title editor saves on blur, and a modal dialog opening is a blur: the
 *    chord would save a half-typed title the reader could no longer Escape
 *    out of. TitleEditor.tsx.
 */
function keepsItsOwnModK(e: KeyboardEvent): boolean {
  const focused = document.activeElement;
  if (!isTyping(focused)) return false;
  if (focused?.closest('[data-command-bar="off"]')) return true;
  return !e.metaKey && /Mac|iPhone|iPad/.test(navigator.platform);
}

function useCommandBarChord(
  /** Whether this reader gets a command bar at all — a visitor does not (`DockCommands`). */
  enabled: boolean,
  /** The drawer's own setter, so the drawer can be shut before the bar opens. */
  onPanel: ((next: Panel | null) => void) | undefined,
): { open: boolean; show(): void; hide(): void } {
  const [open, setOpen] = useState(false);
  /**
   * **The whole opening policy, in the one place both doors go through.**
   *
   * It lived in the keydown handler until GPT Sol's F2 on stage 2, and the
   * button called a bare setter beside it — so clicking **Commands** while the
   * Questions drawer was open left both open and put the capture-phase Escape
   * collision straight back. The drawer is deliberately non-modal, which is
   * exactly why the Dock stays clickable underneath it and why this could
   * happen at all.
   *
   * Refusing to open over another native modal is here for the same reason: two
   * `showModal()` dialogs stack in the top layer, and the one underneath is
   * unreachable rather than closed.
   */
  const show = useCallback(() => {
    if (document.querySelector("dialog[open]") !== null) return;
    onPanel?.(null);
    setOpen(true);
  }, [onPanel]);
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      /* **Shift is rejected, not ignored.** Ctrl-Shift-K is Firefox's Web
         Console, and matching it here would both steal a browser feature and
         `preventDefault()` it. Alt likewise, and either case of the letter for
         Caps Lock, which is not a modifier. GPT Sol's F3 on stage 2; the test
         is key-chord.ts's now, so ⌘-Enter below cannot drift from it. */
      if (!isModChord(e, "k")) return;
      if (keepsItsOwnModK(e)) return;
      /* Checked here as well as inside `show`, because this one decides whether
         the press is *claimed* — calling `preventDefault()` and then declining
         to open is the one outcome that is worse than doing nothing. */
      if (document.querySelector("dialog[open]") !== null) return;
      e.preventDefault();
      e.stopPropagation();
      show();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [enabled, show]);
  /* Named rather than an inline arrow in the markup, which is also one fewer
     nested function inside `Dock` — a component this file has already had to
     split twice for Biome's complexity ceiling. */
  const hide = useCallback(() => setOpen(false), []);
  return { open, show, hide };
}

/**
 * **⌘-Enter on a Mac, Ctrl-Enter everywhere else, opens the Metadata page** —
 * the same href the Metadata button below carries, so the chord and the button
 * cannot disagree about where the reader lands or what `?at=` comes with them.
 *
 * > In the Reading view, if I hit Command Enter, that should open up the
 * > Metadata mode.
 * >
 * > — Greg, 2026-09-29
 *
 * Ctrl rather than Alt off a Mac, the pairing ⌘-K already uses: Alt-Enter on a
 * link is a download. docs/research/260929a-keyboard-shortcut-libraries.md.
 * The ⌘-K rules, plus one of its own:
 *
 *  - **Not while typing.** ⌘/Ctrl-Enter already means *send* in five text
 *    boxes (Feedback, Comment, Annotate, Quiz, Profile); skipping text fields
 *    is what keeps them working.
 *  - **Not on a focused link**, or anything inside one: there it is a
 *    modified click, a new tab, and stealing it would break a browser feature
 *    on every link in the prose. A focused *button* is app policy rather than
 *    a browser fact — no button here binds a modified Enter — so the chord
 *    wins there.
 *  - Not over an open native `<dialog>`, and not once a handler nearer the
 *    press has `preventDefault`ed it.
 *
 * `preventDefault()` only when claimed. **On the metadata page it goes back to
 * the article**, as the button does there (`metadataHref`), since 2026-10-03;
 * until then it stood down, "nothing to toggle back to" (plan 260929g,
 * assumption 3).
 */
function useMetadataChord(href: string): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isModChord(e, "Enter") || e.defaultPrevented) return;
      const focused = document.activeElement;
      if (isTyping(focused) || focused?.closest("a[href]")) return;
      if (document.querySelector("dialog[open]") !== null) return;
      e.preventDefault();
      navigate(href);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [href]);
}

/**
 * **Escape on the Metadata page is a press on its button** — back to the
 * article, by the same href, so the button, ⌘-Enter and Escape cannot disagree
 * about where "back" is.
 *
 * > If I hit escape while in metadata mode, sort of hide the metadata mode, as
 * > if I'd clicked on the metadata mode button to take me back to wherever I
 * > was before.
 * >
 * > — Greg, 2026-10-04, spya-ynx97n
 *
 * **The page is the last surface to hear the key**, so this is a bubble-phase
 * `window` listener — the escape inventory's T3 — and anything in front of the
 * page gets the press first: a hover card or a popover stops it before it
 * arrives, a native `<dialog>` owns it (the query `useEscapeToClose` makes),
 * and a handler that `preventDefault`ed it has claimed it. **A text field
 * keeps its Escape**: a reader who presses it in the tag editor or the page
 * search means the box, and being thrown off a page they were editing is the
 * worse mistake. A modified or auto-repeating Escape is not this.
 * docs/plans/261004h-escape-leaves-metadata-cmd-k-from-inside-text-fields-and-a-metadata-icon-of-its-own.md § 1.
 */
function useMetadataEscape(enabled: boolean, href: string): void {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.repeat || isImeComposing(e)) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (isTyping(document.activeElement)) return;
      if (document.querySelector("dialog[open]") !== null) return;
      navigate(href);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, href]);
}

/**
 * **Opening a mode, as a callback both doors hold.**
 *
 * The two calls — mint the token, then move the band — must stay paired and in
 * that order, and until 2026-09-07 there was exactly one caller, inside
 * `DockModes`' `onClick`. The command bar is the second, and two copies of a
 * two-line sequence is how they drift: a later change made to one of them
 * leaves the other opening the same mode without paying for it, or paying
 * twice. One callback cannot do that. GPT Sol, F2 on
 * docs/plans/260906h-mode-catalog-and-a-command-bar.md.
 *
 * **The token is minted here and not in `onMode`**, which is the older half of
 * this and still the reason the arming is not simply part of the query state:
 * `setMode` is a query-state setter, and Back and Forward move it too. Some of
 * the modes open on an artefact nobody has paid for yet, and this is
 * what tells that panel the difference between a press and a pasted link.
 * src/web/activation.ts.
 *
 * **One call for every mode.** Diagram had an `if` of its own at the press
 * site until 2026-09-06; the table it needed the branch for is now total and
 * executes its own row, so what a surface hands over is what it knows — the
 * picture a Diagram press would land on. activation.ts § `MODE_TARGET`.
 *
 * **What each surface keeps for itself is presentation**, and only that: the
 * Dock button's conditional blur after a mouse click, the command bar's close
 * and clear. Neither is part of activating a mode, so neither is in here.
 *
 * **Off the reading view there is no `onMode`, and a mode is the mode's link.**
 * Since 2026-09-30 the command bar is drawn on the metadata page too (Greg,
 * SPIDERYARN-READING2-66: *"The Cmd-k Command shortcut doesn't work in
 * Metadata mode."*), and there its mode rows go exactly where
 * `DockModeLinks` goes — `modeLinkHref`, the one href both use — and **arm
 * nothing**, as that link arms nothing (activation.ts § arriving is not a
 * press). Arming first would make the bar a cheaper door than the link beside
 * it, under a Commands card that says it opens a mode *exactly as pressing
 * that button here does*. docs/plans/260930a-….
 *
 * **A visitor's press arms nothing either** (`arms` false). Their band mounts
 * no `useAutoRun` to claim a token, so it would wait — and a reader drawn as a
 * visitor for a moment (a private read that came back 401) could claim it later
 * as the owner and spend on what was only an arrival. GPT Sol's plan review of
 * docs/plans/261002a-summary-generates-on-open.md, P1.
 */
export function useActivateMode(
  slug: string,
  search: string,
  /* What the press would land on, per mode that asks (activation.ts §
     `PressContext`): the reading view's parsed state, never the address. */
  press: PressContext,
  onMode: Props["onMode"],
  arms: boolean,
  current: BandMode | undefined,
  toggles: boolean,
  margin: boolean,
): (next: Mode) => void {
  /* Taken apart so the callback depends on the three answers, not on an
     object a caller rebuilds every render. */
  const { diagram, summary, sources } = press;
  return useCallback(
    (next: Mode) => {
      if (onMode === undefined) {
        navigate(modeLinkHref(slug, search, next));
        return;
      }
      /* **Two doors, two meanings, since 2026-10-02.** The bar's buttons
         `toggle`: a press on the band you are in closes it (`modePress` in
         src/web/reader/mode-press.ts, Greg's 96). The command bar names a
         destination, so choosing the mode you are in leaves you there, as it
         always did (GPT Sol, plan review).

         **A toggling press on the band you are in arms nothing.** It closes
         the band, or brings back one that stepped aside, and the band is
         mounted either way — so a token here would be claimed by the very
         mount that is closing and could start a paid run in the instant
         before it goes. Retrying a band that failed is now close, then
         reopen: the reopen is a fresh press on a fresh mount.
         docs/plans/261002g-plain-closes-both-columns-a-second-press-closes-a-mode-and-plain-and-marginalia-in-frames-of-their-own.md. */
      const again = toggles && next === current;
      /* **Nor does a Marginalia press while the column is on**, from either
         door: the bar's press turns it off, with its feed still mounted for
         that instant, and naming it in the command bar leaves it where it is.
         Only the press that turns the column on arms anything: the
         literature search, where none has run (Greg's answer to q-sxfwqq,
         plan 261029h). The relation words are asked for when the column is
         shown, whatever showed it (plan 261005d). */
      const marginOn = next === "marginalia" && margin;
      if (arms && !again && !marginOn) armActivationForMode(slug, next, { diagram, summary, sources });
      onMode(next, undefined, toggles);
    },
    [slug, search, diagram, summary, sources, onMode, arms, current, toggles, margin],
  );
}

/**
 * **Opening a mode with one of its sub-modes chosen** — the command bar's
 * sub-mode rows (Greg, 2026-10-01, SPIDERYARN-READING2-77), and
 * `useActivateMode`'s twin for the same two reasons: one callback so the arm
 * and the move cannot drift apart, and the same two arrangements.
 *
 * **It arms the sub-mode, never the mode.** `armActivationForMode` for Diagram
 * would arm whatever `?diagram=` says *now*, and the row is about to change it —
 * a sketch token while Illustrated mounts, unclaimed and waiting for a Back to
 * spend it (activation.ts § `activationForDiagram` walks through exactly that).
 * `armActivationForSubMode` arms what the chip itself would.
 *
 * Off the reading view it is a link to the article in that sub-mode and arms
 * nothing, as a mode row there is (§ `useActivateMode`).
 */
export function useActivateSubMode(
  slug: string,
  search: string,
  onMode: Props["onMode"],
  arms: boolean,
): (sub: SubMode) => void {
  return useCallback(
    (sub: SubMode) => {
      if (onMode === undefined) {
        navigate(readHref(slug, withSubMode(search, sub), "article"));
        return;
      }
      if (arms) armActivationForSubMode(slug, sub);
      onMode(sub.mode, sub);
    },
    [slug, search, onMode, arms],
  );
}

/**
 * **Where a mode is, from a page that is not the reading view** — the href
 * `DockModeLinks` draws and the command bar's mode rows follow there, one
 * function so the two doors cannot land in different places.
 */
export function modeLinkHref(slug: string, search: string, mode: Mode): string {
  /* A metadata URL can itself carry `mode=marginalia`, or the retired
     `mode=annotations` (`isMarginaliaModeWord`). Translate it before following
     either axis: choosing a band must keep the notes, and choosing Marginalia
     must not mint a `mode=` for it again. */
  const canonical = marginInSearch(search) ? withMargin(search, true) : search;
  /* Marginalia is not a band: its link opens the article with the notes on
     and whatever band the reader came from still open. */
  if (mode === "marginalia") {
    return readHref(slug, withMargin(canonical, true), "article");
  }
  /* **`mode` alone, with one exception**, the same one the reading view's
     button makes (sub-modes.ts § `returnToSubMode`). The carried string keeps
     everything but `panel=` (router.ts § `carriedSearch`), so a reader who came
     here from a Chat conversation with `learn=quiz` retained carries both,
     and a plain Learn link would open the Quiz with that thread selected. */
  const back = returnToSubMode(mode, { learn: learnInSearch(canonical) });
  if (back !== null) return readHref(slug, withSubModeParams(canonical, back), "article");
  return readHref(slug, withMode(canonical, mode), "article");
}

export function Dock({
  slug,
  view,
  mode,
  onMode,
  margin: marginProp,
  summary: summaryProp,
  diagram: diagramProp,
  sources: sourcesProp,
  marked,
  visitor,
  shelfRow,
  executor,
  original,
  drawer,
  experimental,
  entrance = false,
}: Props) {
  const panel = drawer?.panel ?? null;
  const open = panel !== null;
  /* The drawer rises out of the bar, so a narrow window's bar stays home while
     it is drawn (narrow-window.css § the guard; root-flags.ts). The same
     condition that draws `.dock-drawer` below. */
  useRootFlag("dock-drawer", open);
  /* Narrowed once, so the four reads below are the compiler checking one fact
     rather than four independent tests that could drift apart. */
  const own = drawer && drawer.visitor !== true ? drawer : null;
  /* Either signal says visitor: the prop, or a drawer that declared itself one.
     Two spellings of one fact, and the older one is kept because the reading
     view already passes it that way. */
  const isVisitor = visitor === true || drawer?.visitor === true;
  const pending = own?.comments.filter((c) => c.status === "pending").length ?? 0;
  /**
   * **The drawer's rows: comments and asked questions, in one reading order.**
   * Memoised on its three inputs, which change when a comment or a conversation
   * is added or removed and not per streamed token (useChatAnchors.ts).
   */
  const comments = drawer?.comments;
  /* The fields, not the `asked` object, which is built fresh on every render. */
  const askedQuestions = own?.asked?.questions;
  const askedBlocks = own?.asked?.blocks;
  const entries = useMemo<DrawerEntry[]>(
    () =>
      askedQuestions && askedBlocks
        ? orderDrawer(comments ?? [], askedQuestions, askedBlocks)
        : (comments ?? []).map((item) => ({ kind: "comment" as const, item })),
    [comments, askedQuestions, askedBlocks],
  );
  /**
   * A change that did not save, said on the button it is about — § the Comments
   * button, and the `error` field's own note on `Props`. Only the owner writes,
   * so `own` is the only arm that can carry one.
   *
   * **`error` is a refused write and nothing else.** Until 2026-09-11 a failed
   * opening GET arrived in it too, so this line dropped `error` whenever
   * `loadFailed` was set — which kept a failed load from being announced as
   * *"a change to your comments didn't save"* (GPT Sol's P1 on the first
   * version), and also hid every change that really did not save after a
   * failed load. `useComments` now keeps the load's failure in `loadError`, so
   * the filter went: a failed load is `Questions`' to say, from `loadFailed`
   * (docs/project/web-client.md § Empty is not the same as not asked yet), and
   * a failed write is this one's. Plan 260908f § A.
   */
  const commentError = own ? own.error : null;

  /**
   * The view state the bar's links carry across, so leaving the article to look
   * at its metadata and coming back returns you to the paragraph you left.
   *
   * Read from `location` at render rather than from `useQueryState`. nuqs
   * writes the URL itself, so `location.search` is always the current one and a
   * subscription here would only be a second copy of it. What makes that safe
   * is that this bar re-renders whenever its page does, and the page is already
   * subscribed to every parameter in the string. If the bar is ever rendered
   * somewhere that is not, this needs to become a real subscription.
   *
   * `?panel=` is dropped on the way — see `carriedSearch` in router.ts.
   *
   * **Above the fit measurement since 2026-09-03**, because which buttons the
   * bar draws now depends on it: off the reading view there is no `mode` prop,
   * and this is where the mode the reader came from is written down.
   */
  const search = carriedSearch(location.search);

  /**
   * Which mode the bar is *about*, in either arm: the prop on the reading view,
   * and the carried `?mode=` on the metadata page.
   *
   * **`experimental.on`, never `experimental?.on`.** A mount site that forgot
   * the prop must throw here rather than quietly answering "show everything" —
   * `tests/dock-fit.test.ts` casts `Dock as any`, so optional chaining would
   * make exactly that mistake silent, and silent to strangers. Fable named this
   * as the cost of the prop being a prop; a plain read is what buys it back.
   */
  /* Whether the notes are on: the prop on the reading view, the carried query
     string off it. Drawn by the toggle, and kept visible behind the switch
     while on, as the current mode is (`visibleModes`). */
  const margin = marginProp ?? marginInSearch(search);
  const current = mode ?? modeInSearch(search);
  /* The reachable set: what the command bar lists. */
  const visible = visibleModes(experimental.on, current, margin);
  /* What the bar draws of it, and what its More menu holds. */
  const bar = splitForMore(visible, current);

  /* Computed once, above the fit measurement, because the same answer decides
     two things: whether the row is one button wider, and what that button
     looks like. Two calls could not disagree, but one call is one fewer place
     for the next change to only half-land. */
  const toggle = toggleVariant(experimental);

  /* **Whether the bar draws a Feedback trigger**, which is one more button's
     width in the row — so it is read here as well as by `DockFeedback`, where
     the condition is argued. Computed once, above the fit measurement, the way
     `toggle` is: two reads could not disagree, but one is one fewer place for
     the next change to only half-land. */
  const feedback = experimental.signedIn;

  /* Whether we *know* this reader has no library, which is not `!feedback` —
     § `knownSignedOut` above says why, and why it is a function. */
  const noLibrary = knownSignedOut(experimental);

  /**
   * **Which picture a Diagram press would land on**, read once here rather than
   * at each surface that can make that press.
   *
   * **`diagramInSearch`, not the raw parameter.** A link from August saying
   * `?diagram=tree` names a picture that was cut, and `diagramParam` opens the
   * Sketch for it — so arming the raw word would arm nothing while the mode
   * opened something else, which is precisely the extra button-click the
   * auto-run rule removed. params.ts owns the degrade rule and every reader
   * takes it from there.
   *
   * **The reading view's own parsed state where there is one**, and the carried
   * address only off it, where a press is a link and arms nothing anyway — the
   * address lags a chip press by up to ~50ms. § Props `diagram`.
   */
  const diagram = diagramProp ?? diagramInSearch(search);
  /* Which of Summary's views a Summary press would land on: the reading view's
     own parsed state where there is one, and the carried address only off it,
     where a press is a link and arms nothing anyway. § Props `summary`. */
  const summary = summaryProp ?? summaryInSearch(search);
  /* Which of Sources' sub-modes a Sources press would land on, the
     same way round. § Props `sources`. */
  const sources = sourcesProp ?? sourcesInSearch(search);

  /* **Opening a mode**, and it is one callback rather than two calls made
     twice — `useActivateMode` above holds the whole of the reasoning, which
     is the reason it is a named thing at all. */
  const press = { diagram, summary, sources };
  const activateMode = useActivateMode(slug, search, press, onMode, !isVisitor, mode, false, margin);
  /* The bar's own buttons: the same door, but a second press closes. */
  const pressMode = useActivateMode(slug, search, press, onMode, !isVisitor, mode, true, margin);
  const activateSubMode = useActivateSubMode(slug, search, onMode, !isVisitor);

  /* **How much of itself the bar spells out is measured, not guessed** — the
     row is asked whether it overflows and drops labels until it does not. It
     was a `max-width: 1100px` media query until 2026-09-02, and that number was
     measured when there were six modes; at thirteen the labelled row wants
     1416px, so every window between 1101 and 1416 was showing its labels and
     running off the right-hand end. dock-fit.ts, and Greg's ask: *"more
     automatic/dynamic (so that we don't have to keep tweaking some
     constant)"*. */
  const { ref: dockRef, fitClass, moreLeads } = useDockFit(
    fitSignature(
      bar,
      mode,
      onMode,
      drawer,
      /* The same number `CommentsChip` draws, so a question arriving that
         takes the count from 9 to 10 re-measures the row. */
      own ? { comments: own.comments, error: own.error, count: entries.length } : null,
      toggle,
      feedback,
      margin,
      hasQuickSearch(view, isVisitor ? null : own, onMode),
    ),
  );
  /* **Focus inside the bar holds it home** on a narrow window, so a keyboard
     reader is not left on a button that slid away (narrow-window.css § the
     guard). `.dock` is drawn for the whole life of this component, so its ref
     is set once and this follows it until unmount — root-flags.ts. */
  useLayoutEffect(() => {
    const el = dockRef.current;
    return el ? trackFocusWithin(el, "dock-focus") : undefined;
  }, [dockRef]);

  /**
   * Escape closes the drawer, and the drawer wins.
   *
   * CommentDialog also listens for Escape on `window`, via `useEscapeToClose`,
   * and both would otherwise fire on one press — closing a dialog the reader
   * could not even see under the dim. Capture phase runs before any
   * bubble-phase listener, so listening here is what makes "the drawer wins" a
   * fact rather than a question of which component mounted first. This effect
   * deliberately does NOT use `useEscapeToClose` itself — see that hook's own
   * comment for why folding this in would break the race.
   *
   * `stopImmediatePropagation`, not `stopPropagation`. The two are identical
   * for a real key press, which targets an element and therefore has a
   * propagation path to cut. They differ when the event's target IS `window`:
   * there is no path, both listeners are on the same node, and plain
   * `stopPropagation` stops nothing — the dialog closes underneath the dim
   * anyway. Nothing in the app dispatches such an event today, and that is
   * exactly the sort of thing that stays true until it doesn't.
   *
   * **The one thing the drawer yields to is the platform.** A `<dialog>` opened
   * with `showModal()` is in the top layer, above everything the drawer can
   * reach, and its Escape is the browser's own close request rather than a
   * listener — so `stopImmediatePropagation` cannot touch it, and with both up
   * one press closed the dialog the reader was looking at *and* the drawer
   * behind it (pair 16). Reachable because the bar sits above the scrim at
   * z-96, so **Feedback** can be pressed with the drawer open. The same query
   * `useCommandBarChord` above already makes, twice, for the same reason and
   * with the same caveat about `.show()`; `useEscapeToClose` makes it too, and
   * carries the full argument for asking the platform rather than keeping a
   * registry.
   *
   * **And to the bar's own More menu** — see inside.
   *
   * It does not fire for the command bar, which cannot be open over the drawer:
   * `useCommandBarChord`'s `show()` shuts the drawer on its way in,
   * deliberately, and says why.
   *
   * **An Escape that belongs to an input method closes nothing** (2026-10-07):
   * it dismisses a candidate list in whichever box the reader is typing in.
   * The press is still stopped first, so it goes no further than an ordinary
   * one would. This listener runs before every box on the page, so no guard
   * in a box could keep the drawer open.
   * docs/plans/261007a-ui-sweep-k2-composition-keys.md.
   */
  const onPanel = drawer?.onPanel;
  useEffect(() => {
    if (!open || !onPanel) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.querySelector("dialog[open]") !== null) return;
      /* **And to the More menu**, which is the top overlay when both are up:
         the bar stays operable over the drawer, so More can be opened over it,
         and the first Escape must close the menu and leave the drawer for the
         second. Radix's own listener is on `document`, after this one, so
         standing aside is all it needs (GPT Sol, PR-2 of plan 261007c;
         tests/dock-more.test.tsx). The same state, as `data-dock-more-open`
         on `<html>`, is what narrow-window.css reads to hold the bar home
         under an open menu (`DockMore`). */
      if (document.querySelector(MORE_OPEN) !== null) return;
      e.stopImmediatePropagation();
      if (isImeComposing(e)) {
        /* Capture also prevents the search box's handler from cancelling the
           browser's native Escape clear. Keep that protection here while the
           drawer owns the key, without cancelling it in other kinds of box. */
        if (e.target instanceof HTMLInputElement && e.target.type === "search") e.preventDefault();
        return;
      }
      onPanel(null);
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [open, onPanel]);

  /**
   * **⌘/Ctrl-K opens the command bar**, and the bar lives here rather than in
   * `App.tsx` because everything it needs is already in this component:
   * `slug`, `mode`, `onMode`, the visible list, and the picture a Diagram press
   * would land on. A native `<dialog>` paints in the top layer, so where in the
   * markup it sits does not matter. It costs no edit to `App.tsx`, which is
   * being rewritten this week by somebody else.
   *
   * State on the bar as a whole rather than on `DockModes`: the bar is drawn on
   * the metadata page too, where there is no `onMode`. **All three parts of it —
   * the listener, the button and the dialog — stood down there until
   * 2026-09-30**, on the grounds that a command had nothing to do without a
   * band. That was wrong twice over: the Dock there draws every mode as a link,
   * and most of the bar's other rows are pages. Greg, SPIDERYARN-READING2-66:
   * *"The Cmd-k Command shortcut doesn't work in Metadata mode."* So the one
   * condition left is the visitor's, and a mode row there follows the mode's
   * link — `useActivateMode`.
   *
   * **The two gates are inside `DockCommands` and `DockCommandBar` rather than
   * in a `&&` here**, which is Biome rather than taste and is the same reason
   * `DockFeedback` carries its own: this function was already over the
   * cognitive-complexity ceiling (27 of a permitted 25) before the command bar
   * existed, and two more conditionals in the markup take it further out. Each
   * component states the condition it is under, which is where it is readable
   * anyway.
   */
  const commandBar = useCommandBarChord(!isVisitor, onPanel);
  /* One value for the Metadata button and its chord, so the two cannot send
     the reader to different places. Keyed on `view` rather than `onMode`, unlike
     ⌘-K: a visitor's reading view draws the Metadata button too.

     **On the metadata page it points back at the article**, since 2026-10-03 —
     Greg, spya-bpczdx: *"Tapping on Metadata mode in bottom bar when active
     should close it"*, the feel a second press on a band has had since
     261002g (`modePress`). The carried string already holds `?mode=`,
     `?margin=` and `?at=`, so the reader lands where they were, in the mode
     they came from. Not `history.back()`: arriving from a pasted link or the
     shelf, that would leave the article altogether.
     docs/plans/261003c-glossary-find-more-at-the-top-and-metadata-press-closes.md § 2. */
  const metadataHref = readHref(slug, search, view === "metadata" ? "article" : "metadata");
  useMetadataChord(metadataHref);
  useMetadataEscape(view === "metadata", metadataHref);
  /* One value for the Help link and the command bar's Help row, for the same
     reason: two doors that open on different sections teach the reader that
     neither can be trusted. An owner has both; a visitor has only the link,
     having no command bar (`DockHelp`). */
  const helpLink = helpHrefFor(mode);

  /**
   * ## The drawer takes focus, and gives it back
   *
   * Until 2026-09-06 it did neither: opening left focus on the dock tab, so a
   * keyboard reader pressed Enter and then Tab straight *past* the thing they
   * had just opened, and closing dropped focus on `<body>` — reproduced in
   * Chrome, docs/plans/260905h-a-mode-failure-should-leave-the-article-readable.md
   * § Stage 2. One effect for both halves, because they are one fact: the
   * opener is recorded when focus moves in and used when the drawer goes.
   *
   * **The close button is the target**, not the drawer itself: it is a real
   * control, first in the drawer's own tab order, and the reader's way out.
   *
   * **And there is deliberately no trap.** `.dock` sits above the scrim and
   * stays operable with the drawer open, so Tab is meant to leave — which is
   * why `aria-modal` is not on the dialog below. tests/the-dock-drawer-is-not-a-modal.test.tsx
   * holds the whole contract; docs/project/comments.md states it.
   *
   * The cleanup covers all four close paths — Escape, the scrim, the ×, and the
   * same tab pressed again — because every one of them is `open` going false.
   * `isConnected` is the guard for the fifth case, unmounting, where the bar
   * the opener lived in may be on its way out.
   */
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement;
    openerRef.current = opener instanceof HTMLElement ? opener : null;
    closeRef.current?.focus();
    return () => {
      const back = openerRef.current;
      openerRef.current = null;
      if (back?.isConnected) back.focus();
    };
  }, [open]);

  /* **Comments, drawn by the mode segment in Marginalia's frame, after it**
     — Greg, 2026-10-08: *"I wonder if we could put the comments icon inside a
     group with marginalia, perhaps after marginalia"* (spya-mcs4gb). Built
     here, where its drawer and counts are, and handed to `DockModes` /
     `DockModeLinks` as a node, so neither has to learn about the drawer.
     docs/plans/261008d-bottom-bar-groups-skim-and-more-join-structure-and-summary-comments-joins-marginalia.md. */
  /* Two shapes of the same button. On the reading view it opens the
     drawer in place. Everywhere else it goes back to the reading view
     with the drawer already open — which is where a question is useful
     anyway, since clicking one scrolls to the passage it is about, and
     these pages have no passages. No count off the reading view: this
     page did not fetch the comments, and a number would have to be
     guessed or paid for. */
  const commentsControl = drawer ? (
    <DockTab
      panel="questions"
      current={panel}
      onPanel={drawer.onPanel}
      icon={MessageSquareText}
      label="Comments"
      /* **The state, as a description — never in the name.** The name
         stays "Comments" whatever has happened to it, which is the rule
         § the switch itself states at length and which GPT Sol caught a
         breach of there: a name that moves changes the control's
         identity, and a reader driving this by voice is asking for the
         button called Comments. So the sentence goes where the switch's
         goes — an `sr-only` node this button points `aria-describedby`
         at. Sol raised the same thing against this stage's plan. */
      note={commentError ? "A change to your comments didn't save." : undefined}
      className={own ? "" : MARKED}
      /* **One `what` for both, and the ownership in `state`** — the shape
         the modes use, and it is the shape because the alternative was
         two descriptions to keep in step and one of them went stale.
         `NOT_A_MODE.comments` carries the note.

         **A failed write outranks the visitor line, and cannot collide
         with it**: only the owner writes, so `commentError` is `null`
         on every arm that could show the visitor sentence. The ternary
         is ordered that way regardless, because `state` is the slot for
         *what this control is doing right now* (Tooltip.tsx
         § `ControlTip`) and a failure is more that than a footing is.

         The service's own sentence is passed through rather than
         rewritten: it is already reader-facing copy that says whose
         problem it is (docs/project/copy.md), and a second paraphrase
         here would be a third place for the wording to drift. */
      hover={
        <ControlTip
          head="Comments"
          state={
            commentError
              ? `A change to your comments didn't save. ${commentError}`
              : own
                ? undefined
                : NOT_A_MODE.comments.visitor
          }
          what={NOT_A_MODE.comments.what}
          how={NOT_A_MODE.comments.how}
        />
      }
    >
      <CommentsChip
        count={own ? entries.length : null}
        pending={pending}
        failed={commentError !== null}
      />
    </DockTab>
  ) : (
    <DockLink
      href={readHref(slug, withPanel(search, "questions"), "article")}
      current={false}
      icon={MessageSquareText}
      label="Comments"
      /* **Whose, and the visitor pages reach this arm too.**
         `PublicMetadataPage` and `VisitorPage` mount the bar with no
         drawer, which lands here — so two of the three visitor pages went
         on calling somebody else's comments *"Your comments"* after the
         reading view had been corrected. The heading inside the drawer
         was fixed and the link that leads to it was not. GPT Sol, second
         pass, 2026-08-28.

         `signedIn` is not the question; ownership is. A drawer-less bar
         belongs to the owner on the metadata page of *their*
         article, and to a visitor on the public stand-ins. */
      /* **The same card the drawer trigger draws, plus where the press
         lands** — the rule `DockModeLinks` follows for the modes, and for
         the same reason: a reader who learned on the reading view what a
         comment survives should not meet a one-line OS box for it on the
         metadata page. The trailing clause on `what` is the only
         difference in the words. */
      hover={
        <ControlTip
          head="Comments"
          state={isVisitor ? NOT_A_MODE.comments.visitor : undefined}
          what={`${NOT_A_MODE.comments.what} — back in the article they are about`}
          how={NOT_A_MODE.comments.how}
        />
      }
    />
  );

  return (
    <>
      {/* The dim. A button rather than a div so closing by clicking away is
          reachable from the keyboard too, and so screen readers are told there
          is something to press rather than being handed a decorative box. */}
      {open && drawer && (
        <button
          type="button"
          className="dock-scrim"
          aria-label="Close panel"
          onClick={() => drawer.onPanel(null)}
        />
      )}

      {panel !== null && drawer && (
        <div
          className="dock-drawer"
          role="dialog"
          /* **No `aria-modal`, and it is not an omission.** It said `true`
             until 2026-09-06, which was a false statement about this drawer:
             the attribute tells assistive technology that everything outside
             the dialog does not exist, while `.dock` sits above the scrim at
             z-index 96 and stays visible, clickable and Tab-reachable. The
             rest of the reader, including the prose, is behind the dim.
             Reproduced in Chrome and written up
             in docs/plans/260905h-a-mode-failure-should-leave-the-article-readable.md
             § Stage 2; the contract is docs/project/comments.md. */
          aria-label={own ? TITLES[panel].own : TITLES[panel].visitor}
        >
          <div className="dock-drawer-head">
            {/* The wordmark used to sit here, and the note beside it said the
                app named itself *here and nowhere else* — true at the time, and
                the reason was that the drawer is shut while you read, so the
                brand was present without ever sitting beside the article's own
                title. That sentence stopped being true on 2026-08-26, when the
                logo took the top-left corner of the window (HomeLogo.tsx), and
                two wordmarks on screen at once is one too many.

                **The conclusion survives 2026-09-06 and the reason had to
                move.** The corner is gone on this page; the wordmark it held is
                now `DockHome`, in the bar directly below this drawer and
                visible while the drawer is open (the bar sits above the scrim).
                So the one that is always there is nearer than it was, and a
                second copy in this heading would be a repeat six lines apart. */}
            <h2>{own ? TITLES[panel].own : TITLES[panel].visitor}</h2>
            <button
              type="button"
              className="dock-close close-x"
              /* Where focus lands when the drawer opens — § the drawer takes
                 focus, and gives it back. */
              ref={closeRef}
              onClick={() => drawer.onPanel(null)}
              data-tip="Close (Esc)"
              aria-label="Close"
            >
              <X size={14} />
            </button>
          </div>
          {/* One panel, so no branch. There were two until the About panel
              became a page; if a second ever comes back, this is where it
              branches. */}
          {/* **One list for both**, since 2026-09-04. This used to branch to a
              `VisitorNotice` carrying `COMMENTS_GAP` — *comments belong to
              whoever added this article* — which was true until a shared link
              started carrying them. Both the gap and the union member behind it
              are gone; there is no state left they could describe.
              docs/plans/260904c-more-modes-on-a-shared-link.md § Stage 3. */}
          <div className="dock-drawer-body">
            {/* **The failed write, said where a finger can reach it.** The mark
                on the button is a red `!` and the sentence behind it is in a
                hover card, which is unreachable by touch and by keyboard — so
                without this, a touch reader would see that something was wrong
                and have no way to find out what. A tooltip may never be the
                only carrier (docs/project/tooltips.md); this is the carrier the
                mark sends you to.

                Above the list rather than in it, because it is not about any
                one comment — `error` covers a refused write, retry or delete,
                and the row it belonged to may not be here at all. `Questions`
                keeps its own empty-and-failed-to-load states, which are a
                different fact (§ `error` on `Props`). */}
            {commentError && (
              <p className="dock-drawer-error" role="alert">
                {commentError}
              </p>
            )}
            {drawer && (
              <Questions
                entries={entries}
                paragraphs={drawer.paragraphs}
                onOpen={drawer.onOpenComment}
                onOpenAsked={own?.asked?.onOpen}
                access={
                  own
                    ? {
                        kind: "owner",
                        loaded: own.loaded && (own.asked?.loaded ?? true),
                        loadError: own.loadError,
                        askedError: own.asked?.error ?? null,
                      }
                    : { kind: "visitor" }
                }
              />
            )}
          </div>
        </div>
      )}

      {/* Above the bar rather than in it: it is a sentence, and the bar is thirteen
          icons. Renders nothing at all except on an uninstalled iOS device that
          has not dismissed it — install-hint.ts. */}
      {/* Entering with the bar, or for that second it would float over an
          empty strip (GPT Sol, PR-5 of plan 261007c). */}
      <InstallHint entering={entrance} />

      {/* **The command bar, mounted from here rather than from `App.tsx`.**
          Everything it needs is already in this component — `slug`, `mode`,
          `onMode`, the visible list, and the picture a Diagram press would land
          on — so mounting it here costs no edit to `App.tsx`, which is another
          agent's ground this week. 260906h § The command bar. Its own gate, and
          why the gate is inside it, are on `DockCommandBar` below. */}
      <DockCommandBar
        isVisitor={isVisitor}
        /* **What the Dock offers, directly or under More** — the reachable
           set, not only the drawn buttons, since 2026-10-07 (plan 261007c,
           D5): a mode gathered under More stays one ⌘K away. The same array
           `bar` above was split from, not a second computation of it, so the
           contract is true by construction rather than a promise between two
           copies of `visibleModes`. */
        modes={visible}
        activateMode={activateMode}
        activateSubMode={activateSubMode}
        /* For Diagram's pictures, the one visibility `modes` cannot carry. */
        experimental={experimental}
        diagram={diagram}
        /* The same two values the Metadata link below is built
           from, so the bar's rows and the buttons cannot go to different
           places. `search` is already through `carriedSearch`. `help` is the
           Help link's href, for the same reason. `shelfRow` is the page's,
           handed straight on (Archive and Export in the bar), and so is
           `original` (Open the original). */
        article={{ slug, search, view, help: helpLink, shelfRow, executor, original }}
        /* **The drawer's own callback, bound to its panel**, and `undefined`
           where there is no drawer. `Comments` is the one row in the bar that
           is neither a mode nor a page — it opens the thing that is already
           three inches to the right of the button — and it is here rather than
           in `CommandBar` because the drawer is the Dock's. */
        openComments={drawer ? () => drawer.onPanel("questions") : undefined}
        bar={commandBar}
      />

      {/* `dock-enter` only ever joins the list at mount and never leaves it
          (`entrance` holds for the life of a Reader mount), so a change of fit
          class beside it cannot restart the animation: CSS restarts one only
          when its name changes. */}
      <div className={`dock${fitClass}${entrance ? " dock-enter" : ""}`} ref={dockRef}>
        {/* **The way off this page, and the first thing in the bar.** See the
            header for why it is back here after 2026-08-26 took it away, and
            why the reason is the bar having changed rather than a wordmark
            being a different kind of thing from a `Home` button. */}
        {/* Not `feedback`, which is the same field and not the same question:
            that one is *is there a Feedback button in this row*, which the fit
            measurement needs because it is a button's width. See above. */}
        <DockHome knownSignedOut={noLibrary} />

        {/* **Second in the bar, just after the wordmark**, on Greg's ask of
            2026-09-07 (SPIDERYARN-READING2-2D):

            > And move Command bar to the left of the Dock, just after the logo.

            It sat at the head of the four-that-are-not-modes group until then,
            *"immediately after them because that is what it is about"* — which
            was true while every row in it was a mode and stopped being true in
            the same report, which is also where Library, Profile, Feedback and
            the rest came from (260908e). A door onto the whole app belongs at
            the end you start from rather than the end you drag to on a phone
            (docs/project/narrow-windows.md § the bar scrolls).

            **It left the `TooltipGroup` to get here, and that costs something
            small and real.** Inside it, the card opened instantly once any
            neighbouring card had (`TooltipGroup` is `FloatingDelayGroup`);
            alone, it waits its own 300 ms every time. Taken deliberately — it
            is one button and it is no longer about that group's subject — and
            written down rather than left to be rediscovered as a bug.

            **The fit ladder does not care where it sits.** `useDockFit`
            measures the row's scroll width against its client width and steps
            down by class (dock-fit.ts), so DOM order is not an input. What does
            change is which label is second on a narrow bar: rungs 1 and 2 drop
            `.dock-home` and `.dock-feedback`, and only rungs 3 and 4 sweep every
            `.dock-btn-label` — so `Commands` keeps its word **two rungs longer
            than the wordmark beside it**, and on a middling window the row
            begins with a wordless mark and the word *Commands*. Read off
            styles/dock-fit.css rather than assumed; the first draft of this
            comment said one rung.

            Greg asked for the button as well as the chord (260906h, answer 2)
            for one reason: **⌘-K does not exist on a phone**, and the bar is
            the only surface a phone has. The chord did not move with it and
            could not — `useCommandBarChord` binds the window, not this
            button. */}
        <DockCommands
          isVisitor={isVisitor}
          onOpen={commandBar.show}
        />

        {/* **The modes, as one control, and first among the modes.** Chat and
            Glossary used to be two independent toggles beside each other, with
            `toc` unrepresented — you left a mode by pressing the one you were
            in. That worked and it lied about the shape of the thing: the middle
            band is always in exactly one state, and only some of them had
            buttons.

            Greg, 2026-08-25: *"Yes, make them a radio group, but as buttons,
            with nice icons and tooltips."*

            Giving `toc` a button of its own is what makes the radiogroup
            honest, and it is the trigger the previous note in this file named —
            not the arrival of a third mode, but the third mode being *visible*.
            See DockModes below. Off the reading view there is no band to switch,
            so the same visible mode list degrades to links back to it. */}
        {mode !== undefined && onMode ? (
          <DockModes
            bar={bar}
            mode={mode}
            /* The command bar's door, but toggling — see `useActivateMode`,
               which is where the arming and the `?mode=` write live. */
            onActivate={pressMode}
            /* And the command bar's door itself, for a pick from More: it
               names a destination, so it opens and never toggles shut. */
            onOpen={activateMode}
            marked={marked}
            margin={margin}
            comments={commentsControl}
            moreLeads={moreLeads}
          />
        ) : (
          <DockModeLinks
            slug={slug}
            search={search}
            bar={bar}
            marked={marked}
            comments={commentsControl}
            moreLeads={moreLeads}
          />
        )}

        {/* **Quick search, from anywhere** (plan 261002h): a box where
            there is room for one, a ⚡ while Search mode is open, and nothing
            on a narrow bar or a touch screen — DockQuickSearch.tsx. In the
            bar's slack, between the modes and the article's other views. */}
        {hasQuickSearch(view, isVisitor ? null : own, onMode) && (
          <DockQuickSearch
            slug={slug}
            searching={mode === "search"}
            onOpen={() => activateMode("search")}
          />
        )}

        {/* **Metadata, on its own since 2026-10-08.** It shared a
            `TooltipGroup` with Comments (and, before 2026-09-08, with
            `DockCommands`) so that running along the end of the bar was instant
            after the first card. Comments moved into Marginalia's frame that
            day (`commentsControl` above), and a group of one is no group, so
            the wrapper went with it.

            **The experimental switch was outside that group on purpose**, and
            still stands apart: it is a setting, not a view of this article.

            A link, not a drawer trigger — the details are a page now — and
            after the modes, because it is the machinery behind the article
            rather than a way of reading it. */}
          <DockLink
            href={metadataHref}
            current={view === "metadata"}
            /* Not `Info`: that (i) is "about this mode" (BandAbout), and one
               glyph for two meanings is what Greg reported, spya-jt4gmg. A
               document with a cog, for the machinery behind the article. */
            icon={FileCog}
            label="Metadata"
            hover={
              <ControlTip
                head="Metadata"
                what={NOT_A_MODE.metadata.what}
                how={NOT_A_MODE.metadata.how}
              />
            }
          />

        {/* **The switch itself, last, and only for somebody who has an account
            to save it to.** Greg, 2026-09-03:

            > And also show a button at the end of the bar to enable
            > "Experimental Features" for logged-in users with tooltip to
            > explain what this does.

            A toggle rather than a link to `/profile`: one press, where the
            effect is — the modes it reveals are three inches to the left of
            it, and since 2026-09-04 the four hidden pictures inside Diagram
            too. `/profile` keeps the checkbox, and keeps the one thing this
            cannot say, which is when you turned it on.

            After Metadata because it is not about this article at all — it is a
            setting. It was *the only* such button when that was written;
            `DockHome` and `DockFeedback` are not article controls either. */}
        {toggle !== null && (
          <DockExperimentalSwitch setting={experimental} variant={toggle} />
        )}

        {/* **Help, beside Feedback, on every bar** — again since 2026-10-07,
            after three days on a visitor's only. The history and Greg's
            words are on `DockHelp`. */}
        <DockHelp href={helpLink} />

        {/* **Feedback, at the far end, and only for somebody a report can
            belong to.** It left the top-right corner on 2026-09-06 for the same
            reason the wordmark left the top-left: the corner is being abolished
            on the pages that have a bar (FeedbackButton.tsx § One dialog, two
            triggers). The dialog it opens is mounted far above this bar and
            survives every navigation the bar does not.

            **After the switch**, because the two are the bar's app-level pair
            and this is the least urgent thing in the row — which is also why
            the fit ladder takes its word first (dock-fit.ts § the rungs). Help
            sits between them (`DockHelp`).

            The one thing this makes worse, recorded rather than discovered
            later: on a phone the row already overflows and scrolls, and this
            button is at the end a reader has to drag to, where it used to be
            fixed in the corner. Taken anyway — the plan's § The one thing this
            makes worse. If reports from phones fall off, look here first.

            **The gate is inside `DockFeedback` rather than in a `&&` here**,
            and that is Biome rather than taste: this function was already at
            the cognitive-complexity ceiling (see `fitSignature`, which was
            split out of it for the same reason), and one more conditional in
            the markup put it over. The condition itself is unchanged and is
            argued on that component. */}
        <DockFeedback signedIn={feedback} />

        {/* **The trailing gutter, and the ladder's font-metric probe.** It is a
            child rather than the bar's `padding-right` because the fit
            measurement cannot see padding: Chrome leaves a flex container's
            trailing padding out of its scrollable overflow, so the last button
            was free to sit in it — six pixels on a laptop, and `--safe-right`
            on a phone held landscape, which is the cutout the inset exists to
            keep clear. dock.css § `.dock` (horizontal overflow), and dock-fit.ts. */}
        <span className="dock-tail" aria-hidden="true" />
      </div>
    </>
  );
}

/**
 * The drawer's heading, and **it cannot be one string.**
 *
 * A visitor saw *"Your comments"* directly above *"Comments belong to whoever
 * added this article"* — the body correct, the heading backwards, and half a
 * second of doubt planted exactly where the copy is working hardest to
 * reassure. Found by a browser pass, 2026-08-28; no test would have caught it,
 * because both strings were individually right and nothing compared them.
 *
 * `Your` is the word that does not survive: true for the owner, whose drawer
 * this is, and false for everybody else.
 */
const TITLES: Record<Panel, { own: string; visitor: string }> = {
  questions: { own: "Your comments", visitor: "Comments" },
};

/**
 * **The buttons in this bar that are not modes**, and the two sentences
 * each of them says on hover. Three of them since Help joined on 2026-10-02 —
 * Comments, Metadata, Help — after a spell at two when the thread became a mode.
 * Help was a visitor's only from 2026-10-04 to 2026-10-07, and is on every bar
 * again (`DockHelp`).
 *
 * The modes keep theirs in `MODE_CATALOG` because a `Record<Mode, …>`
 * makes the next mode a compile error until somebody writes them
 * (src/mode-catalog.ts § `how`). These three are not modes and never will be,
 * so a record keyed by `Mode` is the wrong home; here, beside the bar they
 * belong to, is the right one. They took a `title` attribute until 2026-09-07,
 * which is the OS's box: a second's wait, unstyleable, and *absent entirely on
 * a touch device* — docs/project/tooltips.md § A `title` attribute is not a
 * small version of this.
 *
 * ## The same two rules the modes are under, and they bite harder here
 *
 * **`what` is the guessable half and `how` is the half they could not have
 * guessed.** A card whose second paragraph is the first one again costs a
 * reader 300ms to be told what the label already told them.
 *
 * **Write about the thing, never about the press.** Every sentence below is
 * read on at least four surfaces: the button on the reading view, the same
 * button on the metadata page, and either of those seen by a
 * **visitor** rather than the owner. So *"pressing this writes the thread"* is
 * false for a visitor — the thread page writes only for the owner, and only
 * when there is none and this page load has not already tried (ArticleThreadPanel.tsx §
 * `useAutoRunOnArrival`). The artefact-shaped sentence carries the same
 * fact and is true wherever it is drawn. The rule and the twelve wrong drafts
 * that produced it: src/mode-catalog.ts § `how`, and
 * docs/plans/260907b-rich-tooltips-on-the-dock-modes.md § The register.
 *
 * Comments carries a third string because it is the one of the three a visitor
 * is not merely *reading differently* but **cannot do**: a shared link carries
 * the owner's marks and a visitor may open every one of them, and may add none.
 * It goes in `state`, above the description, for the reason the modes' does —
 * the line explaining why a button behaves unlike its neighbours is the first
 * thing wanted and the last thing reached (`ControlTip`).
 */
const NOT_A_MODE = {
  comments: {
    what: "Passages marked on this article, with any notes written on them",
    /* **Not `readersOwnWork("Comments")`**, which is what this button said half
       of until 2026-09-07. That sentence ended *"A shared link carries the
       piece, never anybody's notes about it"* — true until 2026-09-04, when a
       shared link started carrying them
       (docs/plans/260904c-more-modes-on-a-shared-link.md § Stage 3). The drawer
       dropped the notice that day; this button went on saying half of it for
       three more, above a list of the comments it was denying.

       The function and the `readers-own` variant behind it are gone as of
       2026-09-08, so there is nothing left here to be *not*. Kept as a note
       because the shape recurs: the drawer's own comment a few hundred lines up
       has said *both the gap and the union member behind it are gone* since
       2026-09-04, and was wrong about that for four days. */
    visitor: "These belong to whoever added this article. You can read them; only they can add one.",
    /* **Two drafts of the second sentence were wrong, in opposite directions,
       and both were caught by GPT Sol on 2026-09-07.**

       *"Each mark survives…"* — the visible underline is exactly what does
       not. `resolveMark` (annotate.ts) re-finds the quote by text and returns
       `null` when it is gone, so no `<mark>` is drawn. "Mark" is the reader's
       word for that underline, so the sentence promised the one part of this
       that is untrue.

       *"…pinned to the permanent id, **so** the comment survives"* — right
       fact, wrong causation, which is the subtler one. Stage 3 carries a block
       id over by matching the new block to an old one **by its text**
       (docs/project/block-ids.md § Surviving stage 2), so a block whose words
       changed can be re-minted and the id is not what saves anything. The
       comment survives because it is stored against the article rather than a
       revision, and `orderComments` keeps one whose block is gone entirely.
       So the sentence states the two halves and the outcome, and claims no
       mechanism between them. */
    how: "Saving one costs nothing and asks the model nothing — the Ask AI button saves your words first, then opens a chat about the passage. Each stores the passage's permanent id as well as the exact words it quotes, and after the article is re-fetched the saved comment stays in the list even when those words are gone and the underline can no longer be drawn.",
  },
  metadata: {
    /* The chord in the Commands card's own format. The same card on both
       pages, so it says both directions (since 2026-10-03, plan 261003c). */
    what: "Where this article came from, what shape it is, and what the pipeline wrote. ⌘Enter / Ctrl-Enter opens it; either, pressed again, goes back to the article, and so does Esc",
    /* **"Opening it spends nothing" — and the two wider claims that came
       before it were each false, a few hours apart.**

       *"Nothing on it is generated"* was inherited from `Metadata.tsx`'s own
       header, and the page opens with the tree's `gist` and `summary`
       under *In one sentence*, which are model output. GPT Sol.

       *"The page itself generates nothing and makes no model call"* survived
       about an hour, and was killed by a merge rather than by a reviewer:
       260907d landed the same day and gave that page a *Generate it again*
       button per step (`RerunSection`, src/rerun-steps.ts). A press there
       spends.

       What is left is the claim that is actually load-bearing, and it is about
       **arriving** rather than about the page: this button, alone among the
       three, arms nothing. The re-run buttons are on the page and announce
       their own cost; a tooltip on the bar does not need to inventory them, and
       a sentence that tried would be owner-only into the bargain — the
       visitor's metadata page has no `RerunSection` at all. */
    how: "Opening it spends nothing: every number on it is read off what has already been written, which is why it is the page to go to when something looks wrong. It also says which parts have been built for this article and which have not.",
  },
  help: {
    /* Not the button's own word back (the label is *Help*), and true on every
       surface it is drawn on — the reading view and the metadata page, an
       owner's and a visitor's. */
    what: "How Spideryarn works: every mode, the map down the side, the gutter, sharing, and what costs what",
    /* The half nobody would guess: that it is not the top of a manual but the
       part about what is on screen, and that the sections are linkable. Said
       about the page rather than about the press, as the cards above are. */
    how: "It opens at the part about the mode you are in, or at the reading view when no mode is open. Every section has a link of its own, so one can be sent to somebody who asks.",
  },
} as const;

/**
 * **Where the Help link opens**: the page of Help for the mode the band is in, or
 * the reading view's when there is no band to explain.
 *
 * Plain has a page of its own (`mode-plain`), but in Plain the screen is the
 * reading view and nothing else, so that is what a reader pressing Help there
 * is asking about. Marginalia's column with no band is the same case — it is a
 * column beside the prose, not a mode the band is in — and it arrives here as
 * `plain`, because `mode` is the band (`BandMode` excludes it). Off the reading
 * view `mode` is undefined, and the page you are on is not a mode either.
 *
 * Through `helpHref`, never a hand-built `/help/…`: a mode retired or a page
 * renamed then turns this red at typecheck rather than into a link to a page
 * that is not there (help-anchors.ts § Typed). Exported for the tests.
 */
export function helpHrefFor(mode: BandMode | undefined): string {
  if (mode === undefined || mode === "plain") return helpHref("the-reading-view");
  return helpHref(modeAnchor(mode));
}

/**
 * A carried query string with a drawer panel asked for in it.
 *
 * `carriedSearch` has just stripped `?panel=` — deliberately, because a drawer
 * left open across a navigation is not a place you were. This puts one back
 * when the navigation is *for* the drawer, which is the one case where it is.
 *
 * Exported for the metadata page's *Comments* row, which links to the same
 * drawer and had its own copy until 2026-10-04.
 */
export function withPanel(search: string, panel: Panel): string {
  return search ? `${search}&panel=${panel}` : `panel=${panel}`;
}

/**
 * A carried query string with a mode asked for in it.
 *
 * The sibling of `withPanel`, and needed for the same reason: `carriedSearch`
 * strips view state that should not follow you across a navigation, and this
 * puts one back when the navigation is *for* it.
 *
 * Unlike `withPanel` it must overwrite rather than append — `?mode=` may
 * already be in the carried string, and `mode=toc&mode=chat` is a URL whose
 * meaning depends on which one the parser happens to read first.
 */
export function withMode(search: string, mode: BandMode): string {
  const params = new URLSearchParams(search);
  /* **Delete rather than write when it is the default**, since 2026-08-29.
     This used to `set` unconditionally, which meant every navigation through the
     dock stamped `?mode=toc` into a URL a reader could copy and share — so when
     the mode was renamed there really were links in the wild carrying the old
     name, and the first draft of that rename claimed there could not be. They
     survive because an unrecognised mode falls back to the default
     (src/web/params.ts § modeParam), but that is a safety net rather than a
     plan. Omitting the default keeps new URLs canonical and stops the next
     rename inheriting the same problem. GPT Sol, 2026-08-29. */
  if (mode === DEFAULT_MODE) params.delete("mode");
  else params.set("mode", mode);
  return params.toString();
}

/** A carried query string with Marginalia's independent switch set or cleared. */
export function withMargin(search: string, margin: boolean): string {
  const params = new URLSearchParams(search);
  /* Either spelling — `marginalia`, or the old `annotations` — means this
     switch, not a band. Removing it here keeps a metadata link from sending
     the Reader through a second rewrite. */
  if (isMarginaliaModeWord(params.get("mode"))) params.delete("mode");
  if (margin) params.set("margin", "1");
  else params.delete("margin");
  return params.toString();
}

/**
 * The mode switch: one button per mode, one control, exactly one of them on.
 *
 * ## Why this is a radiogroup and was not one yesterday
 *
 * It was two independent `aria-pressed` toggles, and a note here argued — at
 * length, and correctly for the time — that a radiogroup would be the *worse*
 * lie: the bar showed Chat and Glossary but not `hierarchy`, so a two-option
 * radiogroup would have asserted that the band was one of two things while it
 * was routinely neither. That note named the trigger for changing it, and the
 * trigger was not a third mode arriving. It was **a Hierarchy button existing**
 * (it was called Contents until 2026-08-29),
 * which is what makes "one of these several" a true sentence.
 *
 * Greg asked for the group on 2026-08-25 and the button came with it, so the
 * condition was met by the same change that needed it.
 *
 * ## What a radiogroup costs, and the promise this one deliberately breaks
 *
 * `role="radiogroup"` is a promise about the keyboard, not a label: a screen
 * reader announces "radio group, thirteen items" and its user will then press an
 * arrow key. The ARIA authoring practice makes that good with a roving tabindex
 * — one tab stop for the group — plus arrows that move *and select* in one
 * gesture, plus focus following the selection. This group had all three, and
 * `nextModeIndex` was the wrapping arithmetic pulled out and unit-tested
 * because an off-by-one in it could only otherwise be caught in a browser.
 *
 * **All of it went on 2026-08-31**, and the reason is that on this page the
 * arrows are already spoken for. ↑ / ↓ step through the article, and ← / →
 * belonged to Hierarchy's columns then and to modes that claim them now (keynav.ts, listening on `window`,
 * docs/project/keyboard.md). That guard skips keys typed into an INPUT or a
 * TEXTAREA, and a `<button>` is neither — so this group called
 * `stopPropagation` to win the collision, and while focus sat anywhere in the
 * bar all four keys stopped doing the job the reader expects of them. Greg,
 * 2026-08-31:
 *
 * > I don't really like the way the keyboard changes modes or sub-modes, so if
 * > it helps, we can remove that functionality. I'd rather up/down *always*
 * > moves the text, and we can use left/right for mode-specific behaviours?
 *
 * There is a second reason, and it is the one that made this urgent rather than
 * tidy: **selecting a mode now spends money.** Since the auto-run rule
 * (docs/plans/260831ai-…), landing on a mode whose artefact has never been
 * built starts a model call, so holding → was four paid jobs from one keypress.
 * A settle delay was drafted to race that; taking the arrows away removes the
 * race instead, which is the smaller thing to have to be right about.
 *
 * **What replaces it: a tab stop per button.** Tab reaches every mode, Enter,
 * Space or a click selects, and no arrow key is captured anywhere in the bar.
 * The cost is that the segment is fourteen tab stops rather than one, so tabbing
 * past the bar takes longer — accepted, because the alternative is worse in a
 * way a mouse cannot see: a roving tabindex with no arrows leaves thirteen of
 * the fourteen modes unreachable by keyboard altogether.
 *
 * `role="radio"` and `aria-checked` stay. *Exactly one of these is on* is still
 * true, it is what the hairline frame says to a sighted reader (styles.css
 * § the modes segment), and it was never what the arrow keys were for.
 *
 * `.diag-kinds` in DiagramPanel.tsx and the matchers in SearchPanel.tsx copied
 * this pattern and lost it in the same change.
 * tests/arrows-belong-to-the-article.test.tsx holds all three.
 *
 * ## The blur on click, which outlived the arrows
 *
 * Greg, 2026-08-26, when the button was still called Contents:
 *
 * > if I'd just clicked the bottom-bar "Contents" button, say, then left/right
 * > changed within that radio group, rather than the Contents columns (which
 * > should be the priority for those keys)
 *
 * Clicking a bar button is how you *get to* the hierarchy, so the arrows you
 * press next are meant for it — and the reader has no reason to think the
 * button they let go of is still listening. A pointer-driven click therefore
 * blurs the button afterwards (`e.detail > 0`, which is 0 for a click
 * synthesised by Enter or Space). That is still worth keeping: nothing in the
 * bar eats the arrows now, but a focused button still takes Enter and Space,
 * and leaving focus on it after a mouse click is not what the reader asked for.
 */

/**
 * How a marked control is drawn.
 *
 * Desaturated and lower contrast, which is NN/G's own prescription for a
 * control that is not fully available. **Not `aria-disabled`**, and that is not
 * an oversight: the button really does respond to a press — it opens the band
 * that explains itself — so announcing it as disabled would be a lie to exactly
 * the reader who most needs the explanation, and would take it away from them
 * at the same time.
 */
const MARKED = "tw:opacity-55";

function DockModes({
  bar,
  mode,
  onActivate,
  onOpen,
  marked,
  margin,
  comments,
  moreLeads,
}: {
  /**
   * The rows to draw and the rows under More, already filtered and split —
   * `visibleModes` and `splitForMore` above, which is where the rules live.
   * Handed in rather than read from `MODES_UI` here so that the buttons arm and
   * the links arm cannot disagree about what is in the bar, and so that
   * `fitSignature` is measuring the same set that is drawn.
   */
  bar: DockBar;
  /** More leads the bands' frame — `useDockFit`'s answer; `bandsInOrder`. */
  moreLeads: boolean;
  mode: BandMode;
  /**
   * **Opening a mode**, which since 2026-09-07 is one callback rather than the
   * two calls this component used to make for itself — `Dock` § `activateMode`,
   * which also holds the `slug` and the Diagram picture those two calls needed
   * and this component no longer has to be told.
   *
   * It arms and it moves the band, and it does **not** blur: leaving focus
   * where the reader put it is a fact about a bar button rather than about
   * opening a mode, so it stays on the button below.
   */
  onActivate(next: Mode): void;
  /**
   * **Opening a mode by naming it** — a pick from the More menu. The command
   * bar's own callback (`Dock` § `activateMode`), not `onActivate`: a menu item
   * names a destination, so picking the mode you are in leaves you there
   * rather than closing it. The bar button a gathered mode gets while it is
   * open is what a second press closes.
   */
  onOpen(next: Mode): void;
  marked?: ReadonlyMap<Mode, string> | undefined;
  /** Whether Marginalia's column is on — `?margin=1`, the toggle's pressed state. */
  margin: boolean;
  /** The Comments control, drawn after Marginalia in its frame — `Dock` § `commentsControl`. */
  comments: ReactNode;
}) {
  /**
   * **No keyboard handler, and every button its own tab stop — the arrows
   * belong to the article.**
   *
   * This was a roving tabindex with the radiogroup pattern's arrow keys, which
   * is what the ARIA authoring practice prescribes and what `SearchPanel` and
   * `DiagramPanel` copied. It is gone from all three, and the departure is
   * deliberate. Two reasons, and the second is why it could not wait:
   *
   * **The arrows already mean something on this page.** ↑ / ↓ step through the
   * article and ← / → can belong to the active mode (keynav.ts), and this
   * handler called `stopPropagation`, so while focus was anywhere in the bar
   * all four keys stopped doing their job. Greg, 2026-08-31:
   *
   * > I don't really like the way the keyboard changes modes or sub-modes, so
   * > if it helps, we can remove that functionality. I'd rather up/down
   * > *always* moves the text, and we can use left/right for mode-specific
   * > behaviours?
   *
   * **And selection here spends money.** Since the auto-run rule
   * (docs/plans/260831ai-…), landing on a mode with no artefact starts a model
   * call — so holding → was four paid jobs from one keypress, and the same
   * pattern on `.diag-kinds` put a 30–101 second sketch one arrow away.
   * A settle delay was drafted to race that; taking the arrows off removes it
   * instead, which is the smaller thing to have to be right about.
   *
   * **The cost, which is real:** the segment goes from one tab stop to one per visible mode,
   * so tabbing past the bar takes more presses. That is the price of every mode
   * staying reachable without arrows, and it is the right way round — a roving
   * tabindex with no arrows would leave all but the current mode unreachable by
   * keyboard, which is worse than what was fixed and invisible to a mouse.
   *
   * `role="radio"` and `aria-checked` stay: *exactly one of these is on* is
   * still true, still what the hairline frame says (dock-fit.css § the mode
   * switch), and not what the arrow keys were for.
   *
   * tests/arrows-belong-to-the-article.test.tsx holds all of it.
   */
  /* **Marginalia is a toggle, not one of the radios**, since 2026-10-01: its
     column sits right of the prose beside whichever band is open, so it is not
     one of the things the middle column shows and cannot be the one checked
     radio. It is last in `MODES_UI`, and drawn after the radiogroup —
     `MarginToggle` and dock-fit.css.
     docs/plans/261001i-annotations-column-beside-a-band-mode.md.

     **Up to three non-empty frames: Plain, the bands and Marginalia**, since
     2026-10-02 —
     Greg: *"move the Plain and Marginalia modes into their own icon-groups"*
     (spya-ba8kqp). Plain is still a radio in the same radiogroup (exactly one
     of Plain and the bands is on), so the radiogroup holds two frames.
     Marginalia's third frame was absent with Experimental off and the notes
     closed until 2026-10-05, when the mode left the switch. The lines between runs (`groupStarts`) are drawn inside the
     bands' frame only: a frame's edge already separates the other two.
     docs/plans/261002g-plain-closes-both-columns-a-second-press-closes-a-mode-and-plain-and-marginalia-in-frames-of-their-own.md.

     **The More button had a fourth, from 2026-10-07 to 2026-10-08**, after
     the radiogroup. Greg then asked for it *"just after the skim mode … as part
     of that group, rather than out on their own"* (spya-mcs4gb), so it stands
     inside the bands' frame in the shape run (`cutForMore`; straight after
     Skim since 2026-10-18, spya-c0va9e) — and
     so inside the `role="radiogroup"`, which 261007c D6 had kept it out of.
     It is between two radios in reading order, so in the DOM it has to be;
     the cost and the options weighed are in
     docs/plans/261008d-bottom-bar-groups-skim-and-more-join-structure-and-summary-comments-joins-marginalia.md § D2.
     **Except where that place is off the edge of a phone**, where More leads
     the frame instead (`bandsInOrder`, plan 261009c) — first in DOM and focus
     order as well as on screen.

     **And Comments joined Marginalia's frame the same day**, after the
     toggle: Greg, *"put the comments icon inside a group with marginalia,
     perhaps after marginalia"*. It is not a radio either, and Marginalia's
     frame is outside the radiogroup, so nothing is claimed for it. */
  const radios = bar.drawn.filter((m) => m.mode !== "marginalia");
  const exits = radios.filter((m) => m.group === "exit");
  const bands = radios.filter((m) => m.group !== "exit");
  const toggle = bar.drawn.find((m) => m.mode === "marginalia");
  const starts = groupStarts(bands);
  const radio = (m: ModeUi, moreHome = false) => (
    <Tooltip
      key={m.mode}
      placement="top"
      className="tip-soon"
      /* **A `ControlTip`, since 2026-09-07, and the second paragraph is
         the point.** This was a head and one sentence — the same sentence
         the command bar draws inline beside the name — so the hover cost
         a reader 300ms to be told what the label already said. The bar
         was the last row of controls in the app without the shape every
         other row has, and it is the row where the unguessable half
         matters most. Nine of these buttons start a model call the instant
         they are pressed, four wait on the reader's own words, three read
         a tree written before the reader arrived and one generates
         nothing at all — and nothing on screen tells them apart.
         `how` lives in the catalog
         beside `description` (src/mode-catalog.ts § `how`), which is also
         where the two rules it obeys are written down.
         docs/plans/260907b-rich-tooltips-on-the-dock-modes.md. */
      content={
        <ControlTip
          head={MODE_LABEL[m.mode]}
          /* **The visitor's sentence goes first, not last.** It was a
             third paragraph while the card had two; with `how` it would
             be the third of three, which buries the one line explaining
             why the button looks the way it does. `state` is exactly this
             case — Tooltip.tsx § `state` argues it for the experimental
             switch: what the control is doing *right now* goes above the
             description, because somebody who opened the card because the
             button looked wrong should not read two paragraphs first.

             A supplement, never the message: the sentence that actually
             explains the boundary is in the band this button opens, and
             this is the band's own string rather than a second one saying
             the same thing. visitor.ts § `markedModes`. */
          state={marked?.get(m.mode)}
          what={MODE_CATALOG[m.mode].description}
          how={MODE_CATALOG[m.mode].how}
        />
      }
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a radiogroup of <button>s is the documented ARIA pattern — a real <input type="radio"> cannot carry an icon beside a label, and styling one as a bar button means hiding the input and faking every state it already had */}
      <button
        type="button"
        role="radio"
        data-mode={m.mode}
        {...moreHomeAttr(moreHome)}
        className={`dock-btn${m.mode === mode ? " on" : ""}${marked?.has(m.mode) ? ` ${MARKED}` : ""}${starts.has(m.mode) ? " dock-group-start" : ""}`}
        aria-checked={m.mode === mode}
        /* Explicit, because the visible label is `display: none` at
           narrow widths and an accessible name computed from the text
           would go with it — leaving a screen reader six radio buttons
           called nothing at all. */
        aria-label={MODE_LABEL[m.mode]}
        /* Every button, not a roving one. See the note above the
           radiogroup: with no arrow keys to move within the group, a
           single tab stop would leave thirteen of the fourteen modes
           unreachable by keyboard. */
        tabIndex={0}
        onClick={(e) => {
          /* **The whole of what a press on a mode does**, and it is one
             call rather than two since 2026-09-07 — the token and the
             `?mode=` write are `Dock` § `activateMode`, which the command
             bar calls too so that the two doors cannot come to mean
             different things. */
          onActivate(m.mode);
          // A real click leaves the keyboard to the article; Enter and
          // Space (detail 0) leave focus where the reader put it. See the
          // header — this is Greg's ← / → complaint, 2026-08-26.
          //
          // **Presentation, and deliberately not inside `activateMode`**:
          // it is about this button having been clicked, not about the
          // mode being opened, and the command bar's own after-work
          // (close, clear, hand focus back) is the mirror of it.
          if (e.detail > 0) e.currentTarget.blur();
        }}
      >
        <ModeIcon mode={m.mode} />
        {/* Classed so the stylesheet can drop it on a narrow window.
            Every one of these buttons already carries its label in the
            tooltip above and in its accessible name below, so hiding the
            text costs the sighted reader a hover and costs a screen
            reader nothing — which is why the label is the thing that
            gives way rather than the button. See § the bar's fit ladder. */}
        <span className={`dock-btn-label${m.keepLabel ? " always" : ""}`}>{MODE_LABEL[m.mode]}</span>
      </button>
    </Tooltip>
  );
  return (
    /* `--dock-mode-count`: on a coarse pointer the row grows by one share per
       button it holds (narrow-window.css), not a fixed eight. */
    <div className="dock-modes" style={{ "--dock-mode-count": drawnCount(bar) } as CSSProperties}>
      <TooltipGroup delay={{ open: 300, close: 120 }} timeoutMs={400}>
        <div
          className="dock-modes-radios"
          role="radiogroup"
          aria-label="What the middle column shows"
          /* One share per button it encloses, More included. */
          style={{ "--dock-radio-count": radios.length + moreCount(bar) } as CSSProperties}
        >
          {exits.length > 0 && (
            <div className="dock-frame" style={{ "--dock-frame-count": exits.length } as CSSProperties}>
              {exits.map((m) => radio(m))}
            </div>
          )}
          <div
            className="dock-frame"
            style={{ "--dock-frame-count": bands.length + moreCount(bar) } as CSSProperties}
          >
            {bandsInOrder(
              bands,
              moreLeads,
              radio,
              <DockMore key="more" menu={bar.menu} marked={marked} pick={{ kind: "open", open: onOpen, current: mode }} />,
            )}
          </div>
        </div>
        <div className="dock-frame" style={{ "--dock-frame-count": (toggle ? 1 : 0) + 1 } as CSSProperties}>
          {toggle && (
            <MarginToggle
              m={toggle}
              on={margin}
              onActivate={onActivate}
              state={marked?.get(toggle.mode)}
            />
          )}
          {comments}
        </div>
      </TooltipGroup>
    </div>
  );
}

/**
 * **Marginalia's button: on or off, beside the radios** — `aria-pressed` with a
 * fixed name, the APG toggle (`PRESS` above says why never both a moving name
 * and `aria-pressed`). A press goes through the same `onActivate` door as a
 * mode, so the command bar and this button cannot mean different things; the
 * Reader turns it into a `?margin=` toggle.
 * docs/plans/261001i-annotations-column-beside-a-band-mode.md.
 */
function MarginToggle({
  m,
  on,
  onActivate,
  state,
}: {
  m: ModeUi;
  on: boolean;
  onActivate(next: Mode): void;
  state: string | undefined;
}) {
  return (
    <Tooltip
      placement="top"
      className="tip-soon"
      content={
        <ControlTip
          head={MODE_LABEL[m.mode]}
          state={state}
          what={MODE_CATALOG[m.mode].description}
          how={MODE_CATALOG[m.mode].how}
        />
      }
    >
      <button
        type="button"
        className={`dock-btn${on ? " on" : ""}`}
        data-mode={m.mode}
        aria-pressed={on}
        aria-label={MODE_LABEL[m.mode]}
        onClick={(e) => {
          onActivate(m.mode);
          /* As the radios: a real click leaves the keyboard to the article. */
          if (e.detail > 0) e.currentTarget.blur();
        }}
      >
        <ModeIcon mode={m.mode} />
        <span className={`dock-btn-label${m.keepLabel ? " always" : ""}`}>{MODE_LABEL[m.mode]}</span>
      </button>
    </Tooltip>
  );
}

/**
 * **The same modes, off the reading view** — the metadata
 * page, where there is no band to switch, so each button of the segment is a
 * link back to the article instead. Drawn in the segment's own frames since
 * 2026-10-04 (see inside); loose links with no frame before that.
 *
 * A component of its own since 2026-09-07, and it is the arm this bar keeps
 * forgetting. It has now twice been the half left behind: `keepLabel` was not
 * passed to it, so Plain's word survived every narrow window on the reading
 * view and vanished on the page you are most likely to be looking for the way
 * back from (GPT Sol); and it carried a `title` attribute while the segment
 * carried a card, so the same modes explained themselves one way here
 * and another there. Sitting next to `DockModes` rather than inline in `Dock`
 * is meant to make the pair visible enough that the next change to one is a
 * change to both. tests/dock-mode-tooltips.test.tsx checks the two arms
 * separately for exactly that reason.
 */
function DockModeLinks({
  slug,
  search,
  bar,
  marked,
  comments,
  moreLeads,
}: {
  slug: string;
  search: string;
  /** Already filtered and split, by `visibleModes` and `splitForMore` — what
   *  the segment is given, so the two arms cannot disagree about what is in
   *  the bar. */
  bar: DockBar;
  /** More leads the bands' frame — as `DockModes` is told. */
  moreLeads: boolean;
  marked?: ReadonlyMap<Mode, string> | undefined;
  /** The Comments link, after Marginalia in its frame, as `DockModes` draws it. */
  comments: ReactNode;
}) {
  /* **The segment's non-empty frames, and its lines between runs** — the same
     split `DockModes` makes (Plain; the bands; Marginalia), from the same
     list. Until 2026-10-04 these were loose links with no frame, and Greg
     asked why the bar looked different here (spya-qerga4). What differs is
     what a press does, not what the row is, so the row is drawn the same and
     dock-fit.css styles both arms with one set of `.dock-modes` selectors.

     **Links in plain `div`s: no radiogroup, no radio, nothing checked.** No
     mode is open on this page, so nothing here may say it is the selected one.
     docs/plans/261004h-metadata-page-bottom-bar-draws-the-same-frames-as-the-reading-view.md. */
  const modes = bar.drawn;
  const toggles = modes.filter((m) => m.mode === "marginalia");
  const exits = modes.filter((m) => m.mode !== "marginalia" && m.group === "exit");
  const bands = modes.filter((m) => m.mode !== "marginalia" && m.group !== "exit");
  const starts = groupStarts(bands);
  const frameStyle = (count: number) => ({ "--dock-frame-count": count }) as CSSProperties;
  function link(m: ModeUi, moreHome = false) {
    return (
      <DockLink
        key={m.mode}
        mode={m.mode}
        moreHome={moreHome}
        href={modeLinkHref(slug, search, m.mode)}
        current={false}
        icon={MODE_ICON[m.mode]}
        label={MODE_LABEL[m.mode]}
        className={`${marked?.has(m.mode) ? MARKED : ""}${starts.has(m.mode) ? " dock-group-start" : ""}`}
        keepLabel={m.keepLabel}
        /* **The same card the segment draws, plus where the press lands.** A
           reader who learned what Quotes costs by hovering it on the reading
           view should not meet a one-line OS box for it on the metadata page.
           The trailing clause on `what` is the only difference in the *words*.

           It is not the only difference in the behaviour, and that distinction
           is why `how` is written the way it is: this link navigates and arms
           nothing, where the segment's button calls `armActivationForMode`. So
           a card saying *"opening it runs a model pass"* would be false here —
           arriving at `?mode=glossary` from this link generates nothing
           (activation.ts § arriving is not a press). Four of them said
           that in first draft; the rule that replaced it is
           src/mode-catalog.ts § `how`, first bullet. GPT Sol, 2026-09-07.
           docs/plans/260907b-rich-tooltips-on-the-dock-modes.md. */
        hover={
          <ControlTip
            head={MODE_LABEL[m.mode]}
            state={marked?.get(m.mode)}
            what={`${MODE_CATALOG[m.mode].description} — back in the article itself`}
            how={MODE_CATALOG[m.mode].how}
          />
        }
      />
    );
  }
  return (
    <div className="dock-modes" style={{ "--dock-mode-count": drawnCount(bar) } as CSSProperties}>
      {/* **One group, so the framed controls scrub as one cluster.** Fourteen
          independent 300ms waits is what a row of tooltips feels like without
          it — Tooltip.tsx § grouping. Since 2026-10-08 this includes More and
          Comments as well as the modes; Metadata now stands alone after the
          segment (`Dock` § Metadata). */}
      <TooltipGroup delay={{ open: 300, close: 120 }} timeoutMs={400}>
        {exits.length > 0 && <div className="dock-frame" style={frameStyle(exits.length)}>{exits.map((m) => link(m))}</div>}
        {/* More in the same place as on the reading view — straight after
            Skim, or first where that is off a phone's edge
            (`bandsInOrder`) — and its items are these same links
            (`modeLinkHref`). Comments after Marginalia, as there. */}
        <div className="dock-frame" style={frameStyle(bands.length + moreCount(bar))}>
          {bandsInOrder(
            bands,
            moreLeads,
            link,
            <DockMore
              key="more"
              menu={bar.menu}
              marked={marked}
              pick={{ kind: "link", href: (m) => modeLinkHref(slug, search, m) }}
            />,
          )}
        </div>
        <div className="dock-frame" style={frameStyle(toggles.length + 1)}>
          {toggles.map((m) => link(m))}
          {comments}
        </div>
      </TooltipGroup>
    </div>
  );
}

/**
 * **Which controls in the mode segment are modes**: each carries `data-mode`
 * (the radios, Marginalia's toggle, the links arm's mode links). Since
 * 2026-10-08 the segment also holds More and Comments (plan 261008d), so
 * "a button inside `.dock-modes`" no longer means "a mode": dock-fit.css's
 * rung-2 rule and every test sweep over the modes select by this instead.
 */
export const MODE_ATTR = "data-mode";

/** The More button's word, and its accessible name on the rungs that drop the word. */
const MORE_LABEL = "More";

/**
 * **An open More menu, as a selector** — Radix writes `data-state` on the
 * trigger. The drawer's Escape handler asks this (`Dock`). narrow-window.css §
 * the guard asked the same selector from `:root` until 2026-10-29 to hold the
 * bar home on a phone, because the menu is portalled out of `.dock` and takes
 * focus with it; it reads `data-dock-more-open` now, which `DockMore` sets
 * from the `open` state that drives this attribute (root-flags.ts, plan
 * 261029k). tests/the-dock-hides-in-a-mode-beside-the-article.test.ts holds
 * the two together.
 */
export const MORE_OPEN = '.dock-more-trigger[data-state="open"]';

/**
 * **What picking an item under More does**, which differs by arm exactly as a
 * bar button does: on the reading view it opens the mode; off it, where there
 * is no band, it is the mode's link. A union rather than two optional props,
 * so an item cannot be given both or neither.
 */
type MorePick =
  | {
      kind: "open";
      open(mode: Mode): void;
      /** The mode the band is in, so the menu can mark it. */
      current: BandMode;
    }
  | { kind: "link"; href(mode: Mode): string };

/**
 * **The More button: the modes a reader needs less often, behind one button.**
 * Greg, 2026-10-06 (spya-dest8x), the whole of it on `ModeUi.more`:
 *
 * > And if you click on them, it sort of expands upwards to let them choose
 * > from those. And that way, it would indicate somehow that they aren't as
 * > important as the other modes like summary, structure, chat, learn, search,
 * > marginalia.
 *
 * docs/plans/261007c-bottom-bar-rises-in-on-first-load-and-a-more-button-gathers-the-lesser-modes.md.
 *
 * **Not a radio, but inside the radiogroup since 2026-10-08**, in the bands'
 * frame (`cutForMore`), because Greg asked for it *"just after the skim mode …
 * as part of that group, rather than out on their own"* (spya-mcs4gb), and
 * straight after Skim since 2026-10-18 (`MORE_AFTER`, spya-c0va9e) — or first in that frame where its place is off a phone's
 * edge (`bandsInOrder`, plan 261009c). It had a frame of its own after the radiogroup for a day
 * (261007c D6), kept out because a menu button is not one of *what the middle
 * column shows*. Between two radios in reading order, the DOM has to put it
 * inside; what it opens is a list of more of those choices, so the group's
 * name is still true of it. The options weighed are in
 * docs/plans/261008d-bottom-bar-groups-skim-and-more-join-structure-and-summary-comments-joins-marginalia.md § D2.
 *
 * **Never `.on`.** The open gathered mode is drawn in the bar as its own
 * checked radio (`splitForMore`), so this button never has to mean two things.
 *
 * **Radix `DropdownMenu`, portalled, `side="top"`** — sharing the shelf "⋯" menu's
 * look and finger handling (ShelfEntry.tsx § `ShelfActionsMenu`) through
 * menu.ts. Portalled because `.dock`
 * clips (`overflow-y: hidden`) and has a `transform`. Being outside `.dock`
 * is what three other things had to be told about:
 *
 * - the drawer's capture-phase Escape yields to it (`Dock`, `MORE_OPEN`);
 * - the tooltip card is shut while it is open, or both would stand over the
 *   same button — hovering does not end when the menu opens;
 * - a phone's hide-on-scroll rule holds the bar home under it
 *   (narrow-window.css § the guard).
 *
 * **A `.dock-btn` with a `.dock-btn-label`**, so every rung of the fit ladder
 * and the coarse pointer's 44px floor treat it as they treat its neighbours
 * with no rule of its own (dock-fit.css, narrow-window.css).
 *
 * Draws nothing when there is nothing gathered to list.
 */
function DockMore({
  menu,
  marked,
  pick,
}: {
  menu: readonly ModeUi[];
  marked?: ReadonlyMap<Mode, string> | undefined;
  pick: MorePick;
}) {
  const [open, setOpen] = useState(false);
  /* An open menu holds a narrow window's bar home: the menu is portalled out of
     `.dock` and takes focus with it, so `dock-focus` goes false the moment it
     opens (narrow-window.css § the guard). From this state, which is what puts
     `data-state="open"` on the trigger — and only while there is a trigger. */
  useRootFlag("dock-more-open", open && menu.length > 0);
  /* A finger that lands here at the start of a sideways scroll of the bar must
     not open the menu — menu.ts § `useFingerPressMenu`. */
  const finger = useFingerPressMenu(open, setOpen);
  /**
   * **Was the pick a real click?** Set by the item, read once as the menu
   * closes. Radix hands focus back to the trigger when a menu shuts, which is
   * right for a keyboard and for Escape — and wrong after a mouse pick, for
   * the reason every mode button here blurs itself after a click (`DockModes`
   * § the blur on click, Greg 2026-08-26): the reader has just opened a mode,
   * the arrows they press next are meant for the article, and a focused More
   * button would take ↓ and open its menu again. `detail` is 0 for a click
   * synthesised from Enter or Space.
   */
  const pickedByPointer = useRef(false);
  if (menu.length === 0) return null;
  const names = menu.map((m) => MODE_LABEL[m.mode]).join(", ");
  return (
    <>
      {/* **`modal={false}`**, where the shelf's menu takes Radix's default.
          This bar stays operable over its own drawer (`Dock` § there is
          deliberately no trap), and a modal menu would be the one thing in it
          that is not: it blocks every press outside itself, so a reader who
          opens More and then wants Chat presses twice. It also locks the
          page's scroll, which pads `body` by the scrollbar's width and moves
          whatever is pinned to the right-hand edge — this bar's own end
          (postmortem 261002a). Focus still moves into the list and back,
          Escape and a press outside still close it. */}
      <DropdownMenu.Root open={open} onOpenChange={setOpen} modal={false}>
        <Tooltip
          placement="top"
          className="tip-soon"
          /* Shut while the menu is open (GPT Sol, PR-3). `enabled`, not a
             conditional wrapper, which would remount the trigger and drop a
             keyboard reader's focus (Tooltip.tsx § `enabled`). */
          enabled={!open}
          content={
            <ControlTip
              head={MORE_LABEL}
              what={`The modes you will reach for less often: ${names}.`}
              how="Opens a list. Nothing is generated until you choose one."
            />
          }
        >
          <DropdownMenu.Trigger asChild {...finger}>
            <button
              type="button"
              className="dock-btn dock-more-trigger"
              /* Explicit, for the reason every button here gives: the fit
                 ladder hides the word. Radix names the menu from it too. */
              aria-label={MORE_LABEL}
            >
              <Ellipsis size={15} />
              <span className="dock-btn-label">{MORE_LABEL}</span>
            </button>
          </DropdownMenu.Trigger>
        </Tooltip>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            side="top"
            align="center"
            sideOffset={6}
            collisionPadding={10}
            onCloseAutoFocus={(e) => {
              if (!pickedByPointer.current) return;
              pickedByPointer.current = false;
              e.preventDefault();
            }}
            /* Five items with descriptions — and, for some visitors, a state
               sentence too — can be taller than a phone in landscape. Radix
               publishes the collision-aware room; use it as a ceiling and
               scroll the list so no mode leaves the viewport. */
            className={`dock-more-menu ${MENU_SURFACE} tw:max-h-[var(--radix-dropdown-menu-content-available-height)] tw:min-w-[13rem] tw:max-w-[min(22rem,calc(100vw-1.75rem))] tw:overflow-y-auto`}
          >
            {menu.map((m) => {
              const Icon = MODE_ICON[m.mode];
              const sentence = marked?.get(m.mode);
              const isCurrent = pick.kind === "open" && pick.current === m.mode;
              const inside = (
                <>
                  <Icon size={16} aria-hidden="true" className="tw:shrink-0" />
                  <span className="tw:flex tw:min-w-0 tw:flex-1 tw:flex-col">
                    <span>{MODE_LABEL[m.mode]}</span>
                    {/* **A visitor's sentence, in the item itself**, and first,
                        as on a bar button's card: it is the one line
                        explaining why the item is dimmed (visitor.ts §
                        `markedModes`). */}
                    {sentence && <span className="tw:text-xs tw:text-muted-foreground">{sentence}</span>}
                    {/* **What the mode is, in the item**, because an item has
                        no hover card and these five lost theirs by moving
                        here: the catalog's `description`, the card's first
                        paragraph and the line the command bar draws beside the
                        same name. The card's second paragraph (`how`) is on
                        the mode's own bar button once it is open. */}
                    <span className="tw:text-xs tw:text-muted-foreground">{MODE_CATALOG[m.mode].description}</span>
                  </span>
                  {isCurrent && <Check size={14} aria-hidden="true" className="tw:shrink-0 tw:text-highlight-text" />}
                </>
              );
              /* `MARKED`'s dimming, and not `disabled`, for the reason `MARKED`
                 gives: the item still opens the band that explains itself. */
              const className = `dock-more-item ${MENU_ITEM}${sentence ? ` ${MARKED}` : ""}`;
              return pick.kind === "link" ? (
                /* A real anchor, through `asChild`, so ⌘-click and "copy link
                   address" survive — the shelf menu's reason. The same href
                   the bar's own link for this mode has. */
                /* No `pickedByPointer` here: the pick leaves the page. */
                <DropdownMenu.Item key={m.mode} className={className} data-mode-label={MODE_LABEL[m.mode]} asChild>
                  <Link href={pick.href(m.mode)}>{inside}</Link>
                </DropdownMenu.Item>
              ) : (
                <DropdownMenu.Item
                  key={m.mode}
                  className={className}
                  data-mode-label={MODE_LABEL[m.mode]}
                  /* The mode the band is in, marked for a screen reader as
                     the tick marks it for the eye. The menu lists it rather
                     than dropping it so its contents do not shuffle (D3). */
                  aria-current={isCurrent ? "true" : undefined}
                  /* Runs before Radix's own click handler, which is what
                     selects — so the flag is set by the time the menu closes. */
                  onClick={(e) => {
                    pickedByPointer.current = e.detail > 0;
                  }}
                  onSelect={() => pick.open(m.mode)}
                >
                  {inside}
                </DropdownMenu.Item>
              );
            })}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </>
  );
}

/**
 * **The wordmark, and the way home**, at the left-hand end of the bar.
 *
 * Not `HomeLogo` rendered somewhere else: that component is `position: fixed`
 * in the top-left of the window, and a control carrying its own position cannot
 * be re-homed by being moved in the markup. What it shares is its *identity* —
 * the same glyph and the same white word — which is the thing
 * Greg's decision to move it turned on: the way home moves from the top-left
 * corner to the bottom-left as you go from the shelf into an article, and it is
 * survivable only because it still looks like itself.
 *
 * ## Three ways this says it is not a fourteenth mode
 *
 * The risk here is colour rather than position: in this bar `--highlight` means
 * *hovered or selected*, so an orange control beside the modes could read as one
 * of them. Fable's arbitration, 2026-09-06, and the answers are cheap:
 *
 *  - **Outside the `role="radiogroup"` entirely** — a sibling of `.dock-modes`,
 *    never a child, so a screen reader is never told it is one of a set. That
 *    frame is also the sighted half of the same claim: the hairline box says
 *    *these are the things the document can be*, and this is outside it.
 *  - **A `Link`, never `aria-checked`, never `.dock-btn.on`.** And **no
 *    `aria-current="page"`**, which `DockLink` does carry: this is not a link to
 *    the page you are on, it is the way off it.
 *  - **`.dock-home`, not `.dock-btn`**, so it does not inherit
 *    `.dock-btn:hover { background: var(--panel) }`. A wash in this bar means
 *    hovered-or-selected, and that is the one thing that would make it look like
 *    a mode. It still hovers — by opacity, the way `.logo-home` does.
 *
 * The glyph helps too, for free: it is an image where every mode is a lucide
 * icon, so it is already a different species. If a screenshot at the last rung
 * still reads as fourteen glyphs, the fix is a hairline `border-right` on this
 * element rather than a divider of its own.
 *
 * ## The word, and which mechanism takes it away
 *
 * In a `dock-btn-label`, so § the bar's fit ladder decides when the brand is
 * affordable — the same rule as every other word in the row, rather than a
 * second mechanism. It is the first word the ladder takes (rung 1, with
 * Feedback's), because these two pay least.
 *
 * **Deliberately not `.logo-text`**, which is what `HomeLogo` wraps its letters
 * in: that class is hidden by the 731px query, which would be a second and
 * invisible authority over a word the ladder is supposed to own. The
 * `.logo-letter` spans inside are kept, because they are what the original
 * app's CSS-only logo animations key on, and **since 2026-09-07 that is no
 * longer a bet on the future**: `useLogoAnimation` is spread onto this link
 * exactly as it is onto `HomeLogo`'s, so hovering or long-pressing either copy
 * runs the same random animation from src/web/styles/logo-animations.css.
 *
 * That stylesheet is written against `.logo-letter` and `.logo-image` and
 * **never against `.logo-text`**, which is the whole reason it can be one file
 * serving both copies — docs/project/design-logo.md § Two mount points. A rule
 * added there that reaches for `.logo-text` works in the corner and silently
 * does nothing here.
 */
function DockHome({ knownSignedOut }: { knownSignedOut: boolean }) {
  const anim = useLogoAnimation();
  const link = (
    <Link
      href={LIBRARY_HREF}
      className={cn("logo", "dock-home", anim.className)}
      {...anim.handlers}
      /* Explicit, for the reason `DockLink` gives: the ladder hides the visible
         word, and an accessible name computed from the text would go with it —
         leaving `title`, which is the long sentence rather than the name. */
      aria-label="Spideryarn"
    >
      {/* `alt=""` and not "Spideryarn": the wordmark beside it already says the
          name, and a screen reader reading it twice is how a decorative image
          becomes noise. HomeLogo.tsx says the same in the corner. */}
      <LogoMark />
      {/* `.dock-btn-label` is this copy's own wrapper — the bar's fit ladder
          hides it — and the letters inside are the shared ones
          (LogoGlyphs.tsx). `lettersDrawn` still sees them hidden when the
          ladder takes the word, which is what 260915c was about. */}
      <span className="dock-btn-label">
        <LogoLetters />
      </span>
    </Link>
  );
  /* **Its own `Tooltip`, in no group**, unlike the four at the other end of the
     bar. There is a whole radiogroup of modes between this and the nearest
     other card, so there is no scrub from one to the next to make instant —
     grouping it would buy a reader nothing and would say these two ends of the
     row were one run of controls.

     The copy is here rather than in `NOT_A_MODE` above, and the difference is
     the number of call sites rather than the kind of button: each of those
     three is read by *two* arms of the bar, which is the only reason they are a
     table. This one is read here. */
  return (
    <Tooltip
      placement="top"
      className="tip-soon"
      content={
        <ControlTip
          head="Spideryarn"
          /* **A stranger has no shelf**, and telling them to go back to one is
             the exact shape of the bug this week's other change fixed: a
             sentence true for the owner, read out to a visitor, on a button the
             visitor can see. Signed out, `/` is the landing page (App.tsx § the
             signed-out routes), so that is what this says.

             **`loaded && !signedIn`, never the bare `signedIn`.** The store's
             opening snapshot is `{loaded: false, signedIn: false}`
             (experimental-store.ts § `base`), so until its auth callback lands
             a signed-in reader reads as signed out — the frame
             tests/dock-corner-controls.test.tsx already documents, where
             `useSession` knows the reader before this store does. A bare
             boolean here would tell an owner they have no library, which is the
             same false sentence as the one this exists to prevent, aimed the
             other way. So the prop is named for the question it answers, and
             *unknown* falls to the owner's sentence: a stranger's window is one
             callback long, and the store then says `{loaded: true, signedIn:
             false}` outright. GPT Sol, 2026-09-08.

             **It varies `what` rather than adding a `state`**, which was the
             first draft and was the wrong slot twice over. `state` is for a
             reader asking why the control looks the way it does (Tooltip.tsx §
             `ControlTip`), and this one looks identical to both readers — what
             differs is where it goes, which is the description. And a `state`
             sits *above* the description, so *"…rather than to a library of
             your own"* landed over *"Back to your library"*: a denial, then
             the thing denied.

             **No quantifier**, either. *Every article you have added* was also
             in that draft and is false: the shelf keeps archived pieces behind
             a *Show archived* toggle (Library.tsx § archived). */
          what={
            knownSignedOut
              ? "Back to Spideryarn's front page — signed out, there is no library to return to"
              : "Back to your library — the articles you have added"
          }
          /* Two things a reader cannot get from the wordmark. It is *only* a
             link, which is worth saying in a bar where six buttons start a
             model call on the way in. And leaving is cheap to undo, because
             `?mode=` is `history: "push"` (params.ts, and activation.ts § Back
             or Forward walks through mode entries) — so Back is not merely the
             article again, it is the mode you were in.

             Deliberately not *nothing is lost*, which was the first draft. A
             comment half-typed into the drawer is lost, and a sentence that
             sweeps that up to make a tidier promise is how the last six of
             these went wrong. */
          /* **Not *it is a link and nothing else***, which was the draft and is
             false: holding this button down plays a logo animation and
             suppresses the navigation (logo-animation.ts § the long press).
             The load-bearing claim was only ever about cost, so that is all it
             claims now. GPT Sol, 2026-09-08. */
          how="Following it makes no model call and spends nothing. The mode you are in is part of this article's address, so Back returns you to the mode you left rather than to the article at large."
        />
      }
    >
      {link}
    </Tooltip>
  );
}

/**
 * **The bar's Feedback trigger, and the gate on it.**
 *
 * A wrapper around one line of markup, and the reason it is a component is the
 * gate rather than the markup: `VisitorDock` in PublicPages.tsx mounts a bar
 * for a signed-out stranger, and `FeedbackTrigger` has no gate of its own by
 * design — the rule that decides who may file a report is one line in App.tsx,
 * next to the gate that decides everything else about being signed in
 * (FeedbackButton.tsx § Who sees it). Drawn unconditionally in this bar it
 * would hand a stranger a button whose `POST /api/feedback` can only answer
 * 401. GPT Sol, G2.
 *
 * **`experimental.signedIn`, not a new prop**, for the reason § the
 * `experimental` prop gives at length: that field comes from the store, which
 * knows the session, so it has one answer on every page — where a prop is
 * something four mount sites can forget, and a control present on one page of
 * an article and gone on the next is the failure the deleted `signedIn` prop
 * actually caused.
 *
 * The trigger *also* renders nothing when it finds no `FeedbackHost` above it,
 * which for a signed-out reader it does not — so on every page the router can
 * produce these two agree, and a test walking the routes cannot tell them
 * apart. That was measured: deleting this gate left the whole route walk green.
 * They are kept as a pair because they answer different questions, and
 * tests/dock-corner-controls.test.tsx § the bar's Feedback trigger is gated on
 * its own is what stops this one becoming a line nothing has an opinion about.
 */
function DockFeedback({ signedIn }: { signedIn: boolean }) {
  if (!signedIn) return null;
  return <FeedbackTrigger variant="dock" />;
}

/**
 * **The command bar's button — the fifth kind of button in this bar, and it
 * says so in ARIA.**
 *
 * `DockLink` navigates and says `aria-current="page"`; `DockTab` opens a drawer
 * and says `aria-expanded`; `DockModes` is a radiogroup and says
 * `aria-checked`; `DockExperimentalSwitch` is a toggle and says
 * `aria-pressed`. This one **opens a modal dialog**, which is
 * `aria-haspopup="dialog"` and none of the other four. `aria-expanded` would be
 * the near miss: it says a thing rises out of this control and stays part of
 * the page, and a `showModal()` dialog makes the page inert instead.
 *
 * ## Three ways it says it is not a fifteenth mode
 *
 * The same three `DockHome` makes at the other end of the row, for the same
 * reason — it sits *beside* the modes, where being mistaken for one is the
 * cheap failure:
 *
 *  - **Outside the `role="radiogroup"`** — a sibling of `.dock-modes`, never a
 *    child, so a screen reader is never told it is one of a set. The hairline
 *    frame is the sighted half of the same claim.
 *  - **None of `aria-checked`, `aria-current` or `aria-pressed`.** It is not
 *    one of a set, it is not the page you are on, and it is not a toggle: it is
 *    the same press every time and the state it produces is a dialog.
 *  - **Never `.dock-btn.on`.** A wash in this bar means hovered-or-selected,
 *    and this button is never selected — the dialog it opens is not a state the
 *    bar is in.
 *
 * ## The glyph is `Command`, not a magnifier
 *
 * `Search` is taken, and taken by a *mode* — the one that searches the article
 * — three inches to the left in the same row. Two magnifiers side by side, one
 * of which finds words in the piece and one of which opens modes, is the exact
 * confusion this glyph exists to avoid, and `SearchCode` is the same magnifier
 * with brackets on it. `Command` (⌘) is what a command palette is drawn as
 * nearly everywhere a reader will have met one, and it is a different shape
 * from every other icon in this bar rather than a variation on one of them.
 *
 * Its weakness, recorded rather than argued away: ⌘ is a Mac key, and this
 * button matters most on a phone, where there is no such key and no keyboard
 * shortcut at all. The word beside it is what carries the meaning there — which
 * is why the label is `Commands` (what the button opens) rather than `⌘K` (how
 * else to open it), and why the chord is in the hover sentence and not in the
 * name.
 */
function DockCommands({
  isVisitor,
  onOpen,
}: {
  /**
   * **A visitor gets no command bar**, and this is a capability gate rather
   * than a tidiness one. A visitor reading somebody else's shared document may
   * press the mode buttons they are given, and what stops those buying anything
   * is `POLICY` in visitor.ts plus the band's own guards — a seam that has been
   * reasoned about one control at a time. A second, faster door into the same
   * activations is not something to add to that seam on the way past, and v1
   * was never asked to: the bar is for the reader who owns the piece.
   * tests/public-network-trace.test.tsx holds both halves — no text box at all
   * for a visitor, and nothing a visitor can press that spends.
   */
  isVisitor: boolean;
  onOpen(): void;
}) {
  if (isVisitor) return null;
  return (
    <Tooltip
      placement="top"
      className="tip-soon"
      content={
        <ControlTip
          head="Commands"
          /* The chord belongs here and nowhere else: § The glyph is `Command`
             above argues the label should be what the button opens rather than
             how else to open it, which leaves the card as the only surface that
             can carry ⌘K.

             **And it reaches nobody on a phone**, which the first draft of this
             comment claimed as a gain over the `title` it replaced. It is not.
             An uncontrolled card opens on hover, and the tap that would open it
             is the tap that opens the dialog — reading one on a touch device
             needs the controlled variant and a *tap again* hint, which the
             spine has and this does not (Tooltip.tsx § Take the open state
             over). So the chord is taught only where a keyboard is, which is
             also the only place it works. GPT Sol, 2026-09-08. */
          /* *A mode, a page or a name* rather than *a mode's name*, since
             2026-09-08: Greg asked for Library, Profile, Feedback, Metadata,
             Tweets and the rest, so a sentence that offers only modes now
             hides two thirds of what the box does (260908e). The three words
             are the three kinds of row `Command` has and no more — this card
             names what you can type, not a list to keep in step. */
          what="Type the name of a mode, a page or a thing to do, and press Enter — or ⌘K / Ctrl-K, which opens the same box"
          /* The unguessable half is that this is not a shortcut in the sense of
             a cheaper route. `CommandBar` § the four product calls, answer 1:
             a mode row's Enter opens it *exactly as pressing its Dock button
             does — same activation, same generate-on-open, same cost*. The
             honest thing to say about a second door is that it is a door and
             not a discount.

             **The `generates` marker is the command bar's alone**, and the
             first draft of this sentence said the bar's own buttons carried it
             too. They do not: `GENERATES_MARKER` is drawn in one place
             (CommandBar.tsx), and no button in this row shows on its face
             whether pressing it spends — only its card says so.

             ***May* start, not starts.** `modeGenerates` is the static
             `MODE_TARGET[mode].kind !== "none"`, and its own docblock says it
             **over-warns** on purpose: open Glossary on an article whose
             glossary was built last week and nothing is spent while the row
             still says `generates`. Describing the marker as more certain than
             the marker is would be this card contradicting the thing it is
             describing. GPT Sol, 2026-09-08.

             **It no longer names what else is in there, and that is the
             change of 2026-09-08.** *Modes and the Changelog* was accurate for
             a day and named one extra row; Greg then added six more by name and
             left "a few more" to us (260908e), and a card that lists them is a
             card that goes stale the next time the list moves — which is this
             feature's own recurring failure, twice in two days. So the sentence
             says the **shape** of what is there (this article's other pages,
             and the app's) and lets the box itself be the list. That also
             retires `CHANGELOG_LABEL`'s appearance here, which existed to keep
             one row's wording in step with `router.ts`. */
          how="A row opens its mode exactly as pressing that button here does: the same run, at the same cost. Beside the modes it offers this article's other pages and the app's own, and it marks the rows that *may* start a model call with the word “generates” — which no button here shows on its face."
        />
      }
    >
      <button
        type="button"
        className="dock-btn dock-commands"
        /* Not `aria-expanded` — see the docblock. The dialog makes the rest of
           the page inert; it does not rise out of this control. */
        aria-haspopup="dialog"
        /* **No `title`**, for the reason `DockLink` gives at length: beside a
           card it is not a fallback but a race, the OS box arriving a second
           later with a shorter version of the same sentence. */
        /* Explicit, for the reason every other button in this bar gives: the
           visible word is dropped by § the bar's fit ladder on a narrow window,
           and a name computed from the text would go with it. */
        aria-label="Commands"
        onClick={onOpen}
      >
        <Command size={15} />
        <span className="dock-btn-label">Commands</span>
      </button>
    </Tooltip>
  );
}

/**
 * **The command bar itself, under the same gate as its button.**
 *
 * A wrapper around one element, and the reason it is a component is the gate
 * rather than the markup — exactly as `DockFeedback` above. It also does the
 * `ModeUi[]` → `Mode[]` narrowing in one place, so `CommandBar` never learns
 * that a Dock row is a thing with an icon on it.
 *
 * It renders outside `.dock` in the markup, and that is worth a line: a
 * `<dialog>` opened with `showModal()` paints in the top layer, so its position
 * in the tree is irrelevant to what the reader sees — but the bar scrolls
 * horizontally on a phone, and a child of a scroll container is a thing
 * somebody will one day try to clip.
 */
function DockCommandBar({
  isVisitor,
  modes,
  activateMode,
  activateSubMode,
  experimental,
  diagram,
  article,
  openComments,
  bar,
}: {
  /** Owners only — `DockCommands` above carries the reasoning. */
  isVisitor: boolean;
  modes: readonly ModeUi[];
  activateMode(next: Mode): void;
  activateSubMode(sub: SubMode): void;
  experimental: CommandBarExperimental;
  diagram: DiagramKind;
  /**
   * **Which article the bar's Metadata row (and, until 2026-09-29, the thread's row) is about**, since
   * 2026-09-08 — the same `slug` and carried `search` the Dock's own links to
   * those two pages are built from, handed over rather than recomputed.
   */
  article: CommandBarArticle;
  /**
   * **Opening the Comments drawer**, bound to its panel here so that
   * `CommandBar` never learns a drawer has more than one side. Absent where
   * there is no drawer — the metadata page, since the bar was drawn there on
   * 2026-09-30; the reading view always passes one (Reader.tsx).
   */
  openComments: (() => void) | undefined;
  bar: { open: boolean; show(): void; hide(): void };
}) {
  if (isVisitor) return null;
  return (
    <CommandBar
      modes={modes.map((m) => m.mode)}
      activateMode={activateMode}
      activateSubMode={activateSubMode}
      experimental={experimental}
      diagram={diagram}
      article={article}
      openComments={openComments}
      open={bar.open}
      onOpen={bar.show}
      onClose={bar.hide}
    />
  );
}

/**
 * **Help, in every bar: the owner's and a visitor's, on the reading view and
 * on the Metadata page.**
 *
 * It was on every bar from 2026-10-02: Greg asked for more (i) icons
 * explaining the interface (SPIDERYARN-READING2-85), and GPT Sol's plan review
 * turned that into one labelled link here rather than new glyphs in the spine
 * (docs/plans/261002b-help-page.md § After GPT Sol's plan review, R5). Then
 * Greg, 2026-10-04 (spya-dev7pf):
 *
 * > We don't need to show the help icon in the bottom bar of reading view. …
 * > I'm trying to avoid cluttering that bottom bar, but of course we also want
 * > to make sure that if people need help, they can get to it.
 *
 * So from 2026-10-04 it was drawn on a visitor's bar only: gone wherever the
 * command bar is, whose Help row opens the same page (`helpRow` in
 * CommandBar.tsx), and kept for a visitor, who has no command bar
 * (`DockCommands`, `DockCommandBar`) —
 * docs/plans/261004j-bottom-bar-citations-and-glossary-one-left-and-help-leaves-the-bar.md.
 * Then Greg, 2026-10-06 (spya-ucftjt):
 *
 * > I think in a previous message I suggested that you hide the help icon from
 * > the bottom bar. I'm second guessing that. Maybe it does make sense to keep
 * > it down there towards the bottom right.
 *
 * So it is back on every bar from 2026-10-07, with no gate —
 * docs/plans/261007e-help-back-in-the-bar-and-help-as-markdown-pages-by-mode-and-theme-with-reader-guides.md.
 * The command bar's Help row stays, and so does *More in Help →* at the end
 * of a mode's (i) (BandAbout.tsx); for a visitor in Plain, on the Metadata
 * page, in a mode that is not shared (`VisitorBand`) or in a band that failed,
 * this link is still the only way to Help from the page.
 *
 * **At the app end of the row**, just before Feedback, because Help is about
 * the app rather than about this article, and the two are the conventional
 * pair — *how does this work* and *this does not work*.
 *
 * **Contextual**: `href` is `helpHrefFor`'s, the page of Help for the mode the band
 * is in, or the reading view's in Plain and off the reading view. A real link
 * in the same tab, so Back returns to the article with its address, mode and
 * place intact, and ⌘-click opens Help beside it.
 *
 * `dock-help` is so the fit ladder can drop its word on the first rung, with
 * the wordmark's and Feedback's (styles/dock-fit.css § the bar's fit ladder).
 *
 * A component of its own rather than more JSX in `Dock`, which is at Biome's
 * cognitive-complexity ceiling; it also keeps this history out of that
 * function.
 */
function DockHelp({ href }: { href: string }) {
  return (
    <DockLink
      href={href}
      current={false}
      icon={LifeBuoy}
      label="Help"
      className="dock-help"
      hover={<ControlTip head="Help" what={NOT_A_MODE.help.what} how={NOT_A_MODE.help.how} />}
    />
  );
}

/**
 * A bar button that goes somewhere.
 *
 * `aria-current="page"` and not `aria-expanded`: this opens no drawer, and
 * saying it does would announce a state that never changes. No chevron either —
 * the `▾` on a drawer trigger promises something will rise out of the bar.
 */
function DockLink({
  href,
  current,
  icon: Icon,
  label,
  hover,
  className = "",
  keepLabel,
  mode,
  moreHome,
}: {
  href: string;
  current: boolean;
  icon: typeof Info;
  label: string;
  /**
   * **The card this link explains itself with**, and it is required because
   * every caller has one.
   *
   * This was a union — `{kind:"card"}` or `{kind:"title"}` — for one day. The
   * `title` arm was a **debt marked in the type** rather than a choice, and it
   * named its own three callers: Comments, the thread and Metadata, the buttons in
   * this bar that are not modes. They took cards on 2026-09-07 (`NOT_A_MODE`
   * above) and the arm went with them, because a discriminant with nothing on
   * one side of it is a shape the next author has to read before finding out it
   * decides nothing.
   *
   * A card is what this app means by a tooltip — styled, instant in a group,
   * and reachable by focus. A `title` is the OS's box: about a second's wait,
   * unstyleable, truncated at the OS's idea of a line, and absent entirely on a
   * touch device (docs/project/tooltips.md § A `title` attribute is not a small
   * version of this).
   *
   * **Not *and by a finger***, which this said until 2026-09-08 and which is
   * true only of the controlled variant. These cards are uncontrolled: the tap
   * that would reveal one is the tap that presses the button, so on a phone a
   * card is no more readable than the `title` was. The gain over a `title` is
   * real everywhere else, and it is not that. GPT Sol.
   *
   * No button in this row carries a `title` now. `DockHome` and `DockCommands`
   * were the last two and took cards on 2026-09-08; neither comes through here.
   */
  hover: ReactNode;
  /** Extra classes — `MARKED` for a mode a visitor cannot have, and
   *  `dock-group-start` on a mode link that begins a run. */
  className?: string | undefined;
  /**
   * Keep this label on every rung of § the bar's fit ladder — `keepLabel` in
   * `MODES_UI`, which is Plain, the way out.
   *
   * It only reaches here off the reading view, where the framed controls are
   * links rather than buttons. Passing it was missed until GPT Sol
   * found it: the word survived every narrow window on the reading view and
   * vanished on the metadata page, which is the page you are *most* likely to
   * be looking for the way back from.
   */
  keepLabel?: true | undefined;
  /** The mode this link opens, as `data-mode` — `MODE_ATTR`. Absent on the
   *  links that are not modes (Comments, Metadata). */
  mode?: Mode | undefined;
  /** The row More's home follows — `MORE_HOME_ATTR`; `bandsInOrder`. */
  moreHome?: boolean | undefined;
}) {
  const link = (
    <Link
      href={href}
      className={`dock-btn${current ? " on" : ""}${className ? ` ${className}` : ""}`}
      aria-current={current ? "page" : undefined}
      data-mode={mode}
      {...moreHomeAttr(moreHome === true)}
      /* **No `title` here, and its absence is asserted rather than assumed.** A
         `title` beside a card is not a fallback, it is a race: the OS box
         appears over our panel a second later, saying a shorter version of the
         same thing. Five test files assert the absence of this attribute for
         that reason (docs/project/tooltips.md), and this component is covered
         by tests/dock-mode-tooltips.test.tsx — the modes in both arms, and the
         three buttons that are not modes since 2026-09-07. */
      /* Explicit, for the reason DockModes gives: § the bar's fit ladder hides
         the visible label, and an accessible name computed from the text would go
         with it. Not hypothetical since 2026-08-27: these three lose their
         labels on the last rung too, not just the modes.

         There used to be a `title` here to fall back on, and it was the wrong
         thing to fall back on — a whole sentence read out where a name is
         wanted. It is gone, so this attribute is the accessible name outright.
         It is also what keeps the card honest: the tooltip is the trigger's
         *description* (`useRole` wires `aria-describedby`), never its name, so
         a link with a card and no `aria-label` would be an anonymous icon on
         every width where the ladder has taken the word. */
      aria-label={label}
    >
      <Icon size={15} />
      {/* Same class the modes segment gives its label, so § the bar's fit ladder
          can drop all eighteen of the bar's labels with one rule rather than with
          one rule and a bare-element selector that would break the moment
          somebody wrapped the text. The name is still announced: the explicit
          `aria-label` above is the accessible name on both of these, and the
          long hover sentence is the card. A comment here used to name `title` as
          the accessible name — it was the fallback before the `aria-label` was
          added, and it stopped being true then; there is no `title` on these at
          all since 2026-09-07. GPT Sol. */}
      <span className={`dock-btn-label${keepLabel ? " always" : ""}`}>{label}</span>
    </Link>
  );
  /* **`Link` is the one trigger in this app that is not a host element**, and
     it works because React 19 hands a function component its `ref` as an
     ordinary prop and `Link` both names it and spreads its rest props onto the
     `<a>`. `useHover` puts a native `mouseenter` on whatever node the ref gave
     it, so a trigger that swallowed the ref would open nothing at all, with no
     error and nothing visibly different from before the tooltip was added —
     docs/project/tooltips.md § Five things, point 5, and
     tests/tooltip-on-link.test.tsx, whose third case is that failure.

     `placement="top"` because the bar is at the foot of the window; there is
     always room above it, so nothing here needs `keepSide` the way a chip at
     the edge of the diagram panel does. */
  return (
    <Tooltip placement="top" className="tip-soon" content={hover}>
      {link}
    </Tooltip>
  );
}

/**
 * **The chip in the Comments button** — how many, or that one did not save.
 *
 * Its own component rather than a ternary in the JSX, for the reason
 * `fitSignature` gives one screen up: `Dock` is over Biome's
 * cognitive-complexity ceiling already, and this stage arrived with two more
 * branches for it. It is also the honest shape — the slot holds one of three
 * things and this is the function that says which.
 *
 * **A mark instead of a number, never beside it.** The row is measured to the
 * pixel (§ the bar's fit ladder) and a second chip here would push a label off
 * on a width nobody tested. Which comment is unsaved is a question the drawer
 * answers; this only has to say *go and look*. `fitSignature` sees the swap, or
 * the row keeps the rung it was measured for.
 *
 * **`aria-hidden` on the mark, and that is not it being hidden.** The words are
 * on the button as `note` (§ the Comments button), so announcing the glyph too
 * would read it out twice. The mark is one of three carriers: this for a
 * sighted reader, the `sr-only` description for a screen reader, and the
 * sentence at the top of the drawer this button opens — which is the only one a
 * finger can reach, since a hover card is unreachable by touch and may never be
 * the only place a fact lives (docs/project/tooltips.md).
 */
function CommentsChip({
  count,
  pending,
  failed,
}: {
  /**
   * How many rows the drawer holds — comments and asked questions both, so the
   * number matches the list it opens. `null` for a visitor.
   */
  count: number | null;
  pending: number;
  failed: boolean;
}) {
  if (failed) {
    return (
      <span className="dock-count failed" aria-hidden="true">
        !
      </span>
    );
  }
  /* No count for a visitor — there is nothing to count, and a `0` would read as
     "you have none" rather than "these are not yours". Nor for an owner with
     none, for the same reason in the other direction. */
  if (count === null || count === 0) return null;
  return <span className={`dock-count${pending ? " pending" : ""}`}>{count}</span>;
}

function DockTab({
  panel,
  current,
  onPanel,
  icon: Icon,
  label,
  note,
  hover,
  className = "",
  children,
}: {
  panel: Panel;
  current: Panel | null;
  onPanel(next: Panel | null): void;
  icon: typeof Info;
  label: string;
  /**
   * **What this button is saying right now, for a screen reader** — as a
   * *description*, never as part of the name.
   *
   * The same arrangement as § the switch itself, and for the reason written out
   * there: the APG allows a moving accessible name **or** a fixed one with the
   * state carried separately, not both, and a name that changed under a reader
   * would change the control's identity mid-session — which also breaks driving
   * the bar by voice. So `aria-label` stays `label` and this goes in an
   * `sr-only` node the button points `aria-describedby` at.
   *
   * **Not the only carrier**, ever: the caller draws something visible as well.
   * Today its one use is a comment write that failed (§ the Comments button),
   * which is also a red mark and a sentence in the drawer.
   *
   * **It does not cost the card its description**, and an earlier version of
   * this comment claimed the opposite — that floating-ui takes
   * `aria-describedby` while the card is open. It is the other way round:
   * `mergeProps` applies the child's props *last*, so this attribute would have
   * overwritten the card's id in every state, including the ordinary one where
   * there is no note, because React puts the key in `props` even for
   * `undefined`. `Tooltip` now joins the two ids rather than letting either win
   * — Tooltip.tsx § a trigger that already describes itself. GPT Sol found it
   * in the built code, 2026-09-08.
   */
  note?: string | undefined;
  /**
   * **The card, same as `DockLink` above**, and a card rather than the `title`
   * string this took until 2026-09-07.
   *
   * One caller, Comments — but Comments is *two* buttons, this one on the
   * reading view and a `DockLink` everywhere else, and the pair had drifted
   * before: the drawer's own visitor notice was retired on 2026-09-04 and this
   * button went on saying half of it. `NOT_A_MODE` is now the one copy both
   * arms read, which is the only arrangement that cannot drift again.
   */
  hover: ReactNode;
  /** Extra classes — today, `MARKED` for the drawer a visitor cannot fill. */
  className?: string | undefined;
  children?: ReactNode;
}) {
  const on = current === panel;
  const noteId = useId();
  return (
    /* `placement="top"` for the reason `DockLink` gives: this bar is at the
       foot of the window, so there is always room above it. The button is a
       host element, so unlike `Link` there is no ref to lose here. */
    <Tooltip placement="top" className="tip-soon" content={hover}>
      <button
        type="button"
        className={`dock-btn${on ? " on" : ""}${className ? ` ${className}` : ""}`}
        // This button opens a drawer, so `aria-expanded` is the honest
        // relationship — not `aria-pressed`, which would say these are toggles in
        // a set, and not a tab role, which would promise arrow-key traversal we
        // deliberately do not implement (the arrows belong to the article — see
        // keynav.ts). The bar's *other* buttons navigate, and say so differently:
        // DockLink above.
        aria-expanded={on}
        /* No `title`: the card above is the description now, and the OS box
           beside it would be a race rather than a fallback — `DockLink`'s
           render carries the whole note. */
        // Explicit for the same reason as DockLink above — the visible label is
        // hidden on a narrow window, and the card is the trigger's *description*
        // (`useRole` wires `aria-describedby`) rather than its name.
        aria-label={label}
        /* Only when there is one: an `aria-describedby` pointing at an element
           that is not rendered is a dangling reference, which some screen
           readers announce as nothing and others as the id. */
        aria-describedby={note ? noteId : undefined}
        onClick={() => onPanel(on ? null : panel)}
      >
        {/* The state, where it does not fight the name — `note` above. */}
        {note && (
          <span id={noteId} className="sr-only">
            {note}
          </span>
        )}
        <Icon size={15} />
        {/* Same class the modes segment gives its label, so § the bar's fit ladder
            can drop all eighteen of the bar's labels with one rule rather than with
            one rule and a bare-element selector that would break the moment
            somebody wrapped the text. The name is still announced: the explicit
            `aria-label` above is the accessible name on both of these, and the
            long hover sentence is the card. A comment here used to name `title`
            as the accessible name — it was the fallback before the `aria-label`
            was added, and it stopped being true then. GPT Sol. */}
        <span className="dock-btn-label">{label}</span>
        {children}
        <ChevronUp className={`dock-chev${on ? " open" : ""}`} size={12} />
      </button>
    </Tooltip>
  );
}

/**
 * **The experimental-features switch, at the end of the bar.**
 *
 * The bar's fourth kind of button, and it is its own component for the reason
 * the other three are: what a button *is* decides which ARIA state it carries,
 * and a flag on `DockTab` would have been one component claiming to be two
 * things. `DockLink` navigates and says `aria-current`; `DockTab` opens a
 * drawer and says `aria-expanded`; `DockModes` is a radiogroup and says
 * `aria-checked`. This one is a **toggle** and says `aria-pressed` — not
 * `aria-checked`, which would put it in the modes' set, and it is not one of
 * the modes: it decides how many of them there are.
 *
 * ## Four things it must not do, and the fifth it must
 *
 * **It must not move the setting before we have an answer.** A switch drawn
 * from a default lets a reader send *off* over an *on* nobody had read yet — a
 * setting silently reset by looking at the page it lives on. `waiting` and
 * `saving` are inert for that reason.
 *
 * **It must not swallow a failure.** A dead or lying switch is worse than no
 * switch, and the store exposes `loadError`, `error` and `stale` precisely so a
 * control can draw them. `toggleVariant` is the whole rule; `SWITCH_STATE` is
 * what each one says out loud.
 *
 * **It must not be a dead end.** Every state a reader can land in has a press
 * that does something, or is about to resolve on its own. `stale` was the one
 * that failed this: inert, over a cached answer, with nothing anywhere that
 * asks again when the network comes back. `PRESS` is the fix and the reasoning.
 *
 * **A failure must not be visible only on hover.** The tooltip is the long
 * explanation, never the message: a broken switch draws a warning triangle
 * beside the flask, and the same sentence is in the button's `sr-only`
 * description. NN/G's rule, and the same one the `marked` prop above is written
 * around.
 *
 * **And the inert states must still be hoverable**, which is why this uses
 * `aria-disabled` and a guarded handler rather than the `disabled` attribute. A
 * `disabled` button fires no pointer events in Chrome and takes no focus, so
 * the tooltip explaining *why it will not move* would be unreachable in exactly
 * the states that need explaining. dock.css § `.dock-btn.soon` was written
 * for this argument and this is its first user.
 *
 * Greg asked for it mid-run, 2026-09-03: *"show a button at the end of the bar
 * to enable 'Experimental Features' for logged-in users with tooltip to explain
 * what this does."* docs/plans/260903c-… § stage 3.
 */
function DockExperimentalSwitch({
  setting,
  variant,
}: {
  setting: DockExperimental;
  variant: ExperimentalVariant;
}) {
  const press = PRESS[variant];
  /* The three states with something wrong to show. Kept as one name because two
     things key on it: the warning marker and `aria-invalid`. */
  const broken =
    variant === "load-failed" || variant === "save-failed" || variant === "save-failed-waiting";
  const state = SWITCH_STATE[variant](setting.on);
  /* Saving cannot accept another press, but it is still a toggle whose current
     value is known. `aria-disabled` reports the temporary unavailability;
     removing `aria-pressed` would instead change its role to a command button
     while the drawn knob continues to report the value. */
  const pressed = press === "toggle" || variant === "saving" ? setting.on : undefined;
  /* The state sentence is *described by* rather than named — see `aria-label`
     below for the APG rule that forces the split, and `PRESS` for why. */
  const stateId = useId();
  return (
    <Tooltip
      placement="top"
      className="tip-soon"
      content={
        <ControlTip
          head={EXPERIMENTAL_NAME}
          state={state}
          what={EXPERIMENTAL_WHAT}
          how={EXPERIMENTAL_HOW}
        />
      }
    >
      <button
        type="button"
        /* `dock-experimental` styles nothing. It is how a test and a browser
           pass find this one button among eighteen that are all `dock-btn` —
           the alternative is matching on the label, which is copy and is allowed
           to change.

           **Never `.on`.** That is the bar's *selected* look — wash, top rule,
           orange ink — and this button is a toggle, not a place you are; the
           drawn switch already says on or off. It wore it until Greg, 2026-10-01
           (SPIDERYARN-READING2-80): *"too visible/emphasised … Please
           de-emphasise."* dock.css § the experimental switch.
           `soon` is the dim that goes with `aria-disabled`. */
        className={`dock-btn dock-experimental${press === "nothing" ? " soon" : ""}`}
        /* **Where this is a toggle whose value is known.** Ready and
           save-failed accept a toggle press. Saving remains the same toggle and
           retains its known value while `aria-disabled` separately says that it
           cannot accept another press yet. In `load-failed` and `stale`, the
           press asks the server again, which is an action rather than a toggle;
           and where there is no answer at all, `aria-pressed={false}` would tell
           a screen reader the setting is off. docs/reusable/silent-success.md;
           `PRESS` above. */
        aria-pressed={pressed}
        /* **A supplement, and known to be one.** `aria-invalid` is not among the
           states ARIA lists as supported on `role="button"` — it belongs to the
           input-ish roles — so how much of it survives to a screen reader is not
           something to rely on. It is here because it costs nothing and some
           tooling reads it; the thing that actually carries the failure is the
           description below, plus the triangle a sighted reader can see. If it
           were the only carrier this would be the silent-success shape. */
        aria-invalid={variant === "save-failed" || variant === "save-failed-waiting" ? true : undefined}
        aria-disabled={press === "nothing" || undefined}
        /* **The name is fixed and the state is a description, never both in the
           name.** The APG allows a moving accessible name *or* a fixed one with
           the state in `aria-pressed`, and not both at once — a name that reads
           "Experimental features — On…" beside `aria-pressed="true"` announces
           the state twice and changes the control's identity as it moves. This
           repo had already learnt it: DictationStrip.tsx § *The button is an
           action, not a toggle*. It was both here for one round; GPT Sol caught
           it. Explicit rather than computed from the text, for the reason
           `DockLink` gives — § the bar's fit ladder hides the visible label. */
        aria-label={EXPERIMENTAL_NAME}
        aria-describedby={stateId}
        onClick={() => {
          /* `aria-disabled` does not stop a click the way `disabled` does, so
             the refusal has to be here. It is not silent: the tooltip and the
             description both say what it is waiting for, which is the trade that
             buys the tooltip back. */
          if (press === "nothing") return;
          /* **The press means different things**, and `PRESS` is where that
             lives. With no answer to toggle — a failed read, or a copy out of
             the offline cache — asking again is the useful act; with one, the
             useful act is moving it. */
          if (press === "retry") setting.reload();
          else void setting.set(!setting.on);
        }}
      >
        {/* **The state, for a screen reader, in the one place that does not
            fight `aria-pressed`.** Not the name (see above), not the tooltip
            alone (unreachable by touch and by keyboard), and not the visible
            label (dropped by § the bar's fit ladder at narrow widths). Inside
            the button and `sr-only`; the explicit `aria-label` means it
            contributes nothing to the name. */}
        <span id={stateId} className="sr-only">
          {state}
        </span>
        <FlaskConical size={15} />
        {/* Not `always`: this is the last button in the row and the least
            urgent thing in it, so it is among the first labels the ladder
            should be free to drop. Plain's word is the one that stays. */}
        <span className="dock-btn-label">Experimental</span>
        {/* **A drawn switch, so the button reads as one.** Greg, 2026-09-29:
            *"make the Experimental mode icon/tooltip more visibly a toggle
            somehow"* (SPIDERYARN-READING2-4F) — a flask, a word and a lit
            frame read as one more mode. A track and a knob is the one shape
            everybody reads as on/off.

            **Drawn in every variant**, so the row's width never changes with
            the state and `fitSignature` has nothing new to learn. Where the
            knob sits is `SWITCH_LOOK` — see there. Presentation only — `aria-pressed` and the description above
            carry the state — and never dropped by the fit ladder, because once
            the label is gone this is what says "toggle". dock.css § the
            experimental switch. */}
        <span className={`dock-switch ${SWITCH_LOOK[variant](setting.on)}`} aria-hidden="true" />
        {/* Visible, and one of three carriers — see the header. `aria-hidden`
            because the sentence it stands for is already in the description. */}
        {broken && (
          <TriangleAlert className="tw:text-highlight-text" size={12} aria-hidden="true" />
        )}
      </button>
    </Tooltip>
  );
}

/**
 * **Where the drawn switch's knob sits**, per appearance — the class on
 * `.dock-switch` (dock.css § the experimental switch).
 *
 * Not `broken`. A failed save over a known value has already put that value
 * back (experimental-store.ts § `set`), so `save-failed` keeps its position and
 * `aria-pressed`; a failed save before the first answer has no value, so
 * `save-failed-waiting` is centred like `waiting` and `load-failed`. Forcing
 * either kind left would contradict the known value or draw "off" for a value
 * nobody read. GPT Sol, plan review, 2026-09-29; code review of 261030a.
 *
 *  - known — `ready`, `saving`, `save-failed`: the value.
 *  - `stale`: the cached value, muted, because it is what we last knew.
 *  - no answer — `waiting`, `load-failed`, `save-failed-waiting`: `is-unknown`, the knob centred.
 *
 * Exported for tests/dock-experimental-switch.test.tsx.
 */
export const SWITCH_LOOK: Record<ExperimentalVariant, (on: boolean) => string> = {
  ready: (on) => (on ? "is-on" : "is-off"),
  saving: (on) => (on ? "is-on" : "is-off"),
  "save-failed": (on) => (on ? "is-on" : "is-off"),
  stale: (on) => (on ? "is-on is-stale" : "is-off is-stale"),
  waiting: () => "is-unknown",
  "load-failed": () => "is-unknown",
  "save-failed-waiting": () => "is-unknown",
};

/**
 * **What the switch is doing right now**, one sentence per appearance.
 *
 * It is read twice for every button: into the accessible name, and into the
 * tooltip. That is the point — `aria-label` is what a screen reader gets and
 * the tooltip is what a sighted reader gets, and a control that can be broken
 * must say the same thing to both. A state carried only by the dimming would
 * be a state half the readers cannot perceive.
 *
 * `on` is a parameter because two of the seven sentences need it: what an offline
 * copy says, and what a working switch says. The other five do not read it.
 */
const SWITCH_STATE: Record<ExperimentalVariant, (on: boolean) => string> = {
  saving: () => "Saving…",
  /* Says what to do, because there is something to do. The press is a retry, not
     a toggle — see the handler. */
  "load-failed": () => "Couldn't load this setting. Press to try again.",
  /* The store has already put the value back where it was, so the button is not
     lying about its position; what it must not do is let that pass quietly.
     experimental-store.ts § set. */
  "save-failed": () => "Not saved. Press to try again.",
  /* The failed save cancelled the opening read, so the store is already asking
     again. There is no value or useful press yet, but the failure must not be
     relabelled as ordinary loading while that recovery is in flight. */
  "save-failed-waiting": () => "Not saved. Loading this setting again…",
  /* **A copy, and a way out of it.** The value itself is not one to move —
     another device may have changed it since — but the reader has to be able to
     ask again, because nothing else will: `offline.ts` listens for going offline
     and not for coming back. See `PRESS`, where `stale` is a retry.

     The sentence itself is the profile page's, from experimental-copy.ts rather
     than retyped: two controls for one setting must not tell a reader two
     stories. */
  stale: (on) => `${experimentalOffline(on)} Press to check again.`,
  waiting: () => "Loading…",
  /* `null` for the date — *when* you turned it on is the one thing `/profile`
     can say and a button in a row of eighteen icons cannot.

     **And what a press does**, since 2026-09-29 — the other half of making
     this read as a toggle (SPIDERYARN-READING2-4F; the drawn switch is the
     first half). Here and not in experimental-copy.ts: the checkbox on
     /profile needs no instruction, because it is a checkbox. */
  ready: (on) =>
    on
      ? `${experimentalIsOn(null)} Press to turn it off.`
      : `${EXPERIMENTAL_IS_OFF} Press to turn it on.`,
};

/**
 * The wait before the questions, and nothing at all if the wait is short.
 *
 * Its own component only because `useSlow` is a hook and `Questions` returns
 * early — the same reason `ChatListLoading` is one. `.dock-empty` for the type,
 * so the sentence sits exactly where the one it stands in for would.
 */
function QuestionsLoading() {
  /* The shared wait line: BandWaiting.tsx. */
  return <BandWaiting className="dock-empty dock-loading">Fetching your comments…</BandWaiting>;
}

/**
 * Every question asked about this article, in the order you meet them coming
 * down the page.
 *
 * This is the panel that did not exist in any form before. The answers have
 * always been reachable — the dialog carries `‹ 3/7 ›` arrows — but there was
 * no way to *see* what you had asked, which is the thing you want when you come
 * back to a piece a day later. Order comes from comment-nav.ts and therefore
 * from the block index, never from the id string (block-ids.md).
 */
/**
 * **Who is reading this list**, and therefore which empty state is honest.
 *
 * The owner's arm carries the two fetch facts, because their list came from a
 * request that can still be out or have failed. A visitor's came inside the
 * page's payload, so neither state exists for them — and neither does the
 * sentence that tells them how to add one.
 */
type QuestionsAccess =
  | {
      kind: "owner";
      /** Both lists — comments and, when present, asked questions. */
      loaded: boolean;
      loadError: string | null;
      askedError?: string | null;
    }
  | { kind: "visitor" };

function Questions({
  entries,
  paragraphs,
  access,
  onOpen,
  onOpenAsked,
}: {
  /** Comments and asked questions, already in reading order — `orderDrawer`. */
  entries: DrawerEntry[];
  paragraphs: ReadonlyMap<string, string>;
  access: QuestionsAccess;
  onOpen(id: string): void;
  /** Absent when there are no asked rows to open, which is every visitor. */
  onOpenAsked?: ((threadId: string) => void) | undefined;
}) {
  /* Narrowed once, so the three reads below are the compiler checking one fact
     rather than three tests that could drift apart — the same move `own` makes
     in `Dock` above. */
  const loaded = access.kind === "visitor" || access.loaded;
  const loadError = access.kind === "owner" ? access.loadError : null;
  const loadFailed = loadError !== null;
  /* **"Nothing asked yet" is a claim about the reader, and it takes a fetch
     that came back and worked to earn it.** Three states get here with an empty
     list and only the third one may say it.

     Waiting: the drawer opens on a keypress and the fetch is still out behind
     it on a slow connection, so the first thing the reader saw was a flat
     denial of the questions they had opened this to find. Behind `useSlow`, so
     a fetch that beats 600ms draws nothing at all rather than a spinner that
     flashes and vanishes — useSlow.ts.

     Failed: the first version of this fix set `loaded` on the failure path too
     and fell straight through to the same sentence, which is the identical lie
     one beat later. GPT Sol caught it, 2026-08-27. This drawer has to say the
     failure itself: unlike Search and Criteria, comments have no panel-level
     load-error line. The old shared error was not a substitute — Dock suppressed
     it whenever `loadFailed` was true, to avoid calling a failed load a failed
     save. */
  if (entries.length === 0 && !loaded) {
    return <QuestionsLoading />;
  }

  /* Owner-only by construction: `loadFailed` is `false` on the visitor arm,
     because there was no request.

     **Over the list too, not only in place of an empty one**: a comment saved
     after a failed load is a list of one, and without this it read as the
     whole of what the reader had marked. Plan 260908f § A.

     **With the load's own message after it**, `[code]` and all, as Search and
     Criteria print theirs: it is what a reader reporting this can quote. */
  const askedError = access.kind === "owner" ? (access.askedError ?? null) : null;
  const couldNotLoad = (loadFailed || askedError !== null) && (
    <>
      {loadFailed && (
        <p className="dock-empty">
          Couldn't load your comments. Reload to try again. {loadError}
        </p>
      )}
      {askedError !== null && (
        <p className="dock-empty">
          Couldn't load the questions you asked. Reload to try again. {askedError}
        </p>
      )}
    </>
  );
  if (couldNotLoad && entries.length === 0) return couldNotLoad;

  if (entries.length === 0) {
    /* **Two sentences, because the second half of the owner's is an
       instruction a visitor cannot follow.** *"Select a sentence in the article
       to highlight it"* is the right thing to say to somebody who can, and a
       dead end for somebody who cannot — the shape
       docs/project/copy.md keeps warning about, where the true half of a
       sentence carries a false half along with it. A visitor is told what the
       absence means and nothing else. */
    return (
      <p className="dock-empty">
        {access.kind === "owner" ? (
          <>
            Nothing marked yet. Select a sentence in the article to highlight it, and add a
            comment if you want one.
          </>
        ) : (
          <>Whoever added this article hasn't marked anything in it.</>
        )}
      </p>
    );
  }
  /* **Rows known, either list still out**: the list so far, with the wait said
     over it, so comments without questions — or questions without comments —
     are not read as everything the reader has. This deliberately uses the
     combined `loaded` fact above rather than checking only the new list. GPT
     Sol, finding 4. */
  const stillLoading = !loaded;
  return (
    <>
      {couldNotLoad}
      {stillLoading && <QuestionsLoading />}
      <ol className="dock-questions">
        {entries.map((entry) => {
          const passage = (
            /* A whole-block bookmark (or a "?" press) has no quote: it says what
               it is, and shows the paragraph's opening so several can be told
               apart. */
            <span className="dock-question-quote">
              {(() => {
                const p = passageOf(entry.item, paragraphs.get(entry.item.blockId));
                return p.whole ? (
                  <>
                    <em className="passage-whole">Whole paragraph</em> — <Excerpt blockId={entry.item.blockId} words={p.text} />
                  </>
                ) : (
                  <Excerpt blockId={entry.item.blockId} words={p.text} near={entry.item.start} />
                );
              })()}
            </span>
          );
          if (entry.kind === "asked") {
            const q = entry.item;
            /* **A question asked from the passage** — a chat, opened in the chat
               dialog rather than the comment one. Marked so it reads as the
               reader's question and not a note they wrote.

               **No preview line, on purpose.** The summaries' `lastLine` is not
               kept live: a conversation minted in this visit has none until a
               reload, so the row would say *thinking…* under an answer the
               reader has just read — the exact sequence in the report. The
               title is no better: every "?" is *"Help me understand."* GPT
               Sol's plan review, finding 2; plan 260930f § Deferred.

               Keyed with a prefix because a thread id and a comment id come
               from different tables. */
            return (
              <li key={`asked:${q.id}`}>
                <button
                  type="button"
                  className="dock-question asked"
                  onClick={() => onOpenAsked?.(q.id)}
                >
                  <span className="dock-question-kind">Question</span>
                  {passage}
                </button>
              </li>
            );
          }
          const c = entry.item;
          return (
          <li key={c.id}>
            <button type="button" className="dock-question" onClick={() => onOpen(c.id)}>
              {/* Which of three it is, as the question rows above say theirs —
                  SPIDERYARN-READING2-9H, plan 261002j. `commentKind`. */}
              <span className="dock-question-kind">
                {/* A coloured comment's colour, beside its kind — plan 261003e. */}
                {c.colour && <HighlightDot colour={c.colour} />}
                {MARK_KIND_LABEL[commentKind(c)]}
              </span>
              {passage}
              {/* **The reader's own words beat the model's**, which is the whole
                  ordering principle of this feature — and the list read as broken
                  without it: a comment somebody had written showed only the
                  sentence it was about, so scanning the list told you where you
                  had stopped but not what you had thought. Found in the browser
                  pass, 2026-08-28.

                  A bare bookmark has genuinely nothing to preview, and gets no
                  line rather than an empty one — the quote is the whole of it. */}
              {previewOf(c) && (
                <span className={`dock-question-state ${c.status}${c.body ? " own" : ""}`}>
                  {previewOf(c)}
                </span>
              )}
            </button>
          </li>
          );
        })}
      </ol>
    </>
  );
}

/**
 * The one line under a row's quote, in the order that says whose list this is.
 *
 * What the reader wrote, then how the model call is going, then what it said,
 * then — for a bare bookmark — nothing at all. The body comes first even on a
 * comment that also has an answer: they made the mark and wrote the note, and
 * the answer is the thing they can open.
 */
function previewOf(c: Comment): string {
  if (c.body) return firstLine(c.body);
  if (c.status === "pending") return "thinking…";
  if (c.status === "error") return "failed";
  return firstLine(c.answer);
}

/**
 * The opening of a line, for the list — enough to recognise which mark this
 * was, not enough to read instead of opening it.
 *
 * Cut on a word boundary rather than mid-syllable, and only when there is
 * something to cut: a short line is shown whole rather than given an ellipsis
 * it has not earned.
 */
function firstLine(answer: string | undefined): string {
  const text = (answer ?? "").replace(/\s+/g, " ").trim();
  if (text.length <= 120) return text;
  const cut = text.slice(0, 120);
  return `${cut.slice(0, cut.lastIndexOf(" "))}…`;
}

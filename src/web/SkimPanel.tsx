/**
 * The Skim, in the band between the spine and the prose: a route through
 * the article's own Quotes, walked at three depths. The stops are read in the
 * prose, where they sit; this band only says where to stand and in what order.
 *
 * docs/plans/260928a-trajectory-mode-skim-a-paper-at-increasing-depth.md
 * § The mode (client) is the design; docs/project/skim.md the vision.
 * Three things to know before changing anything here:
 *
 * ## The cue is shown on the current row only
 *
 * Every other row shows where its stop is — the section path, read from the
 * tree — and not its cue. At Most there can be thirty rows, and thirty
 * generated lines would be a summary a reader could read *instead of* the
 * paper, which is product-vision.md's anti-goal exactly. The cue names what to look
 * for, never what the passage found (src/skim.ts), and one at a time. An
 * old route has a role instead, and that is drawn in its place.
 *
 * ## The stop card: the scrapbook, by juxtaposition
 *
 * Under the current row, and only there, whatever the other modes have
 * *already* written about this paragraph — src/web/stop-card.ts gathers it.
 * Nothing on it is generated for it, nothing starts a run, and when there is
 * nothing there is no card and no sentence asking for one. Term and idea chips
 * open to one line and an icon into their mode; events link into theirs. The tying-together is the juxtaposition, not a synthesis (Sol F21).
 *
 * ## The head is pinned, and the list follows the stop
 *
 * `‹ Stop k of N ›` and the depth control sit in `ModeSurface`'s head, which is
 * outside the scroller (`.band-head` is `flex: none`), so they stay put while
 * the list scrolls. When the current stop changes, by any path, the list's own
 * scroller (`.tl-scroll`) is nudged to show its row — `useFollow`, Summary's
 * machinery, which sets that scroller's `scrollTop` and never touches the
 * page, so it cannot fight the prose scroll landing the passage
 * (SPIDERYARN-READING2-54). The promise about where the passages come from is in
 * the band's (i), not a paragraph in the foot
 * (SPIDERYARN-READING2-52).
 *
 * ## The depth control is three buttons, not a slider
 *
 * There are exactly three positions, and three buttons are easier to hit on an
 * iPad (Sol and Opus agreed). Only the depths that add stops are drawn
 * (`offeredDepths`). Each is a real `<button>` and its own tab stop, with
 * `aria-pressed` — keyboard.md's rule that arrow keys belong to the article.
 * A fourth, *Figures*, sits after them when the article has any: a walk through
 * its figures, tables and media, drawn by modes/skim/FiguresWalk.tsx with the
 * same `SkimParts` (plan 261011b § Half 1).
 */
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Lightbulb,
  Route,
} from "lucide-react";
import type { UseSkim } from "./useSkim.js";
import { DismissibleNotice, StaleNotice } from "./StaleNotice.js";
import { type StaleNoticeState, useStaleNotice } from "./useStaleNotices.js";
import type { PublicSkim } from "../public-types.js";
import type { BlockId, Skim, SkimDepth } from "../types.js";
import type { DoorView, SkimView } from "./modes/skim/SkimMode.js";
import type { SkimPart } from "./params.js";
import type { DepthChoice } from "./skim-route.js";
import { FOLLOW_ATTR, useFollow } from "./follow.js";
import { JobProgress } from "./JobProgress.js";
import { AboutMade } from "./BandAbout.js";
import { ModeSurface } from "./ModeSurface.js";
import { BriefLine, NewBriefBox, PurposeLine } from "./SkimPurpose.js";
import { type BriefPicking, intends } from "./SkimBriefPicker.js";
import { useRenderCount } from "./perf.js";
import { snippet } from "./citations.js";
import { Excerpt } from "./Excerpt.js";
import { Tooltip, TooltipGroup } from "./Tooltip.js";
import { useRevealChosen } from "./useRevealChosen.js";
import { StepTip } from "./StepTip.js";
import { ReadError } from "./ReadError.js";
import { RewriteWaiting } from "./RewriteWaiting.js";
import { type CardTarget, cardIsEmpty, type StopCard } from "./stop-card.js";
import { type AskAboutTerm, TermCard, type TermActions } from "./ProseHoverCard.js";
import type { GlossaryEntry } from "../types.js";
import { sparkline, sparkWidth } from "./route-spark.js";
import type { WhereRow } from "./where.js";
import { WhereCard } from "./WhereCard.js";
import { type Voice, voiceClass } from "./voice.js";
import { BandWaiting } from "./BandWaiting.js";
import { FIGURE_ICON } from "./FigureMark.js";
import { FIGURE_NOUN, type FigureKind } from "../figures.js";

/** One title on a row's section path, and whose words it is — tree.ts § `titleVoice`. */
export interface PlaceStep {
  title: string;
  voice: Voice;
}

/** A path as one line of text: what a screen reader hears, and what "same place as the row above" compares. */
export function placeText(place: readonly PlaceStep[]): string {
  return place.map((step) => step.title).join(" › ");
}

/** One pass a row's stop could be in, and whether it is — one pip (`StopPasses`). */
export interface SkimPass {
  depth: SkimDepth;
  /** *Gist*, *More*, *Most* — said, never printed. */
  label: string;
  /** The stop is walked in this pass — `walkedIn` (skim-route.ts). */
  on: boolean;
}

/** One row of the list. Built by `useSkimMode`, drawn here. */
export interface SkimRow {
  /** The stop's key: its quote's id, or for a figure stop the figure's block id (`WalkStop`). */
  key: string;
  /** Its number on this pass, from 1. */
  n: number;
  /**
   * The section path, outermost first — drawn `Results › Robustness` — or
   * `null` if the tree does not cover it. Each title carries its voice, since
   * one path can hold the author's heading and the model's (fonts.md).
   */
  place: readonly PlaceStep[] | null;
  /**
   * What to look for in the passage — the stop's cue, or an old route's role
   * where it has no cue. Drawn on the current row only.
   */
  cue: string | null;
  current: boolean;
  /** Its quote is no longer in the Quotes. */
  missing: boolean;
  /**
   * How far through the article the stop's block sits, 0 to 1, in words —
   * `positionOf` (skim-route.ts). `null` when it cannot be placed.
   */
  position: number | null;
  /**
   * The quote's own words — `Quote.text`, the article's characters, never a
   * model's. `null` when its quote has gone. Drawn cut short on every row but
   * the current one, the whole of it in a tooltip (plan 260928e) — except
   * where the band covers the prose, where every row is whole (`wholeWords`).
   */
  words: string | null;
  /**
   * The block the quote is in, so `words` are drawn from its markup — a
   * formula as maths, an italic as italic (Excerpt.tsx, plan 261009k). `null`
   * when the quote has gone, and then the words are drawn as a string.
   */
  blockId: BlockId | null;
  /**
   * **A figure stop** (plan 261017d): what to draw where a quote's words go —
   * the kind's icon and the label, the author's caption or our *"Figure 2"*
   * (`figureLabel`), cut as the words are. `null` for a quote stop, and for a
   * figure no longer in the article, whose row is `missing`.
   */
  figure: { kind: FigureKind; text: string; voice: Voice; captioned: boolean } | null;
  /** Where it sits in the article's outline, for its position mark's card — `[]` for none (260929f § 3). */
  where: readonly WhereRow[];
  /**
   * Every pass the route offers, shallowest first, and whether this stop is
   * walked in it — the pips under the number. **`null` when the pips are not
   * drawn at all**: a route offering one depth, or one that carries no stop
   * into a deeper pass, which is every route from before `skim/9`. All rows or
   * none (plan 261003l § The mark).
   */
  passes: readonly SkimPass[] | null;
}

/**
 * **Which snippet is open on the current stop** — one at a time across the
 * card (Sol, plan 260929f F4): a term's card or an idea's statement. Held by
 * the panel, not the card, because the list's follow-scroll has to re-measure
 * when an idea opens. `stop` ties it to the stop it was opened on, so it is
 * hidden during a step before the cleanup effect forgets it permanently.
 *
 * **For a term it is the card a press opened** (a finger's tap, or Enter), and
 * not one that hover or focus is holding open: that is `TermChip`'s own, so
 * pointing at a term does not shut an idea the reader opened.
 */
interface OpenSnippet {
  stop: string;
  kind: "term" | "idea";
  id: string;
}

/**
 * **Navigation is an icon with a tooltip, not a text label** — Greg,
 * SPIDERYARN-READING2-5C; docs/project/icons.md § Navigation. The mode's own
 * icon, so the button looks like the mode it opens.
 */
function OpenIn({ label, icon, onOpen }: { label: string; icon: ReactNode; onOpen(): void }) {
  return (
    <Tooltip content={<p>{label}</p>} placement="top">
      <button type="button" className="skim-open" aria-label={label} onClick={onOpen}>
        {icon}
      </button>
    </Tooltip>
  );
}

/**
 * **How much of a quote a row shows** before it is cut, in characters — about
 * two lines at the band's width. The current row shows all of it, and so does
 * every row where the band covers the prose (`SkimView.wholeWords`).
 */
export const WORDS_ON_A_ROW = 100;

/**
 * **The quote on a row**, in quotation marks: the whole of it on the current
 * row, otherwise cut on a word boundary with the whole of it in a tooltip —
 * on hover, and on focus since the row is a button. A quote that fits gets no
 * tooltip, which would only repeat it. Touch has no hover, so what a finger
 * gets is the tap: that makes the row current, and the current row is whole.
 * Except where the band covers the prose, where the tap goes to the article
 * instead — so there every row is whole (`wholeWords`, spya-r246pf).
 *
 * Why a character cut and not CSS `line-clamp`: the clamp cannot say whether
 * it cut, and this decides whether there is a tooltip at all.
 */
function rowWords(row: SkimRow, wholeWords: boolean): { shown: string; whole: string | null } | null {
  /* A figure's label is cut the same way: a caption can run to a paragraph. */
  const text = row.figure?.text ?? row.words;
  if (text === null) return null;
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean === "") return null;
  if (row.current || wholeWords) return { shown: clean, whole: null };
  const cut = snippet(clean, WORDS_ON_A_ROW);
  return { shown: cut, whole: cut === clean ? null : clean };
}

/**
 * **A figure stop's label on its row** — the Figures walk's row (FiguresWalk.tsx),
 * on the route: the kind's icon, and the caption in the author's face or our
 * name for it in ours. A caption need not say what kind it is, so a screen
 * reader is told (plan 261017d).
 */
function FigureLabel({ figure, text }: { figure: NonNullable<SkimRow["figure"]>; text: string }) {
  const Icon = FIGURE_ICON[figure.kind];
  return (
    <span className="skim-fig-label">
      <Icon size={14} aria-hidden="true" className="skim-fig-icon" />
      {figure.captioned && <span className="sr-only">{FIGURE_NOUN[figure.kind]}: </span>}
      <span className={`skim-fig-text ${voiceClass(figure.voice)}`}>{text}</span>
    </span>
  );
}

/**
 * **Where the stop sits in the article** — a short vertical hairline under the
 * row's number, with a dot on it: the top of the line is the start of the
 * article, the bottom its end, the way the spine draws it. A hint, not a chart:
 * drawn for the eye only, and said in words for a screen reader. The plan's
 * stage 5b; vertical, in the number's column, since plan 260929a § 4 — it was
 * a horizontal track in a column of its own, about 53px of a band that can be
 * 280px wide (Greg, SPIDERYARN-READING2-4D).
 */
export function StopPosition({ at, current }: { at: number; current: boolean }) {
  const pct = Math.round(Math.min(1, Math.max(0, at)) * 100);
  return (
    <>
      <span className="skim-pos" aria-hidden="true">
        <span className={`skim-pos-dot${current ? " on" : ""}`} style={{ top: `${pct}%` }} />
      </span>
      <span className="skim-pos-said sr-only">about {pct}% of the way through</span>
    </>
  );
}

/**
 * **The other passes a stop is in**, for the row's accessible name — *"Also in
 * Gist"*, *"Also in More and Most"* — or `null` for a stop in this pass only,
 * which needs no words. It names the others, not the pass being drawn: the
 * reader knows which pass they are in.
 */
export function alsoIn(passes: readonly SkimPass[], drawn: SkimDepth | null): string | null {
  const others = passes.filter((p) => p.on && p.depth !== drawn).map((p) => p.label);
  return others.length === 0 ? null : `Also in ${others.join(" and ")}`;
}

/**
 * **Which passes the stop is in** — one small pip per pass the route offers,
 * shallowest first, filled when the stop is walked there. Greg, 2026-10-03
 * (spya-ms9d69): *"some kind of subtle visual indicator that indicates which of
 * the three it shows up for ... if possible, we want to avoid text labels ...
 * the visual indicator is a way for me to see whether I've probably read it or
 * not."* On every row of a route that carries any stop, so it is one glyph to
 * learn: one filled pip is this pass only, more than one is "also in Gist".
 *
 * **Not a control** (Sol, plan 261003l review F3): the number column is inside
 * the row's own button and `.skim-where` already lies over the position line
 * below, so a third trigger would nest or collide. Plain marks, drawn for the
 * eye; the words go in the row's name, and the legend in the band's (i) —
 * `pipsLegend` — because a phone has no hover.
 */
function StopPasses({ passes, drawn }: { passes: readonly SkimPass[]; drawn: SkimDepth | null }) {
  const said = alsoIn(passes, drawn);
  return (
    <>
      <span className="skim-pips" aria-hidden="true">
        {passes.map((p) => (
          <span key={p.depth} className={`skim-pip${p.on ? " on" : ""}`} />
        ))}
      </span>
      {said && <span className="skim-pips-said sr-only">{said}</span>}
    </>
  );
}

/** What the pips mean, for the band's (i) — shown only when they are drawn. */
export function pipsLegend(passes: readonly SkimPass[]): string {
  return (
    `The dots under a stop's number show which passes it is in — ${passes.map((p) => p.label).join(", ")}. ` +
    "A stop with more than one filled is one you may have read already."
  );
}

/**
 * **The honest promise**, in the tooltip of the head's info button — the
 * foot's first line until SPIDERYARN-READING2-52. The first half is what the
 * mode can prove — the passages are the Quotes' own, checked against the
 * article by that step; the second is what it cannot.
 */
export function skimPromise(profiled: boolean): string {
  return profiled
    ? "The passages are the article's own words, chosen by Quotes. The order and the cues are the model's reading, shaped by your profile."
    : "The passages are the article's own words, chosen by Quotes. The order and the cues are the model's reading, for somebody reading the piece for the first time.";
}

/**
 * **What the question above a quote is** (Greg, spya-qpgvq9, plan 261009j): in
 * the band's (i), which a keyboard and a finger reach, and on the question's
 * own card for a mouse. Since `skim/11` most stops have none, so it says why
 * a stop has one.
 */
export const SKIM_CUE_EXPLAINED =
  "The line above a quote is a question to read it with, written by AI. It is there only where it helps: to say what the quote refers to, what it settles, or why it matters.";

/**
 * **What the line above the list is**, in the band's (i) — the same reason
 * `SKIM_CUE_EXPLAINED` is there: a finger and a keyboard reach the (i).
 */
export const SKIM_INTRO_EXPLAINED =
  "The line above the stops is a map of this pass, written by AI: what it goes through, and in what order.";

/**
 * **The intro of the pass being walked** (`skim/13`, plan 261011r), or `null`:
 * a route from before it has no `intros`, and a pass's own may be `null`.
 */
export function passIntro(route: Pick<Skim, "intros"> | null, depth: SkimDepth | null): string | null {
  if (route === null || depth === null) return null;
  return route.intros?.[depth - 1] ?? null;
}

function PassIntro({ intro }: { intro: string | null }) {
  if (intro === null) return null;
  return <p className="skim-intro">{intro}</p>;
}

/**
 * At Most, how much of the Quotes offered to this route the three passes walk
 * between them — *"every one of the N quotes offered to this route"*, or *"M of
 * N"*. **All three, not Most alone**: since plan 260929e a pass does not
 * contain the ones before it (it may carry some of their stops since plan
 * 261003l), so Most by itself would undercount. The denominator is the route's stored `offered`, not today's raw
 * Quotes count: abstract quotes were deliberately never offered. `null` below
 * Most, or with no Quotes.
 */
export function coverageNote(walked: number, offered: number): string | null {
  if (offered === 0) return null;
  if (walked >= offered) {
    return `Gist, More and Most together stop at every one of the ${offered} quotes offered to this route.`;
  }
  return `Gist, More and Most together stop at ${walked} of the ${offered} quotes offered to this route.`;
}

/**
 * **Why the route is out of date, in one sentence — or `null`.** One banner, the
 * most serious first: stale can mean a stop's passage has gone; the other two
 * only that we would plan it differently now.
 */
/**
 * **What pressing *Plan the route* will make, said before the press** (Sol
 * F64). Since stage 6 the route waits for the Ideas, a whole-article call of
 * tens of seconds beside a route of a few, so the sentence names what goes
 * first and which part is the long one.
 */
export function emptyHint(owner: Pick<UseSkim, "quotesFirst" | "ideasFirst">): string {
  const kept = "Written once and kept.";
  if (owner.quotesFirst && owner.ideasFirst) {
    return (
      "First the article's Quotes are chosen and its key Ideas found — finding the Ideas is the " +
      "long part, tens of seconds — then a short model call puts the Quotes in an order that " +
      `covers the Ideas. ${kept}`
    );
  }
  if (owner.ideasFirst) {
    return (
      "First the article's key Ideas are found — the long part, tens of seconds — then a short " +
      `model call puts its Quotes in an order that covers them. ${kept}`
    );
  }
  if (owner.quotesFirst) {
    return (
      "The article's Quotes are chosen first, then a short model call puts them in an order — " +
      `longer than the order alone. ${kept}`
    );
  }
  return `A short model call puts the article's Quotes in an order, and takes a few seconds. ${kept}`;
}

/**
 * The one banner over a route, and why it is there — or `null`.
 *
 * **Not for an outdated route.** A route planned by an older prompt, over the
 * same article, is not announced: Greg, 2026-09-29 (SPIDERYARN-READING2-55),
 * *"There are probably lots of cases where the prompt will get out of date,
 * and it's not worth bugging the user about it."* Re-running is in Metadata.
 * `outdated` itself is still read — the stop card treats outdated sources as
 * usable. docs/plans/260929c-no-notice-when-a-mode-was-made-by-an-older-prompt.md.
 */
export function bannerReason(
  owner: Pick<UseSkim, "stale" | "profileChanged" | "profileNoticeDismissed">,
  /** The reader sent the stale notice away with its × (plan 261010a): `useStaleNotice`'s `showing` is empty. */
  staleDismissed = false,
): string | null {
  if (owner.stale && !staleDismissed) {
    /* One input hash covers all three, so this read cannot honestly attribute
       the mismatch to Quotes. `notOnRoute` is also only a present-day count: a
       route may deliberately omit a quote, so it is not evidence that quote
       arrived later. */
    return STALE_REASON;
  }
  /* **Dismissible** — Greg, 2026-10-09 (`spya-ud2w92`): *"there should be a
     way to dismiss it if I decide that I actually don't care and I don't want
     to plan it again."* The dismissal holds for this route under this profile
     (src/skim.ts § `profileNoticeKey`).
     docs/plans/261009i-skim-profile-notice-can-be-dismissed.md. **The stale
     reason above is dismissible too since plan 261010a** (Greg, the same day,
     `spya-mutgym`: *"in each case"*): a route over Quotes that have moved can
     stop where nothing is, and such a stop now says so itself
     (`SKIM_STOP_MISSING`), so the explanation no longer rests on the banner. */
  if (owner.profileChanged && !owner.profileNoticeDismissed) return PROFILE_NOTICE;
  return null;
}

const PROFILE_NOTICE = "This route was planned before your profile said what it says now.";
const STALE_REASON = "The Quotes, Ideas, or outline have changed since this route was planned.";

/**
 * **A stop whose quote has gone**, said on the row itself and on its card —
 * a stale route can stop where nothing is, and since its banner can be sent
 * away (plan 261010a, GPT Sol's finding 3) the row is where that is explained.
 */
export const SKIM_STOP_MISSING = "This quote is no longer in the Quotes";

/**
 * **The one banner over a route** (`bannerReason` says which), with *Plan it
 * again* — and, on the profile notice only, the × that sends it away (plan
 * 261009i). A failed × is said here, inside the banner, which is back by
 * then; if the read shows the dismissal landed after all, there is no banner
 * and nothing is said.
 */
function RouteBanner({
  owner,
  stale,
  again,
}: {
  owner: UseSkim;
  stale: StaleNoticeState;
  again: ReactNode;
}) {
  const reason = bannerReason(owner, stale.showing.length === 0);
  if (reason === STALE_REASON) {
    return (
      <StaleNotice notice={stale} action={again}>
        {reason}
      </StaleNotice>
    );
  }
  if (reason === null) return null;
  return (
    <DismissibleNotice
      onDismiss={() => void owner.dismissProfileNotice()}
      tooltip="Keep this route, and stop saying so until your profile changes again."
      label="Dismiss: keep this route"
      failed={owner.dismissFailed}
      action={again}
      mode="skim-profile"
    >
      {reason}
    </DismissibleNotice>
  );
}

/** The sparkline's drawing — src/web/route-spark.ts has the geometry. */
const SPARK_H = 26;
const SPARK_PAD = 4;
function RouteSpark({ positions, current }: { positions: readonly (number | null)[]; current: number }) {
  const width = sparkWidth(positions.length);
  const { dots, runs } = sparkline(positions, { width, height: SPARK_H, pad: SPARK_PAD });
  return (
    <svg width={width} height={SPARK_H} viewBox={`0 0 ${width} ${SPARK_H}`} aria-hidden="true" focusable="false">
      {runs.map((points) => (
        <polyline key={points} points={points} className="skim-spark-line" />
      ))}
      {dots.map((d) => (
        <circle
          key={d.index}
          cx={d.x}
          cy={d.y}
          r={d.index === current ? 3.5 : 2.2}
          className={`skim-spark-dot${d.index === current ? " on" : d.index < current ? " done" : ""}`}
        />
      ))}
    </svg>
  );
}

/**
 * **What a walk calls one of its stops** — a route's quote or a figure. Every
 * fixed word in the stepper and the door says it (GPT Sol's plan review F5).
 */
export type StopNoun = "stop" | "figure";

/** The stepper's and the door's fixed words, for each noun. */
const STEP_WORDS: Record<StopNoun, { back: string; next: string; on: string; all: string }> = {
  stop: {
    back: "Back one stop along the route.",
    next: "On to the next stop along the route.",
    on: "Next stop",
    all: "All stops",
  },
  figure: {
    back: "Back one figure.",
    next: "On to the next figure.",
    on: "Next figure",
    all: "All figures",
  },
};

/**
 * **The pinned head**: the stepper, and the part-switcher when there is a
 * choice. Drawn by both walks — the route's (`RouteHead`) and the figures'
 * (FiguresWalk.tsx) — so the arrows, their cards and the spoken count are one
 * component that says *stop* or *figure*.
 */
export function SkimHead({
  noun,
  position,
  positions,
  onStep,
  parts,
}: {
  noun: StopNoun;
  /** 1-based, or 0 for none. */
  position: number;
  /** Each stop's place in the article, 0 to 1 — the sparkline's dots. */
  positions: readonly (number | null)[];
  onStep(dir: -1 | 1): void;
  /** The part-switcher, `SkimParts`. */
  parts: ReactNode;
}) {
  const [sparkOpen, setSparkOpen] = useState(false);
  const total = positions.length;
  const here = positions[position - 1] ?? null;
  const Noun = noun === "stop" ? "Stop" : "Figure";
  const words = STEP_WORDS[noun];
  const count = `${Noun} ${position} of ${total}`;
  const said =
    count +
    (here === null ? " · position unavailable" : ` · about ${Math.round(here * 100)}% through the article`);
  const backHead = position <= 1 ? `Back to ${noun} 1` : `Previous ${noun}`;
  return (
    <div className="skim-head">
      {/* **Each arrow names its key on its card** — Greg, SPIDERYARN-READING2-74:
          *"Add tooltips for the previous and next buttons … especially showing
          the keyboard shortcuts."* The rule: docs/project/tooltips.md § A
          shortcut is named on its card. Hover and focus cards: a finger's tap
          steps at once, on purpose (plan 260930h, Sol F3). The copy promises no
          scroll — a stale route's stop may have lost its block (Sol F1). */}
      <TooltipGroup delay={{ open: 240, close: 90 }} timeoutMs={400}>
        <div className="skim-stepper">
          {/* Enabled on stop 1 too, where it goes to stop 1's passage again —
              ← does the same (SPIDERYARN-READING2-4K), and the keys may not do
              more than the buttons. */}
          <StepTip
            head={backHead}
            what={position <= 1 ? `Back to the first ${noun}.` : words.back}
            keyName="←"
            enabled={position >= 1}
          >
            <button
              type="button"
              className="skim-arrow"
              aria-label={backHead}
              disabled={position < 1}
              onClick={() => onStep(-1)}
            >
              <ChevronLeft size={20} />
            </button>
          </StepTip>
          {/* **The route as a line** instead of "Stop k of N" (Greg,
              SPIDERYARN-READING2-5C): a real button, so a keyboard and a finger
              reach its tooltip, which holds the number (Sol, 260929f F6). The
              number is also a status line for a screen reader, spoken on a step. */}
          <Tooltip content={<p>{said}</p>} placement="bottom" open={sparkOpen} onOpenChange={setSparkOpen}>
            <button
              type="button"
              className="skim-spark"
              aria-label={said}
              aria-expanded={sparkOpen}
              onClick={() => setSparkOpen((was) => !was)}
            >
              <RouteSpark positions={positions} current={position - 1} />
            </button>
          </Tooltip>
          <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
            {count}
          </span>
          <StepTip head={words.on} what={words.next} keyName="→" enabled={position < total}>
            <button
              type="button"
              className="skim-arrow"
              aria-label={words.on}
              disabled={position >= total}
              onClick={() => onStep(1)}
            >
              <ChevronRight size={20} />
            </button>
          </StepTip>
        </div>
      </TooltipGroup>
      {/* **The part-switcher, one group that does not wrap**
          (SPIDERYARN-READING2-73), so a head too narrow for one row breaks
          before the parts. It held this head's own (i) too, until that moved
          to the band's corner on 2026-10-01 (spya-ucu35y, plan 261001m).
          skim.css § .skim-head-end. */}
      <div className="skim-head-end">{parts}</div>
    </div>
  );
}

/** The route's head: `SkimHead` over the route's rows, with its passes and *Figures*. */
function RouteHead({ view }: { view: SkimView }) {
  return (
    <SkimHead
      noun="stop"
      position={view.position}
      positions={view.rows.map((r) => r.position)}
      onStep={view.onStep}
      parts={
        <SkimParts
          parts={partChoices(view.depths, view.figures)}
          chosen={view.depth}
          onPart={(part) => (part === "figures" ? view.onFigures() : view.onDepth(part))}
        />
      }
    />
  );
}

/** What the fourth chip says. */
export const FIGURES_LABEL = "Figures";

/** One chip of the part-switcher: a pass of the route, or the figures. */
export interface SkimPartChoice {
  part: SkimPart;
  label: string;
  /** `null` for the route while it has no stops yet: there is no honest count to show. */
  count: number | null;
}

/** The route's passes, then *Figures* when the article has any. */
export function partChoices(
  depths: readonly DepthChoice[],
  figures: number,
  /** Keep the route reachable from Figures while it is empty, loading or failed. */
  waitingRoute = false,
): SkimPartChoice[] {
  const out: SkimPartChoice[] =
    waitingRoute && depths.length === 0
      ? [{ part: 1, label: "Route", count: null }]
      : depths.map((d) => ({ part: d.depth, label: d.label, count: d.count }));
  if (figures > 0) out.push({ part: "figures", label: FIGURES_LABEL, count: figures });
  return out;
}

/**
 * **The part-switcher: Gist · More · Most · Figures** — drawn by both walks,
 * the route's (`RouteHead`) and the figures' (FiguresWalk.tsx), so the two
 * cannot drift. Each ready walk's chip says how many stops it has; *Route*
 * carries no count while its result is not ready.
 *
 * Drawn only when there is a choice — more than one chip — unless `alone`.
 * The route's empty/loading/failed surface uses `alone` to show its one way
 * into Figures. The Figures surface shows that chip beside a count-less
 * *Route* chip, so the reader can return to that state (plan 261011b).
 *
 * The part-switcher every mode shares (mode-band.css § the part-switcher,
 * plan 261007h § F2), at the house's 36px rather than its own 26 because it
 * is this mode's main control beside the 44px stepper (skim.css § the depths).
 */
export function SkimParts({
  parts,
  chosen,
  onPart,
  alone = false,
}: {
  parts: readonly SkimPartChoice[];
  /** The part drawn, or `null` for none — the route's view with no route. */
  chosen: SkimPart | null;
  /** Called only for a part other than `chosen`. */
  onPart(part: SkimPart): void;
  alone?: boolean;
}) {
  const group = useRef<HTMLFieldSetElement>(null);
  const shown = parts.length > 1 || (alone && parts.length === 1);
  // A refreshed route can first offer the bar without changing the chosen
  // part. Reattach the reveal and its observers when that fieldset appears.
  useRevealChosen(group, shown ? chosen : null);
  if (!shown) return null;
  return (
    <fieldset ref={group} className="skim-depths summ-views" aria-label="What to walk">
      {parts.map((p) => (
        <button
          key={p.part}
          type="button"
          className={`skim-depth summ-view-btn${p.part === chosen ? " on" : ""}`}
          aria-pressed={p.part === chosen}
          onClick={() => {
            if (p.part !== chosen) onPart(p.part);
          }}
        >
          <span>{p.label}</span>
          {p.count !== null && <span className="skim-depth-n">{p.count}</span>}
        </button>
      ))}
    </fieldset>
  );
}

/**
 * **A row's section path**, outermost first, each title in its own voice and
 * the › between them ours — or "—" when the tree does not cover the row.
 * Shared by the route's rows and the figures' (FiguresWalk.tsx).
 */
export function PlacePath({ place }: { place: readonly PlaceStep[] | null }) {
  return (
    <span className="skim-place">
      {place === null
        ? "—"
        : place.map((step, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed ancestry, outermost first; position is its identity.
            <Fragment key={i}>
              {i > 0 && " › "}
              <span className={voiceClass(step.voice)}>{step.title}</span>
            </Fragment>
          ))}
    </span>
  );
}

/**
 * **Who is looking, and what they hold.** The owner's arm is the whole
 * `useSkim` read — the job, the freshness, the verbs that spend. The
 * visitor's arm is the stored route off the public payload and nothing else:
 * no read state (it arrived with the page), no job, no verb. A union rather
 * than a `readOnly` flag beside `owner`, so a visitor's panel has nothing to
 * press that could plan a route — the shape `TimelinePanel`'s access has, and
 * mode.md asks for. Since 2026-09-29, SPIDERYARN-READING2-56.
 */
export type SkimAccess =
  | {
      kind: "owner";
      owner: UseSkim;
      /**
       * An added brief's sentence, when `owner.brief` names one and the list
       * has been read — what its route is planned for (plan 261027d). Absent
       * for the default, whose line is the article's purpose (`PurposeLine`).
       */
      briefSentence?: string | null;
      /**
       * The switcher between the default and the added briefs, with *Edit* and
       * *New brief…* (SkimBriefPicker.tsx, plan 261027d stage 4). The band's
       * own; a test of the panel alone may leave it out, and the line then
       * has no ▾.
       */
      picking?: BriefPicking;
    }
  | { kind: "visitor"; route: PublicSkim };

/**
 * **The promise, for somebody the route was not planned for.** It says nothing
 * about a profile — not *"shaped by your profile"*, which would be false, and
 * not whether the owner had one, which `profileHash` staying off the wire
 * exists to keep from a stranger (src/public-types.ts § `PublicSkim`).
 */
export const VISITOR_SKIM_PROMISE =
  "The passages are the article's own words, chosen by Quotes. The order and the cues are the model's reading, planned for whoever added this article.";

interface Props {
  access: SkimAccess;
  view: SkimView;
  /** Stepped aside and not drawn — `SkimBand`'s `away`. */
  away: boolean;
}

export function SkimPanel({ access, view, away }: Props) {
  useRenderCount("SkimPanel");
  /* `null` for a visitor, and every owner-only thing below is behind it. */
  const owner = access.kind === "owner" ? access.owner : null;
  /* An added brief's route (plan 261027d): drawn exactly as the default's,
     but with its own sentence where the purpose line is, its own *Plan this
     route* in place of the automatic run, and *Plan it again* standing in the
     foot, since Metadata's Skim row re-plans only the default. */
  const added = owner !== null && owner.brief !== null;
  const picking = access.kind === "owner" ? access.picking : undefined;
  /* *New brief…* opens its box in place of this route's line (stage 4). */
  const newBrief =
    owner !== null && picking !== undefined && intends(picking, owner.brief, "new") ? <NewBriefBox picking={picking} /> : null;
  const route = access.kind === "owner" ? access.owner.skim : access.route;
  /* A visitor's route arrived with the page, so it is ready by construction. */
  const ready = route !== null && (owner === null || owner.status === "ready");
  const promise = owner
    ? skimPromise(owner.skim?.profileHash != null)
    : VISITOR_SKIM_PROMISE;
  /* The stale notice's × (plan 261010a): this route, by its clock. */
  const staleNotice = useStaleNotice({
    slug: owner?.slug ?? null,
    mode: "skim",
    identities: owner?.stale ? (owner.skim?.generatedAt ?? null) : null,
  });
  const reason = owner ? bannerReason(owner, staleNotice.showing.length === 0) : null;
  const briefLine =
    newBrief ??
    (added && access.kind === "owner" && access.briefSentence ? (
      <BriefLine owner={access.owner} sentence={access.briefSentence} bannerUp={reason !== null} picking={picking} />
    ) : null);
  const total = view.rows.length;
  const deepest = view.depths.at(-1)?.depth ?? null;
  const atMost = ready && view.depth !== null && view.depth === deepest && view.depth === 3;
  /** The row whose whole quote is up — one at a time, and only by mouse or focus. */
  const [tipFor, setTipFor] = useState<string | null>(null);
  /** The row whose "where am I" card is up — by hover, focus or a tap. */
  const [whereFor, setWhereFor] = useState<string | null>(null);
  const [snippetOpen, setSnippet] = useState<OpenSnippet | null>(null);
  /** The list's own scroller, kept pointed at the current row (54). */
  const scroller = useRef<HTMLDivElement>(null);
  const currentId = ready ? (view.rows.find((row) => row.current)?.key ?? null) : null;
  /* The depth and the card reflow the list without changing the current row.
     `away` is there because a band that stepped aside is `display: none`: a
     step made from the prose's door measures nothing, so the list is measured
     again when the band comes back (GPT Sol, plan review F1). `wholeWords`
     because a rotation across `covers` draws every other row whole or cut
     again (spya-r246pf). */
  /* Only a snippet on the current stop counts as open — see `OpenSnippet`. */
  const snippet = snippetOpen !== null && snippetOpen.stop === currentId ? snippetOpen : null;
  const toggle = (kind: OpenSnippet["kind"], id: string) =>
    setSnippet((was) =>
      currentId === null || (was?.stop === currentId && was.kind === kind && was.id === id)
        ? null
        : { stop: currentId, kind, id },
    );
  /* Close, and only that: a card's own dismissal (Escape, a press elsewhere)
     can arrive after something else took the slot, and must not reopen it. */
  const closeTerm = (id: string) =>
    setSnippet((was) => (was?.kind === "term" && was.id === id ? null : was));
  /**
   * **After a Hide, the keyboard goes to the stop's row.** The chip that held
   * focus, or the card's own button, has just been removed with the term, and
   * focus would fall to `<body>` (GPT Sol, plan review of 261006e, F4). Only
   * when focus is still where the press left it: a slow answer must not pull
   * a reader back from wherever they went meanwhile.
   */
  const focusCurrentRow = (from: Element | null) => {
    const active = document.activeElement;
    const lost =
      from !== null &&
      (active === from || (active === document.body && !from.isConnected));
    if (!lost) return;
    scroller.current
      ?.querySelector<HTMLButtonElement>('.skim-go[aria-current="step"]')
      ?.focus({ preventScroll: true });
  };
  useFollow(scroller, currentId, [view.depth, view.card, away, view.wholeWords, snippet?.kind, snippet?.id]);
  /* A depth or route refresh can remove an open row, so its Tooltip unmounts
     before it can report that it closed. Do not let that stale id reopen if
     the row later returns. The enabled check also covers words disappearing. */
  useEffect(() => {
    if (tipFor === null) return;
    const row = ready ? view.rows.find((candidate) => candidate.key === tipFor) : undefined;
    if (row === undefined || !(row.missing || rowWords(row, view.wholeWords)?.whole)) setTipFor(null);
  }, [ready, tipFor, view.rows, view.wholeWords]);
  /* A controlled tooltip can unmount before reporting that it closed. Do not
     let its stale id reopen if a shallower pass removes the row and a later
     pass brings it back. This is the where-card equivalent of `tipFor` above. */
  useEffect(() => {
    if (whereFor === null) return;
    const row = ready ? view.rows.find((candidate) => candidate.key === whereFor) : undefined;
    if (row === undefined || row.position === null || row.where.length === 0) setWhereFor(null);
  }, [ready, whereFor, view.rows]);
  /* `snippet` hides an old stop's opening immediately during the step. Clear
     the stored value afterwards as well, so walking back does not resurrect
     something the reader closed by leaving the stop. Also forget an artefact
     removed by a read refresh while the stop itself stays current. */
  useEffect(() => {
    if (snippetOpen === null) return;
    const exists =
      snippetOpen.stop === currentId &&
      view.card !== null &&
      (snippetOpen.kind === "term"
        ? view.card.terms.some((term) => term.entry.id === snippetOpen.id)
        : view.card.ideas.some((idea) => idea.id === snippetOpen.id));
    if (!exists) setSnippet(null);
  }, [currentId, snippetOpen, view.card]);

  /* A forced run has finished and its result is not here yet: the forced
     button gives way to a read, never to a second paid run — FaqPanel.tsx §
     `run` is the sibling. rewrite-hold.ts. */
  const waiting = owner !== null && owner.rewriting && !owner.job && !owner.starting && !owner.failed;

  /**
   * @param again whether this is the button beside a route already there. The
   *   empty state's must be `ensure`, the automatic run's own request, or it
   *   buys a second model call — useIdeas.ts § `ensure`.
   */
  const run = (label: string, again = false) =>
    owner === null ? null : again && waiting && !owner.error ? (
    <RewriteWaiting line="The new route hasn't loaded yet." onRead={owner.refresh} className="tw:m-0" />
    ) : (
    <JobProgress
      job={owner.job}
      starting={owner.starting}
      failed={owner.failed}
      stalled={owner.stalled}
      onRun={() => (again ? owner.regenerate() : owner.ensure())}
      /* With `error` set the retry is `ReadError`'s; the button stays held. */
      runDisabled={again && owner.rewriting}
      onCancel={owner.cancel}
      label={label}
      step="skim"
      icon={<Route size={13} />}
      runningLabel="Planning the route…"
    />
  );

  /* **Where the passages come from**, and who planned the route — the band's
     (i) since 2026-10-01 (spya-ucu35y, plan 261001m). The promise and the
     coverage note were the head's own (i) before that, and the two foot
     sentences before that (SPIDERYARN-READING2-52). Provenance is the owner's
     only: a visitor's route carries none (src/public-types.ts). */
  const routed = ready && total > 0 && view.depth !== null;
  const coverage = atMost ? coverageNote(route.stops.length, route.offered) : null;
  const made = owner?.skim ?? null;
  /* All rows carry the pips or none does (`SkimRow.passes`). */
  const pips = routed ? (view.rows[0]?.passes ?? null) : null;
  const about = routed ? (
    <>
      <p>{promise}</p>
      <p>{SKIM_CUE_EXPLAINED}</p>
      {route?.intros?.some((i) => i !== null) && <p>{SKIM_INTRO_EXPLAINED}</p>}
      {pips && <p>{pipsLegend(pips)}</p>}
      {coverage && <p>{coverage}</p>}
      {made && (
        <AboutMade
          generator={made.generator}
          version={made.version}
          generatedAt={made.generatedAt}
          elapsedMs={made.elapsedMs}
        />
      )}
    </>
  ) : null;

  return (
    <ModeSurface
      label="Skim"
      feature="gloss skim"
      mode="skim"
      about={about}
      /* **A head that stays put**: the stepper and the depth control, pinned
         above the scroller. Present only when there is a route to step — no
         empty row over the loading sentence (mode.md § the header row). */
      head={
        routed ? (
          <RouteHead view={view} />
        ) : view.figures > 0 ? (
          /* No route to step yet — none, loading, failed — but the figures
             need none: their chip alone, above the state below (plan 261011b). */
          <div className="skim-head">
            <div className="skim-head-end">
              <SkimParts parts={partChoices([], view.figures)} chosen={null} onPart={view.onFigures} alone />
            </div>
          </div>
        ) : null
      }
      foot={
        /* **A status-only foot.** The promise moved to the head's tooltip
           (SPIDERYARN-READING2-52), and the standing *Plan it again* went —
           Greg, 2026-09-29 (SPIDERYARN-READING2-53): *"remove the "Plan it
           again" button … let's just rely on the Metadata mode for that."*
           Metadata's *AI processing* has a Skim row, and the
           stale and profile-changed banners keep their own button, which
           carries the job there — hence the gate on those two. What is left is
           a job's progress, Stop and failure while one is starting, running or
           failed; idle, there is no foot at all. An outdated route has no
           banner (plan 260929c), so its job shows here.
           docs/plans/260929b-one-place-to-re-run-ai-processing.md. */
        owner &&
        ready &&
        /* No banner — not "no reason for one": a dismissed notice, profile
           (plan 261009i) or stale (plan 261010a), has no button left, so a job
           from Metadata shows here. */
        reason === null &&
        /* An added brief has no Metadata row (Sol F5 on plan 261027d), so its
           *Plan it again* stands here, idle or not: its *Edit* re-plans only
           a changed sentence, and this is the re-plan of the same one
           (stage 4 kept it). */
        (added || owner.job || owner.starting || owner.failed || (waiting && !owner.error)) ? (
          <div className="skim-foot">
            <div className="skim-again">{run("Plan it again", true)}</div>
          </div>
        ) : null
      }
    >
      {owner?.error && <ReadError error={owner.error} onRetry={owner.retryRead} />}

      {owner?.status === "loading" && <BandWaiting className="gloss-quiet">Looking for the route…</BandWaiting>}

      {owner?.status === "none" &&
        (added ? (
          /* **Never planned by itself**: the band's automatic run is the
             default's (useSkim.ts), so an added brief waits for this press.
             Its sentence is shown here too, since it is the only thing that
             says which route this is. */
          <div className="gloss-empty">
            {briefLine}
            <p>No route has been planned for this brief yet.</p>
            <p className="gloss-hint">{emptyHint(owner)}</p>
            {run("Plan this route")}
          </div>
        ) : (
          <div className="gloss-empty">
            <p>Nobody has planned a route through this one yet.</p>
            <p className="gloss-hint">{emptyHint(owner)}</p>
            {run("Plan the route")}
          </div>
        ))}

      {ready && (
        <>
          {owner && <RouteBanner owner={owner} stale={staleNotice} again={run("Plan it again", true)} />}

          {/* What the route was planned for, or the question — owner only,
              and only over a ready route (Sol F6: the empty state's automatic
              run would race a press). SkimPurpose.tsx. An added brief's
              line is its own sentence and *Edit*, and *New brief…* puts its
              box here; both carry the ▾ between briefs (plan 261027d). */}
          {added || newBrief ? briefLine : owner && (
            <PurposeLine
              key={owner.slug}
              owner={owner}
              bannerUp={reason !== null}
              picking={picking}
            />
          )}

          {/* The map of the pass being walked (`skim/13`, plan 261011r) —
              a visitor's too, since 2026-10-12 (plan 261012a). */}
          {routed && <PassIntro intro={passIntro(route, view.depth)} />}

          {total === 0 && <p className="gloss-quiet">This route has no stops.</p>}

          {total > 0 && (
            <div className="tl-scroll" ref={scroller}>
              <TooltipGroup delay={{ open: 240, close: 90 }} timeoutMs={400}>
                <ol className="skim-list">
                  {view.rows.map((row, index) => {
                    const place = row.place === null ? null : placeText(row.place);
                    const above = view.rows[index - 1]?.place;
                    const repeatedPlace = place !== null && above != null && place === placeText(above);
                    const words = rowWords(row, view.wholeWords);
                    const go = (
                      <button
                        type="button"
                        className="skim-go"
                        aria-current={row.current ? "step" : undefined}
                        disabled={row.missing}
                        onClick={() => view.onRow(row.key)}
                      >
                        <span className="skim-n">
                          {row.n}
                          {row.passes && <StopPasses passes={row.passes} drawn={view.depth} />}
                          {row.position !== null && <StopPosition at={row.position} current={row.current} />}
                        </span>
                        <span className="skim-what">
                          {/* A repeated section is said, not drawn: a ditto mark
                              beside a quotation reads as another quotation mark,
                              which is the report behind plan 260928e. */}
                          {repeatedPlace ? (
                            <span className="sr-only">{place}</span>
                          ) : (
                            <PlacePath place={row.place} />
                          )}
                          {/* The cue before the quote: it is the question to
                              read the passage with (Greg, SPIDERYARN-READING2-8J). */}
                          {/* Its card says what it is, for a mouse; the band's
                              (i) says the same for a keyboard and a finger,
                              since the question sits inside the row's button
                              and cannot take focus or a tap of its own
                              (plan 261009j, Sol's plan review F5). */}
                          {row.current && row.cue && (
                            <Tooltip content={<p>{SKIM_CUE_EXPLAINED}</p>} placement="top">
                              <span className="skim-cue">{row.cue}</span>
                            </Tooltip>
                          )}
                          {row.figure ? (
                            <FigureLabel figure={row.figure} text={words?.shown ?? row.figure.text} />
                          ) : (
                            words && <span className="skim-words">“<Excerpt blockId={row.blockId} words={words.shown} />”</span>
                          )}
                          {row.missing && <span className="skim-missing">{SKIM_STOP_MISSING}.</span>}
                        </span>
                      </button>
                    );
                    const below = row.current && view.card !== null && !cardIsEmpty(view.card);
                    return (
                      <li
                        key={row.key}
                        className={`skim-row${row.current ? " current" : ""}`}
                        data-stop={row.key}
                        {...{ [FOLLOW_ATTR]: row.key }}
                      >
                        {/* `piped`: the pips sit between the number and the
                            position line, so the line and the button laid over
                            it move down by their height (skim.css § .skim-pips). */}
                        <div className={`skim-line${row.passes ? " piped" : ""}`}>
                        {/* Always wrapped, enabled only while the row is cut, so the
                            button is never remounted as its row becomes current.
                            Controlled, which makes it mouse-only: a tap's
                            synthetic hover must not flash it (Sol, plan review). */}
                        <Tooltip
                          content={
                            row.missing ? (
                              <p>{SKIM_STOP_MISSING}.</p>
                            ) : words?.whole && row.figure ? (
                              <p className={voiceClass(row.figure.voice)}>{words.whole}</p>
                            ) : words?.whole ? (
                              <p>“<Excerpt blockId={row.blockId} words={words.whole} />”</p>
                            ) : null
                          }
                          enabled={row.missing || Boolean(words?.whole)}
                          open={tipFor === row.key}
                          onOpenChange={(open) =>
                            setTipFor((was) => (open ? row.key : was === row.key ? null : was))
                          }
                          className="skim-words-tip"
                        >
                          {go}
                        </Tooltip>
                        {/* **Where am I** — the position mark's card: a
                            sibling button laid over the mark, so a keyboard
                            and a finger reach it and it never presses the row
                            (Sol, 260929f F5). */}
                        {row.position !== null && row.where.length > 0 && (
                          <Tooltip
                            content={<WhereCard rows={row.where} />}
                            placement="right"
                            open={whereFor === row.key}
                            onOpenChange={(open) =>
                              setWhereFor((was) => (open ? row.key : was === row.key ? null : was))
                            }
                            className="where-tip"
                          >
                            <button
                              type="button"
                              className="skim-where"
                              aria-label={`Where stop ${row.n} is in the article`}
                              aria-expanded={whereFor === row.key}
                              onClick={() => setWhereFor((was) => (was === row.key ? null : row.key))}
                            />
                          </Tooltip>
                        )}
                        </div>
                        {below && view.card && (
                          <StopCardView
                            card={view.card}
                            open={snippet}
                            onToggle={toggle}
                            onCloseTerm={closeTerm}
                            termActions={view.termActions}
                            onAskTerm={view.onAskTerm}
                            onHidden={focusCurrentRow}
                            onOpen={view.onOpen}
                            canOpen={view.canOpen}
                          />
                        )}
                      </li>
                    );
                  })}
                </ol>
              </TooltipGroup>
            </div>
          )}
        </>
      )}
    </ModeSurface>
  );
}

/**
 * **The stop card** — see the file header. One cluster per artefact that has
 * something for this paragraph, in a fixed order: the words first (they are
 * what trips a skimmer), then the ideas and the study.
 *
 * **Terms and ideas are chips**, so the reader can stay in Skim (Greg,
 * SPIDERYARN-READING2-59: *"can we make them be expandable as well, like the
 * glossary"*). An idea opens in place to its statement, with an icon into
 * Ideas. A term opens the glossary's own card (`TermChip`): it opened in place
 * to one line of its sense until 2026-10-06.
 */
function StopCardView({
  card,
  open,
  onToggle,
  onCloseTerm,
  termActions,
  onAskTerm,
  onHidden,
  onOpen,
  canOpen,
}: {
  card: StopCard;
  open: OpenSnippet | null;
  onToggle(kind: OpenSnippet["kind"], id: string): void;
  onCloseTerm(id: string): void;
  /** `null` for a visitor. */
  termActions: TermActions | null;
  /** *Ask in chat* on a term's card; `null` for a visitor. */
  onAskTerm: AskAboutTerm | null;
  /** A term was hidden from its card, and its chip is gone or going. */
  onHidden(from: Element | null): void;
  onOpen(target: CardTarget): void;
  canOpen(target: CardTarget): boolean;
}) {
  const pinned = open?.kind === "term" ? open.id : null;
  const idea = open?.kind === "idea" ? (card.ideas.find((i) => i.id === open.id) ?? null) : null;
  return (
    <div className="skim-card">
      {card.terms.length > 0 && (
        <section className="skim-cluster" aria-label="Terms it uses">
          <p className="skim-cluster-h">Terms it uses</p>
          <div className="skim-chips">
            {card.terms.map(({ entry }) => (
              <TermChip
                key={entry.id}
                entry={entry}
                pinned={pinned === entry.id}
                onPress={() => onToggle("term", entry.id)}
                onUnpin={() => onCloseTerm(entry.id)}
                actions={termActions}
                onAsk={onAskTerm}
                onHidden={onHidden}
                onOpen={
                  canOpen({ kind: "term", id: entry.id })
                    ? () => onOpen({ kind: "term", id: entry.id })
                    : null
                }
              />
            ))}
          </div>
        </section>
      )}
      {card.ideas.length > 0 && (
        <section className="skim-cluster" aria-label="Ideas it bears on">
          <p className="skim-cluster-h">Ideas it bears on</p>
          <div className="skim-chips">
            {card.ideas.map((i) => (
              <button
                key={i.id}
                type="button"
                className={`skim-chip${i.id === idea?.id ? " on" : ""}`}
                aria-expanded={i.id === idea?.id}
                onClick={() => onToggle("idea", i.id)}
              >
                <span className="skim-chip-name">{i.name}</span>
              </button>
            ))}
          </div>
          {idea && (
            <div className="skim-sense">
              <p className="skim-sense-text">{idea.statement}</p>
              {canOpen({ kind: "idea", id: idea.id }) && (
                <OpenIn label="Open in Ideas" icon={<Lightbulb size={16} />} onOpen={() => onOpen({ kind: "idea", id: idea.id })} />
              )}
            </div>
          )}
        </section>
      )}
      {card.events.length > 0 && (
        <section className="skim-cluster" aria-label="Where it sits in the study">
          <p className="skim-cluster-h">Where it sits in the study</p>
          <ul>
            {card.events.map((event) => (
              <li key={event.id}>
                {canOpen({ kind: "event", id: event.id }) ? (
                  <button
                    type="button"
                    className="skim-link skim-event-label"
                    onClick={() => onOpen({ kind: "event", id: event.id })}
                  >
                    {event.label}
                  </button>
                ) : (
                  <span className="skim-event-label">{event.label}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/**
 * **A term chip, and the glossary's own card on it** — `TermCard`, the card
 * the prose draws for the same term, inside the shared `Tooltip`. Greg,
 * 2026-10-06 (spya-se0e4v): *"they should provide/reuse the usual 'go to
 * glossary' etc in rich tooltips"*. Plan 261006e.
 *
 * **Two things can hold it open, and they are kept apart.** Hover or focus
 * (`held`, here) is a mouse's and a keyboard's way in, and ends when they
 * leave. A press (`pinned`, the panel's one open snippet) is a finger's: a tap
 * opens the card and it stays until a tap elsewhere, because `Tooltip` does not
 * let hover close a controlled card a finger opened (Tooltip.tsx § `byTouch`).
 * A mouse click does not pin: the card is already up under the pointer, and
 * goes when the pointer does (GPT Sol, plan review F2).
 *
 * `onOpen` is the way into Glossary, or `null` when this reader has no
 * Glossary control. Then the card has no *Open in Glossary*. Its *Ask in chat*
 * (the owner's, since plan 261009k; *Dig deeper* until then) goes to Chat, so
 * it is drawn either way.
 */
function TermChip({
  entry,
  pinned,
  onPress,
  onUnpin,
  actions,
  onAsk,
  onHidden,
  onOpen,
}: {
  entry: GlossaryEntry;
  pinned: boolean;
  onPress(): void;
  onUnpin(): void;
  actions: TermActions | null;
  onAsk: AskAboutTerm | null;
  onHidden(from: Element | null): void;
  onOpen: (() => void) | null;
}) {
  const [held, setHeld] = useState(false);
  const pointerType = useRef<string | null>(null);
  const chip = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const open = held || pinned;
  const close = () => {
    setHeld(false);
    onUnpin();
  };
  /* Hide, and then put the keyboard somewhere: the chip is about to go. */
  const acts: TermActions | null = actions && {
    hiding: actions.hiding,
    setHidden: async (id, hidden) => {
      /* Keep our actual focus owner, not the whole cluster: another term can
         have focus by the time this write finishes. A mouse's Hide press may
         also leave unrelated keyboard focus untouched. */
      const active = document.activeElement;
      const from = active === chip.current || card.current?.contains(active) ? active : null;
      await actions.setHidden(id, hidden);
      onHidden(from);
    },
  };
  return (
    <Tooltip
      content={
        /* Its own scroller, with a height tied to the window, so the row of
           buttons under a long entry can be reached on a short screen
           (skim.css § .skim-term-card; plan review F3). */
        <div className="skim-term-card" ref={card}>
          <TermCard
            entry={entry}
            actions={acts}
            onAsk={onAsk}
            onClose={close}
            onOpen={
              onOpen
                ? () => {
                    close();
                    onOpen();
                  }
                : undefined
            }
          />
        </div>
      }
      /* Under the chip and kept there: a card thrown sideways would sit on
         the chips beside this one (Tooltip.tsx § `keepSide`). */
      placement="bottom"
      keepSide
      className="prose-card skim-term-tip"
      interactive={{ label: `${entry.name}, in the glossary` }}
      open={open}
      onOpenChange={(next) => (next ? setHeld(true) : close())}
    >
      <button
        ref={chip}
        type="button"
        className={`skim-chip${open ? " on" : ""}`}
        onPointerDown={(event) => { pointerType.current = event.pointerType; }}
        onPointerCancel={() => { pointerType.current = null; }}
        onKeyDown={() => { pointerType.current = null; }}
        onClick={() => {
          const touch = pointerType.current === "touch" || pointerType.current === "pen";
          pointerType.current = null;
          /* Focus can precede a tap's click. A finger still owns its pin and
             dismissal, even if focus has already held the card open. */
          if (touch) {
            setHeld(false);
            onPress();
            return;
          }
          /* Already up by hover or focus: a mouse click does not pin it. */
          if (held && !pinned) return;
          onPress();
        }}
      >
        <span className="skim-chip-name">{entry.name}</span>
      </button>
    </Tooltip>
  );
}

/**
 * **The door after the current stop's block** — "Next stop ›" mid-pass, and at
 * the end of a pass *More detail ›* (stop 1 of the next deeper pass), or no
 * button at all at the end of the deepest, only the line saying which pass
 * ended. *Go round again* sat beside it until Greg asked for it to go: ← walks
 * back, and ← on stop 1 goes to its passage (SPIDERYARN-READING2-51 and 4K,
 * plan 260929b). It is there because on an iPad
 * the reader's eyes and thumb are in the prose after reading a stop, and on a
 * narrow window the band has stepped aside altogether once a row is pressed
 * (F4). Only a row does that since 2026-10-03: the head's ‹ › and depth
 * buttons keep a covering band up (spya-kudr63, SkimMode.tsx § `moveTo`).
 *
 * **Walking the figures, every word says *figure*** (`DoorView`'s `noun`, plan
 * 261011b): *‹ Previous figure*, *Next figure ›* with the next one's caption
 * under it, *All figures*, and at the last *"End of the figures — 7."* with
 * nothing deeper.
 *
 * Drawn by `TableView` after the block's prose, outside `.prose`, on the path
 * `PdfFigureNotes` already uses (TableView.tsx § After the prose) — so it
 * shifts no comment anchor.
 */
export function SkimDoor({
  door,
  onPrevious,
  onNext,
  onDeeper,
  onRoute,
}: {
  door: DoorView | null;
  /**
   * *‹ Previous stop*, on the left — `null` on stop 1 of a pass, where there
   * is none (spya-gm858u, plan 261010t). The same step ← takes.
   */
  onPrevious: (() => void) | null;
  onNext(): void;
  onDeeper(): void;
  /** Bring the band back — offered only while it has stepped aside. */
  onRoute: (() => void) | null;
}) {
  if (door === null && onRoute === null) return null;
  /* With no door there is only *All stops*, and no walk to name: the route's. */
  const noun = door?.noun ?? "stop";
  const words = STEP_WORDS[noun];
  return (
    <div className="skim-door">
      <div className="skim-door-row">
        {/* Back on the left, the way on on the right — Greg: "the previous
            step is on the left-hand side and the next step is on the right,
            as it already is." */}
        {onPrevious && (
          <div className="skim-door-back">
            <StepTip head={`Previous ${noun}`} what={words.back} keyName="←" placement="top">
              <button type="button" className="skim-door-btn" onClick={onPrevious}>
                ‹ Previous {noun}
              </button>
            </StepTip>
          </div>
        )}
        <div className="skim-door-on">
          {onRoute && (
            <button type="button" className="skim-door-btn quiet" onClick={onRoute}>
              <Route size={14} />
              {words.all}
            </button>
          )}
          {door?.kind === "next" && (
            <StepTip head={words.on} what={words.next} keyName="→" placement="top">
              <button type="button" className="skim-door-btn" onClick={onNext}>
                {words.on} ›
              </button>
            </StepTip>
          )}
          {door?.kind === "end" && door.deeper && (
            <button
              type="button"
              className="skim-door-btn"
              data-tip={`Go on to ${door.deeper}: the next pass, in more detail`}
              onClick={onDeeper}
            >
              More detail ›
            </button>
          )}
        </div>
      </div>
      {/* Where the door leads: the next stop's cue, small and muted — or, at
          the end of a pass, which pass has ended. */}
      {/* The model's cue for the next stop; the fixed "End of …" line below
          shares `skim-door-cue` and stays UI, so the voice is on a modifier.
          A figure's is its caption, the author's words, or its name, ours —
          so its voice is computed (fonts.md § How to put an element in its voice). */}
      {door?.kind === "next" && door.noun === "stop" && door.cue && (
        <p className="skim-door-cue skim-door-cue-next">{door.cue}</p>
      )}
      {door?.kind === "next" && door.noun === "figure" && (
        <p className="skim-door-cue skim-door-caption">
          <span className={voiceClass(door.voice)}>{door.cue}</span>
        </p>
      )}
      {door?.kind === "end" && (
        <p className="skim-door-cue">
          {door.noun === "figure"
            ? `End of ${door.pass} — ${door.count}.`
            : `End of ${door.pass} — ${door.count} ${door.count === 1 ? "stop" : "stops"}.`}
        </p>
      )}
    </div>
  );
}

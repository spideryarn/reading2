/**
 * **The sub-modes, named once** — the chips inside a mode that change the whole
 * band: Learn's Recall | Explore | Quiz, Diagram's five pictures, Referee's six views,
 * Summary's Brief | Fuller | Thread, Structure's Fisheye | Expanded | Figures | Hover, Sources' Bibliography |
 * Not cited | Links | Reception | Claims.
 *
 * Greg, 2026-10-01 (SPIDERYARN-READING2-77):
 *
 * > In the Command bar, include sub-modes, e.g. Quiz mode, Illustrated diagram, etc.
 *
 * Until then each sub-mode's name lived in a private table inside the panel that
 * draws its chip (QuizPanel, DiagramPanel, RefereeMode, SummaryMode). The bar
 * needed the same words, so they moved here and the panels import them: a chip
 * and the bar row that opens it cannot be called different things.
 *
 * **Pure, and that is a constraint rather than a style**: command-match.ts ranks
 * these and must import no React (its own header says why), so nothing here may
 * either. The URL vocabularies themselves stay where they are parsed
 * (params.ts, diagram.ts, referee-views.ts, types.ts); this file only names
 * them. What a sub-mode *arms* is activation.ts § `subModeTarget`, next to the
 * mode table it extends.
 *
 * **Not a sub-mode, deliberately**: the orderings inside a mode (Quotes' rank,
 * Glossary's sort, Search's matcher), which reorder a band rather than replace
 * it. Summary's outline (`?summary=gists`) was the other, until it was removed
 * on 2026-10-01 (docs/plans/261001p-summary-loses-parts-and-sections-a-touch-wider.md).
 * docs/plans/261001d-command-bar-lists-sub-modes.md.
 */
import type { Mode } from "../modes.js";
import { DIAGRAMS, type DiagramKind } from "./diagram.js";
import { shownBehindTheSwitch } from "./experimental-visibility.js";
import type { LearnView, SourcesExperiment, SourcesView, StructureView, SummaryView } from "./params.js";
import { REFEREE_VIEWS, type RefereeView } from "./referee-views.js";

/**
 * **One sub-mode, as the mode it is in and which one.** A discriminated union
 * rather than `{ mode: Mode; view: string }`, so `{ mode: "learn", view:
 * "illustrated" }` does not compile.
 */
export type SubMode =
  | { readonly mode: "learn"; readonly view: LearnView }
  | { readonly mode: "diagram"; readonly view: DiagramKind }
  | { readonly mode: "referee"; readonly view: RefereeView }
  | { readonly mode: "summary"; readonly view: SummaryView }
  | { readonly mode: "structure"; readonly view: StructureView }
  | { readonly mode: "sources"; readonly view: SourcesView };

/** The modes that have sub-modes. */
export type ModeWithSubModes = SubMode["mode"];

/**
 * **What a sub-mode is called, and what the bar says about it.**
 *
 * `description` is the bar's one line, in the voice of `MODE_CATALOG`'s; the
 * chips keep their own longer tooltips. `experimental` is whether the chip is
 * behind the experimental-features switch *within* its mode — four of Diagram's
 * pictures are (Learn's Explore was, from 2026-10-05 to 2026-10-11); every
 * other mode puts the whole mode behind it or none.
 *
 * `aliases` is for a sub-mode a reader knows by another word, and two have
 * them: Summary's Thread, which was a mode, Tweets, until 2026-10-03, and
 * Learn's Recall, which took Learn's Tutorial in on 2026-10-20. They are the
 * row's own and not its parent's, because the parent's catalog aliases find the
 * *mode* row, which opens whatever view the address already names — typing
 * `tweets` would open Summary at Brief (GPT Sol, F3 of the 261003l review;
 * command-match.ts § `commandText`).
 */
export interface SubModeWords {
  readonly label: string;
  readonly description: string;
  readonly experimental: boolean;
  readonly aliases?: readonly string[];
}

/** Learn's three parts. The chip's words, QuizPanel.tsx § `LearnSubModeToggle`. */
export const LEARN_SUB_MODES: Readonly<Record<LearnView, SubModeWords>> = {
  recall: {
    label: "Recall",
    /* The second half since 2026-10-20, when Recall took Tutorial in: the one
       thing Tutorial's name said better was that a reader who has not read
       the piece is welcome too (docs/plans/261020m-recall-and-tutorial-become-one-recall.md). */
    description:
      "Say what you took from the piece, and find out where it holds up. Not read it yet? It takes you through it a piece at a time",
    /* Tutorial was its own chip from 2026-10-02 to 2026-10-20. The word still
       finds Recall in the command bar — a search word, not the live door's
       check (chat-commands.ts), which retires `submode:learn:tutorial` as it
       does any other retired target (GPT Sol's F7 on plan 261020m). */
    aliases: ["tutorial"],
    experimental: false,
  },
  explore: {
    label: "Explore",
    /* Widened 2026-10-05 (Greg, spya-mvmpks): not only the reader's own ideas
       but *"potential problems and criticisms and concerns"* about the piece. */
    description: "Think it through for yourself: your own ideas, where the piece may be weak, and what others say. Starts from what you have marked and discussed",
    /* Behind the switch from 2026-10-05, when Greg named the other three for
       the mainstream features (spya-cnqcjf); out on 2026-10-11, *"because
       it's useful"* (spya-jm0nfg). docs/project/experimental-features.md. */
    experimental: false,
  },
  quiz: {
    label: "Quiz",
    description: "The piece asks you questions, and your answers are marked against it",
    experimental: false,
  },
};

/**
 * **The parts of Learn to draw**, in chip order: every part that is not
 * behind the experimental-features switch, plus all of them when the switch is
 * on, plus the one the reader is in (`current`) — the bar's own rule,
 * experimental-visibility.ts. No part of Learn is behind the switch since
 * Explore came out on 2026-10-11, so today this returns all three; it stays
 * as the one place a new part would be gated.
 *
 * One function for the two places in the band that list the parts, the chips
 * (QuizPanel.tsx § `LearnSubModeToggle`) and the (i) (LearnAbout.tsx),
 * so they cannot show different sets. The command bar applies the same rule to
 * every mode's sub-modes at once (CommandBar.tsx § `subModeRows`).
 */
export function visibleLearnViews(on: boolean, current: LearnView): readonly LearnView[] {
  return (Object.keys(LEARN_SUB_MODES) as LearnView[]).filter((view) =>
    shownBehindTheSwitch({
      experimental: LEARN_SUB_MODES[view].experimental,
      on,
      current: view === current,
    }),
  );
}

/**
 * Diagram's five pictures. The chips (DiagramPanel.tsx § `KIND_UI`) read their
 * label and their place behind the switch from here and keep their icon and
 * their longer tooltip there. Sketch alone is not experimental — params.ts §
 * `diagramParam` says why it is the default for everybody.
 */
export const DIAGRAM_SUB_MODES: Readonly<Record<DiagramKind, SubModeWords>> = {
  force: {
    label: "Force",
    description: "Sections as bubbles that pull together where they talk about the same things",
    experimental: true,
  },
  drift: {
    label: "Drift",
    description: "One dot per paragraph, down the page in order and sideways by subject",
    experimental: true,
  },
  trail: {
    label: "Trail",
    description: "Drift's dots joined in reading order — does the piece travel or circle back",
    experimental: true,
  },
  sketch: {
    label: "Sketch",
    description: "A model reads the argument and draws its shape",
    experimental: false,
  },
  illustrated: {
    label: "Illustrated",
    description: "The Sketch, painted — an interpretation of the argument's shape",
    experimental: true,
  },
};

/** Referee's six views. The chips, RefereeMode.tsx § `RefereeViews`. */
export const REFEREE_SUB_MODES: Readonly<Record<RefereeView, SubModeWords>> = {
  criteria: {
    label: "Criteria",
    description: "Your own reviewing criteria, run over the piece",
    experimental: false,
  },
  promises: {
    label: "Promises",
    description: "What the piece promises, against the passages meant to deliver it",
    experimental: false,
  },
  mirror: {
    label: "Mirror",
    description: "Your own review comments, read back to you — never a verdict on the paper",
    experimental: false,
  },
  notes: {
    label: "Notes",
    description: "Your own notes, sorted major and minor by you, copied out in your words",
    experimental: false,
  },
  candidates: {
    label: "Candidates",
    description: "Who could review this piece, and what expertise it would take",
    experimental: false,
  },
  hidden: {
    label: "Hidden text",
    description: "Text the document hides from a reader but a model would read, found in its source",
    experimental: false,
  },
};

/**
 * Summary's three views: two plain-words lengths and the thread. The band's
 * segmented control, SummaryMode.tsx § `SummaryControls`; the order is the
 * control's (`SUMMARY_VIEWS`, params.ts). The Simple level left on 2026-10-03,
 * and stopped being written on 2026-10-04 (plan 261004f).
 * docs/plans/261003l-fewer-top-level-modes-tweets-become-summary-s-thread.md.
 */
export const SUMMARY_SUB_MODES: Readonly<Record<SummaryView, SubModeWords>> = {
  brief: {
    label: "Brief",
    description: "The piece in plain words, short and very simple",
    experimental: false,
  },
  fuller: {
    label: "Fuller",
    description: "The piece in plain words, longer and with more of the detail",
    experimental: false,
  },
  thread: {
    label: "Thread",
    description: "The article as a numbered thread of short posts",
    experimental: false,
    /* The thread's own name and aliases as a mode, until 2026-10-03, kept on
       purpose because readers type them (plan 261227e).
       `tweets` first: it is the word on every old link and in every reader's
       habit. */
    aliases: ["tweets", "tweet thread", "twitter", "x", "social"],
  },
};

/**
 * Structure's four views. The chips' words, StructureMode.tsx §
 * `StructureViewToggle`. Greg, 2026-10-01 (spya-gxyhcc); the order is the
 * toggle's, Fisheye first because it is the default. Hover last and behind the
 * switch, as an experiment Greg may revert (spya-kaxamm, plan 261024k).
 */
export const STRUCTURE_SUB_MODES: Readonly<Record<StructureView, SubModeWords>> = {
  fisheye: {
    label: "Fisheye",
    description: "Every part, opened up around the one you are reading",
    experimental: false,
  },
  expanded: {
    label: "Expanded",
    description: "Every part and section, each with its summary, in one list",
    experimental: false,
  },
  /* Skim's chip of the same name, over the same items (plan 261224f). Greg's own
     word for it was "media" (spya-tkxu4g), so that finds it too. */
  figures: {
    label: "Figures",
    description: "Every figure and table in the article, listed under its section",
    experimental: false,
    aliases: ["media", "tables", "images", "pictures", "videos"],
  },
  hover: {
    label: "Hover",
    description: "Like Fisheye, but resting the mouse on a row goes there, no click needed",
    experimental: true,
  },
};

/**
 * **Sources' ten sub-modes**: *Where it sits* (since 2026-10-25, plan
 * 261025h, the owner's default), Digest (since 2026-10-30, plan 261030b),
 * Bibliography (the Citations mode until
 * 2026-10-09), Not cited and Links (since 2026-10-11), then Reception and Claims (the Debate
 * mode's two, since 2026-10-03), Investigate (since 2026-10-20, plan 261020n), and
 * last the two experiments behind the switch, Guess first and Evidence first
 * (since 2026-10-26, plan 261025h, Stage 4). The command bar lists the eight
 * established views, in record order (`subModesOf`), and not the experiments;
 * the owner's chip row draws four of them, *Where it sits*, Digest, Bibliography and Links
 * (params.ts § `SOURCES_CHIPS`), and the other four are tools reached from
 * *Where it sits*, which keep their rows and aliases here. Greg,
 * 2026-10-09 (spya-vcvxu5): *"Let's call the sub-mode for citations listed in
 * this article (i.e. the former Citations mode) "Bibliography", and this
 * should be the first submode"*, and the original frame, *"what this
 * article cites and what other people say about it"*; Bibliography stayed
 * first until plan 261025h put *Where it sits* before it, and is still a
 * visitor's first.
 *
 * **The retired mode words are the rows' own aliases**, so typing `citations`
 * selects Bibliography and `debate` selects Reception, the views the old links
 * open (docs/project/mode.md § Retiring a mode, step 2). Bibliography also
 * took the Citations mode's bibliography words, as Thread took Tweets', and
 * Reception took Debate's words for what others say.
 * docs/plans/261009l-peer-review-mode-merges-citations-and-debate.md.
 */
export const SOURCES_SUB_MODES: Readonly<Record<SourcesView, SubModeWords>> = {
  /* The two free lists — what came after the piece, what it leans on — and
     the literature search, with the four tools under them. Plan 261025h,
     acting on Greg's answer to q-vg2b69. Its label is its own first alias in
     the command bar (`canonical`), so *where it sits* is not repeated here
     (tests/mode-catalog.test.ts § never another row's label). *Search the
     literature* is also the dossier's button. It is the declared exception
     to the generic find-in-article interpretation of a phrase starting
     *search*: the specific named destination wins without a second,
     contradictory row (command-match.ts § `VERBS`). */
  where: {
    label: "Where it sits",
    description:
      "What others say about this piece, and what it builds on: the papers that came after it, the works it leans on most, and a search of the literature",
    experimental: false,
    aliases: [
      "situate", "the literature", "where this piece sits", "literature search", "search the literature", "what came after",
      "papers citing it",
    ],
  },
  /* **The sources digest** (plan 261030b, Greg's spya-vqmfrs): one text to
     read over what the piece cites, who has taken it up, what it may have
     missed and which citations to check. Behind the experimental switch while
     Greg plays with it, because a press costs a dollar or so: `experimental`
     hides the command-bar row, and the chip row filters through the same
     rule (SourcesMode.tsx § `SourcesViews`). Moving it out is this flag and
     nothing else. Its label is its own first alias (`canonical`), so `digest`
     is not repeated as one. */
  digest: {
    label: "Digest",
    description:
      "What its sources say, in a few paragraphs: what it builds on, who has taken it up, what it may have missed, and which citations to check",
    experimental: true,
    aliases: ["sources digest", "citation digest", "what its sources say"],
  },
  bibliography: {
    label: "Bibliography",
    description: "What this piece cites: the works in its bibliography, each with a link",
    experimental: false,
    /* `works cited` is two words on purpose: `canonical` collapses whitespace
       and lower-cases, so it is stored already in the form a reader types. */
    aliases: [
      "citations", "references", "works cited", "refs", "reference list", "cited works",
    ],
  },
  /* Papers close to the piece that its Bibliography does not list, from
     OpenAlex's search, for the owner only (the visitor's band draws no chip;
     the command bar is the owner's). Beside Bibliography, because it is that
     list's other side. Plan 261011ac. `not cited` itself is the label, so not
     an alias (tests/mode-catalog.test.ts § never another row's label). */
  "not-cited": {
    label: "Not cited",
    description: "What this piece does not cite: papers close to it that its bibliography does not list",
    experimental: false,
    aliases: [
      "uncited", "related work", "related papers", "missing citations", "missing references",
      "what it does not cite", "what it leaves out",
    ],
  },
  /* The article's own hyperlinks, read off its markup in the browser: no model,
     nothing stored, nothing armed. Greg, 2026-10-10 (spya-s5mzkd): *"Maybe
     sources should have a submode for external links as well"*. Plan 261011d. */
  links: {
    label: "Links",
    description: "Where this piece links to: every web address in its text, in the order you meet it",
    experimental: false,
    aliases: ["hyperlinks", "external links", "outbound links", "web links", "urls"],
  },
  reception: {
    label: "Reception",
    description: "What others say about this piece: replies, reviews, and work that cites it",
    experimental: false,
    /* Debate's mode word and its catalog aliases until 2026-10-09. `reception`
       and `critiques` were refused as the mode's *name* because each presumes
       something false about the piece, and are harmless as words a reader
       types (src/mode-catalog.ts § `aliases`). */
    aliases: [
      "debate", "debate reception", "critiques", "responses", "criticism", "reactions", "commentary",
      "rebuttals", "counterarguments", "what others say", "replies",
    ],
  },
  claims: {
    label: "Claims",
    /* It starts from the piece's own sentences, which is what tells it from Reception:
       "What others say about each claim" read as a second Reception (spya-vh0z7s, plan 261010n). */
    description: "The claims this piece rests on, quoted from it: pick some to check against the web",
    experimental: false,
    /* Debate's compound until 2026-10-09, so *debate claims* still finds it.
       Not through command-match.ts § `FORMER_PARENT_NAMES`, which would give
       Bibliography a Debate compound it never had. */
    aliases: ["debate claims"],
  },
  /* The owner's questions for Chat about the piece and what others say: a
     few suggested, a few about its claims and the works it leans on, and a
     box. Greg, 2026-10-19 (spya-x4xpw4): *"a general Chat mode for Sources"*.
     Not called Chat, which is a mode's label (tests/mode-catalog.test.ts §
     never another row's label). Plan 261020n § Stage 2. */
  investigate: {
    label: "Investigate",
    description: "Questions about this piece and what others say: suggested ones or your own, answered in Chat with a web search",
    experimental: false,
    aliases: ["inquiry", "research", "ask the web", "what do others say", "sources chat", "dig deeper"],
  },
  /* **The two experiments**, behind the switch (plan 261025h, Stage 4, GPT
     Sol's F12 and F13). Reached only from *Where it sits*' tools row, so
     `subModesOf` leaves them out of the command bar; the words are the tools
     row's tooltips and the panels' own. */
  "guess-first": {
    label: "Guess first",
    description: "Predict what later work said about each passage before the search's verdicts are shown",
    experimental: true,
  },
  "evidence-first": {
    label: "Evidence first",
    description: "Read each passage beside what a source says, decide for yourself, then see the search's reading",
    experimental: true,
  },
};

/**
 * **Sources' experiments, as keys** — params.ts § `SOURCES_EXPERIMENTS`, which
 * this module may not import as a value (it would bring nuqs in). A `Record`
 * over the type, so a third experiment fails to compile here until it is
 * named.
 */
const SOURCES_EXPERIMENT_KEYS: Readonly<Record<SourcesExperiment, true>> = { "guess-first": true, "evidence-first": true };

/** The words for one sub-mode. A `switch` so a seventh mode with sub-modes fails to compile here. */
export function subModeWords(sub: SubMode): SubModeWords {
  switch (sub.mode) {
    case "learn":
      return LEARN_SUB_MODES[sub.view];
    case "diagram":
      return DIAGRAM_SUB_MODES[sub.view];
    case "referee":
      return REFEREE_SUB_MODES[sub.view];
    case "summary":
      return SUMMARY_SUB_MODES[sub.view];
    case "structure":
      return STRUCTURE_SUB_MODES[sub.view];
    case "sources":
      return SOURCES_SUB_MODES[sub.view];
    default: {
      const never: never = sub;
      return never;
    }
  }
}

/**
 * **A mode's sub-modes, in the order its chips are drawn.** Empty for a mode
 * without any. The orders are the vocabularies' own (`DIAGRAMS`,
 * `REFEREE_VIEWS`) — Greg's chip order, which DiagramPanel's refusal sentences
 * depend on — and Learn's, Summary's and Structure's are the record's, which
 * is the toggle's (`LEARN_VIEWS` and `SUMMARY_VIEWS` live in params.ts, which
 * this pure module may not import as a value).
 */
export function subModesOf(mode: Mode): readonly SubMode[] {
  switch (mode) {
    case "learn":
      return (Object.keys(LEARN_SUB_MODES) as LearnView[]).map((view) => ({ mode, view }));
    case "diagram":
      return DIAGRAMS.map((view) => ({ mode, view }));
    case "referee":
      return REFEREE_VIEWS.map((view) => ({ mode, view }));
    case "summary":
      return (Object.keys(SUMMARY_SUB_MODES) as SummaryView[]).map((view) => ({ mode, view }));
    case "structure":
      return (Object.keys(STRUCTURE_SUB_MODES) as StructureView[]).map((view) => ({ mode, view }));
    /* Not the two experiments, which are reached only from *Where it sits*'
       tools row (plan 261025h, Stage 4; params.ts § `SOURCES_EXPERIMENTS`). */
    case "sources":
      return (Object.keys(SOURCES_SUB_MODES) as SourcesView[])
        .filter((view) => !(view in SOURCES_EXPERIMENT_KEYS))
        .map((view) => ({ mode, view }));
    default:
      return [];
  }
}

/**
 * **What the address says once a sub-mode is open** — the query parameters to
 * write, `null` meaning *remove*. One function for both doors: the reading view
 * writes these through nuqs (Reader.tsx), the metadata page builds an href from
 * them (Dock.tsx), so the two cannot land in different places.
 *
 * Parser defaults are `null` here, just as nuqs writes them: Recall, Sketch,
 * Criteria and Brief disappear from the address rather than leaving a redundant
 * explicit default in metadata-page links. Learn's Quiz also clears `thread`: Learn's rule 1
 * (ConversationModes.tsx § LearnBand) — no frame in which the URL says both,
 * and one Back undoes the whole trip.
 */
export interface SubModeParams {
  readonly mode: ModeWithSubModes;
  readonly learn?: LearnView | null;
  readonly thread?: null;
  readonly diagram?: DiagramKind | null;
  readonly referee?: RefereeView | null;
  readonly summary?: SummaryView | null;
  readonly structure?: StructureView | null;
  readonly "sources"?: SourcesView | null;
}

export function subModeParams(sub: SubMode): SubModeParams {
  switch (sub.mode) {
    case "learn": {
      /* Each view by name: Recall is the default and so absent, Quiz clears
         `thread` (rule 1), and Explore keeps it as Recall does — each band
         overrules a stale one and writes its own. Mapping "not quiz" to Recall
         was right with two views and silently wrong with three. */
      const view = sub.view;
      switch (view) {
        case "quiz":
          return { mode: "learn", learn: "quiz", thread: null };
        case "explore":
          return { mode: "learn", learn: "explore" };
        case "recall":
          return { mode: "learn", learn: null };
        default: {
          const unknown: never = view;
          throw new Error(`unknown Learn view: ${String(unknown)}`);
        }
      }
    }
    case "diagram":
      return { mode: "diagram", diagram: sub.view === "sketch" ? null : sub.view };
    case "referee":
      return { mode: "referee", referee: sub.view === "criteria" ? null : sub.view };
    case "summary":
      return { mode: "summary", summary: sub.view === "brief" ? null : sub.view };
    case "structure":
      return { mode: "structure", structure: sub.view === "fisheye" ? null : sub.view };
    case "sources":
      return { mode: "sources", sources: sub.view === "where" ? null : sub.view };
    default: {
      const never: never = sub;
      return never;
    }
  }
}

/**
 * **What a press on a mode alone must write beyond `mode`**, given the
 * sub-mode parameters the address has kept — or `null`, which is nearly always
 * the answer: write `mode` and nothing else.
 *
 * A sub-mode parameter outlives its mode on purpose (url-state.md § a sub-mode
 * parameter outlives its mode), so pressing Learn with `learn=quiz` still
 * in the address returns the reader to the Quiz. That return is a navigation
 * *to Quiz*, and Learn's rule 1 says Quiz and a cleared `thread` are one
 * navigation: coming from a Chat conversation, `mode` alone would mount the
 * Quiz with Chat's thread still selected, for `LearnBand` to drop an effect
 * later (GPT Sol, F2 of the 261004l plan review). So that one return is
 * `subModeParams`' answer for Quiz, the same as the chip and the command bar's
 * row write, rather than a second copy of the rule.
 *
 * Only Quiz. Recall and Explore each overrule a stale thread
 * themselves and write their own, and no other mode's sub-mode touches a second
 * key. Both doors ask this: Reader.tsx § the Dock's `onMode`, and Dock.tsx §
 * `modeLinkHref` for the metadata page's link.
 */
export function returnToSubMode(
  next: Mode,
  retained: { readonly learn: LearnView },
): SubModeParams | null {
  return next === "learn" && retained.learn === "quiz"
    ? subModeParams({ mode: "learn", view: "quiz" })
    : null;
}

/** `search` with a sub-mode's parameters written into it. Leading `?` kept when there is anything. */
export function withSubMode(search: string, sub: SubMode): string {
  return withSubModeParams(search, subModeParams(sub));
}

/** `withSubMode`'s second half, for a caller that already holds the parameters (`returnToSubMode`). */
export function withSubModeParams(search: string, written: SubModeParams): string {
  const params = new URLSearchParams(search);
  for (const [key, value] of Object.entries(written)) {
    if (value === null) params.delete(key);
    else if (value !== undefined) params.set(key, value);
  }
  const out = params.toString();
  return out === "" ? "" : `?${out}`;
}

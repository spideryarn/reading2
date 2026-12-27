/**
 * **The re-run steps as a reader names them** — the label and the note that
 * Metadata's *AI processing* rows draw, and the words the command bar's
 * *<label> › Run again* rows answer to. One derivation for both, so the row
 * on the page and the row in the bar cannot call one step two things. The names
 * themselves come from step-names.ts; this file owns only the re-run-specific
 * notes and search words.
 *
 * Greg, 2026-10-01 (SPIDERYARN-READING2-8D):
 *
 * > Add a lot more Metadata functionality to Commands, e.g. to reprocess (a
 * > particular mode) with more powerful AI.
 *
 * ## Why this is a leaf
 *
 * `RERUN_LABEL` and `RERUN_COST_NOTE` were private to Metadata.tsx until
 * 2026-10-02, and the bar could not borrow them from there: Metadata imports
 * the Dock and the Dock imports the bar, so an import back would close a cycle
 * (GPT Sol's F8 on docs/plans/261002c-commands-do-more-and-an-interface-model-vision.md).
 * Copying them would be two sources for one label. So they live here, and this
 * file imports nothing of Metadata's, the Dock's or the bar's — only the step
 * list, the mode tables the bar already ranks against, and the Sketch's wait.
 *
 * **What stays in Metadata** is the glossary's *dynamic* label and note
 * (`GLOSSARY_RUN` there), which read the server's verdict for this article and
 * so are not a fact about the step. The bar uses the static hedge below, which
 * is true whichever way the run goes.
 */
import { MODE_CATALOG } from "../mode-catalog.js";
import type { ActionOutcome, Command } from "./command-match.js";
import type { Mode } from "../modes.js";
import { METADATA_RERUN_STEPS, type MetadataRerunStep } from "../rerun-steps.js";
import { MODE_LABEL } from "../title-text.js";
import { SKETCH_WAIT } from "./sketch-cost.js";
import { stepName } from "./step-names.js";
import { SOURCES_SUB_MODES, SUMMARY_SUB_MODES } from "./sub-modes.js";

export { METADATA_RERUN_STEPS, type MetadataRerunStep };

/**
 * The reader-facing name of each — the mode or sub-mode that shows what it
 * makes, as step-names.ts § `stepName` writes it (`Glossary`,
 * `Summary › Thread`), and never a second list of names for the same steps.
 * Until 2026-10-09 this was that second list, and it said *Thread* where the
 * button says *Summary › Thread* — plan 261009x.
 */
export const RERUN_LABEL: Readonly<Record<MetadataRerunStep, string>> = Object.fromEntries(
  METADATA_RERUN_STEPS.map((step) => [step, stepName(step)]),
) as Record<MetadataRerunStep, string>;

/**
 * **The rows for which "another model call" is not the whole story**,
 * said under the step's reader-facing name, before the press, because nothing else on the
 * page says it. Metadata.tsx § `RERUN_COST_NOTE`'s old home carried the long
 * version — the confirm these replaced, why the glossary's says both outcomes,
 * and why none names a price — and `RerunRow` there is where they are drawn.
 *
 * **No dollar figure**, since 2026-09-30 — Greg: *"i don't want any regular
 * users to know how much AI processing of their articles costs"*.
 * tests/no-ai-cost-for-readers.test.ts fails on a figure here.
 */
export const RERUN_COST_NOTE: Partial<Record<MetadataRerunStep, string>> = {
  /* Two facts the section's intro would otherwise contradict: the labels are
     gone until their follow-up lands, and "usually" because a missing
     checkpoint buys the whole call (src/rerun-steps.ts § `structure`). */
  structure:
    "Builds the outline again with today's Structure, usually reusing saved answers if nothing has changed. Paragraph labels are rewritten after it and are missing until then",
  glossary:
    /* *Up to date* is doing the work: `existingFor` refuses the old list when
       there is none, or the source, the prompt version or the reader profile
       differs — GPT Sol's second review listed the branches, and a note naming
       all four was too long to be read as a note. */
    "Adds more terms to an up-to-date list; otherwise writes a new one",
  sketch: `One model call, ${SKETCH_WAIT}`,
  reception:
    "One model call that searches the web, plus one search-free call to find themes when it keeps enough sources",
  skim: "Needs Quotes first; without them it stops before any model call",
};

/**
 * **The mode whose band shows this step's artefact**, where there is exactly
 * one — so its name and its nicknames can name the re-run too: `rerun terms`
 * reaches the glossary because `terms` already reaches Glossary.
 *
 * Absent for the steps that are not a mode of their own: the arc (one sentence
 * per part in Structure and Marginalia), the quiz (a sub-mode of Learn), the
 * sketch (one of Diagram's five pictures —
 * `rerun diagram` would be a guess about which), cross-references (links in the
 * prose), and **both of Summary's steps**: the plain-words lengths and the
 * thread. Summary shows two artefacts, so borrowing its name and aliases for
 * either step would make `rerun summarise` a guess — and for the thread it
 * would make `rerun summary` force a thread (GPT Sol, F5 of the 261003l
 * review). Each is named by hand in `RERUN_ALSO_CALLED` instead. **And both
 * of Sources'**, since 2026-10-09, for the same reason: borrowing its name
 * for Bibliography and the Reception search would make `rerun sources` (or
 * `rerun peer review`, its old name) a guess between two paid runs (GPT Sol's F8 on plan 261009l). A `Partial`
 * on purpose: a mode borrowed wrongly would teach the bar a word that runs
 * something the reader did not name.
 */
const RERUN_MODE: Partial<Record<MetadataRerunStep, Mode>> = {
  structure: "structure",
  glossary: "glossary",
  quotes: "quotes",
  ideas: "ideas",
  timeline: "timeline",
  faq: "faq",
  skim: "skim",
};

/**
 * **Names a reader might use that neither the label nor a mode supplies.**
 * Sparse, for the reason that still limits the mode aliases, which are no
 * longer sparse themselves (reading-view-overview.md § The command bar): the
 * cost of a loose alias is not a missed match, it is the wrong row ranked
 * first — and every row this table names spends.
 */
const RERUN_ALSO_CALLED: Partial<Record<MetadataRerunStep, readonly string[]>> = {
  crossrefs: ["cross references", "crossrefs"],
  relations: ["relations"],
  /* `summary` and the mode's two spellings, written here because Summary is
     not this step's `RERUN_MODE` (above): `rerun summary` writes the
     plain-words lengths again and never a thread. */
  simple: [
    "simple", "simple summary", "summary", "summarise", "summarize",
    /* Its two sub-modes by name, read from the same owner as the joint label. */
    SUMMARY_SUB_MODES.brief.label, SUMMARY_SUB_MODES.fuller.label,
  ],
  /* The thread's name and aliases as a mode, Tweets, kept when that went on
     2026-10-03 so `rerun tweets` still forces the thread. Read them from Thread's row so
     a later rename reaches this one too. Not `x`: `rerun x` is too little to
     hang a paid run on. */
  thread: (SUMMARY_SUB_MODES.thread.aliases ?? []).filter((alias) => alias !== "x"),
  /* **Each of Sources' re-runs answers to its own sub-mode's words** —
     the retired mode word first (`citations`, `debate`), then the nicknames the
     two modes had, which are the sub-mode rows' own aliases now
     (sub-modes.ts § `SOURCES_SUB_MODES`). Never `sources` or `peer review`:
     plan 261009l, GPT Sol's F8. */
  bibliography: SOURCES_SUB_MODES.bibliography.aliases ?? [],
  reception: SOURCES_SUB_MODES.reception.aliases ?? [],
};

/**
 * **The verbs that turn a name into a re-run**, each spelled as a whole phrase
 * around the name. GPT Sol's F3 on plan 261002c: the matcher compares the whole
 * query against one label or one alias at a time and never combines tokens
 * (command-match.ts § `TIERS`), so the generic verbs on their own — the first
 * draft's aliases — matched `rerun` and nothing after it, and the plan's own
 * example, `rerun glossary`, found no row. So every phrase a reader would type
 * is written out, per name.
 */
const RERUN_PHRASES: readonly ((name: string) => string)[] = [
  (x) => `rerun ${x}`,
  (x) => `re-run ${x}`,
  (x) => `regenerate ${x}`,
  (x) => `redo ${x}`,
  (x) => `refresh ${x}`,
  (x) => `${x} again`,
  (x) => `run ${x} again`,
];

/** Every name the step answers to, lower-case and without repeats. */
function rerunNames(step: MetadataRerunStep): readonly string[] {
  const mode = RERUN_MODE[step];
  const label = RERUN_LABEL[step];
  const names = [
    /* **The last part of a `Mode › Sub` path, and never the whole of it.**
       Nobody types the arrow, and the whole path would put the parent's name
       at the front of a phrase: `rerun peer review › bibliography` answers
       `rerun peer review`, which must pick neither paid run (GPT Sol's F8 on
       plan 261009l). Plan 261009x. */
    label.split(" › ").at(-1) ?? label,
    ...(mode === undefined ? [] : [MODE_LABEL[mode], ...MODE_CATALOG[mode].aliases]),
    ...(RERUN_ALSO_CALLED[step] ?? []),
  ].map((n) => n.toLowerCase());
  return [...new Set(names)];
}

/**
 * **What the command bar's re-run row for one step says, and the words that
 * find it** — the `CommandWords` half of the row, with no closure in it, so
 * that the ranking can be tested on exactly what production ranks
 * (tests/command-match-rerun-and-find.test.ts) and so that the day an interface
 * model needs a serialisable catalogue of commands, this half already is one
 * (docs/project/chat-llm-help-commands-vision.md).
 *
 * The label is `<name> › Run again` — the name first, so typing `glossary`
 * finds it on the label, a tie the Glossary *mode* wins by coming earlier in
 * the list (CommandBar.tsx § `commands`).
 *
 * The description is the step's note where it has one, and otherwise the two
 * facts the Metadata section's own intro line states: it is free to the
 * reader, and what is there now stays until the new run succeeds. Nothing
 * here says *out of date* — the bar knows no more about that than the page
 * does.
 */
export interface RerunWords {
  readonly label: string;
  readonly description: string;
  readonly aliases: readonly string[];
}

export function rerunWords(step: MetadataRerunStep): RerunWords {
  return {
    label: `${RERUN_LABEL[step]} › Run again`,
    description:
      RERUN_COST_NOTE[step] ?? "Written again from scratch; free, and what is here stays until it succeeds",
    aliases: rerunNames(step).flatMap((name) => RERUN_PHRASES.map((phrase) => phrase(name))),
  };
}

/**
 * **The bar's row for one step** — its words, and what Enter does.
 *
 * `generates: true` because every press is a forced model run, the thing the
 * marker exists to say (CommandBar.tsx § `GENERATES_MARKER`). `typedOnly`
 * because there are fourteen (command-match.ts § `CommandWords`). Every step of
 * `METADATA_RERUN_STEPS`, **whatever the experimental switch says** — the
 * decision rerun-steps.ts records and Metadata already follows: the switch
 * hides a bar's clutter, never the way to redo something already made (GPT
 * Sol's F7).
 *
 * `run` is the caller's, because what it does is a closure over the job queue
 * and the address (CommandBar.tsx § `rerunRows`); this builds the rest so that
 * the ranking tests hold exactly the row production holds.
 */
export function rerunCommand(
  step: MetadataRerunStep,
  run: () => ActionOutcome | Promise<ActionOutcome>,
): Command {
  return {
    kind: "action",
    id: `rerun-${step}`,
    ...rerunWords(step),
    generates: true,
    typedOnly: true,
    /* It posts a paid run. */
    opensOnly: false,
    run,
  };
}

/**
 * **The Metadata section a re-run lands in** — `?section=` on the Metadata
 * page (params.ts § `sectionParam`), where that step's `RerunRow` shows the run
 * it watches for.
 *
 * Never the mode itself, and this is the finding that decided the shape of the
 * feature (GPT Sol's F1 on plan 261002c): a mode opened with no artefact arms
 * generate-on-open, and `force` is part of the work key on the server
 * (src/store/jobs.ts), so the forced run the bar just started and the unforced
 * one the band would start are two jobs, and two paid runs.
 */
export const RERUN_LANDS_IN = "ai-processing" as const;

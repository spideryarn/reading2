/**
 * **The jobs an import's first full publication queues**: one per main mode,
 * and the cross-references. A shared leaf — the server reads it when it
 * publishes (src/store/pg-revisions.ts § `publishRevisionIn`), the add page
 * reads it to say what the tick box does (src/web/auto-modes.ts).
 * docs/plans/261004h-post-import-modes-decided-on-the-server-for-every-import-path.md.
 *
 * ## Written out, not derived
 *
 * The list is "every mode outside the experimental switch that makes
 * something, by the step it makes". That derivation reads `modeStep` in
 * src/web/activation.ts, which imports the browser's job engine, so the server
 * cannot run it. The steps are therefore named here, and
 * tests/auto-modes.test.tsx holds this list equal to the derived one
 * (`derivedAutoModeSteps`, src/web/auto-modes.ts): a mode moved in or out of
 * the switch fails that test until this line is changed too.
 *
 * This module imports src/step-order.ts and types, nothing else, so both sides
 * can import it (tests/client-imports.test.ts).
 */
import { STEP_ORDER } from "./step-order.js";
import type { StepName } from "./types.js";

/**
 * The steps queued, in `STEP_ORDER`.
 *
 * `simple` is Summary's plain-words levels (Brief and Fuller); `glossary`,
 * `quotes` and `skim` are their own modes'; `bibliography` is Sources'
 * Bibliography since 2026-10-09 (not its
 * Reception search or its Claims list, which wait for their own chips — plan
 * 261009l § On import); `crossrefs` belongs to no mode — the links from a phrase in one
 * passage to the passage that backs it sit in the prose in every mode
 * (docs/plans/260930f-cross-reference-links-between-blocks-with-a-rich-hover-preview.md § 3).
 *
 * **Not `relations`**, Marginalia's relation words (so, but, vs). It was on
 * the list for part of 2026-10-05, and came off the same day: Greg chose to
 * make the words the first time the column is shown rather than for every
 * import (src/web/useRelations.ts;
 * docs/plans/261005d-marginalia-out-of-the-experimental-switch.md).
 *
 * **Not `thread`**, Summary's thread. It was on the list from 2026-09-30 to
 * 2026-10-22; Greg took it off: "I don't think we need to generate the thread
 * submode by default. I think we should generate that if someone presses on
 * it". Opening the Thread view writes it (src/web/useArticleThread.ts;
 * docs/plans/261022b-summary-thread-writes-only-when-pressed.md).
 *
 * **Not `ideas`**, since 2026-10-29. Greg (`spya-shwpw5`): "I don't think the
 * ideas mode is that helpful, and from memory, I think it's quite expensive …
 * if it is, I'd be inclined to say that we shouldn't run it by default." It
 * was: a median $0.19 an article, the dearest step here after Summary.
 * Opening Ideas writes it. Skim, which reads it, plans without it on import
 * (`autoModeRequests` below); docs/plans/261029c-ideas-off-by-default-and-quiz-in-the-margin.md.
 */
export const AUTO_MODE_STEPS: readonly StepName[] = [
  "glossary",
  "quotes",
  "simple",
  "skim",
  "bibliography",
  "crossrefs",
];

/**
 * **Which steps read another step's artefact** — a copy of the `reads` in
 * `STEP_SHARING` (src/sharing-steps.ts), which is the rule the server's queue
 * acts on. A copy because that module takes a type from src/store/, and the
 * browser may not reach it even for a type (tests/client-imports.test.ts);
 * tests/auto-modes.test.tsx holds the two equal, so a new dependency there
 * fails here rather than going unnoticed.
 */
export const STEP_READS: Partial<Record<StepName, readonly StepName[]>> = {
  illustrated: ["sketch"],
  skim: ["quotes", "ideas"],
  /* Not a main mode, so no import job carries it: a Bibliography's
     publication queues it (plan 261017h). Here because the copy must be whole. */
  "citation-blurbs": ["bibliography"],
  /* Not a main mode either: the owner's press makes it (plan 261024o). Here
     because the copy must be whole. */
  situate: ["bibliography", "citation-blurbs"],
  /* Not a main mode either: the owner's press makes it (plan 261030b). Here
     because the copy must be whole. */
  "sources-digest": ["bibliography"],
};

/**
 * **What each job asks for**: the step, with the steps it reads in front of it
 * (`STEP_READS` above) **that an import queues too**, in `STEP_ORDER`.
 *
 * So Skim's job is `["quotes", "skim"]`, and its route is planned without the
 * Ideas, which the step accepts (`ideas: null` in src/skim.ts § `skimInput`,
 * hashed, so Ideas made later mark the route stale). A read the import does
 * not queue is left out on purpose: carrying `ideas` here bought it on every
 * import, inside Skim's job, after Greg took it off the list (plan 261029c).
 * If the panel opens with no Quotes yet it posts the same steps
 * (`precededBy`, src/web/useSkim.ts); if they have become ready it posts a
 * narrower, differently keyed job, which the article's line keeps behind this
 * one and whose Skim step then skips as current — a redundant row rather than
 * a second paid run.
 *
 * Carrying its reads is what makes this job correct whatever its place in the
 * line: normally the Quotes job is ahead of it, it waits for it (it writes
 * what that writes), and its first step skips as current. If the Quotes job
 * failed, this job tries Quotes once more itself.
 */
export function autoModeRequests(): StepName[][] {
  return AUTO_MODE_STEPS.map((step) => {
    const reads = (STEP_READS[step] ?? []).filter((read) => AUTO_MODE_STEPS.includes(read));
    return STEP_ORDER.filter((s) => s === step || reads.includes(s));
  });
}

/**
 * **The order the jobs are queued in**: the ones that read nothing
 * (`together`), then the rest (`after`). Not `autoModeRequests()`'s order:
 * `crossrefs` sorts last in `STEP_ORDER` but reads nothing, so it goes before
 * Skim. The publication stamps them one microsecond apart in this order.
 */
export function autoModePosts(): { together: StepName[][]; after: StepName[][] } {
  const requests = autoModeRequests();
  return {
    together: requests.filter((steps) => steps.length === 1),
    after: requests.filter((steps) => steps.length > 1),
  };
}

/**
 * **One pipeline step, run from a reading-view surface**: the job that is
 * writing this article's artefact, the button that asks for one, and the two
 * quite different ways that can go wrong.
 *
 * Four surfaces wanted exactly this and each had grown its own copy — a
 * `writesX(job)` predicate, an `onFinished` wrapper, a `useJobs(...)`, a `job`
 * memo, and `postFailed`/`startedId`/`stopped`/`failed`, in that order, and
 * byte-identical apart from the step name. `jscpd` found three of the four; the
 * fourth is inline in a component, which is why it was invisible to the tool
 * and is a good part of the reason it drifted.
 *
 * That drift is the argument for this module rather than the line count.
 * `useGlossary` learned the `queue.error` trick and `useIdeas` did not, and
 * told the reader *"The request did not reach the server."* about jobs the
 * server had received and refused, for a day. `ArticleThreadPanel.tsx` worked out what
 * forcing a step does to the steps after it and none of the other three
 * recorded it. Every paragraph below existed in one, two or three of the four.
 *
 * ## The read half is next door
 *
 * Each surface still owns its own GET, its own `status`, its own 404 branch and
 * its own artefact state — those differ substantively and stay put. What was
 * genuinely shared is the *ordering* of the reads, which `useGlossary` alone had
 * (generations, a one-in-flight dedupe and a trailing fetch) and the seven
 * others did not, and which changing behaviour made its own piece of work
 * (docs/plans/260828aj-simplification-wave-2.md § 2.6). That landed on
 * 2026-09-02 as **[`useOrderedRead`](./useOrderedRead.ts)** — read it beside
 * this file, because the two halves meet at one line: the `onFinished` a caller
 * passes here must be the read's `refresh`, never its `reload`. A `reload`
 * *joins* the GET already in flight, which may have read the artefact before the
 * job wrote it, and the new one is then lost for good
 * (tests/artefact-read-race.test.tsx).
 *
 * ## Who uses it
 *
 * **Fifteen call sites.** Fourteen are step-specific surfaces: Arc, Glossary,
 * Ideas, Illustrated, Quotes, Quiz, Sketch, Timeline, FAQ, Reception, Skim,
 * Bibliography and the Thread page. The fifteenth is `RerunRow` in Metadata,
 * generic over its offered step. This line has repeatedly lagged the real list;
 * `rg 'useStepJob\\(' src/web` is the inventory, not this paragraph.
 *
 * **The fifteenth is a dozen mounts rather than one**, and it is the first caller
 * that is not a mode's own panel: Metadata's *AI processing* section puts
 * a row per offered step on screen at once
 * (docs/plans/260907d-re-run-any-generated-mode-from-the-metadata-page.md).
 * A component per row rather than a loop of hooks, for the ordinary reason —
 * and a row's subscription is a `useSyncExternalStore` subscription to one
 * shared engine, not a poll.
 *
 * The thread page came last, a day after the other three, because it had a
 * hundred lines of another session's uncommitted work in it on the day this was
 * extracted and editing it would have taken their changes along. It is the one
 * whose copy was inline in a component rather than in a hook, which is why
 * `jscpd` never saw it and why it drifted furthest — and for that whole day it
 * carried the bug in `failed` that § `failed` below describes, because the fix
 * lived here and nothing propagated it.
 *
 * That is the argument for the module in one sentence: a fix that lands in a
 * shared place reaches every caller, and a fix that lands in one of four copies
 * reaches one.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { jobWorthRetrying } from "../job-failure.js";
import { driverStalled } from "../job-state.js";
import { worthRetrying } from "../messages.js";
/* **From the leaf, not from `src/pipeline.ts`.** This read
   `import type { StepBefore } from "../pipeline.js"` until 2026-09-04, on the
   argument that `import type` is erased (`verbatimModuleSyntax`) so none of the
   pipeline reaches the browser bundle. True about the bundle, and beside the
   point: the rule tests/client-imports.test.ts enforces is that the client
   reaches only leaves, and it went red on this. `src/step-order.ts` is that
   leaf — it holds the order itself, imports one type and nothing else, and
   `src/pipeline.ts` re-exports it, so there is still one ordering.
   src/step-order.ts § `StepBefore`. */
import type { StepBefore } from "../step-order.js";
import type { Job, JobRefusal, StepName } from "../types.js";
import { type QueueCadence, useJobs } from "./useJobs.js";

/**
 * What a surface can vary about one run. Everything else is the step's own.
 *
 * Not exported: every caller builds one inline at `start(...)`, and wave 2's
 * §1.5 was a whole item about five near-identical types exported out of these
 * same five files with nothing importing them.
 */
interface StepRun<S extends StepName> {
  /**
   * Run it even though the step thinks its artefact is current.
   *
   * Turned into `force: [step]` — the step **named** — and never a positional
   * or blanket force. **Every step this hook is used for is in
   * `FORCE_ONLY_WHEN_NAMED`** (src/pipeline.ts), and it is not a coincidence — a
   * step a surface offers a button for is a step that knows whether it is
   * current. (**One exception**: `structure`, from StructureNotice.tsx since
   * 2026-10-05 and Metadata's re-run row since 2026-10-29. It has no freshness
   * check at all, so naming it is what makes a one-step job run, and nothing
   * follows it in that job for the cascade to sweep in;
   * tests/metadata-rerun-steps.test.ts asserts exactly that.)
   *
   * The concrete callers now cover all thirteen members of that set. Metadata's
   * `METADATA_RERUN_STEPS` (src/rerun-steps.ts) is the deliberate subset:
   * `illustrated` is not offered there, and
   * `tests/metadata-rerun-steps.test.ts` pins its membership rather than leaving
   * it to this paragraph.
   * Being in that set means the force-cascade is not allowed to speak for them:
   * unnamed is unforced, silently, and the reader would watch a job start, run
   * and change nothing. (This said *"all four … `glossary`, `summary`, `ideas`,
   * `thread`"* until 2026-09-03, naming a step that no longer exists.)
   *
   * The naming matters in the other direction too. **Forcing a step forces
   * every step after it** — `cascadeForce` in src/jobs.ts — so a force that
   * named something earlier in `STEP_ORDER` would buy extra model calls on
   * steps whose inputs never moved. Naming exactly the one step this job runs
   * is what keeps a rewrite the price of one artefact. (Recorded only in
   * `ArticleThreadPanel.tsx` until this module existed, where it read as a fact about
   * `thread` being last in `STEP_ORDER` rather than a rule.)
   */
  force?: boolean;
  /**
   * Whether this run uses the reader's profile. Defaults to yes.
   *
   * Sent **only when it is `false`**, so the ordinary request is the same bytes
   * it has always been and absent goes on meaning yes — the server reads it the
   * same way, src/routes.ts § `parseJobRequest`.
   *
   * **Only Find more sets it now**, passing the list's own recorded setting so
   * a top-up is asked the way the list was written (useGlossary.ts § `more`,
   * useQuotes.ts § `regenerate`). The *Use your profile* checkbox that set it
   * everywhere else went on 2026-09-13.
   */
  useProfile?: boolean;
  /**
   * **The reader's note on how the Illustrated picture should come out** —
   * sent as `illustrationNote`, and only when there is one, so every other
   * request is the same bytes it has always been. The server refuses it on a
   * job that does not name `illustrated` (src/routes.ts § `parseJobRequest`),
   * so a mode other than Illustrated passing one fails loudly rather than
   * sending a field nothing reads. Plan 261002j.
   */
  illustrationNote?: string;
  /**
   * **The added Skim brief to plan a route for** — sent as `skimBrief`, and
   * only when there is one, so the default's request is the same bytes it has
   * always been. The server refuses it beside any step but `quotes`, `ideas`
   * and `skim` (src/routes.ts § `parseSkimBrief`). Plan 261027d.
   */
  skimBrief?: string;
  /**
   * **Steps this one needs run first, in the same job.**
   *
   * One job holding many steps is what the queue is already for: `orderSteps`
   * (src/jobs.ts) puts the names through a `Set` and sorts them by `STEP_ORDER`,
   * so the server decides what runs before what and the browser cannot get it
   * wrong. The alternative — two POSTs sequenced by the client — puts the
   * ordering in a tab that can be closed halfway through.
   *
   * **Named, not positional**, for the same reason `force` is: a caller says
   * which steps, and nothing here infers a prefix of `STEP_ORDER`. The only
   * caller today is Illustrated asking for `["sketch"]` — the one step in this
   * app whose input is another step's artefact (src/pipeline.ts § illustrated).
   *
   * **`StepBefore<S>` is what makes the name true, and it is a fix rather than
   * decoration.** `orderSteps` sorts by `STEP_ORDER` and by nothing else, so a
   * caller naming a *later* step here would get it back **after** their own:
   * `precededBy: ["assets"]` on `structure` comes out as `["structure",
   * "assets"]`, a "preceding" step that runs afterwards, with nothing anywhere
   * saying so. GPT Sol reproduced exactly that on 2026-09-03. No caller does it,
   * so this was a trap for the next one rather than a live bug — and the choice
   * was between making the name true and dropping the name. `StepBefore` is
   * `STEP_ORDER` read as a type (src/step-order.ts), so the compiler refuses the
   * wrong name at the call site and lists the ones it would take, which is
   * earlier and louder than anything a test could do.
   *
   * The one hole: `S` is inferred from the `step` argument, so a caller who
   * passes a `StepName`-typed **variable** rather than a literal widens it and
   * the check quietly becomes no check. The callers that use `precededBy`
   * instantiate the hook with literal steps; Metadata's generic caller does not
   * use this option.
   *
   * **Each of them is a paid step in its own right**, so a surface that passes
   * this owes the reader the price of all of them *before* the press, not after.
   * That is the whole of what the refusal it replaces was protecting:
   * *"not `enqueue(["sketch", "illustrated"])`, which turns one press into a
   * hidden $0.20 charge and a three-minute wait that nothing warned about"* —
   * the objection was to the hiding, not to the chain.
   *
   * **`force` still names only this hook's own step**, never these — `force:
   * [step]` in `start` below, and nothing widens it.
   *
   * This said *"forcing an earlier step would cascade over everything after
   * it"* until 2026-09-03, and that is not the reason: a force from here cannot
   * reach a preceding step at all. `cascadeForce` (src/jobs.ts) starts at the
   * **first** forced name and looks only at what follows it, and a preceding
   * step is by definition before it. The reason is the plain one underneath —
   * a preceding step is wanted only if it is not already current, and
   * `stepIsDone` is the thing that gets to decide that.
   */
  precededBy?: readonly StepBefore<S>[];
  /**
   * **This step and the rest of the import after it** — `steps` is left out of
   * the request, so the server's `DEFAULT_INGEST_STEPS` applies and `force`
   * cascades from this step. The shelf's *Re-fetch and rebuild* sends the same
   * body (ShelfEntry.tsx § `rerun`). One caller: RefetchArticle.tsx, with
   * `fetch`. Plan 261228d.
   */
  wholeImport?: boolean;
}

/**
 * **A run that ended badly, and what the reader can do about it.**
 *
 * One value rather than a sentence beside a boolean beside a callback, for the
 * reason `postFailure` below already gives about its own two halves: *"the
 * failure and its reason are one value … so no later edit can set one and
 * forget the other"*. A panel cannot wire the message and forget the
 * retryability, because there is nothing to forget — they arrive together or
 * not at all.
 *
 * This was a bare `string | null` until 2026-09-03, which is what let
 * `JobProgress` redraw its ordinary run button under **every** failure while
 * the shelf card next door had been consulting `retryable` since August. Same
 * job, same failure, two different answers.
 */
export interface StepFailure {
  /**
   * What to show the reader.
   *
   * Off the record for a job that failed — `job.error`, which since 2026-09-03
   * is a sentence somebody wrote for a reader rather than whatever a step
   * threw (src/job-failure.ts) — and from the server's own refusal for a POST
   * that never produced a job.
   */
  message: string;
  /**
   * Whether another go at this could come out differently.
   *
   * `jobWorthRetrying` for a job on the record, so the band and the shelf card
   * cannot disagree about one job; `worthRetrying` on the sentence for a
   * refusal that never became one, which is the same fallback every other
   * surface uses for a stored message. Both read *nobody said* as **yes** —
   * src/job-failure.ts § Which way to be wrong.
   */
  retryable: boolean;
  /**
   * Run the failed job again, repeating forced steps — or `null` when there is
   * no job to run.
   *
   * Null is the POST that never landed: there is no id, so the honest
   * affordance is the ordinary run button, which `JobProgress` is already
   * drawing. Being null is *not* the same as `retryable` being false, and the
   * two are separate fields for that reason: one is a judgement about the
   * failure, the other is whether there is anything to point the judgement at.
   */
  retry: (() => void) | null;
  /**
   * Its Retry fetches the page again and does everything over, rather than
   * skipping what finished: a forced fetch's work went with its failed draft
   * (`forceForRetry`, src/jobs.ts). `JobProgress` words the button off this.
   */
  startsOver?: boolean;
  /**
   * **A re-fetch refused because nothing in it was the old text** (`Job.refused`):
   * what came back, and the owner's two answers. `keep` dismisses the job, so
   * the offer does not come back. Plan 270102a.
   */
  refused?: JobRefusal["shown"] & { replace: () => void; keep: () => void };
}

/** A mode's artefact hold can wrap the job-level Retry as well as its forced verb. */
export type RetryHold = (start: () => Promise<string | null>) => Promise<void>;

/**
 * @typeParam S the step this hook was made for — inferred from the `step`
 *   argument, and what `StepRun.precededBy` is checked against. Defaults to the
 *   whole union, which is what a bare `StepJob` annotation gets: the precedence
 *   check widens away with it, so annotate `StepJob<"sketch">` if you write one.
 */
export interface StepJob<S extends StepName = StepName> {
  /** Register this mount's artefact hold for Retry; cleanup removes only this registration. */
  registerRetryHold?(hold: RetryHold): () => void;
  /**
   * The job writing this article's artefact, if one is. Null otherwise.
   *
   * Found in the polled list rather than remembered from the click, which is
   * what makes a run started in **another tab** show up here as progress rather
   * than as a button that appears to do nothing. `enqueue` hands back the job
   * already in flight for an identical request (src/jobs.ts), so pressing the
   * button twice cannot start a second one.
   *
   * **Not a CLI run.** This said "another tab, `npm run glossary`" until
   * 2026-09-02, and the second half was never true: those command lines call
   * the generators directly and write no job record, so nothing about them ever
   * reaches this list. They are outside the queue, which means a panel that
   * sees an artefact absent can start a paid call beside one. That is a
   * developer's own foot rather than a reader's; what changes here is that
   * nothing claims otherwise.
   */
  job: Job | null;
  /**
   * The job list has been read at least once, so `job === null` means *no job*
   * rather than *not looked yet*. A pass-through of `useJobs().loaded`; the
   * Regenerate hold reads it (rewrite-hold.ts § What releases it).
   */
  loaded: boolean;
  /**
   * Why the run stopped, if it stopped badly — whether this session started it
   * or merely watched it. See `watchedId` below for why the second half
   * matters, and for the two ways it was got wrong first.
   */
  failed: StepFailure | null;
  /**
   * **This tab can see the job and cannot move it.** A separate question from
   * anything on the record, and the reason it comes through here.
   *
   * `drive` (src/web/jobEngine.ts) catches a failed `POST /advance`, waits, and
   * retries for ever without a word, so a job whose advance route keeps
   * answering 500 sits confidently at `running` while every status poll looks
   * healthy — docs/reusable/silent-success.md, in the one loop built to prevent
   * a stalled ingest.
   *
   * **Not on `Job`, and deliberately not through `displayJob`.** The count is
   * the engine's, per tab, durable nowhere; the job itself is fine and it is
   * the *connection* that is unwell, so the reader needs both facts rather than
   * one overriding the other. src/job-state.ts § Transport health is not a job
   * state has the argument in full.
   *
   * It comes through this hook because this hook already holds the queue
   * subscription — GPT Sol, 2026-09-01, on stage 5 having shown the warning on
   * the shelf card and not in the band: *"a reader drawing a sketch or
   * generating a glossary may never look at the shelf card; their only surface
   * can therefore spin indefinitely without the warning."*
   */
  stalled: boolean;
  /**
   * **The POST has gone and the queue has not seen the job yet.**
   *
   * A state the surfaces did not have, and its absence was visible: between the
   * press and the job appearing in the poll, `job` is null and `JobProgress`
   * draws its ordinary run button again. So a reader who pressed once was
   * offered the button a second time before anything had happened — and after
   * an automatic run, offered it before they had pressed anything at all.
   *
   * It is not "a job is queued": that is `job`, off the record. This is the
   * gap between the two, owned by the mount that made the request, and it ends
   * the moment the id `start` returned turns up in a list.
   */
  starting: boolean;
  /**
   * Ask for a run. Resolves once the POST has been answered, not when the job
   * has — with the new job's id, or null when nothing was made. The id is for
   * Regenerate's hold, which outlives the mount that pressed (rewrite-hold.ts).
   */
  start(run?: StepRun<S>): Promise<string | null>;
  /**
   * **This job is in the list and is over** — done, failed or cancelled. Null
   * for one the list has not shown yet, which from here looks the same as one
   * that never existed: rewrite-hold.ts § Why the hold carries the job's id.
   */
  ended(jobId: string): "done" | "error" | "cancelled" | null;
  cancel(id: string): void;
}

/**
 * **The body of `POST /api/jobs` for one step**, as `start` sends it — and as
 * the command bar's *Run again* rows send it (CommandBar.tsx § `rerunRows`),
 * which is why it is out here rather than inline in `start`: two callers that
 * each spelled the body would be two places to get `force` wrong, and the
 * mistake is silent either way (see `force` on `StepRun` — a positional force
 * buys extra model calls, a missing one a run that changes nothing).
 *
 * Exported because the bar is not a mode's panel and has no `useStepJob` of
 * its own: it starts a run for whichever step was named and then hands the
 * reader to the Metadata row that watches it.
 */
export function stepRunRequest<S extends StepName>(
  slug: string,
  step: S,
  { force = false, useProfile = true, precededBy, wholeImport = false, illustrationNote, skimBrief }: StepRun<S> = {},
): {
  slug: string;
  steps?: StepName[];
  force?: StepName[];
  useProfile?: false;
  illustrationNote?: string;
  skimBrief?: string;
} {
  const note = illustrationNote?.trim();
  return {
    slug,
    /* Sent in reading order because that is what the request means, not
       because the order is load-bearing: `orderSteps` sorts by `STEP_ORDER`
       on arrival, so a client that named them backwards would get the same
       run. `precededBy` defaults to nothing, so the ordinary request is
       still the same two-field body it has always been. */
    ...(wholeImport ? {} : { steps: [...(precededBy ?? []), step] }),
    /* The step named, never a positional force — see `force` on `StepRun`
       for both halves of why. */
    ...(force ? { force: [step] } : {}),
    ...(useProfile ? {} : { useProfile: false as const }),
    ...(note ? { illustrationNote: note } : {}),
    ...(skimBrief ? { skimBrief } : {}),
  };
}

/**
 * Is this job one that would write the artefact this step writes — **for this
 * target**? Every step has one artefact per article but Skim, whose `skim`
 * step can be asked for one added brief's route instead of the default's
 * (`Job.skimBrief`, plan 261027d). `brief` is that id, or `null` for the
 * default: a job for another brief, or the default's job seen from a brief, is
 * not this surface's, or the default's band would show a brief's progress and
 * Metadata's Skim row would offer to retry it (GPT Sol's C4 on stage 2). A
 * brief job's Quotes and Ideas are ordinary prerequisites, so only its `skim`
 * is scoped.
 */
export function writesStep(job: Job, step: StepName, brief: string | null = null): boolean {
  if (!job.steps.some((s) => s.name === step)) return false;
  /* Metadata watches a web rebuild, including the shelf's. An import can
     already be readable while its job runs (`headingsFirst`). An upload reads
     local bytes, a reset reuses the stored copy and fetch alone only replaces
     the source. */
  if (step === "fetch") {
    return (
      job.reset === undefined &&
      job.upload === undefined &&
      job.steps.some((s) => s.name === "fetch" && s.force === true) &&
      job.steps.some((s) => s.name === "extract") &&
      job.steps.some((s) => s.name === "blocks") &&
      job.steps.some((s) => s.name === "structure" && !s.headingsFirst)
    );
  }
  return step !== "skim" || (job.skimBrief ?? null) === brief;
}

/**
 * **Hear this step finish for this article, and nothing else** — the
 * completion half of `useStepJob`, for a surface that shows an artefact it must
 * never make.
 *
 * Marginalia's feed is the reason (plan 261002d): it reads FAQ, Reception and
 * Ideas through their read halves, and with the margin open beside the band
 * that runs one of them, the band's read was refreshed and the margin's was
 * not. The always-mounted reads `OwnedReader` holds for the prose — citations,
 * glossary, quotes, quiz — are the others: the band refreshed them, but only while it
 * was mounted (useBibliography.ts § An always-mounted read is not an always-fresh
 * read). Calling `useStepJob` in either place would work and would hand each a
 * `start` it must never call — the thing the read halves were split out to
 * prevent.
 *
 * **Quiet, always.** It buys no idle poll and no poll on arrival
 * (`jobEngine.subscribeQuietly`), so mounting it costs nothing: it hears a
 * completion only while the engine is already polling for somebody's job,
 * which it is whenever a band in this tab started one. A job finished in
 * another tab while this one's engine is idle is not heard; the next mount's
 * opening read picks it up.
 *
 * **Narrower than `useStepJob` by one case, knowingly.** The engine's first job
 * list of the session is a baseline, not news, so a job that was already `done`
 * on it is never announced. `useStepJob` covers that for a job *it* started
 * (§ the reconciliation effect, keyed on the id its POST returned); this hook
 * starts nothing, so it has no id to watch for. The window is a band press
 * before the session's first poll answers, and a reopen reads it anyway.
 *
 * @param onFinished pass the read's `refresh`, never its `reload` — the same
 *   rule as `useStepJob`'s, for the same reason (useOrderedRead.ts).
 */
export function useStepFinished(slug: string, step: StepName, onFinished: () => void): void {
  const announce = useCallback(
    (job: Job) => {
      if (job.slug === slug && writesStep(job, step)) onFinished();
    },
    [slug, step, onFinished],
  );
  useJobs("quiet", announce);
}

/**
 * @param onFinished called when a job **for this article** that runs **this
 *   step** reaches `done` — so the surface can reload whatever it just wrote.
 *   The filtering is here so that no caller has to remember it; all four had
 *   written the same two-clause `if`.
 *
 *   **Pass the read's `refresh`, not its `reload`** — `useOrderedRead`, and § The
   *   read half is next door above. Every artefact reader does now.
 *
 *   `onFinished` rather than watching for a status change, because `useJobs`
 *   already knows which jobs it has announced and which were merely on the
 *   shelf when the mode was opened — so opening a band does not refetch once
 *   per historical job.
 *
 * @param cadence `useJobs`'s `QueueCadence`, and required for the same reason.
 *
 *   **The cost, said out loud:** `"watches-queue"` puts the shared engine on
 *   its idle cadence, so sitting in one of these modes is one small request
 *   every eight seconds while the tab is visible. What it buys is that a run
 *   started in another tab shows up here as progress rather than as a button
 *   that appears to do nothing — and **not** a CLI run, which writes no job
 *   record at all: see `job` above. Closing the band stops the idle poll
 *   again — src/web/jobEngine.ts § When it polls — and never stops a job that
 *   is actually running. A mode's band should pay it.
 *
 *   `"quiet"` is the same job, progress and completion with no idle poll — so
 *   no cross-tab run noticed until something else polls. Only for a caller
 *   mounted where nobody has opened anything, which today is `useArc`.
 */
export function useStepJob<S extends StepName>(
  slug: string,
  step: S,
  onFinished: () => void,
  cadence: QueueCadence,
  /**
   * **Skim's target**: an added brief's id, or `null` (the default, and every
   * other step). The job list, the completion and the failure are this
   * target's alone (`writesStep`), and `start` names it on every request, so
   * a caller cannot press for one route while watching another's job.
   */
  brief: string | null = null,
): StepJob<S> {
  /**
   * Ids this mount has already announced through `onFinished`.
   *
   * Read by the reconciliation below, which has to tell *the engine never told
   * anybody about this one* from *the engine has just told me*. A ref rather
   * than state because it is written from inside an effect and read from
   * another effect in the same commit — see the reconciliation for why the
   * order is what makes it work.
   */
  const announced = useRef<Set<string>>(new Set());
  const announce = useCallback(
    (job: Job) => {
      if (job.slug !== slug || !writesStep(job, step, brief)) return;
      announced.current.add(job.id);
      onFinished();
    },
    [slug, step, brief, onFinished],
  );
  const queue = useJobs(cadence, announce);

  /**
   * **The job this panel is about**: the one running this step on this article,
   * or — if none is running — the one that will run next.
   *
   * This was `.find(active)` over `queue.jobs` until 2026-09-02, and that was
   * only ever right while an article could hold one active job. It can hold a
   * *line* now, and `queue.jobs` is **newest first** (`listJobs`, src/jobs.ts),
   * so a panel with two matching jobs bound to the newer one and silently
   * dropped the older one's progress and its failure. Two matching jobs is not
   * exotic: a forced and an unforced glossary both write `glossary`, and their
   * work keys differ, so `enqueueOrGet` does not collapse them.
   *
   * **Running first, then the oldest queued.** A running job is the one whose
   * progress there is anything to show. With none running, the oldest queued is
   * the one `claim`'s predecessor rule will take next — same order,
   * `(createdAt, id)` — so the panel is about the run that is about to happen
   * rather than about whichever row sorted first.
   *
   * `queue.jobs` is not re-sorted, only scanned: the comparison is between the
   * two or three rows that match, and building a sorted copy of every job on
   * every poll to pick one of them is work nobody reads.
   */
  const job = useMemo(() => {
    const mine = queue.jobs.filter((j) => j.slug === slug && writesStep(j, step, brief));
    const running = mine.find((j) => j.status === "running");
    if (running) return running;
    let oldest: Job | null = null;
    for (const candidate of mine) {
      if (candidate.status !== "queued") continue;
      if (!oldest) {
        oldest = candidate;
        continue;
      }
      /* The same tie-break as the store's, so the panel and the claim cannot
         disagree about which of two jobs queued in one millisecond goes first —
         src/store/pg-jobs.ts § `blockedByAnother`. */
      if (candidate.createdAt < oldest.createdAt) oldest = candidate;
      else if (candidate.createdAt === oldest.createdAt && candidate.id < oldest.id) {
        oldest = candidate;
      }
    }
    return oldest;
  }, [queue.jobs, slug, step, brief]);

  /**
   * What went wrong, in the two quite different ways it can.
   *
   * `postFailure` is the request never producing a job: nothing will arrive in
   * the polled list to explain the silence, so the surface has to say it
   * itself. `watchedId` is the other one, and it is why that is not the whole
   * story — a job that fails *leaves* the running set, so without it the button
   * would simply reappear as though nothing had happened.
   *
   * **The failure and its reason are one value**, not a boolean beside a
   * string, so no later edit can set one and forget the other — which is
   * precisely how the four copies of this drifted in the first place. `null`
   * means the last press produced a job.
   */
  const [postFailure, setPostFailure] = useState<{ reason: string | null } | null>(null);
  /**
   * **The last run this mount has anything to say about**, whoever started it.
   *
   * Two rounds of getting this wrong, and they are worth keeping because they
   * are opposite errors:
   *
   * **It was only the job this hook started.** `job` above deliberately reads
   * the queue rather than a remembered click, so a run from the CLI, the shelf
   * or another tab shows up as progress — and then, when it *failed*, it simply
   * left the queued/running set. The row vanished, the artefact on screen was
   * unchanged, and nothing was said: which reads exactly like the run having
   * finished and changed nothing. On `sketch` that is about a minute.
   *
   * **Then it was `startedId ?? seenId`**, which is the same bug with the sign
   * flipped. Once this mount had started anything, that id won for good: a
   * later run from elsewhere could fail and be ignored, and — worse, because it
   * invents rather than loses — an *old* failure of ours came back out from
   * behind a newer run's spinner, about a job that had since succeeded.
   *
   * So it is **one id, and always the latest**. `start` writes it because a job
   * that fails between the POST and the next poll is never seen running and the
   * press is the only record of it; the effect then overwrites it with whatever
   * is running now. Both ⟨Sol⟩, 2026-08-30, the second one reviewing the fix to
   * the first — which is the argument for a second round rather than one.
   *
   * **Only what this mount saw**, which keeps the original promise: an old
   * failure from another day is not dug up and presented as news, because this
   * is never set for a job that was already over when the panel opened.
   */
  const [watchedId, setWatchedId] = useState<string | null>(null);
  useEffect(() => {
    if (!job) return;
    setWatchedId(job.id);
    /* Something is running, so "the request never landed" is no longer a true
       account of anything on screen. Without this it would sit under a live
       spinner until the next press. */
    setPostFailure(null);
  }, [job]);

  /**
   * **The id the last `start` returned, until the queue has accounted for it.**
   *
   * A ref rather than state because nothing renders it: it exists so the effect
   * below can ask *has the job I just made turned up yet*, and a render for
   * that question would be a render for nothing.
   */
  const startedId = useRef<string | null>(null);
  /* State removes the button on the next commit; this ref closes the smaller
     window before that commit, when two click events can still invoke the same
     Retry handler — two paid retries, since Metadata's rows stopped asking
     first on 2026-09-30. It stays held after the POST answers until the
     returned job is present in the queue, matching `starting` rather than only
     the request, and a refusal releases it. GPT Sol's code review.

     **Retry only, not `start`.** `start` is called twice on purpose — a mode
     that starts itself and then a press before the first job is polled
     (tests/modes-that-start-themselves.test.tsx, tests/step-job-force.test.tsx
     both went red with it there). Metadata's run button latches in `RerunRow`
     instead, where one press is the whole of what it means. */
  const inFlight = useRef(false);
  const retryHold = useRef<RetryHold | null>(null);
  const registerRetryHold = useCallback((hold: RetryHold) => {
    retryHold.current = hold;
    return () => {
      if (retryHold.current === hold) retryHold.current = null;
    };
  }, []);
  const [starting, setStarting] = useState(false);

  /**
   * **A job that was already `done` on the first poll is otherwise never
   * announced, and the panel waits for ever.**
   *
   * `recordCompletions` (src/web/jobEngine.ts) treats the engine's first job
   * list as a baseline rather than as news, and it is right to: opening the app
   * does not make every job that ever succeeded finish again. But the engine
   * polls whether or not anything is mounted, so *this* sequence is real and
   * happens on a fast step:
   *
   *  1. the panel's GET 404s — `status: "none"`;
   *  2. the panel posts, and the job finishes;
   *  3. the engine's **first** list of the session carries it as `done`;
   *  4. nothing is announced, `load` is never called again, and the panel shows
   *     *nobody has done this yet* over an artefact that exists.
   *
   * The reader's only move from there is to ask for it again, which is the loop
   * this whole feature is supposed to have closed. GPT Sol, 2026-09-02, and it
   * is invisible unless you read the poller's seeding rule against the panel's
   * state machine.
   *
   * So: **the exact id `start` returned**, reconciled once. Not "any historical
   * completion", which would turn every job on the shelf into news and refetch
   * once per record — the thing the baseline rule exists to prevent.
   *
   * `announced` is what keeps a job that finishes normally from being reloaded
   * twice. `useJobs`'s drain effect is registered before this one — it is
   * called first, at the top of this hook — so by the time this runs, the
   * engine has already had its say about the same list.
   */
  useEffect(() => {
    const id = startedId.current;
    if (id === null) return;
    const seen = queue.jobs.find((j) => j.id === id);
    if (!seen) return;
    /* It exists, so the request is no longer merely in flight. */
    setStarting(false);
    inFlight.current = false;
    startedId.current = null;
    if (seen.status === "queued" || seen.status === "running") return;
    if (seen.status === "done" && !announced.current.has(id)) onFinished();
  }, [queue.jobs, onFinished]);
  /**
   * The watched job, once it has stopped badly — and whether it is worth
   * another go.
   *
   * **The id comes out with it**, because a Retry is a job-level action and
   * `job` above is null by the time this is non-null: a failed job leaves the
   * queued/running set, which is the whole reason `watchedId` exists. Without
   * the id the band could say *try again* and have nothing to try.
   *
   * `jobWorthRetrying` and not a comparison written here, so the band and the
   * shelf card ask one question of one function — src/job-failure.ts. A cancel
   * is always worth another go: the reader stopped it, which is not the same as
   * not wanting it, and Retry skips whatever finished before they did.
   */
  const stopped = useMemo(() => {
    /* **Or a refused re-fetch this mount never saw running**, unlike any other
       old failure: it is a question waiting for the owner, and the shelf card
       sends them here to answer it. Not once something later has fetched or is
       fetching; a later attempt that just failed changed nothing, so it still stands. */
    const latestFetch =
      step === "fetch"
        ? queue.jobs
            .filter((j) => j.slug === slug && writesStep(j, step))
            .filter((j) => j.refused || (j.status !== "error" && j.status !== "cancelled"))
            .reduce<Job | undefined>((a, b) => (a && a.createdAt >= b.createdAt ? a : b), undefined)
        : undefined;
    const watched = watchedId ? queue.jobs.find((j) => j.id === watchedId) : undefined;
    const mine = watched && !watched.refused
      ? watched
      : latestFetch?.refused
        ? latestFetch
        : undefined;
    if (!mine) return null;
    const startsOver = !mine.upload && mine.steps.some((s) => s.name === "fetch" && s.force === true);
    if (mine.status === "error") {
      return {
        id: mine.id,
        message: mine.error ?? "The job failed.",
        retryable: jobWorthRetrying(mine),
        startsOver,
        refused: mine.refused?.shown,
      };
    }
    if (mine.status === "cancelled") return { id: mine.id, message: "Stopped.", retryable: true, startsOver };
    return null;
  }, [queue.jobs, watchedId, slug, step]);

  const start = useCallback(
    async (run: StepRun<S> = {}) => {
      setWatchedId(null);
      /* Before the `await`, so the button is gone for the whole of the round
         trip rather than from whenever it comes back. */
      setStarting(true);
      /* The body is `stepRunRequest`'s, shared with the command bar. */
      const started = await queue.run(stepRunRequest(slug, step, brief === null ? run : { ...run, skimBrief: brief }));
      /* **The reason is taken here, and kept.** See `failed` below: the two
         obvious places to read it from are both wrong, and this is the one
         instant at which the right value is available. */
      setPostFailure(started === null ? { reason: queue.lastFailure() } : null);
      if (started) {
        setWatchedId(started.id);
        startedId.current = started.id;
        return started.id;
      }
      /* Nothing was made, so there is nothing to wait for and the button is the
         right thing to show — with the reason under it. */
      startedId.current = null;
      setStarting(false);
      return null;
    },
    [queue, slug, step, brief],
  );

  /**
   * **A Retry holds *Starting…* across its round trip, as `start` does.**
   *
   * It was `void queue.retry(id)` until 2026-09-30, which left the failure —
   * and so its Retry button — on screen until a poll found the new job: a
   * double click sent two retries. Harmless while the Metadata page asked
   * before every Retry; not once it stopped asking (Greg, SPIDERYARN-READING2-64,
   * docs/plans/260930e-metadata-run-it-without-a-confirm-and-start-again-in-the-rerun-section.md,
   * found by GPT Sol's plan review).
   *
   * `starting` wins over `failed` in `JobProgress`, so setting it before the
   * `await` takes the button away at once. The route answers with the new
   * job, and it becomes the watched one exactly as a started job does, so the
   * effect above clears `starting` when the list carries it. `watchedId` is
   * left alone until then: on a refused retry the old failure, and its Retry,
   * come back as they were.
   */
  const again = useCallback(
    async (id: string, how: "retry" | "replace") => {
      /* React commits a discrete click promptly in the browser, but the action
         itself must still be single-flight: two events can reach this closure
         before that commit removes the button. */
      if (inFlight.current) return null;
      inFlight.current = true;
      setStarting(true);
      const next = await queue[how](id);
      if (next) {
        setWatchedId(next.id);
        startedId.current = next.id;
        return next.id;
      }
      inFlight.current = false;
      setStarting(false);
      /* A refused Retry leaves the old failure up. A refused replacement means
         the offer is spent, so say why instead of offering it again. */
      if (how === "replace") setPostFailure({ reason: queue.lastFailure() });
      return null;
    },
    [queue],
  );
  const retry = (id: string) => again(id, "retry");

  /**
   * **A failed POST does not mean the request never landed.** `queue.run`
   * returns null for *any* throw, and `readJson` throws on a 4xx or a 5xx
   * (src/web/useJobs.ts § `act`) — so a job the server received and **refused**,
   * for quota or auth or a bad step, is one of these. `useIdeas` said *"The
   * request did not reach the server."* here until 2026-08-28, which is a false
   * claim about what happened and threw away the server's own reason.
   *
   * ## Neither obvious way of getting that reason works
   *
   * **Reading `queue.error` inside `start`** gives you the value from the
   * render that created the closure. `useJobs` sets it during the same `await`,
   * so what you read is the *previous* error, or null — which is how a failed
   * request ends up reported as nothing at all. Learned on the thread page, met
   * again in the glossary.
   *
   * **Reading `queue.error` at render** — the fix all four copies had, and it
   * is right for about one frame. `error` is shared with the poller, and
   * `act`'s own `finally` starts a poll the instant the POST fails; the server
   * is fine, the poll succeeds, and its `setError(null)` takes the sentence
   * away again. The reader is left with the fallback below, which says nothing.
   * Found by a GPT Sol review of the built code, 2026-08-28, and its point
   * about the *test* is the sharper half: a posed queue has no poll, so the
   * test that came with that fix proved the ternary and not the sequence.
   *
   * So the reason is snapshotted in `start`, out of `queue.lastFailure()` — a
   * ref that only the actions write and no poll can clear —
   * and held until the next press.
   * `tests/refused-job-reason-survives.test.tsx` drives the real sequence.
   */
  /* **A refusal used to be on a clock**, because one of them named a job: the
     409 for an article that already had different work in flight, which expired
     when that job did. There is no such refusal any more — a second job on one
     article is queued rather than turned away — so what is left is the ordinary
     kind: a quota, a bad step, a dead network. Those are true until the next
     press, which is when `start` clears this. */
  /* **Built here rather than inside the memo above**, because it closes over
     `queue.retry` — a fresh function on every render, so putting it in the
     memo's dependencies would defeat the memo, and leaving it out would be a
     stale closure. The `.find` is what is worth memoising; a two-field object
     is not. Same shape as `cancel` in the returned interface below. */
  const failed: StepFailure | null = postFailure
    ? {
        message: postFailure.reason ?? "Couldn't start the job.",
        /* No `failureKind` to read — nothing became a job — so the sentence is
           all there is, which is exactly what `worthRetrying` is for. A quota
           refusal carries `[pay-free]` and correctly withholds the offer; an
           unrecognised sentence keeps it. */
        retryable: worthRetrying(postFailure.reason),
        /* Nothing to retry: the run button beside this message *is* the retry. */
        retry: null,
      }
    : stopped
      ? {
          message: stopped.message,
          retryable: stopped.retryable,
          startsOver: stopped.startsOver,
          /* Retry writes an artefact too. Its hold must survive the new job
             finishing, just as the mode's forced verb does. */
          ...(stopped.refused && {
            refused: {
              ...stopped.refused,
              replace: () => void again(stopped.id, "replace"),
              /* All of them: a refused Retry leaves the earlier refusal too, and
                 dismissing only the last would bring that one back up. */
              keep: () => {
                for (const j of queue.jobs) if (j.slug === slug && j.refused) void queue.forget(j.id);
              },
            },
          }),
          retry: () => void (retryHold.current ? retryHold.current(() => retry(stopped.id)) : retry(stopped.id)),
        }
      : null;

  /* `driverStalled` rather than a comparison written out here, so the threshold
     lives in one place — the shelf card asks the same function. */
  const stalled = job !== null && driverStalled(queue.driverFailures, job.id);

  return {
    registerRetryHold,
    job,
    loaded: queue.loaded,
    failed,
    stalled,
    /* Never both. Once the job is on the record it is the thing to draw, and a
       spinner over a spinner is a state nobody can read. */
    starting: starting && job === null,
    start,
    ended: (jobId) => {
      const seen = queue.jobs.find((j) => j.id === jobId);
      return seen && (seen.status === "done" || seen.status === "error" || seen.status === "cancelled")
        ? seen.status
        : null;
    },
    /* `void`, because the interface promises nothing to await: every surface
       fires this from a click and the outcome arrives through the polled list. */
    cancel: (id) => void queue.cancel(id),
  };
}

/**
 * The one arithmetic relationship between this repo's job lease and its host.
 *
 * `LEASE_MS - DEADLINE_MARGIN_MS` is when a claimant aborts its own step.
 * `maxDuration` in vercel.json is when the platform kills the function. The
 * first must happen before the second, or the lease stops meaning *the process
 * is gone* — the one reading `settleExpired` is safe to act on.
 *
 * **This test exists because raising either constant alone is a silent
 * regression.** Raise `LEASE_MS` without `maxDuration` and the self-abort moves
 * past the kill, so it never fires: instead of a step ending itself cleanly as
 * interrupted, the function dies mid-step with a live lease and the job sits
 * `running`. That deploys green and only appears on a long step. Spotted in
 * review by the session that owns the job store, 2026-08-29, before it shipped.
 *
 * It pins the **relationship**, not the numbers, so tuning either is free and
 * breaking the pair is not.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ASSETS_BUDGET_MS } from "../src/collect-assets.js";
import { PDF_FIGURES_BUDGET_MS } from "../src/collect-pdf-figures.js";
import {
  BIBLIOGRAPHIC_LIMITS,
  EUROPE_PMC_LIMITS,
  DEFAULTS as FETCH_DEFAULTS,
  retryDelayMs,
} from "../src/fetch.js";
import { DEADLINE_MARGIN_MS, LEASE_MS, STEP_BUDGET_MS } from "../src/jobs.js";
import { SOURCES } from "../src/paper-sources.js";
import { ANSWER_TOKENS as RECEPTION_ANSWER_TOKENS } from "../src/reception.js";
import { SYNTHESIS_ANSWER_TOKENS } from "../src/reception-themes.js";
import { ideasAnswerTokens, suggestedIdeas } from "../src/ideas.js";
import {
  BRIEF_CAP_MS,
  ILLUSTRATED_ANSWER_TOKENS,
  PLATE_CAP_MS,
  SETTLE_MARGIN_MS,
} from "../src/illustrated.js";
import { MAX_PLATES } from "../src/illustrated-plate.js";
import { QUIZ_MAX_TOKENS } from "../src/quiz.js";
import { SKETCH_ANSWER_TOKENS } from "../src/sketch.js";
import { budgetFor, deadlineFor } from "../src/token-budget.js";
import { suggestedLength, threadAnswerTokens } from "../src/article-thread.js";
import { DEFAULT_INGEST_STEPS } from "../src/pipeline.js";

const ROOT = path.resolve(import.meta.dirname, "..");

interface ApiFunctionConfig {
  maxDuration?: number;
  supportsCancellation?: boolean;
}

function apiFunctionConfig(): ApiFunctionConfig {
  const config = JSON.parse(readFileSync(path.join(ROOT, "vercel.json"), "utf8")) as {
    functions?: Record<string, ApiFunctionConfig>;
  };
  const entry = config.functions?.["api/**"];
  if (!entry) throw new Error('vercel.json has no functions["api/**"] block');
  return entry;
}

function maxDurationSeconds(): number {
  const entry = apiFunctionConfig();
  /* Not `?? 300`. A default here would let the key be deleted or renamed and
     still pass, which is the failure this file is about. */
  if (typeof entry?.maxDuration !== "number") {
    throw new Error('vercel.json has no numeric functions["api/**"].maxDuration');
  }
  return entry.maxDuration;
}

describe("the job lease and the platform's kill", () => {
  it("aborts the step before the platform kills the function", () => {
    const deadlineMs = LEASE_MS - DEADLINE_MARGIN_MS;
    expect(deadlineMs).toBeLessThan(maxDurationSeconds() * 1000);
  });

  it("leaves the claimant time to unwind", () => {
    expect(DEADLINE_MARGIN_MS).toBeGreaterThan(0);
    expect(DEADLINE_MARGIN_MS).toBeLessThan(LEASE_MS);
  });

  /**
   * **The whole default ingest of an ordinary web page, not one step — and this
   * is the assertion that will bind.**
   *
   * **"Of an ordinary web page" was implicit and is now written down**, along
   * with the check that makes the promise below true rather than aspirational
   * ⟨Sol, 2026-09-04⟩. `DEFAULT_INGEST_STEPS` is imported and asserted against
   * the keys of `worstStepMs`, because this comment claimed a new default step
   * would break the test and nothing made that so: the list was hand-typed, and
   * a sixth step would have left every assertion here green. The PDF branch of
   * `extract` is a fan-out of model calls that does **not** fit one invocation,
   * has never claimed to, and is what the per-chunk checkpoints and the
   * hand-back exist for.
   *
   * Each `/advance` takes one claim with one deadline for the steps it walks.
   * The sum below is an ordinary-page estimate, asserted against `maxDuration`
   * and the claimant's deadline; it is not a bound for all source types.
   *
   * Requested by the session that owns the coordinator, for the reason that
   * makes it worth having: without it, **the next person to add a step to
   * `DEFAULT_INGEST_STEPS` breaks the budget silently**, and it surfaces as a
   * job aborting near the end of a long article — the most expensive possible
   * way to find out.
   *
   * The estimates mix observations, caps and guesses, labelled below.
   * `structure` is from the ledger; `assets` uses `collectAssets`'s 180s cap
   * without extra unwinding (7.1s observed on the 10-image article). This
   * arithmetic totals 625.4s; jobs.ts's 630.4s includes 5s of assets unwinding.
   * Neither includes PDF figure recovery or multiple paper-source fetches;
   * src/jobs.ts § `LEASE_MS` explains those limits.
   */
  /* **"Fits one invocation" is about elapsed time, not about how many requests
     it actually takes** — and since 2026-09-04 those are different answers. The
     sum below still fits the deadline, which is what this case asserts and what
     `maxDuration` is about; but `STEP_BUDGET_MS.structure` is now 700 s, so a
     walk that has spent ~125 s on `fetch → extract → blocks` hands the claim
     back rather than starting `structure`, and the ordinary article takes two
     requests. That is deliberate (src/jobs.ts § `STEP_BUDGET_MS`) and it does
     not weaken this assertion: a budget that stopped fitting one invocation
     would still be a budget nothing could recover from. */
  it("leaves room for the whole default ingest inside one invocation", () => {
    /* **Each number says where it came from and when, because this plan has
       twice been bitten by not being able to tell a measurement from a guess.**
       `summarise` was quoted at 240.3s for a day before anyone noticed it was
       ten overlapping calls summed (91.3s), and `assets` carried a 300s budget
       derived from policy constants until the step was run for the first time
       and took 7.1s. A reader who cannot tell which of these is observed will
       reason about the guesses as though they were facts. */
    const worstStepMs = {
      /* MEASURED 2026-09-04: 107-893 ms over five real addresses, plus up to
         1.8 s for the page count stage 1 now does. Written as 110 s because
         that is what `src/fetch.ts` actually allows a hanging retryable origin
         — three attempts of `DEFAULTS.timeoutMs` = 30 s, with `retryDelayMs`
         capped at 10 s between them. An earlier draft said 30 s, having read the
         timeout and not the loop around it. */
      fetch: 110_000,
      /* MEASURED 2026-09-04, **the HTML branch only**: 0.95-5.2 s over four real
         pages, the worst being Wikipedia's 1.3 MB *Consciousness*. Rounded up.

         **Not `STEP_BUDGET_MS.extract`, and the difference is the point of this
         comment.** That number is 700 s and answers a different question — how
         much of a claim must remain before the walk moves on to this step — and
         it is a ceiling sized for the PDF branch. (Not a guarantee that a PDF is
         never begun in a short window: the walk runs its *first* step ungated,
         so a claim that begins at `extract` starts it regardless ⟨Sol,
         2026-09-04⟩.) This one is elapsed time for the HTML branch. Importing
         the other table here would assert something false about the case this
         test is about. */
      extract: 10_000,
      /* GUESS, generous. Deterministic, no model call. */
      blocks: 5_000,
      /* MEASURED 2026-08-30, worst in data/_ai-calls.jsonl: one call, so sum
         and wall clock agree and no grouping argument applies. This is the
         number the whole budget turns on. */
      structure: 320_400,
      /* A CAP, not a measurement — the step's own wall clock. Measured cost on
         the corpus's worst article (10 images) is 7.1s; the cap exists for a
         hanging publisher, where 10 images cost ~151s. */
      assets: ASSETS_BUDGET_MS,
    };
    /* **The guard the comment above promised and did not have.** A step added
       to the default ingest and not costed here is a budget that goes on
       agreeing with itself — the same shape as every other pair of hand-typed
       lists this repo has been bitten by. Sorted on both sides so the order of
       either is nobody's business. */
    expect(
      Object.keys(worstStepMs).sort(),
      "a step joined or left DEFAULT_INGEST_STEPS — cost it here, or this budget is about a " +
        "pipeline that no longer exists",
    ).toEqual([...DEFAULT_INGEST_STEPS].sort());

    const wholeJobMs = Object.values(worstStepMs).reduce((a, b) => a + b, 0);
    expect(wholeJobMs).toBeLessThan(maxDurationSeconds() * 1000);
    /* **And against the claimant's own deadline, which is the tighter of the
       two and the one this test's prose is actually about.** It compared only
       with `maxDuration` until 2026-09-04, so a future total of 750 s would have
       passed while disproving the sentence above it ⟨Sol⟩ — the claimant aborts
       itself at `LEASE_MS - DEADLINE_MARGIN_MS`, 60 s before the platform does.
       Today's HTML total is 630.4 s and clears both. */
    expect(
      wholeJobMs,
      "the default HTML ingest no longer fits ONE claim — it would now be split across requests, " +
        "which works but is not what the sentence above claims",
    ).toBeLessThan(LEASE_MS - DEADLINE_MARGIN_MS);
  });

  /**
   * **An import survives its reader closing the tab, and that is a property of
   * something `vercel.json` does *not* say.**
   *
   * Vercel aborts a function on client disconnect **only if you opt in**, with
   * `"supportsCancellation": true` on the function path. We have not, so a
   * proxy cutting a twelve-minute import — or a reader closing the tab — leaves
   * the job running server-side with its claim held. `drive()` retries, is told
   * `busy`, backs off, and the card catches up when the poll sees it finish.
   * The work lands and the model spend is not thrown away.
   *
   * **Turning it on would silently make every disconnect fatal**, mid-`structure`,
   * with the money already spent — and somebody will one day have an entirely
   * good reason to add it for an unrelated route. It is a one-line change in a
   * file that looks like deployment trivia, with nothing local to warn them.
   * This test is that warning.
   *
   * If a route genuinely needs cancellation, give it its own entry rather than
   * widening `api/**`, or make `/advance` ignore its own abort signal
   * deliberately — and note that streaming `/advance` would want this signal,
   * so streaming is a trade rather than an upgrade.
   */
  it("does not let the platform kill an import when the reader walks away", () => {
    expect(apiFunctionConfig().supportsCancellation).toBeUndefined();
  });

  it("covers the longest step this project has actually measured", () => {
    /* **Wall time per step, grouped by `runId`** — which is the unit the
       deadline actually bounds, and getting that wrong is how this number was
       first derived. From data/_ai-calls.jsonl on 2026-08-30, the longest step
       any real run has taken is a `structure` of **320.4s in a single call**.

       Two corrections worth keeping, because both were reported to other
       sessions before they were checked. `summarise` was cited as 240.3s and
       does **not** belong here: that is ten calls *summed*, and its wall time
       is 91.3s, because they overlap. And the earlier `structure` figure of "324.0s
       over three calls" was three unrelated runs five hours apart, collapsed
       together by a null slug. Sum a step's calls and you overstate a
       concurrent step and understate nothing; only wall time answers "did this
       step fit". */
    const longestMeasuredStepMs = 320_400;
    expect(LEASE_MS - DEADLINE_MARGIN_MS).toBeGreaterThan(longestMeasuredStepMs);
  });

  /**
   * **The hand-back threshold for `structure` may not admit a step the same
   * evidence says cannot finish.**
   *
   * ⟨GPT Sol, reviewing the built stage 3 of
   * docs/plans/260904b-a-long-pdf-finishes-without-a-retry-click.md, finding 2⟩
   * `STEP_BUDGET_MS.structure` was 320.4 s, measured on *ordinary* articles.
   * Measured on Kuhn's *A Landscape of Consciousness* — 142 pages, two
   * production ingests on 2026-09-04 — the structure call alone is **508 s** and
   * the whole step is **658–778 s**, against a 740 s deadline. Those same two
   * ingests recorded `extract` at 305–347 s, so the walk reached `structure`
   * with 393–435 s left, admitted it on a 320.4 s budget, bought most of a
   * structure call it could not finish, and spent one of only two requeues.
   *
   * So the rule is: **after the worst measured PDF extract, `structure` is
   * handed back rather than started.** Everything below is measured, and the
   * assertion is the relationship rather than the number, so re-tuning either
   * side is free and breaking the pair is not.
   */
  it("refuses to start structure on what a long PDF's extract leaves behind", () => {
    /* MEASURED 2026-09-04, production, release `436d6b56`: `spya-y807kg` at
       09:26 and `spya-bub4bd` at 10:42, the same 142-page paper. The whole
       `POST /api/jobs/:id/advance` returned 200 in 347 s and 305 s. The
       **shorter** of the two is the one that binds — it leaves the *most* window
       behind, so it is the case most likely to admit the next step. */
    const measuredPdfExtractMs = 305_000;
    const leftAfterIt = LEASE_MS - DEADLINE_MARGIN_MS - measuredPdfExtractMs;
    expect(
      STEP_BUDGET_MS.structure,
      "the walk would start `structure` with less window than the 142-page paper's " +
        "structure call alone took (508 s) — it buys most of one and spends a requeue",
    ).toBeGreaterThan(leftAfterIt);

    /* **And it still has to be startable.** A budget at or over the claimant's
       own deadline is never satisfied by any claim, so the step could only ever
       run as the *first* of a claim — which is the walk's ungated slot and is
       exactly what this threshold hands it to. Over the deadline the reasoning
       stops being "reserve nearly the whole window" and becomes "this table no
       longer decides anything", which is worth failing on. */
    expect(
      STEP_BUDGET_MS.structure,
      "a budget at or over the claimant's deadline can never be met, so the table has " +
        "stopped saying anything about this step",
    ).toBeLessThan(LEASE_MS - DEADLINE_MARGIN_MS);
  });

  /**
   * **The same pair for `labels`**, which is a ceiling for the same reason and
   * was registered with nothing checking it.
   *
   * `STEP_BUDGET_MS.labels` decides one thing: whether a claim that has just
   * finished `structure` starts the label pass on what is left of its window or
   * hands back. A budget under the worst measured pass admits a step the same
   * evidence says will not finish — `structure`'s own finding, one step later —
   * and a budget at or over the claimant's deadline is never satisfied by any
   * claim, so the row stops deciding anything at all.
   *
   * The assertion is the relationship rather than the number, so re-tuning
   * either side is free and breaking the pair is not. GPT Sol's F3 on stage 2a
   * asked for the value to be pinned; this pins what makes the value right.
   */
  it("reserves more than the worst measured label pass, and still less than the deadline", () => {
    /* MEASURED, from the runs that motivated the split: the worst whole label
       pass on record is 682 s, of which one call was 602 s.
       docs/plans/260906a-labels-leave-the-blocking-hierarchy-step.md. */
    const worstMeasuredLabelPassMs = 682_000;
    expect(
      STEP_BUDGET_MS.labels,
      "the walk would start `labels` with less window than the worst pass on record took",
    ).toBeGreaterThan(worstMeasuredLabelPassMs);

    expect(
      STEP_BUDGET_MS.labels,
      "a budget at or over the claimant's deadline can never be met, so the table has " +
        "stopped saying anything about this step",
    ).toBeLessThan(LEASE_MS - DEADLINE_MARGIN_MS);
  });

  /**
   * **The quiz's token ceiling has to be reachable inside one claim, and its
   * reservation has to cover what the step has been measured to take.**
   *
   * A token allowance is also a length of time: at `STREAM_TOKENS_PER_SECOND` a
   * call that uses its whole `max_tokens` runs for `deadlineFor(max)`. Give the
   * quiz more room than a claim lasts and the extra is unusable — the job is
   * killed first and the paid call is lost, which is the failure the room was
   * meant to prevent. GPT Sol's D1 on
   * docs/plans/260930c-quiz-questions-that-build-up-to-the-takeaways.md, which
   * caught a 78k ceiling (1,027 s) against the 740 s claim.
   *
   * The reservation's floor is the slowest `quiz/5` run measured, 452 s on *A
   * landscape of consciousness* (evals/results/quiz-build-up/after-3/).
   */
  it("fits the quiz's token ceiling inside a claim, and reserves what it was measured to take", () => {
    const claimMs = LEASE_MS - DEADLINE_MARGIN_MS;
    expect(deadlineFor(QUIZ_MAX_TOKENS), "a quiz that uses its whole allowance outlives the claim").toBeLessThan(claimMs);
    expect(STEP_BUDGET_MS.quiz, "the quiz reservation is under its slowest measured run").toBeGreaterThanOrEqual(452_000);
    expect(STEP_BUDGET_MS.quiz).toBeLessThan(claimMs);
  });

  /**
   * **A step's admission estimate covers the clocks the step sets on itself.**
   *
   * `STEP_BUDGET_MS` decides whether the walk starts a step on what is left of
   * the claim. A step with its own wall-clock caps has told us, in code, how
   * long it may legitimately run; a budget under the sum of those caps admits
   * the step on a remnant it is entitled to outlive, and it meets our deadline
   * instead of its own. Since 2026-10-07 that is a pause and a re-run, not a
   * lost job, but each one spends one of `REQUEUE_BUDGET`'s windows and three
   * of them end the import.
   *
   * `assets` was admitted on 185 s — `collectAssets`'s cap and its unwinding —
   * while the step goes on, for a PDF, to `recoverPdfFigures` and a second
   * 180 s cap. Both caps are read from the modules that enforce them, so moving
   * either moves the floor here. docs/plans/261007g-raise-the-images-and-fetch-step-budgets-to-what-they-measure.md.
   */
  it("reserves at least both `assets` collector clocks, and less than a claim", () => {
    const ownCapsMs = ASSETS_BUDGET_MS + PDF_FIGURES_BUDGET_MS;
    expect(
      STEP_BUDGET_MS.assets,
      "the walk would start `assets` with less window than its own two caps allow it to run",
    ).toBeGreaterThanOrEqual(ownCapsMs);
    expect(
      STEP_BUDGET_MS.assets,
      "a budget at or over the claimant's deadline can never be met, so the table has " +
        "stopped saying anything about this step",
    ).toBeLessThan(LEASE_MS - DEADLINE_MARGIN_MS);
  });

  /**
   * **The same for `fetch`, whose clocks are per request and whose requests
   * are several.** One `fetchDocument` has `attempts` tries of `timeoutMs`, with
   * the longest wait `retryDelayMs` will ever sleep between them (a server's
   * `Retry-After`, capped). Since 261006i the step may make one of those for the
   * pasted address and then one per candidate of the paper source it led to
   * (`fetchByAddress`, src/pipeline.ts), so the nominal clock total is that
   * times one more than the most candidates a sampled address gives. Untimed
   * cleanup, page counting and storage are not bounded by this assertion.
   *
   * The samples must cover exactly the exported source registry, so adding
   * a source without a sample fails before its candidates can be missed.
   * Candidate counts are sampled: a source with different counts for different
   * address shapes still needs a sample exercising its longest list.
   *
   * `fetch` is the first step of every job that names it, and the walk runs
   * the first step of a claim ungated, so today this row decides nothing about
   * admission. It is held to its clocks anyway so the table states the truth
   * the day something comes to precede it.
   */
  it("reserves the sampled `fetch` request clocks, and less than a claim", () => {
    const attempts = FETCH_DEFAULTS.attempts;
    let longestWaitMs = 0;
    for (let attempt = 1; attempt < attempts; attempt += 1) {
      longestWaitMs += Math.max(
        retryDelayMs(attempt, Number.MAX_SAFE_INTEGER, () => 1),
        retryDelayMs(attempt, null, () => 1),
      );
    }
    const oneFetchDocumentMs = attempts * FETCH_DEFAULTS.timeoutMs + longestWaitMs;

    const onePerSource: Record<string, string> = {
      arxiv: "https://arxiv.org/abs/2608.13566",
      acl: "https://aclanthology.org/2020.acl-main.703/",
      pmlr: "https://proceedings.mlr.press/v139/radford21a.html",
      neurips: "https://proceedings.neurips.cc/paper_files/paper/2017/hash/3f5ee243547dee91fbd053c1c4a845aa-Abstract.html",
      cvf: "https://openaccess.thecvf.com/content_cvpr_2016/html/He_Deep_Residual_Learning_CVPR_2016_paper.html",
      jmlr: "https://jmlr.org/papers/v15/srivastava14a.html",
      nber: "https://www.nber.org/papers/w30000",
      europepmc: "https://europepmc.org/article/PMC/PMC4595480",
    };
    expect(SOURCES, "the candidate-budget check needs the actual source registry").toBeDefined();
    expect(
      SOURCES.map((source) => source.name).sort(),
      "every registered paper source needs a candidate-budget sample",
    ).toEqual(Object.keys(onePerSource).sort());
    const mostCandidates = Math.max(
      ...SOURCES.map((source) => {
        const address = onePerSource[source.name]!;
        const paper = source.resolve(new URL(address));
        if (paper === null) throw new Error(`no paper source recognises ${address} any more; pick another sample`);
        return paper.candidates.length;
      }),
    );
    const requestsAtMost = 1 + mostCandidates;

    expect(
      STEP_BUDGET_MS.fetch,
      `\`fetch\` may make ${requestsAtMost} requests with ${oneFetchDocumentMs} ms of clocks each`,
    ).toBeGreaterThanOrEqual(requestsAtMost * oneFetchDocumentMs);
    /* **And a refused paper's Europe PMC fallback** (plan 261018j § Stage 2):
       the one refused fetch, then Crossref (for a PII), the search and the XML,
       each one attempt of its own door's clock. Up to two identifiers are read
       off the pasted and the final address, so the lookups are counted twice. */
    const fallbackMs =
      oneFetchDocumentMs +
      2 * (BIBLIOGRAPHIC_LIMITS.timeoutMs + EUROPE_PMC_LIMITS.json.timeoutMs) +
      EUROPE_PMC_LIMITS.xml.timeoutMs;
    expect(STEP_BUDGET_MS.fetch, "the Europe PMC fallback's clocks").toBeGreaterThanOrEqual(fallbackMs);
    expect(STEP_BUDGET_MS.fetch).toBeLessThan(LEASE_MS - DEADLINE_MARGIN_MS);
  });

  /**
   * **Admission estimates derived from the steps' token counts.**
   *
   * `ideas`, `thread`, `sketch` and the `illustrated` brief are one streamed
   * Messages call each, and `reception` up to two non-streamed ones; none has a wall
   * clock of its own (`streamMessage` sets none, the SDK's timeout stops at
   * the response headers, `openRouterJson` fetches without one). What the code
   * does state is each call's `max_tokens`, and `deadlineFor` is this repo's
   * own conversion of that into time — the one the quiz case above uses. So
   * the floor is the token time of the step's largest request, built from the
   * same exported sizing the step itself calls. Transport backoffs (a few
   * seconds), reception's searches and anything untimed are not in it; the rows
   * in src/jobs.ts carry estimated slack and say so. The rate was measured on
   * Sonnet, not Opus; failed attempts, prefill and slower streams are outside
   * this estimate. These assertions do not establish a wall-clock bound.
   *
   * Assumes the default `THINKING_HEADROOM` in `budgetFor`, which is what all
   * four call sites pass today. docs/plans/261007h-five-more-step-budgets-to-what-they-measure.md.
   */
  const claimMs = LEASE_MS - DEADLINE_MARGIN_MS;
  const tokenTimeMs = (stage: string, answerTokens: number) => deadlineFor(budgetFor(stage, answerTokens));

  it("reserves the token time of the longest Ideas call, and less than a claim", () => {
    const floor = tokenTimeMs("ideas", ideasAnswerTokens(suggestedIdeas(Number.MAX_SAFE_INTEGER)));
    expect(STEP_BUDGET_MS.ideas, `the longest ideas call may stream for ${floor} ms`).toBeGreaterThanOrEqual(floor);
    expect(STEP_BUDGET_MS.ideas).toBeLessThan(claimMs);
  });

  it("reserves the token time of the longest thread, and less than a claim", () => {
    const floor = tokenTimeMs("thread", threadAnswerTokens(suggestedLength(Number.MAX_SAFE_INTEGER)));
    expect(STEP_BUDGET_MS.thread, `the longest thread may stream for ${floor} ms`).toBeGreaterThanOrEqual(floor);
    expect(STEP_BUDGET_MS.thread).toBeLessThan(claimMs);
  });

  it("reserves the token time of the Sketch call, and less than a claim", () => {
    const floor = tokenTimeMs("sketch", SKETCH_ANSWER_TOKENS);
    expect(STEP_BUDGET_MS.sketch, `the sketch call may stream for ${floor} ms`).toBeGreaterThanOrEqual(floor);
    expect(STEP_BUDGET_MS.sketch).toBeLessThan(claimMs);
  });

  it("reserves the token time of Reception's two current calls, and less than a claim", () => {
    /* One Reception search and one optional synthesis, in sequence
       (src/reception.ts § `generateReception`). The search adds time no token count bounds, so this
       is a floor and not a ceiling. */
    const floor = deadlineFor(RECEPTION_ANSWER_TOKENS) + deadlineFor(SYNTHESIS_ANSWER_TOKENS);
    expect(STEP_BUDGET_MS.reception, `reception's two calls may run for ${floor} ms`).toBeGreaterThanOrEqual(floor);
    expect(STEP_BUDGET_MS.reception).toBeLessThan(claimMs);
  });

  /**
   * **Every Illustrated request fits a claim, with room to settle.** Until
   * 2026-10-07 this was an open-defect pin: the brief's full-token time was
   * 948 s against a 740 s claim, and the plates had no clock at all. The step is
   * now two units, each started only with room for its own clock plus
   * `SETTLE_MARGIN_MS`, with the brief banked between them
   * (docs/plans/261007l-illustrated-fits-a-claim-and-a-late-stop-says-so.md).
   *
   * - the brief's clock is its full-token time, and the brief plus the margin
   *   fits inside the step's own reservation, so a claim that admitted the
   *   step can start the brief without handing straight back;
   * - every plate of the largest set, each on its own clock, plus the margin,
   *   fits a claim.
   */
  it("fits each Illustrated unit inside a claim, with room to settle", () => {
    expect(BRIEF_CAP_MS, "the brief's clock is its full-token time").toBe(
      tokenTimeMs("illustrated", ILLUSTRATED_ANSWER_TOKENS),
    );
    expect(
      BRIEF_CAP_MS + SETTLE_MARGIN_MS,
      "a claim that admits the step must be able to start the brief",
    ).toBeLessThanOrEqual(STEP_BUDGET_MS.illustrated);
    expect(
      MAX_PLATES * PLATE_CAP_MS + SETTLE_MARGIN_MS,
      "the largest set of plates must fit a fresh claim",
    ).toBeLessThan(claimMs);
  });

  /** Reserve a fresh claim after every Sketch duration in the recorded sample.
   * This does not guarantee hand-back after an unmeasured, faster Sketch. */
  it("hands Illustrated a fresh claim after any measured Sketch", () => {
    /* MEASURED 2026-10-07, production `revision_step_runs`: the fastest
       `sketch` that ran is 49.6 s (25 runs). A budget over what it leaves
       hands every chain in this sample back before `illustrated`. */
    const fastestMeasuredSketchMs = 49_600;
    expect(
      STEP_BUDGET_MS.illustrated,
      "the walk would start `illustrated` after the fastest measured Sketch, on a remnant its brief can outlive",
    ).toBeGreaterThan(claimMs - fastestMeasuredSketchMs);
    expect(STEP_BUDGET_MS.illustrated).toBeLessThan(claimMs);
  });
});

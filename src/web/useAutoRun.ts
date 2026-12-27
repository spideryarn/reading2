/**
 * **A mode the reader pressed, with nothing in it, starts itself.**
 *
 * > And let's have a rule that if the user clicks a mode that hasn't been run
 * > yet, automatically run it (rather than requiring them to click a button to
 * > start it running).
 * >
 * > — Greg, 2026-08-31
 *
 * The targets that can do this are `AutoRunTarget`'s, in auto-run-targets.ts,
 * which is the list and says why each is on it; they are not counted here. Most
 * are a mode with a generated artefact. Some are a part of one: the Sketch and
 * Illustrated pictures inside Diagram, the Quiz half of Learn, Summary's
 * plain-words levels, and Referee's Promises and Candidates (whose chip stopped
 * arming it on 2026-10-03, so nothing reaches that one today). A target can have
 * more than one control: Diagram's bar button and its Sketch chip both arm the
 * Sketch. The thread's page was a target a press armed until 2026-09-15 and now
 * starts on arrival instead: `useAutoRunOnArrival` at the foot of this file.
 * This is the whole of it, in one place, because a copy per mode of a rule
 * about spending money is a chance per mode to get it wrong.
 *
 * **Two of them have no job behind them.** `claims` and `candidates` are SSE
 * streams rather than pipeline steps (auto-run-targets.ts), so `ensure` starts
 * a stream instead of enqueuing work. Nothing here notices: this hook asks only
 * *is there anything there* and *did the reader press it*, and the panel decides
 * what running means.
 *
 * ## The three questions, in the order they have to be asked
 *
 *  1. **Did the reader press this, on this screen?** src/web/activation.ts. A
 *     mount is not a press: a pasted `?mode=quotes`, a Back step and a link from
 *     the metadata page all mount a panel with nobody having done anything. And
 *     a press made while a *previous* mount of this panel was on screen is not
 *     this mount's to spend — `claimActivation` is where that is settled, and it
 *     is asked first, before anything else.
 *  2. **Is there nothing there?** The panel's own GET, settled — `status`. The
 *     bar's idea of what exists is a cached fact about somebody else's article
 *     and may be wrong, so it never authorises a paid call.
 *  3. **Has this tab already tried?** `jobEngine.beginAutoAttempt`. One attempt
 *     per `(slug, target)` per session, which is what closes the
 *     generate-fail-generate loop structurally rather than by remembering to set
 *     a flag on every error path. That loop is not hypothetical: it is the bug
 *     the thread's page's button was written to avoid in 2026-08-25, back when
 *     this hook did not exist, and the reason the button could stop being the
 *     thing that avoids it.
 *
 * The press is consumed once step 2 has an **answer**, whichever answer it is:
 * a `ready` retires it exactly as a `none` spends it.
 *
 * ## A failed read is not an answer
 *
 * `error` is the third thing a GET can do and it is not an answer to *is there
 * anything there* — so the press is **kept**, and the panel is asked to read
 * again. Once per press: the nonce is what changes when the reader presses
 * again, and it is the only thing that makes the effect re-run, so a dead
 * network cannot loop. If the second read comes back empty the press is still in
 * hand and the run starts, which is what pressing a mode means.
 *
 * This is one way out of a failed GET, and until 2026-10-04 it was the only
 * one in Ideas, Quotes and Timeline, which drew no button at all in their error
 * state. Before 2026-09-02 the press was retired on `error` and pressing the
 * same mode again did nothing whatever — GPT Sol's second finding. Retiring it
 * was defending against a kept press firing against whatever mounted next, and
 * `owner` now stops that structurally: the only mount that can spend this press
 * is the one still looking at the error.
 *
 * **There are three routes to the answer, and the press is honoured by
 * whichever arrives**: the opening read, this one automatic re-read, and the
 * panel's own *Try again* (`retryRead`, drawn by src/web/ReadError.tsx in every
 * band since 2026-10-04). *Try again* itself sends only a GET. If that GET says
 * there is nothing and the press is still in hand, the run starts — unforced,
 * and once per `(slug, target)` — exactly as it would have had the first read
 * answered. Pressing the bar button again in the same state would start it
 * too. tests/read-error-matrix.test.tsx § Try again answered by a 404 pins both
 * halves: a press in hand runs once, a pasted link runs nothing.
 *
 * ## Unforced, and the empty-state button must be too
 *
 * `ensure` is the unforced verb, and the button beside the empty state calls
 * the same one. That is not tidiness: `work_key` is computed from the request
 * including its `force`, so an unforced automatic run and a forced button press
 * during the same second are two different requests, `enqueueOrGet` does not
 * collapse them, and the reader pays twice. `regenerate` — forced — is for the
 * button that sits *beside an artefact that already exists*, where an unforced
 * run would skip and the reader would watch a job change nothing.
 *
 * ## What it does not do
 *
 * It never runs for a visitor, and not because of a check here: every hook
 * that calls it mounts under `OwnedReader` — and `useAutoRunOnArrival`'s one
 * caller under the owner's arm of `OwnedArticle` — and never for a visitor,
 * which is the capability seam the whole reading view uses.
 * tests/public-network-trace.test.tsx is the measure of that taken from outside.
 *
 * docs/plans/260902e-a-per-article-job-queue-that-appends-and-modes-that-start-themselves.md § 2b–2c.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  type AutoRunTarget,
  claimActivation,
  consumeActivation,
  pendingActivation,
  subscribeActivations,
} from "./activation.js";
import { jobEngine } from "./jobEngine.js";
import { viewAsNonce } from "./lib/view-as.js";

/** The four states every one of every read hook that calls this reports. */
export type ArtefactStatus = "loading" | "none" | "ready" | "error";

/**
 * @param ensure the **unforced** run. Held in a ref, so a caller that rebuilds
 *   it every render cannot re-fire the effect — the press is what fires it.
 * @param reread the panel's own artefact GET, for the one case the press cannot
 *   be answered from what is on screen: a read that failed. Held in a ref for
 *   the same reason. See § A failed read is not an answer.
 * @returns whether this mount made the automatic attempt. The glossary, ideas,
 *   quotes and sketch panels used it to say *Using your profile* instead of
 *   offering a tickbox the run had already decided; both pieces of UI went on
 *   2026-09-13 and those hooks now ignore the return. The hooks that still
 *   carry it return it as `automatic`, for their own consumers.
 */
export function useAutoRun(
  slug: string,
  target: AutoRunTarget,
  status: ArtefactStatus,
  ensure: () => Promise<void>,
  reread: () => Promise<void>,
  enabled = true,
): boolean {
  /* A primitive, so React can compare it without a memo, and so nothing here
     can hold a token it has not spent. */
  const read = useCallback(() => pendingActivation(slug, target), [slug, target]);
  const nonce = useSyncExternalStore(subscribeActivations, read, read);

  /**
   * **This mount's name, for as long as it is on screen.** Lazy `useState`
   * rather than a ref written during render: it is created once, survives
   * `<StrictMode>`'s double-invoked render and its setup / cleanup / setup, and
   * dies with the component — which is exactly the lifetime a press is allowed
   * to be spent over. activation.ts § A press belongs to the band that was on
   * screen.
   */
  const [owner] = useState(() => Symbol(`auto-run ${target}`));

  const [automatic, setAutomatic] = useState(false);
  const run = useRef(ensure);
  run.current = ensure;
  const again = useRef(reread);
  again.current = reread;
  /* The press this mount has already re-read for, so `<StrictMode>`'s second
     invocation asks the network once rather than twice. */
  const rereadFor = useRef<number | null>(null);

  useEffect(() => {
    /* Nothing pressed. */
    if (nonce === null) return;
    /* A tab viewing as another reader starts nothing by itself (plan 261019n
       § Part 3, Client 3); the band's own button still asks, and is told why
       not. */
    if (viewAsNonce() !== null) return;
    /* **Whose press is this?** Before the status is even looked at, because a
       press left behind by a mount that is gone must be retired rather than
       waited on. Claiming is idempotent, so `<StrictMode>` running this twice
       makes no difference. */
    if (!claimActivation(slug, target, nonce, owner)) return;
    /* A delegated mode can keep this hook mounted while moving to a sub-mode
       that does not authorise this target. Drop the press immediately, even
       while the opening GET is still in flight: waiting for it to settle would
       let Back to the non-generating sub-mode spend the earlier press. */
    if (!enabled) {
      consumeActivation(slug, target, nonce, owner);
      return;
    }
    /* The GET has not settled. Ordinary, and the press waits for it. */
    if (status === "loading") return;
    if (status === "error") {
      /* No answer yet, so nothing is spent and nothing is retired — ask again.
         See § A failed read is not an answer. */
      if (rereadFor.current === nonce) return;
      rereadFor.current = nonce;
      void again.current();
      return;
    }
    /* **Atomic, and before anything else that could be reached twice.**
       `<StrictMode>` invokes this effect twice on mount; the second invocation
       finds the token gone. A check followed by a clear would let both through,
       which on `sketch` is about a minute. */
    if (!consumeActivation(slug, target, nonce, owner)) return;
    if (status !== "none") return;
    /* The session's one automatic try. See jobEngine.ts § beginAutoAttempt. */
    if (!jobEngine.beginAutoAttempt(slug, target)) return;
    setAutomatic(true);
    void run.current();
  }, [nonce, status, slug, target, owner, enabled]);

  /* **Not reset anywhere**, and it does not need to be: every caller narrows it
     with *and a run is in flight* before showing anything, so it stops being
     true of the screen the moment the job lands or fails. A reset effect here
     would have to run after the one above and would simply undo it. */
  return automatic;
}

/**
 * **A page the owner opened, with nothing on it, starts itself — no press.**
 * Two callers. Marginalia's relation words since 2026-10-05, asked for when
 * the owner's column is on screen (useRelations.ts, which has Greg's words for
 * it). And the first, which the rest of this note is about: the thread's band
 * (useArticleThread.ts), Summary's Thread view — the
 * the thread's page until it became a mode on 2026-09-29, when the arrival rule came
 * with it (docs/plans/260929f-tweets-become-a-mode-with-a-wide-band-and-block-links.md).
 *
 * > The Tweets mode should automatically start generating (if it hasn't already
 * > generated) when opened (without having to click a button to kick it off)
 * >
 * > — Greg, 2026-09-12
 *
 * `useAutoRun` above ties the spend to a press because `?mode=` is query state:
 * it survives leaving the mode and is carried by links from other pages, so a
 * band mounting says nothing about what the reader just did.
 * `/read/<slug>/tweets` was a **path**, and arriving at it was the intent. So the
 * token went, and everything else stayed. When the page became a mode on
 * 2026-09-29 the rule came with it — Greg's *"when opened"* was not revoked —
 * and it came again on 2026-10-03, when the mode became Summary's Thread view
 * (`?mode=summary&summary=thread`). The one arrival nobody chose, a last-view
 * restore, drops the mode instead (last-view.ts § `opensTheThread`). What
 * stays:
 *
 *  - **one attempt per `(slug, target)` per page load** — `beginAutoAttempt`,
 *    which records before it answers, so `<StrictMode>`'s double effect is
 *    refused and a failed job cannot loop;
 *  - **a failed read is not an answer** — read again, once per slug per mount,
 *    and run if that says there is nothing. The page's `error` branch drew no
 *    button when this was written; it has *Try again* now, and that press is
 *    honoured the same way — § A failed read is not an answer;
 *  - the callbacks in refs, so a caller that rebuilds them every render cannot
 *    re-fire the effect.
 *
 * **What this spends on without a press, chosen rather than missed**: Back or
 * Forward onto the page after a full reload or in a restored tab (a new page
 * load starts with no attempts), and a sign-in that keeps the address
 * (`jobEngine`'s teardown clears them). One run per article per page load, on
 * the owner's own article — and a re-run carries no per-owner cap on the
 * server (docs/project/billing.md). Going back to press-only is one line: call
 * `useAutoRun` again and re-arm the two links.
 * docs/plans/260915e-tweets-page-starts-writing-when-opened.md.
 *
 * **It relies on the caller being keyed by slug** — `OwnedArticle` is
 * (ArticlePage.tsx). An unkeyed page moving from A to B while still holding A's
 * `none` would start B before B's own read had settled.
 */
export function useAutoRunOnArrival(
  slug: string,
  target: AutoRunTarget,
  status: ArtefactStatus,
  ensure: () => Promise<void>,
  reread: () => Promise<void>,
): void {
  const run = useRef(ensure);
  run.current = ensure;
  const again = useRef(reread);
  again.current = reread;
  /* The slug this mount has already re-read for, so `<StrictMode>`'s second
     invocation asks the network once rather than twice, and a second failure
     is the end of it rather than a loop. */
  const rereadFor = useRef<string | null>(null);

  useEffect(() => {
    if (status === "loading" || status === "ready") return;
    /* As above: nothing starts by itself while viewing as another reader. */
    if (viewAsNonce() !== null) return;
    if (status === "error") {
      if (rereadFor.current === slug) return;
      rereadFor.current = slug;
      void again.current();
      return;
    }
    /* The session's one automatic try. See jobEngine.ts § beginAutoAttempt. */
    if (!jobEngine.beginAutoAttempt(slug, target)) return;
    void run.current();
  }, [slug, target, status]);
}

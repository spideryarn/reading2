/**
 * The works the piece cites, as the reading view sees them: the list, whether
 * it still describes the article, and the things you can ask for.
 *
 * `useTimeline`'s shape exactly, because the artefact's contract is the
 * timeline's: one model pass over the article, stored once, **replaced** on a
 * re-run (src/bibliography.ts inherits ids across it), and two staleness facts —
 * no profile is in this stage's stamp, so there is no `profileChanged`.
 *
 * The read half is `GET /api/bibliography/:slug`; the write half is a **job**
 * (docs/project/ingest-queue.md). The ordering of reads is
 * src/web/useOrderedRead.ts's, the job is src/web/useStepJob.ts's, and pressing
 * the mode with nothing there starts it through src/web/useAutoRun.ts — so this
 * file is only the parse, the "none yet" branch and the verbs.
 *
 * The third verb is **`findWebNote`** (plan 261018o): one web search for a
 * note on one work, `POST /api/bibliography/:slug/:id/web-note`, SSE. Until
 * 2026-12-27 there was a fourth, `investigate` — Bibliography's *Dig deeper* —
 * whose button had gone in plan 261009k (plan 261227e).
 *
 * ## Two hooks since 2026-09-16, not one
 *
 * This said *"Mounted by `BibliographyBand` alone, never hoisted: nothing outside
 * the band reads the list (no marks in the prose in v1)"*. That parenthesis is
 * what changed: the citations are now marked in the prose in every mode
 * (SPIDERYARN-READING2-3M), so a reader who never opens the band needs the
 * list. `BibliographyRead` below carries the whole argument — what moved up, and what
 * deliberately did not.
 *
 * The half that did *not* move is the half the old sentence was really about:
 * `useAutoRun`'s owner still dies with the band, so a press cannot be spent
 * after the reader has left it. src/web/useQuotes.ts § QuotesRead is the same
 * split, one feature earlier, with the two bugs that hoisting everything would
 * have been.
 *
 * docs/project/bibliography.md, docs/plans/260911g-citations-mode.md,
 * docs/plans/260916b-citations-marked-in-the-prose-and-a-clearer-find-it-button.md.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  Bibliography,
  BibliographyResponse,
  Job,
  CitedWorkWebNote,
  WebNoteDone,
  WebNoteRefusal,
  WebNoteStage,
} from "../types.js";
import { NONE_YET_AS_NULL_HEADER } from "../types.js";
import { useOrderedRead } from "./useOrderedRead.js";
import { type FreshReads, useFreshReads, useRewriteHold } from "./rewrite-hold.js";
import { type StepFailure, useStepFinished, useStepJob } from "./useStepJob.js";
import { useAutoRun } from "./useAutoRun.js";
import { apiFetch, readJson } from "./lib/api.js";
import { describeFetchFailure } from "./lib/describe-failure.js";
import { MalformedReply, ReaderFacingError } from "./lib/reader-facing.js";
import { readAnswerStream } from "./lib/sse.js";

type BibliographyStatus = "loading" | "none" | "ready" | "error";

/**
 * **A web note for one cited work** (plan 261018o stage 2) — the owner's
 * *Open in Sources* from a citation's card in the prose, on a row with no
 * note, looks for the work's page with one web search. On the read,
 * because the press starts from the prose in any mode and
 * the row it lands on is in the band. One at a time, as the server's
 * allowance is.
 */
export interface CitationWebNoteSearch {
  /** The work whose web note is being looked for, or null. */
  webNoting: string | null;
  /** Which step: `searching`, then `checking`. Null before the first frame. */
  webNoteStage: WebNoteStage | null;
  /** The work whose press, this session, found no page we could be sure of. */
  webNoteNone: string | null;
  /** A transient press failure, safe reader-facing copy from the server. */
  webNoteFailed: { id: string; message: string } | null;
  /**
   * **Look for one work's page on the web**, unless the row already has a
   * note of either kind. The server refuses for nothing what it has already
   * answered (409 with a `reason`), so a second press costs nothing.
   */
  findWebNote(id: string): Promise<void>;
}

/**
 * **The prose card's *Open in Sources*** (plan 261018o stage 2): open the
 * work's row, and look for a web note for it — which `findWebNote` does only
 * for a row with no note. Reader.tsx wires the card to this and nothing else
 * to it: not a row click, not opening Sources, not a chat's way back. Apart so
 * a test can hold the wiring without mounting the reader.
 */
export function openFromCiteCard(
  open: (workId: string) => void,
  findWebNote: ((workId: string) => Promise<void>) | undefined,
): (workId: string) => void {
  return (workId) => {
    open(workId);
    void findWebNote?.(workId);
  };
}

export interface UseBibliography extends CitationWebNoteSearch {
  status: BibliographyStatus;
  bibliography: Bibliography | null;
  /** The article moved under this list — blocks, sections or the cited head. */
  stale: boolean;
  /** The article is the same and the current prompt would write this differently. */
  outdated: boolean;
  slug: string;
  error: string | null;
  /** The job finding this article's citations, if one is. */
  job: Job | null;
  /** Why the job this session started stopped, if it stopped badly. */
  failed: StepFailure | null;
  /** `StepJob.stalled`: this tab can see the job and cannot move it. */
  stalled: boolean;
  /** `StepJob.starting`: the POST has gone and the queue has not seen it yet. */
  starting: boolean;
  /** The run in flight was started automatically. `UseTimeline.automatic`. */
  automatic: boolean;
  /**
   * **Find them if nobody has** — unforced, for the automatic run and for the
   * button beside the empty state. They have to be the same request or their
   * `work_key`s differ and the reader pays twice: useIdeas.ts § `ensure`.
   */
  ensure(): Promise<void>;
  /**
   * The forced run — the stale banner's button and Metadata's row. It replaces
   * the list, keeping each work's id where its dedupe key still matches.
   * `bibliography` is in FORCE_ONLY_WHEN_NAMED (src/pipeline.ts), so forcing it
   * does not sweep in the steps before it.
   */
  regenerate(): Promise<void>;
  /**
   * The forced run was pressed on the list still on screen, and has neither
   * replaced it nor failed — every forced control waits. rewrite-hold.ts.
   */
  rewriting: boolean;
  /** Read again, trailing a read in flight — `OrderedRead.refresh`. Never spends. */
  refresh(): Promise<void>;
  /** Repeat only the GET after a failed read — useFaq.ts § `retryRead`. */
  retryRead(): Promise<void>;
  cancel(id: string): void;
}

/**
 * **The opening read, split off from the band's hook so the prose can have it
 * too** — `useQuotesRead`'s shape, for `useQuotesRead`'s reason, one feature
 * later; and that one is `useGlossaryRead`'s, one feature before it.
 *
 * The citations are marked in the prose in **every** mode since 2026-09-16
 * (docs/plans/260916b-…, SPIDERYARN-READING2-3M), so the list is needed by a
 * reader who never opens the band. What crosses that seam is the *read*, and
 * `findWebNote`, whose press starts in the prose:
 *
 * | | mounted by | what it is |
 * |---|---|---|
 * | `useBibliographyRead` | `OwnedReader`, always | one `GET /api/bibliography/:slug` |
 * | `useBibliography` | `SourcesBand` (`BibliographyBand` until 2026-10-09), in Sources | the job poll, the auto-run, the job's verbs |
 *
 * **Hoisting the whole hook instead would be two bugs**, and neither is
 * hypothetical — both were found on the quotes version of this move, by a GPT
 * Sol review on 2026-09-08. `useStepJob` subscribes through `useJobs`, and a
 * subscriber cannot *wake* the job engine but does hold it to its eight-second
 * idle cadence once anything has started it. And `useAutoRun`'s owner lives for
 * the *hook's* mount, so an owner mounted up here could claim a Bibliography
 * press, watch the reader leave the band, and spend the token when the GET
 * finally settled — against `activation.ts`'s rule that a press belongs to the
 * band on screen.
 *
 * **The GET is unconditional.** Until 2026-10-09 Citations (now Bibliography) was behind the
 * experimental switch, and the tempting saving was to skip this request for
 * readers who could not see that mode. It did not work: `SourcesBand`
 * has to read the list somehow, so either it keeps a read of its own — two
 * states, two requests — or it refreshes this one and the prose marks appear
 * anyway. It also read the switch's contract backwards: the switch hid
 * *controls*, not an existing address. Sources is now outside the switch,
 * but the one shared read is still the right ownership. GPT Sol, 2026-09-16.
 *
 * ## An always-mounted read is not an always-fresh read
 *
 * The opening GET happens once, and until 2026-10-02 **every later
 * revalidation belonged to the band**: its mount `reload`, and its
 * job-completion `refresh`. So a run that finished after the reader had left
 * the band reached neither the prose nor Marginalia until the band was opened
 * again or the page reloaded. It was named rather than fixed, to match the
 * glossary and the quotes, which had the same gap.
 *
 * **Now the read hears its own step finish**, through `useStepFinished`
 * (useStepJob.ts) — quiet, so it buys no polling and starts nothing. All three
 * reads got the same line on the same day (plan 261002d's follow-up,
 * tests/always-mounted-reads-refresh.test.tsx). Only announced completions are
 * heard: the engine's first list is a baseline (`useStepFinished`'s docstring).
 * What it still cannot hear is
 * a run in **another tab** while this tab's engine is idle, or a CLI run with
 * no job row; those wait for the band's mount `reload` or a page reload. With
 * the band open, both listeners refresh. If no read is outstanding, the first
 * starts a GET and the second arms one trailing GET. If a read is already out,
 * both coalesce into its one trailing read: no extra GET. A glossary lookup
 * landing during a read can arm another repair read (`patchEntry`).
 *
 * It is a **staleness** gap and not a disagreement: the panel and the prose
 * read the same `BibliographyRead`, so they are stale together and can never show
 * different lists.
 */
export interface BibliographyRead extends CitationWebNoteSearch {
  status: BibliographyStatus;
  bibliography: Bibliography | null;
  stale: boolean;
  outdated: boolean;
  error: string | null;
  /** Repeat only the GET after a failed read — useFaq.ts § `retryRead`. */
  retryRead(): Promise<void>;
  /** Fetch again **only if nothing is already fetching** — the band's mount. */
  reload(): Promise<void>;
  /** Fetch again **because the list on the server has just changed** — a job finished. */
  refresh(): Promise<void>;
  /** This read's bookkeeping for the forced verb's hold — rewrite-hold.ts § `FreshReads`. */
  fresh: FreshReads;
}

export function useBibliographyRead(slug: string): BibliographyRead {
  const [status, setStatus] = useState<BibliographyStatus>("loading");
  const [bibliography, setBibliography] = useState<Bibliography | null>(null);
  const [stale, setStale] = useState(false);
  const [outdated, setOutdated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fresh = useFreshReads();
  const { begin, landed } = fresh;
  /**
   * The article the server has said "none yet" for. A failed read after that
   * answer — a failed *Try again* included — ends at `none`, not `error`,
   * so the empty state's button stays (Greg, 2026-10-07; docs/project/mode.md
   * § The artefact, if the mode shows one). Keyed by slug, so one article's
   * answer cannot stand in for another's.
   */
  const saidNoneFor = useRef<string | null>(null);

  /**
   * The read itself. `current()` after every `await`, before any state is set:
   * false means this reply is about an article the hook has since moved on
   * from. src/web/useOrderedRead.ts.
   */
  const load = useCallback(
    async (current: () => boolean) => {
      const started = begin();
      try {
        /* The header asks for "no list yet" as `200 null` rather than a 404,
           which a browser prints in red on every ordinary page load
           (`NONE_YET_AS_NULL_HEADER`, src/types.ts). A 404 is still read the
           same way, for a server that has not heard of the header — the
           minutes of a deploy. */
        const res = await apiFetch(`/api/bibliography/${encodeURIComponent(slug)}`, {
          headers: { [NONE_YET_AS_NULL_HEADER]: "1" },
        });
        if (!current()) return;
        const loaded = res.status === 404 ? null : await readJson<BibliographyResponse | null>(res);
        if (!current()) return;
        if (loaded === null) {
          /* The ordinary case, not a fault: nobody has asked for this
             article's citations yet, and the panel's button is for that. */
          setBibliography(null);
          setStale(false);
          setOutdated(false);
          landed(started, res, null);
          setError(null);
          saidNoneFor.current = slug;
          setStatus("none");
          return;
        }
        /* Only an explicit null means none yet. Validate before publishing so
           a broken revalidation leaves the list already on screen intact. */
        if (!loaded?.bibliography || !Array.isArray(loaded.bibliography.citations)) {
          /* A `MalformedReply`, so the reader gets `PAGE_FAULT`, as for every
             other malformed artefact (tests/read-error-matrix.test.tsx). */
          throw new MalformedReply("the bibliography reply has no list");
        }
        setBibliography(loaded.bibliography);
        landed(started, res, loaded.bibliography.generatedAt);
        setStale(loaded.stale);
        setOutdated(loaded.outdated);
        setError(null);
        saidNoneFor.current = null;
        setStatus("ready");
      } catch (err) {
        if (!current()) return;
        setError(describeFetchFailure(err as Error));
        /* **A failed revalidation must not take the list away** — `load` runs
           again every time a job finishes, and only the opening read has
           nothing to fall back on. Same guard as useTimeline.ts. */
        setStatus((was) => (was !== "loading" ? was : saidNoneFor.current === slug ? "none" : "error"));
      }
    },
    [slug, begin, landed],
  );

  /* An ordinary `reload` joins the read in flight, a post-job `refresh` trails
     it, and only the newest reply commits. src/web/useOrderedRead.ts. */
  const { reload, refresh } = useOrderedRead(load);
  /* A run that finishes after the reader left the band still reaches the prose
     and the margin — § An always-mounted read is not an always-fresh read. */
  useStepFinished(slug, "bibliography", refresh);
  /* **And the notes on its works** (plan 261017h stage 3c): `citation-blurbs`
     runs after a list is published, in a job of its own, and its notes reach
     a reader only through this read (`attachBlurbs`). Without this the band
     would show none of them until it was reopened. */
  useStepFinished(slug, "citation-blurbs", refresh);

  /* The way out of a failed read, and never a generation verb — useFaq.ts §
     `retryRead`. Works already on screen stay there while a failed
     revalidation is tried again; only the opening error returns to loading. */
  const retryRead = useCallback(async () => {
    setError(null);
    if (bibliography === null) setStatus("loading");
    await reload();
  }, [bibliography, reload]);

  /* The opening read. Everything after it goes through `reload`, which does not
     return `status` to `loading` — including `SourcesBand`'s own mount
     effect, which joins this request rather than making a second. */
  useEffect(() => {
    void reload();
  }, [reload]);

  /* What is stored on each row at the moment of a press, read without making
     `findWebNote` change identity every time the list does. */
  const bibliographyNow = useRef(bibliography);
  bibliographyNow.current = bibliography;

  /**
   * ***Open in Sources* on a row with no note** — plan 261018o stage 2. The
   * server's promises, which this keeps:
   *
   * - **`done` means stored**, so the list is read again and the server
   *   attaches the note. Never put on the row here: a rerun can have given the
   *   id to another work, and only the server compares the two. The search
   *   is over even if that read stalls; a repeat press is refused server-side.
   * - **A press answered for nothing** — the 409s — is quiet: a `searched`
   *   says the row's *found none* line again; the rest say nothing new.
   * - **A failure is transient**: nothing is stored, but its safe server copy
   *   stays on this row so the reader is not left to infer what stopped.
   * - **Leaving the article stops the reading, not the search**: the server
   *   finishes and stores a press it has started.
   */
  const webNoteLive = useRef<AbortController | null>(null);
  const [webNoting, setWebNoting] = useState<string | null>(null);
  const [webNoteStage, setWebNoteStage] = useState<WebNoteStage | null>(null);
  const [webNoteNone, setWebNoteNone] = useState<string | null>(null);
  const [webNoteFailed, setWebNoteFailed] = useState<{ id: string; message: string } | null>(null);
  const findWebNote = useCallback(
    async (id: string) => {
      if (webNoteLive.current) return;
      const row = bibliographyNow.current?.citations.find((w) => w.id === id);
      if (!row || row.blurb !== undefined || row.webNote !== undefined) return;
      const controller = new AbortController();
      webNoteLive.current = controller;
      const mine = () => webNoteLive.current === controller;
      setWebNoting(id);
      setWebNoteStage(null);
      setWebNoteNone((was) => (was === id ? null : was));
      setWebNoteFailed((was) => (was?.id === id ? null : was));
      try {
        const res = await apiFetch(
          `/api/bibliography/${encodeURIComponent(slug)}/${encodeURIComponent(id)}/web-note`,
          { method: "POST", signal: controller.signal },
        );
        if (res.status === 409) {
          const body = (await res.json().catch(() => null)) as { reason?: WebNoteRefusal } | null;
          if (mine() && body?.reason === "searched") setWebNoteNone(id);
          return;
        }
        if (!res.ok || !res.body) {
          await readJson(res);
          throw new ReaderFacingError(`The server replied ${res.status}.`);
        }
        const done = await readAnswerStream(res.body, {
          delta: () => {},
          done: (data) => (isWebNoteDone(data) ? data : undefined),
          other: (name, data) => {
            if (!mine() || name !== "stage") return;
            const stage = (data as { stage?: unknown } | null)?.stage;
            if (stage === "searching" || stage === "checking") setWebNoteStage(stage);
          },
        });
        if (!mine()) return;
        if (done.outcome === "none") {
          setWebNoteNone(id);
          return;
        }
        void refresh();
      } catch (err) {
        if (!controller.signal.aborted && mine()) setWebNoteFailed({ id, message: describeFetchFailure(err as Error) });
      } finally {
        if (mine()) {
          webNoteLive.current = null;
          setWebNoting(null);
          setWebNoteStage(null);
        }
      }
    },
    [slug, refresh],
  );

  /* Another article stops reading — useGlossary.ts's
     cleanup for `look`, for the same reason: the old stream's `done` must not
     land on the next article's list, whose ids are the same shape. */
  // biome-ignore lint/correctness/useExhaustiveDependencies: `slug` is the trigger — the cleanup must run when it changes
  useEffect(
    () => () => {
      webNoteLive.current?.abort();
      webNoteLive.current = null;
      setWebNoting(null);
      setWebNoteStage(null);
      setWebNoteNone(null);
      setWebNoteFailed(null);
    },
    [slug],
  );

  return {
    status,
    bibliography,
    stale,
    outdated,
    error,
    retryRead,
    reload,
    refresh,
    fresh,
    webNoting,
    webNoteStage,
    webNoteNone,
    webNoteFailed,
    findWebNote,
  };
}

/**
 * The band's half: the job and its verbs.
 *
 * `enabled` is false while Sources shows Reception or Claims: the hook
 * stays mounted for Bibliography's count, and spends a press only when its own
 * sub-mode is showing (useAutoRun.ts § `enabled`).
 *
 * `read` comes from `useBibliographyRead` in `OwnedReader` — see its docstring for
 * why the fetch moved up there, and what this hook still has to do on mount.
 */
export function useBibliography(slug: string, read: BibliographyRead, enabled = true): UseBibliography {
  const {
    status,
    bibliography,
    stale,
    outdated,
    error,
    reload,
    refresh,
    webNoting,
    webNoteStage,
    webNoteNone,
    webNoteFailed,
    findWebNote,
  } = read;
  /**
   * Revalidate on mount, behind whatever is on screen.
   *
   * **Not a refetch for its own sake.** `useStepJob` treats its first poll as a
   * baseline and does not announce a job that had already finished, so a list
   * written **in another tab while this band was closed** has nothing else to
   * bring it in. `reload` joins a request already in flight, so opening the band
   * while `OwnedReader`'s opening GET is outstanding costs nothing, and it never
   * returns `status` to `loading`. `useQuotes` and `useGlossary` do the same
   * three lines the same way, for the same reason.
   */
  useEffect(() => {
    void reload();
  }, [reload]);

  /* `refresh`, not `reload`: a finished job has just written a new list, and a
     request already in flight read the old one. */
  const queue = useStepJob(slug, "bibliography", refresh, "watches-queue");

  /* Two verbs, split on `force`. useIdeas.ts has why. */
  const ensure = useCallback(async () => {
    await queue.start({});
  }, [queue]);
  /* **The forced verb holds the list it was pressed on** (rewrite-hold.ts), as
     useIdeas.ts § `regenerate` does. The list's clock is its identity, and it
     is the server's, so only a run that rewrote the list reads as a replacement. */
  const hold = useRewriteHold({
    slug,
    step: "bibliography",
    identity: bibliography?.generatedAt ?? null,
    queue,
    fresh: read.fresh,
    refresh,
  });
  const held = hold.run;
  const regenerate = useCallback(async () => {
    await held(() => queue.start({ force: true }));
  }, [queue, held]);

  /* `reload` is the way out of a failed read — useAutoRun.ts § A failed read
     is not an answer. */
  /* `enabled` is whether Bibliography is the sub-mode on screen: since
     2026-10-09 this hook stays mounted in all three of Sources'
     sub-modes, so a press that lands on Reception or Claims is retired
     unspent, as useReception.ts and useSourcesClaims.ts do for theirs. */
  const auto = useAutoRun(slug, "bibliography", status, ensure, reload, enabled);

  return {
    status,
    bibliography,
    stale,
    outdated,
    slug,
    error,
    job: queue.job,
    failed: hold.rewriting ? null : queue.failed,
    stalled: queue.stalled,
    starting: queue.starting,
    automatic: auto && (queue.job !== null || queue.starting),
    rewriting: hold.rewriting,
    refresh,
    retryRead: read.retryRead,
    ensure,
    regenerate,
    cancel: queue.cancel,
    webNoting,
    webNoteStage,
    webNoteNone,
    webNoteFailed,
    findWebNote,
  };
}

/**
 * **A web-note `done` frame, whole or not at all** — a `none` with a reason,
 * or a note with one or two sentences, each a text and a quote, and an
 * http(s) address. It goes onto the row, so a malformed one is a failure.
 */
function isWebNoteDone(data: unknown): data is WebNoteDone {
  const d = data as { outcome?: unknown; why?: unknown; webNote?: Partial<CitedWorkWebNote> } | null;
  if (!d || typeof d !== "object") return false;
  if (d.outcome === "none") return typeof d.why === "string";
  const n = d.webNote;
  return (
    d.outcome === "note" &&
    !!n &&
    Array.isArray(n.sentences) &&
    n.sentences.length > 0 &&
    n.sentences.every((s) => !!s && isText(s.text) && isText(s.quote)) &&
    isText(n.url) &&
    /^https?:\/\//i.test(n.url) &&
    isText(n.host) &&
    isText(n.readAt)
  );
}

const isText = (v: unknown): v is string => typeof v === "string" && v !== "";

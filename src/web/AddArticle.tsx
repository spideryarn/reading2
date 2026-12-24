/**
 * Paste a URL, watch it become an article.
 *
 * > There should be some kind of queue that processes things … and ideally a
 * > progress indicator.
 * >
 * > — Greg, 2026-08-25
 *
 * This box used to print the four commands for you to run yourself, which was
 * honest about there being no job runner and useless for anything else. There is
 * one now (src/jobs.ts), so the box submits, and the command list it used to
 * show has become the progress list it always said it would.
 *
 * **Each step is named, not counted.** "Extracting the article" and "Building
 * the table of contents" tell you what is slow and what is about to fail;
 * "Step 3 of 5" tells you neither. That is the one lesson worth keeping from the
 * previous version of this project, which had no queue at all but did get its
 * loading text right — docs/project/original-version/extraction.md#document-lifecycle-atomic-no-processing-state.
 *
 * **The list is this sitting's, not the whole history.** A success leaves after
 * eight seconds and a failure never left at all, so on any shelf more than a
 * few weeks old this box became a column of every import that had ever gone
 * wrong, sitting above the shelf. Anything that finished before the tab was
 * opened is now folded behind one chevron — `TAB_OPENED_AT` and `earlier`
 * below, and docs/project/ingest-queue.md § The box only shows this sitting.
 *
 * **One shut row per article**, since 2026-12-24 (Greg, spya-cxn87p), opening to
 * the cards: `JobGroupRow` below, and src/web/job-groups.ts for the words.
 *
 * See docs/project/ingest-queue.md.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, BookPlus, Check, ChevronRight, Circle, Copy, LoaderCircle, Link as LinkIcon, RotateCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { slugFromUrl } from "../ingest.js";
import {
  DRIVER_STALLED,
  displayJob,
  driverStalled,
  elapsedLabel,
  isImportJob,
  KEEP_A_TAB_OPEN,
} from "../job-state.js";
import {
  IMPORT_LINK_COPY_FAILED,
  IMPORT_LINK_COPY_TIP,
} from "../messages.js";
import { mintId } from "../ids.js";
import { isWebUrl } from "../urls.js";
import { useFeedbackOpen } from "./FeedbackButton.js";
import { importProblemReport } from "./import-report.js";
import { articleName, groupJobs, summarise, type JobGroup, type ShelfTitle } from "./job-groups.js";
import { media } from "./media.js";
import { QuotaNotice } from "./QuotaNotice.js";
import { exactly, relativeAgo } from "./relative-time.js";
import { addHref, navigate, readHref } from "./router.js";
import { isMinimalJob } from "./read-this.js";
import { layoutViewportWidth } from "./reader/measure.js";
import { TipNote, Tooltip } from "./Tooltip.js";
import { UploadPicker, type UploadSlots } from "./UploadPicker.js";
import { useCopy } from "./useCopy.js";
import { withVoice } from "./voice.js";
import { useNow } from "./useNow.js";
import type { Job, JobStep, StepProgress } from "../types.js";
import type { UseJobs } from "./useJobs.js";

/**
 * How long a finished job stays on screen after it finishes.
 *
 * It goes on its own because the article it made is now on the shelf directly
 * below, which is the better place to look at it. Failures stay until
 * dismissed: a job that went wrong is the only record of *how*, and clearing it
 * on a timer would take that away while the reader was still reading it.
 *
 * Measured from the job's own `finishedAt`, not from when this component
 * noticed. Two reasons, and the first was a bug: the obvious version sets a
 * timer in an effect over `queue.jobs`, but that array is replaced by every
 * poll, so the timer was cleared and restarted every second and a job would
 * have sat there for ever. The second is that a page reload would otherwise
 * bring every finished job back, because the timer's state was in the
 * component and the job's is on the server.
 */
const KEEP_DONE_MS = 8000;

/** A finished job that has had its moment. */
function faded(job: Job, now: number): boolean {
  return (
    job.status === "done" &&
    job.finishedAt !== undefined &&
    now - Date.parse(job.finishedAt) > KEEP_DONE_MS
  );
}

/**
 * When this tab loaded, and the line between *what you just did* and *history*.
 *
 * > The "Add an article" shows this long history of imports. Perhaps just show
 * > the most recent, or the ones since the page was opened, with the rest
 * > hidden by default, and a button to expand them.
 * >
 * > — Greg, 2026-08-27
 *
 * A successful job leaves after eight seconds (`KEEP_DONE_MS` above) because
 * the article it made is on the shelf directly below. **A failed one has never
 * left at all** — deliberately, since the card is the only account of what went
 * wrong — and the server keeps fifty finished jobs per reader, favouring
 * failures over successes where the two compete for a slot (`KEEP_FINISHED` in
 * src/jobs.ts). So the box that is meant to say "here is what is happening now"
 * was showing every import that had ever gone wrong, oldest at the bottom,
 * above a shelf that was the actual point of the page.
 *
 * **Module scope, not a mount, and that is the load-bearing part.** Adding an
 * article navigates to `/add/<url>`, and coming home remounts this component —
 * so a per-mount clock would fold the failure you caused thirty seconds ago
 * into "earlier" before you had read it. This is client-side navigation inside
 * one tab, so a module constant is exactly "since the page was opened", which
 * is what Greg asked for and what a reader means by it. A real reload resets
 * it, and should: that is a new sitting.
 */
const TAB_OPENED_AT = Date.now();

const NO_TITLES: ReadonlyMap<string, ShelfTitle> = new Map();

/**
 * A job that ended before `before` — history rather than news.
 *
 * The test is positive: a job is only earlier when we can *establish* that it
 * finished first. Anything still running, and anything whose `finishedAt` we
 * cannot read, stays on screen. Every terminal state in src/jobs.ts stamps
 * `finishedAt`, so the fallback should never fire — but it errs towards showing
 * a job rather than hiding one, and that is the direction to err in when the
 * thing being hidden may be a failure.
 *
 * `Date.parse` of a malformed string is `NaN`, and `NaN < anything` is false —
 * so that case would fall out right anyway. It is written out because falling
 * out right by accident is how the next edit breaks it: the shelf's own sort
 * has a test about exactly this (tests/library-sorting.test.ts § unparseable).
 *
 * The cutoff is a parameter rather than `TAB_OPENED_AT` read from scope, so
 * this is a function of its arguments and a test does not have to arrange for a
 * module to be imported at a particular moment.
 */
export function earlier(job: Job, before: number): boolean {
  if (job.status === "queued" || job.status === "running") return false;
  if (job.finishedAt === undefined) return false;
  const at = Date.parse(job.finishedAt);
  return Number.isFinite(at) && at < before;
}

/**
 * **Does the add box take the focus as the shelf arrives?**
 *
 * > By default, put the focus in the add box, not the search box.
 * >
 * > — Greg, 2026-10-26, spya-nmx5ga
 *
 * Yes, unless one of three readers would be worse off for it — the fourth, a
 * page that arrived with a non-empty `?q=`, is the caller's to decide
 * (`Library`):
 *
 *  - **a finger is the primary pointer** — the on-screen keyboard would cover
 *    half the shelf they came to look at. `pointer`, not `any-pointer`, so a
 *    touchscreen laptop with a trackpad still gets it; and `media()` answers
 *    `false` where it cannot tell, so an unknown pointer gets it too;
 *  - **something else already has the focus** — the shelf takes it from nobody;
 *  - **the box is not wholly on screen** — scroll restoration is manual
 *    (main.tsx), so Back from far down an article can mount the shelf scrolled,
 *    and typing into a box you cannot see is worse than no focus. Scrolling to
 *    it would yank the page instead.
 *
 * docs/plans/261027a-the-shelf-focuses-the-add-box-on-arrival.md.
 */
function takesFocusOnArrival(input: HTMLInputElement): boolean {
  if (media("(pointer: coarse)")) return false;
  const active = document.activeElement;
  if (active !== null && active !== document.body) return false;
  const box = input.getBoundingClientRect();
  return (
    box.top >= 0 &&
    box.right <= layoutViewportWidth() &&
    box.bottom <= window.innerHeight &&
    box.left >= 0
  );
}

export function AddArticle({
  queue,
  titles = NO_TITLES,
  focusOnArrival = false,
}: {
  queue: UseJobs;
  /** The shelf's titles by slug: a mode job has none of its own (job-groups.ts). */
  titles?: ReadonlyMap<string, ShelfTitle>;
  /** Whether to try for the focus on mount — the shelf's call, from its `?q=`. */
  focusOnArrival?: boolean;
}) {
  const [url, setUrl] = useState("");
  /* **Decided once, on mount**: the shelf's data landing must not re-grab the
     focus. Back from an article remounts the shelf, so it asks again — that
     is arriving too. `preventScroll`, so arriving never moves the page. */
  const urlInput = useRef<HTMLInputElement>(null);
  const focusAtMount = useRef(focusOnArrival);
  useEffect(() => {
    const el = urlInput.current;
    if (el && focusAtMount.current && takesFocusOnArrival(el)) el.focus({ preventScroll: true });
  }, []);
  const slug = useMemo(() => slugFromUrl(url), [url]);
  /**
   * Which of the two ways in Add will take, when both are available.
   *
   * **The last one touched, not "a file beats a URL"**, which is what the plan
   * for this said first. GPT Sol was right that it is false: typing a URL after
   * choosing a file is the more recent intent, and the reader would watch Add
   * send the PDF they had moved on from. Tracked rather than inferred, because
   * the presence of a file says nothing about when it arrived.
   *
   * The Add button's **label** is what tells the reader which — *Add* or *Add
   * PDF* — rather than a `title`, which is invisible on touch and on a keyboard.
   */
  const [lastTouched, setLastTouched] = useState<"url" | "file">("url");
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());

  // One re-render when the next still-showing success is due to fade. The
  // polling in useJobs re-renders anyway, so this only sharpens the timing —
  // without it a finished job would linger until the next idle poll, up to
  // eight seconds late.
  const [, redraw] = useState(0);
  const now = Date.now();
  /* **Not a minimal paper's job**: a batch's files are one row each in
     BatchPanel.tsx, and forty cards here for forty seconds-long jobs would bury
     the one import a reader is watching. Plan 261001m. */
  const showing = queue.jobs.filter(
    (j) => !dismissed.has(j.id) && !faded(j, now) && !isMinimalJob(j),
  );

  /* Two lists out of one, split on when the job ended rather than on what it
     is. Sorting is the server's — newest first, `listJobs` in src/jobs.ts — and
     partitioning preserves it, so neither list needs its own opinion. */
  const current = showing.filter((j) => !earlier(j, TAB_OPENED_AT));
  const history = showing.filter((j) => earlier(j, TAB_OPENED_AT));
  /* Cancelled is not failed: you stopped it, and you know you did. */
  const failedEarlier = history.filter((j) => j.status === "error").length;
  const [openHistory, setOpenHistory] = useState(false);
  const currentGroups = groupJobs(current, titles);
  const historyGroups = groupJobs(history, titles);
  /* Which articles are open, by list and slug. Here rather than in the row, so
     a group whose last job fades before its next one arrives is still open. */
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(new Set());
  const listProps = (list: "current" | "history") => ({
    queue,
    onHide: hide,
    isOpen: (slug: string) => openGroups.has(`${list}:${slug}`),
    onToggle: (slug: string) =>
      setOpenGroups((prev) => {
        const next = new Set(prev);
        if (!next.delete(`${list}:${slug}`)) next.add(`${list}:${slug}`);
        return next;
      }),
  });

  // **Strictly in the future, and over `showing` rather than every job.** A
  // faded job stays in `queue.jobs` for as long as its record lives, so taking
  // the earliest deadline of all of them means that once anything has faded the
  // deadline is permanently in the past, the effect returns without scheduling,
  // and the *next* job to finish never gets its timer — the exact bug this
  // replaced, one level along.
  const nextDeadline = showing
    .filter((j) => j.status === "done" && j.finishedAt)
    .map((j) => Date.parse(j.finishedAt as string) + KEEP_DONE_MS)
    .filter((deadline) => deadline > now)
    .sort((a, b) => a - b)[0];

  useEffect(() => {
    if (nextDeadline === undefined) return;
    const wait = nextDeadline - Date.now();
    if (wait <= 0) {
      redraw((n) => n + 1);
      return;
    }
    const t = setTimeout(() => redraw((n) => n + 1), wait);
    return () => clearTimeout(t);
    // A number, so this re-runs only when the deadline itself moves — not on
    // every poll, which is what made the first version never fire at all.
  }, [nextDeadline]);

  /**
   * Add goes to the add page rather than queueing here.
   *
   * > And then modify the Home page so that when you add a url and click add,
   * > it takes you to this page.
   * >
   * > — Greg, 2026-08-26
   *
   * So there is one place that starts an ingest, and it is the one with an
   * address — which means the thing you just did is now something you can
   * bookmark, reload, or send to somebody. The progress list below stays: it is
   * for jobs this page did not start (another tab, the CLI, a re-run from an
   * article page), which is the case it always covered.
   *
   * The box is not cleared. This navigates away, so it unmounts with the state
   * in it; pressing Back should bring you home to the URL you typed rather than
   * to an empty box, and the double-add that clearing used to guard against is
   * now a second click on a button that is no longer on screen.
   *
   * **Since 2026-09-03 it is also the button for a chosen PDF**, which is Greg's
   * choice over keeping a separate *Send it* under the row. Both ways in now end
   * at `/add/upload/<id>` or `/add/<url>`, and neither waits: pressing this with
   * a file chosen hands it to `uploadEngine` and navigates with zero bytes sent.
   */
  function submit(event: React.FormEvent, slots: UploadSlots) {
    event.preventDefault();
    if (takesTheFile(slots)) {
      slots.commit();
      return;
    }
    if (!slug) return;
    navigate(addHref(url));
  }

  /**
   * Whether Add would send the chosen file rather than the typed URL.
   *
   * A file with no usable URL beside it always wins, whatever was touched last —
   * otherwise a reader who typed half an address and then chose a PDF would
   * press a disabled-looking button that does nothing.
   */
  function takesTheFile(slots: UploadSlots): boolean {
    if (!slots.chosen) return false;
    return lastTouched === "file" || !slug;
  }

  /* Hidden here *and* forgotten on the server, which `JobCard` already does —
     this is only the local half, so the card goes the moment it is clicked
     rather than on the next poll. */
  const hide = (id: string) => setDismissed((prev) => new Set(prev).add(id));

  return (
    /* **Narrower than the column, and on the left**, so it and the search box
       below stop reading as one long field twice. Greg, spya-zh5f23: *"maybe
       make it narrower and left aligned"*. The search box is the narrower one,
       on the right (`SearchBox` in Library.tsx). Plan 261011l. */
    <section className="tw:mb-8 tw:max-w-2xl tw:rounded-lg tw:border tw:border-border tw:bg-card tw:p-4">
      {/* **One row, two ways in, and the box is the drop target.** Until
          2026-09-03 the PDF half was a dashed rectangle of its own under the
          URL row — about 130px of a 300px section, for the rarer way in, which
          on a phone put the shelf's own list below the fold. Now `UploadPicker`
          wraps this form and hands back its button to sit beside Add, so what
          used to be a strip you could drop on is the whole of this box.
          docs/plans/260903g-faster-shelf-load-and-tidier-homepage-controls.md § Stage 3. */}
      <UploadPicker>
        {(slots) => (
          <>
            <form onSubmit={(e) => submit(e, slots)}>
              <label
                htmlFor="add-url"
                /* **A heading, not a caption**: the foreground colour and the
                   body size, with a book being added, so the box says *add*
                   before the field is read. The words stay "Add an article",
                   which is what Help calls it. Plan 261011l. */
                className="tw:mb-2 tw:flex tw:items-center tw:gap-2 tw:text-sm tw:font-semibold tw:text-foreground"
              >
                <BookPlus size={16} />
                Add an article
              </label>
              {/* **Wrap, do not shrink.** Three controls on one row crushed the
                  URL field to 85px at a 320px viewport — usable width is not the
                  same as no overflow, and the shelf's own rule is that a row of
                  things whose widths you do not control must be allowed to wrap
                  (docs/project/design-css-overview.md § Narrow windows). So the
                  input keeps a real floor and the two buttons, kept together in
                  their own box so they never separate, take their own line when
                  that floor cannot be met. No breakpoints; the shelf has none.
                  GPT Sol, 2026-09-03. */}
              <div className="tw:flex tw:flex-wrap tw:gap-2">
                {/* `type="text"`, not `type="url"`. The browser's own URL
                    validation will not submit a value without a scheme, and
                    typing `example.com/an-essay` is meant to work — see
                    `normaliseUrl` in src/ingest.ts. `inputMode` still asks a
                    phone keyboard for the URL layout, and the validation that
                    matters is `slugFromUrl` below, which is the same function
                    the server uses. */}
                {/* **A link at its start, as the search box has a magnifier**,
                    so the two fields begin with different pictures. The
                    wrapper is the flex item now, so the floor and the growth
                    are on it rather than on the input. Plan 261011l. */}
                <div className="tw:relative tw:min-w-48 tw:flex-1">
                  <LinkIcon
                    size={15}
                    aria-hidden="true"
                    className="tw:pointer-events-none tw:absolute tw:left-3 tw:top-1/2 tw:-translate-y-1/2 tw:text-muted-foreground"
                  />
                  <input
                    ref={urlInput}
                    id="add-url"
                    type="text"
                    inputMode="url"
                    /* Enter submits the form this input is in, which is the add. */
                    enterKeyHint="go"
                    autoComplete="url"
                    value={url}
                    onChange={(e) => {
                      setUrl(e.target.value);
                      /* Typing is touching. This is the half that makes *last
                         touched* true rather than a slogan: a reader who chose a
                         PDF and then went back to the address bar gets the
                         address, and the button says so before they press it. */
                      setLastTouched("url");
                    }}
                    placeholder="Paste a link, e.g. example.com/an-essay"
                    spellCheck={false}
                    className="voice-reader tw:w-full tw:rounded-md tw:border tw:border-border tw:bg-background tw:py-2 tw:pr-3 tw:pl-9 tw:text-[13px] tw:text-foreground tw:any-pointer-coarse:text-base tw:transition-colors tw:outline-none tw:placeholder:text-muted-foreground tw:focus:border-highlight-text tw:focus:ring-2 tw:focus:ring-highlight-text/25"
                  />
                </div>
                {/* One box, so the File-and-(i) pair and Add wrap together
                    rather than the row breaking between them, and `ml-auto`
                    keeps them on the right of the line they land on. */}
                <div className="tw:ml-auto tw:flex tw:gap-2">
                  {/* The File control and its limits/provider (i), drawn by
                      UploadPicker so that the file, the transfer and the
                      refusals all stay in the one component that runs them.
                      They are only placed here. */}
                  <span
                    /* The picker owns the input and its controls; this only
                       notices that the reader reached for the File button.
                       The neighbouring (i) is deliberately excluded: reading
                       the limits must not change whether Add sends an already
                       chosen file or a URL typed afterwards. `onClickCapture`
                       rather than `onClick`, so it runs whether or not the File
                       button stops the event. A `change` handler also catches a
                       file chosen through the native dialog. */
                    onClickCapture={(event) => {
                      if (
                        event.target instanceof Element &&
                        event.target.closest("[data-upload-file-button]")
                      ) {
                        setLastTouched("file");
                      }
                    }}
                    onChangeCapture={() => setLastTouched("file")}
                    className="tw:contents"
                  >
                    {slots.pdfButton}
                  </span>
                  {/* **The default variant, not `outline`.** This is the one
                      thing the shelf exists to let you do, and until 2026-08-27
                      it was drawn as the quietest control on the page — a grey
                      slab that, next to a grey input inside a grey card, was
                      hard to find and (being disabled until the box has a URL in
                      it) read as permanently switched off. Filling it orange
                      costs nothing: the disabled state still says so, at 50%
                      opacity, and now says it about something you can see. */}
                  {/* **Enabled by either way in, and it says which it will
                      take.** Until 2026-09-03 this was `disabled={!slug}` and a
                      chosen PDF was committed by a separate *Send it* button
                      under the row; Greg asked for one button, and the label is
                      what keeps that unambiguous when both a URL and a file are
                      present. See `takesTheFile`. */}
                  <Button type="submit" disabled={!slug && !slots.chosen}>
                    {takesTheFile(slots) ? "Add file" : "Add"}
                  </Button>
                </div>
              </div>
            </form>

            {url.trim() !== "" && !slug && (
              <p className="tw:mt-2 tw:mb-0 tw:text-xs tw:text-muted-foreground">
                That doesn't look like a URL yet. To search your shelf, use the search box below.
              </p>
            )}
            {/* **The trailing dash and ellipsis are not decoration.** Since
                2026-08-31 the server puts a short id on the end of every new
                slug (src/ingest.ts § `slugWithShortId`), and it is random, so
                the box cannot know it. Naming the readable half and showing that
                something follows is the true statement; printing `why-trees` on
                its own was a promise about an address that will not exist.
                docs/project/ingest-queue.md § Every slug carries a short id. */}
            {slug && (
              <p className="tw:mt-2 tw:mb-0 tw:text-xs tw:text-muted-foreground">
                It'll be on the shelf as{" "}
                <code className="tw:font-mono tw:text-foreground">{slug}-…</code>.
              </p>
            )}

            {/* The chosen file, its progress and its refusals — drawn by
                UploadPicker, placed here so it sits under the row it is about
                rather than under everything below. */}
            {slots.uploadStatus}

          {/* **Where the text goes is said in the (i) beside File**, with the
              upload limits (`LimitsInfo`, UploadPicker.tsx), and no longer as a
              visible line here. From 2026-08-31 it was a line under both
              controls, kept visible as the promise made before adding that
              Referee mode's past-tense notice follows
              (docs/plans/260831an-referee-mode-for-peer-reviewers.md
              § Confidentiality). Greg, 2026-10-26 (reply `spya-dqhrvy` to
              q-p6fvep): *"B I think it's pretty obvious that we're sending stuff
              to AI. I mean, the whole thing is AI powered, and it's all in the
              privacy policy."* Plan 261026h. */}

          {/* **The reason, and something to press.** A quota refusal gets a link to
              `/pricing` beside it — the sentence has been naming somewhere to
              subscribe since the wall went up, and this is the first version of this
              box where that somewhere exists. Everything else renders as it always
              did. QuotaNotice.tsx. */}
          <QuotaNotice
            message={queue.error}
            className="tw:mt-3 tw:mb-0 tw:text-xs tw:text-danger"
          />

          {currentGroups.length > 0 && <JobList groups={currentGroups} {...listProps("current")} />}

          {history.length > 0 && (
            <div className="tw:mt-4">
              {/* The same disclosure the shelf's archived articles wear — a
                  chevron that turns, the hit area widened with `-ml-2` so the
                  label stays on the section's left margin, and one height (28px)
                  shared with every other small control on this page. See
                  Library.tsx § Show archived and
                  docs/project/design-css-overview.md § Controls. */}
              <button
                type="button"
                onClick={() => setOpenHistory((v) => !v)}
                aria-expanded={openHistory}
                className="tw:-ml-2 tw:inline-flex tw:h-7 tw:items-center tw:gap-1.5 tw:rounded-md tw:bg-transparent tw:px-2 tw:text-xs tw:text-muted-foreground tw:transition-colors tw:hover:bg-highlight/10 tw:hover:text-foreground"
              >
                <ChevronRight
                  size={13}
                  className={`tw:transition-transform ${openHistory ? "tw:rotate-90" : ""}`}
                />
                {/* Articles, not jobs: most of what is folded here is a mode
                    made for an article rather than an import. */}
                {historyGroups.length === 1
                  ? "Earlier work on 1 article"
                  : `Earlier work on ${historyGroups.length} articles`}
                {/* **Said out loud, and in the destructive colour, whether or not
                    the group is open.** Everything folded away here is finished, so
                    the only reason to look is that one of them went wrong — and a
                    collapsed disclosure that hides a failure without mentioning it
                    is exactly the shape of bug docs/reusable/silent-success.md is
                    about, with the reader as the thing that fails silently. The
                    count is the whole of the case for opening it. */}
                {failedEarlier > 0 && (
                  <>
                    {/* A separator, because the two halves are both counts and a
                        flex gap alone leaves "3 articles 2 failed" reading
                        as one run of numbers. The same middot the cards use. */}
                    <span aria-hidden="true" className="tw:opacity-50">
                      ·
                    </span>
                    <span className="tw:text-danger">
                      {failedEarlier === 1 ? "1 failed" : `${failedEarlier} failed`}
                    </span>
                  </>
                )}
              </button>

              {openHistory && <JobList groups={historyGroups} {...listProps("history")} />}
            </div>
          )}
          </>
        )}
      </UploadPicker>
    </section>
  );
}

/**
 * The list itself, so the two groups cannot drift apart.
 *
 * They are the same cards in the same order with the same buttons; the only
 * difference between them is whether a chevron had to be clicked first, and
 * that difference belongs to the caller.
 */
function JobList({
  groups,
  queue,
  onHide,
  isOpen,
  onToggle,
}: {
  groups: JobGroup[];
  queue: UseJobs;
  onHide: (id: string) => void;
  isOpen: (slug: string) => boolean;
  onToggle: (slug: string) => void;
}) {
  /* One fact about the browser, so one sentence — three imports at once do not
     make it three times as true. On the list rather than on the card for
     exactly that reason. */
  const importing = groups.some((g) => g.jobs.some(isBusy));
  return (
    <>
      <ul className="tw:mt-3 tw:mb-0 tw:flex tw:list-none tw:flex-col tw:gap-2 tw:p-0">
        {groups.map((group) => (
          <JobGroupRow
            key={group.slug}
            group={group}
            queue={queue}
            onHide={onHide}
            open={isOpen(group.slug)}
            onToggle={() => onToggle(group.slug)}
          />
        ))}
      </ul>
      {/* **Only while something is importing**, because it is advice about
          right now and not a standing disclaimer. Under the list, where a
          reader who has just watched a step sit still for a minute is looking.
          See `KEEP_A_TAB_OPEN` in src/job-state.ts for why this has to be said
          at all: the tab is the worker. */}
      {importing && (
        <p className="tw:mt-3 tw:mb-0 tw:text-xs tw:text-muted-foreground">{KEEP_A_TAB_OPEN}</p>
      )}
    </>
  );
}

const isBusy = (job: Job): boolean => job.status === "queued" || job.status === "running";

/**
 * **One article: its name, what is going on in a line, and its cards behind a
 * chevron.** Shut to start with, for one job as for twelve.
 *
 * > I think perhaps maybe there's a default collapsed view that just shows a
 * > summary of this.
 * >
 * > — Greg, 2026-11-24, spya-cxn87p
 *
 * What a shut row may not hide it says itself: the failure count, in the danger
 * colour, and under the row the sentences about a stalled tab, a slow step and a
 * Stop that came too late. Open, the cards say those, so the row stops.
 */
function JobGroupRow({
  group,
  queue,
  onHide,
  open,
  onToggle,
}: {
  group: JobGroup;
  queue: UseJobs;
  onHide: (id: string) => void;
  open: boolean;
  onToggle: () => void;
}) {
  const { jobs, name, voice } = group;
  /* Its own clock, for `JobCard`'s reason: an unchanged poll re-renders nothing. */
  const now = useNow(jobs.some(isBusy) ? 1000 : 60_000);
  const { parts, notes } = summarise(jobs, now);
  const stalled = jobs.some((j) => isBusy(j) && driverStalled(queue.driverFailures, j.id));
  const said = stalled ? [...notes, DRIVER_STALLED] : notes;
  const origin = jobs.find((j) => j.url !== undefined) ?? jobs.find((j) => j.upload !== undefined);
  return (
    <li>
      <button
        type="button"
        data-job-group=""
        onClick={onToggle}
        aria-expanded={open}
        className="tw:flex tw:w-full tw:min-w-0 tw:items-start tw:gap-2 tw:rounded-md tw:border-0 tw:bg-transparent tw:px-2 tw:py-1.5 tw:text-left tw:transition-colors tw:hover:bg-highlight/10"
      >
        <ChevronRight
          size={13}
          className={`tw:mt-1 tw:shrink-0 tw:text-muted-foreground tw:transition-transform ${open ? "tw:rotate-90" : ""}`}
        />
        <span className="tw:min-w-0 tw:flex-1">
          <span className={withVoice("tw:block tw:truncate tw:text-sm tw:text-foreground", voice)}>
            {name}
          </span>
          <span className="tw:flex tw:flex-wrap tw:gap-x-1.5 tw:text-xs tw:text-muted-foreground tw:tabular-nums">
            {parts.map((part, at) => (
              <span key={part.text} className={part.danger ? "tw:text-danger" : undefined}>
                {part.text}
                {/* After, not before, so a wrapped line does not open with one. */}
                {at < parts.length - 1 && (
                  <span aria-hidden="true" className="tw:ml-1.5 tw:text-muted-foreground tw:opacity-50">
                    ·
                  </span>
                )}
              </span>
            ))}
          </span>
        </span>
      </button>
      {!open &&
        said.map((sentence) => (
          <p key={sentence} className="tw:mt-0 tw:mb-1 tw:pl-[29px] tw:text-xs tw:text-muted-foreground">
            {sentence}
          </p>
        ))}
      {open && (
        <div className="tw:mt-1 tw:mb-2 tw:pl-[29px]">
          {origin && (
            <p className="tw:mt-0 tw:mb-2 tw:flex tw:min-w-0 tw:text-xs tw:text-muted-foreground">
              <Source job={origin} />
            </p>
          )}
          <ul className="tw:m-0 tw:flex tw:list-none tw:flex-col tw:gap-2 tw:p-0">
            {jobs.map((job) => (
              <li key={job.id}>
                <JobCard job={job} queue={queue} onHide={() => onHide(job.id)} inGroup />
              </li>
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}

/**
 * One job, its steps, and the two things you can do to it.
 *
 * Exported because the add page (AddPage.tsx) shows the same card for the one
 * job it started. Same card on purpose rather than a second one that looks like
 * it: the words in these rows come off the server, and two renderers of the
 * same job would be two chances to disagree about what "skipped" looks like.
 *
 * **What state the job is in is not worked out here.** `displayJob`
 * (src/job-state.ts) answers that once for every surface, so this card and the
 * band in JobProgress.tsx cannot drift into two accounts of the same job — the
 * same argument src/job-failure.ts makes about the Retry button, which is now
 * one of its answers. What is still this file's own is **where** each of those
 * answers goes: this card renders `step.error` and never `job.error`, and the
 * band is the mirror image. tests/interrupted-job-card.test.tsx is what
 * happened the last time somebody had that the wrong way round.
 */
export function JobCard({
  job,
  queue,
  onHide,
  onRetried,
  inGroup = false,
}: {
  job: Job;
  queue: UseJobs;
  onHide: () => void;
  /**
   * Under a `JobGroupRow`, which has already said the article and its address:
   * the time takes the title's place and the source line goes.
   */
  inGroup?: boolean;
  /**
   * Told the replacement job when Retry made one. The add page watches one job
   * by id, and a retry is a new id; the shelf's list shows every job and needs
   * no telling. Plan 260930e, Sol's F3.
   */
  onRetried?: (replacement: Job) => void;
}) {
  const busy = isBusy(job);
  /**
   * **The clock has to tick by itself, and that is not obvious.**
   *
   * `ctx.report` writes a step's `detail` in memory, and persists it only
   * beside a counted `progress`, at most every five seconds (src/jobs.ts §
   * `stepNotes`), so a job in the middle of a six-minute `structure` sends
   * back a byte-identical record on every poll — and `sameJobs` in
   * jobEngine.ts deliberately suppresses an identical snapshot. Without a tick
   * of its own the elapsed time would freeze at whatever it read when the step
   * began and sit there for six minutes, which is a worse lie than showing
   * nothing.
   *
   * A second while something is running, and **a minute** otherwise. It was
   * off for finished cards until 2026-10-01, when nothing on one changed with
   * time; the source line below now says "3 hours ago", and the same
   * `sameJobs` suppression would freeze that for as long as the tab sat open.
   * Greg, 2026-10-01, spya-a5gzb9; plan 261001s, GPT Sol's review item 9.
   * `useNow` stops dead while the tab is hidden and catches up on return, which
   * is exactly right here — nobody is watching a timer they cannot see.
   *
   * This said `86_400_000` and called it "one timer that never fires" until
   * 2026-09-01. It fired — once a day, per card, for the life of the tab.
   * Harmless and untrue, which is the worse half.
   */
  const now = useNow(busy ? 1000 : 60_000);
  /* `null` where no Feedback host is mounted above, and then there is no
     *Report this* — a button that opens nothing is worse than none. */
  const openFeedback = useFeedbackOpen();
  const shown = displayJob(job, now);
  /* Only while it is going. A count that outlived its job would be a warning
     about something that has already stopped — and the engine drops the count
     at the same moment, so this is belt and braces about a race of one poll. */
  const stalled = busy && driverStalled(queue.driverFailures, job.id);

  /**
   * **Why Retry was refused**, kept where the next poll cannot clear it.
   *
   * `POST /api/jobs/:id/retry` is a second front door for the quota — it goes
   * straight to `retryJob` → `enqueue()` and reserves a fresh slot when the
   * attempt it repeats spent one (docs/project/billing.md § *Which requests
   * spend a slot*) — so a reader at their ceiling can be refused **here**, on a
   * card, and not only on the add page.
   *
   * Snapshotted out of `queue.lastFailure()` right after the await rather than
   * read off `queue.error` at render, because `error` is engine state that the
   * action's own follow-up poll clears: the same race that hid this refusal on
   * AddPage.tsx until the browser check on 2026-09-03, and on the thread page
   * before that (`tests/refused-job-reason-survives.test.tsx`).
   *
   * Cleared when the button is pressed again, and by the job id changing —
   * `JobList` keys on it, so a card that becomes a different job is a different
   * component and starts with nothing.
   */
  const [refusal, setRefusal] = useState<string | null>(null);
  const retry = async () => {
    setRefusal(null);
    const replacement = await queue.retry(job.id);
    setRefusal(queue.lastFailure());
    if (replacement) onRetried?.(replacement);
  };

  /**
   * **The address this import's article will have, before it has one to
   * open.** Greg, 2026-10-05 (spya-h7skj5): *"While I'm importing a paper, I
   * don't know what the permalink will be, so I have to wait for it to be
   * finished to be able to bookmark or send it to someone."* The slug is
   * minted when the job is queued, so the address is known from the first
   * poll. Plan 261005l § 1.
   *
   * - **An import job only** (`isImportJob`): a mode job is about an article
   *   that already has its address everywhere.
   * - **Not on a failed or stopped one**, whose address leads nowhere.
   * - **`job.slug`, read each render**, so a Retry that comes back under
   *   another slug (`slugForRetry`, src/jobs.ts) copies the new one.
   *
   * `useCopy` owns the write. A tick goes after 1.5 seconds; a failure stays
   * until a later press settles, because it shows the address to copy by
   * hand, and a reader is part-way through doing that (`CopyLink`,
   * AccessSharing.tsx, has the same two timings for the same reason).
   */
  const offersLink = isImportJob(job) && job.status !== "error" && job.status !== "cancelled";
  /* A function, so `location` is read at the press and never during a render:
     the card is also drawn to a string in node (tests/job-failure.test.ts). */
  const link = (): string => `${location.origin}${readHref(job.slug)}`;
  const { state: copied, copy } = useCopy({ copiedMs: 1500, failedMs: null });

  return (
    <div className="tw:rounded-md tw:border tw:border-border tw:bg-background tw:p-3">
      {/* **Wraps, with the buttons as one piece.** A failed job has three, and at
          390px they left the time in a group 21px, printed over Retry. The
          title's basis is zero, so it still shortens rather than wraps. */}
      <div className="tw:mb-2 tw:flex tw:flex-wrap tw:items-baseline tw:gap-x-2 tw:gap-y-1">
        {inGroup ? (
          <span className="tw:flex tw:min-w-0 tw:flex-[1_1_10rem] tw:flex-wrap tw:gap-x-1.5 tw:text-xs tw:text-muted-foreground">
            <Times job={job} now={now} />
          </span>
        ) : (
          <span className="tw:min-w-0 tw:flex-1 tw:truncate tw:text-sm tw:text-foreground">
            {articleName(job)}
          </span>
        )}
        <div className="tw:ml-auto tw:flex tw:items-center tw:gap-2">
          {offersLink && (
            <Tooltip placement="bottom" content={<TipNote>{IMPORT_LINK_COPY_TIP}</TipNote>}>
              {/* An icon until it has something to say. The name is on the
                  button for a screen reader, which the tip does not reach. */}
              <Button
                type="button"
                variant="ghost"
                size={copied === "copied" ? "sm" : "icon-sm"}
                data-copy-import-link=""
                aria-label={copied === "copied" ? undefined : "Copy the link this article will have"}
                onClick={() => copy(link())}
              >
                {/* *Copy*, not the chain: the chain is *Private link*'s, and
                    this address opens for nobody else until the article is
                    public. A reader took one for the other (plan 261009i). */}
                {copied === "copied" ? <Check size={13} /> : <Copy size={13} />}
                {copied === "copied" && "Copied"}
              </Button>
            </Tooltip>
          )}
          {busy ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-tip="Stop this job"
              disabled={job.cancelling === true}
              onClick={() => void queue.cancel(job.id)}
            >
              {job.cancelling ? "Stopping…" : "Stop"}
            </Button>
          ) : (
            <>
              {/* A cancelled job offers Retry too. You stopped it, which is not
                  the same as not wanting it — and Retry skips whatever finished
                  before you did, so restarting costs only what is left. A
                  cancelled job never carries a `failureKind`, so the second test
                  passes it through.

                  And **a failed one does not always get the button.** Some
                  failures cannot come out differently on a second attempt — an
                  article that needs more output tokens than one model response
                  holds, a page Readability has already refused over bytes that
                  are still in the cache — and a button under one of those is
                  worse than a badly worded sentence, because the reader can act
                  on it. `jobWorthRetrying` is still the one place that decides;
                  since 2026-09-01 it is asked through `displayJob`, which calls
                  it rather than absorbing it — the server's own spend gate in
                  `retryJob` imports the same function. See src/job-failure.ts,
                  src/job-state.ts and docs/postmortems/260826a-toc-max-tokens.md.

                  Nothing takes its place when it is hidden. The failed step's own
                  message is already on the card and already says why. */}
              {(job.status === "error" || job.status === "cancelled") && shown.retryable && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  data-tip="Run it again, skipping the stages that already worked"
                  onClick={() => void retry()}
                >
                  <RotateCw size={13} /> Retry
                </Button>
              )}
              {/* **Report this, on a failed job only** — a cancelled one is the
                  reader's own doing. It opens the Feedback dialog as a Problem
                  with the job's ids and times, the address or file name, and the
                  error sentence in the box, where the reader can edit them before
                  sending; src/web/import-report.ts says why (Greg, 2026-10-08,
                  plan 261008j). A fresh request id per press, so pressing it again
                  after sending is a new request and a re-render is not
                  (FeedbackDialog.tsx § `FeedbackPrefill`). Greg, 2026-10-01,
                  spya-a5gzb9; plan 261001s § Stage 1. */}
              {job.status === "error" && openFeedback !== null && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  data-tip="Tell us about this failure — its address or file name, the error and the times go in the report, and you can edit them first"
                  onClick={() =>
                    openFeedback({ id: mintId(), kind: "problem", body: importProblemReport(job) })
                  }
                >
                  Report this
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                data-tip="Dismiss"
                aria-label="Dismiss"
                data-tip-describes="off"
                onClick={() => {
                  onHide();
                  void queue.forget(job.id);
                }}
              >
                <X size={13} />
              </Button>
            </>
          )}
        </div>
      </div>

      {!inGroup && <SourceLine job={job} now={now} />}

      {/* Always mounted, so assistive technology hears it change. A failure
          is drawn, with the address: this card has no box holding the link to
          select instead. */}
      {offersLink && (
        <p
          data-copy-status=""
          aria-live="polite"
          className={
            copied === "failed"
              ? "tw:-mt-1 tw:mb-2 tw:text-xs tw:text-danger"
              : "tw:sr-only"
          }
        >
          {copied === "failed" ? (
            <>
              {IMPORT_LINK_COPY_FAILED} <span className="tw:break-all tw:select-all">{link()}</span>
            </>
          ) : copied === "copied" ? (
            "Link copied."
          ) : (
            ""
          )}
        </p>
      )}

      <ol className="tw:m-0 tw:flex tw:list-none tw:flex-col tw:gap-1 tw:p-0">
        {job.steps.map((step) => (
          <StepRow
            key={step.name}
            step={step}
            /* By identity, not by re-testing the status: `displayJob` has
               already decided which step the reader is waiting on, and a
               second opinion here is a second place to disagree with it. */
            elapsedMs={step === shown.step ? shown.elapsedMs : null}
            usually={step === shown.step ? shown.usually : null}
          />
        ))}
      </ol>

      {/* Under the steps rather than beside the title, because it is about the
          run as a whole and it is read after them. Five of the nine display
          states say nothing at all here — see `SENTENCES` in src/job-state.ts
          for why silence is the right answer for a failure, whose own step row
          is already carrying the explanation. */}
      {shown.sentence && (
        <p className="tw:mt-2 tw:mb-0 tw:text-xs tw:text-muted-foreground">{shown.sentence}</p>
      )}

      {/* **The one thing on this card that the job does not know.** Everything
          above comes off the server; this is the tab admitting that it can see
          the import and cannot move it. Not `text-destructive`: nothing has
          failed, it is still trying, and colouring a thing that resolves
          itself as an error teaches the reader to distrust the colour. */}
      {stalled && (
        <p className="tw:mt-2 tw:mb-0 tw:text-xs tw:text-muted-foreground">{DRIVER_STALLED}</p>
      )}

      {/* **Why Retry was refused, with a way out of it if the reason is the
          quota.** On the card rather than in the box above, because it is about
          this job: the shelf's own line is engine state shared with the poller,
          and two cards refused for different reasons would both point at it.
          See `refusal` above. */}
      <QuotaNotice message={refusal} className="tw:mt-2 tw:mb-0 tw:text-xs tw:text-danger" />
    </div>
  );
}

/**
 * **Where it came from, and when** — one muted line under the title.
 *
 * Greg, 2026-10-01 (spya-a5gzb9): past imports on the signed-in home page
 * carried too little — a title, and nothing to say which address it was or how
 * long ago. Plan 261001s § Stage 1.
 *
 * - **An address is a link only when `isWebUrl` says `http(s)`.** It is the
 *   reader's own input drawn back at them, and an `href` built from it must
 *   never be `javascript:` — anything else is drawn as text.
 *   docs/project/security-map.md.
 * - **An upload is its filename, as text.** A re-run with neither origin says
 *   nothing here and keeps only the time.
 * - **Both times, because Greg asked for both**: the exact one from `exactly`,
 *   and how long ago. `relativeAgo` rather than `timeAgo` for the second, since
 *   past thirty days `timeAgo` falls back to the date, which the first already
 *   shows — review item 9.
 *
 * Long addresses truncate rather than widen the card: at 390px an arXiv PDF
 * address is wider than the phone.
 */
function SourceLine({ job, now }: { job: Job; now: number }) {
  const sourced = job.url !== undefined || job.upload !== undefined;
  return (
    <p className="tw:-mt-1 tw:mb-2 tw:flex tw:min-w-0 tw:flex-wrap tw:items-baseline tw:gap-x-1.5 tw:text-xs tw:text-muted-foreground">
      <Source job={job} />
      {sourced && exactly(job.createdAt) !== undefined && <span aria-hidden="true">·</span>}
      <Times job={job} now={now} />
    </p>
  );
}

/** The address, linked only when `isWebUrl` allows it, or the upload's file name. */
function Source({ job }: { job: Job }) {
  const source = job.url ?? job.upload?.filename;
  if (source === undefined) return null;
  return job.url !== undefined && isWebUrl(job.url) ? (
    <a
      href={job.url}
      target="_blank"
      rel="noopener noreferrer"
      className="tw:min-w-0 tw:max-w-full tw:truncate tw:text-muted-foreground tw:underline tw:decoration-dotted tw:underline-offset-2"
    >
      {job.url}
    </a>
  ) : (
    <span className="tw:min-w-0 tw:max-w-full tw:truncate">{source}</span>
  );
}

/** When it was added: exactly, and how long ago. */
function Times({ job, now }: { job: Job; now: number }) {
  const when = exactly(job.createdAt);
  const ago = relativeAgo(job.createdAt, now);
  return (
    <>
      {when !== undefined && (
        <time dateTime={job.createdAt} className="tw:whitespace-nowrap">
          {when}
        </time>
      )}
      {ago !== undefined && (
        <>
          <span aria-hidden="true">·</span>
          <time dateTime={job.createdAt} data-tip={when} className="tw:whitespace-nowrap">
            {ago}
          </time>
        </>
      )}
    </>
  );
}

/**
 * One line per stage. The icon carries the status; the text never repeats it.
 *
 * The running row reads `Building the structure · 2m 14s · 18k characters of
 * tree so far` — **what**, then **how long**, then whatever the step is saying
 * about itself. That last part is the older signal and this is built beside it
 * rather than over it: a step that streams its progress was already the best
 * thing on this card, and the duration is what a step that streams *nothing*
 * needed. A middot rather than the em dash the finished rows use, because
 * three things separated by one em dash read as a sentence with an aside.
 *
 * **No percentage, and no bar but a counted one.** Neither response size nor
 * provider latency is knowable before the fact, so a bar of *time* would be a
 * number we invented, shown in the one shape a reader is entitled to trust.
 * A step that counts its units (`step.progress`) gets a bar of *those*, which
 * is a count: plan 261020a § B1, where the measurement says why time is not.
 */
function StepRow({
  step,
  elapsedMs,
  usually,
}: {
  step: JobStep;
  /** How long this step has been running, or null when it is not, or unknowable. */
  elapsedMs: number | null;
  /** What this step usually takes, where that was measured. See src/job-state.ts. */
  usually: string | null;
}) {
  const tone =
    step.status === "error"
      ? "tw:text-danger"
      : step.status === "running"
        ? "tw:text-foreground"
        : step.status === "pending"
          ? "tw:text-muted-foreground"
          : "tw:text-ink-faint";

  return (
    <li className={`tw:text-xs ${tone}`}>
      <span className="tw:flex tw:items-center tw:gap-2">
        <StepIcon status={step.status} />
        <span className="tw:whitespace-nowrap">{step.label}</span>
        {elapsedMs !== null && (
          <span className="tw:whitespace-nowrap tw:tabular-nums tw:text-ink-faint">
            · {elapsedLabel(elapsedMs)}
          </span>
        )}
        {step.detail && step.status !== "error" && (
          <span className="tw:min-w-0 tw:truncate tw:text-ink-faint">
            {elapsedMs === null ? "—" : "·"} {step.detail}
          </span>
        )}
      </span>
      {/* **A counted fraction, where the step is counting.** Greg, 2026-10-19
          (spya-skq3fg): *"a loading bar … especially that extraction step"*.
          Only from `step.progress`, which a step sets only when it counts real
          units (PDF chunks, images), so the bar is a count, not a guess at
          time. Plan 261020a § B1. */}
      {step.status === "running" && step.progress && step.progress.total > 0 && (
        <span className="tw:mt-1 tw:flex tw:items-center tw:gap-2 tw:pl-[21px] tw:text-ink-faint">
          <progress
            className="tw:h-1 tw:min-w-0 tw:flex-1"
            value={Math.min(step.progress.done, step.progress.total)}
            max={step.progress.total}
            aria-label={`${step.label}: ${progressWords(step.progress)}`}
          />
          <span className="tw:whitespace-nowrap tw:tabular-nums">{progressWords(step.progress)}</span>
        </span>
      )}
      {/* Under the row, in the same indent the error message uses, because it
          is a whole sentence and the row above it is a list of fragments. Only
          for the two steps `data/_ai-calls.jsonl` has actually timed — a
          reassurance nobody measured is docs/reusable/silent-success.md with a
          number on it. */}
      {usually !== null && (
        <span className="tw:mt-0.5 tw:block tw:pl-[21px] tw:leading-snug tw:text-ink-faint">
          {usually}
        </span>
      )}
      {/* The message on its own line, indented under the label rather than
          beside it. A fetch failure is a whole sentence — src/fetch.ts writes
          them to be acted on — and inline it either squeezed the label onto two
          lines or got cut off at the ellipsis, which loses the half that says
          what to do. */}
      {step.error && (
        <span className="tw:mt-0.5 tw:block tw:pl-[21px] tw:leading-snug tw:wrap-anywhere">{step.error}</span>
      )}
    </li>
  );
}

/**
 * The count in words, naming its unit. "Done" rather than "read": a chunk
 * whose check failed, or an image that would not fetch, is counted too (GPT
 * Sol's plan review of 261020a, finding 6).
 */
export function progressWords(progress: StepProgress): string {
  const { done, total, unit } = progress;
  switch (unit) {
    case "chunk":
      return `${done} of ${total} sections of the file done`;
    case "image":
      return `${done} of ${total} images done`;
    default: {
      const never: never = unit;
      return never;
    }
  }
}

function StepIcon({ status }: { status: JobStep["status"] }) {
  // `size` and `strokeWidth` match every other icon on the page; see
  // docs/project/icons.md on why one stroke weight is a rule rather than taste.
  switch (status) {
    case "running":
      return <LoaderCircle size={13} className="cmt-spinner" />;
    case "done":
      return <Check size={13} className="tw:text-highlight-text" />;
    case "skipped":
      return <ChevronRight size={13} />;
    case "error":
      return <AlertCircle size={13} />;
    default:
      return <Circle size={13} />;
  }
}

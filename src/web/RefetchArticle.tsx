/**
 * **Fetch from the web again** — Metadata's row for a page that has changed
 * since it was added. Greg, 2026-12-28 (`spya-reusv7`):
 *
 * > I want a way to kind of reload it. … I would just like the new version to be
 * > the one I see in Spideryarn.
 *
 * The shelf card's *Re-fetch and rebuild* (ShelfEntry.tsx) from inside the
 * article: the same request, `{ slug, force: ["fetch"] }`. **Not** *Start again*
 * (ResetArticle.tsx), which reads the copy we stored and so cannot bring in new
 * words.
 *
 * **It asks first**, as *Start again* does and the mode rows do not: the press
 * can part comments from their paragraphs, and changes what visitors to a shared
 * article read. A Retry asks too.
 *
 * docs/plans/261228d-fetch-a-changed-page-again-from-metadata-and-the-command-bar.md
 */
import { CloudDownload } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { JobProgress } from "./JobProgress.js";
import { hostOf } from "../urls.js";
import { type StepFailure, useStepJob } from "./useStepJob.js";
import { voiceClass } from "./voice.js";

const ALL_NEW_HERE = "The page came back with completely different text, so your copy was left as it was.";

export function RefetchArticle({
  slug,
  source,
  lead,
  onFinished,
}: {
  slug: string;
  /** The article's own web address (`webSource`), which is what is fetched. */
  source: string;
  /** The chip and the name, drawn by Metadata.tsx as for its other rows. */
  lead: ReactNode;
  /** `refresh`, never `reload` — see `RerunSection` in Metadata.tsx. */
  onFinished: () => void;
}) {
  const [finished, setFinished] = useState(false);
  const [pending, setPending] = useState<null | "run" | "retry">(null);
  const done = useCallback(() => {
    // Another tab can finish between polls, without ever showing progress here.
    setPending(null);
    setFinished(true);
    onFinished();
  }, [onFinished]);
  const { job, failed, stalled, starting, start, cancel } = useStepJob(slug, "fetch", done, "watches-queue");

  /* Retire the question, even if the new job fails and offers a different Retry.
     Hiding it for the duration would bring it back over the new result. */
  const asking = job !== null || starting || (pending === "retry" && !failed?.retry) ? null : pending;
  useEffect(() => {
    if (pending !== asking) setPending(null);
    if (job || starting) setFinished(false);
  }, [pending, asking, job, starting]);

  const detailsId = useId();
  const yesRef = useRef<HTMLButtonElement | null>(null);
  const controls = useRef<HTMLDivElement | null>(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (asking) yesRef.current?.focus();
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      controls.current?.querySelector("button")?.focus();
    }
  }, [asking]);

  /* Two clicks can arrive before the first one's render takes the button away. */
  const pressing = useRef(false);
  const go = async () => {
    if (pressing.current) return;
    pressing.current = true;
    setPending(null);
    setFinished(false);
    try {
      if (asking === "retry") failed?.retry?.();
      else await start({ force: true, wholeImport: true });
    } finally {
      pressing.current = false;
    }
  };

  return (
    <div data-refetch className="tw:flex tw:flex-col tw:gap-3 tw:text-sm">
      <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-x-3 tw:gap-y-2">
        {lead}
        {asking ? null : (
          <div ref={controls} className="tw:ml-auto tw:flex tw:flex-wrap tw:items-center tw:justify-end tw:gap-2">
            <JobProgress
              job={job}
              starting={starting}
              failed={
                failed?.retry
                  ? {
                      ...failed,
                      /* The stored sentence sends the reader to this page. */
                      ...(failed.refused && { message: ALL_NEW_HERE }),
                      retry: () => setPending("retry"),
                    }
                  : failed
              }
              stalled={stalled}
              /* Opens the confirm rather than starting anything. */
              onRun={async () => setPending("run")}
              onCancel={cancel}
              label="Fetch again"
              step="fetch"
              icon={<CloudDownload size={13} />}
              about="this article"
              runningLabel="Fetching the page again"
            />
          </div>
        )}
      </div>
      <p className="tw:m-0 tw:text-xs tw:text-muted-foreground">
        If the page has changed since you added it: fetches it from {hostOf(source)} and extracts the
        text again to replace this copy.
      </p>

      {asking ? (
        <fieldset className="tw:rounded-md tw:border tw:border-rule-strong tw:bg-surface-raised tw:p-3">
          <legend className="tw:m-0 tw:mb-2 tw:text-sm tw:font-semibold tw:text-ink">
            Fetch this article again?
          </legend>
          <div id={detailsId}>
            <p className="tw:m-0 tw:mb-2 tw:text-ink-faint">
              <strong className="tw:font-semibold tw:text-ink">Kept:</strong> your comments,
              highlights, bookmarks, notes, chat and reading time; any title you gave it; your shelf
              and sharing settings.
            </p>
            <p className="tw:m-0 tw:mb-2 tw:text-ink-faint">
              <strong className="tw:font-semibold tw:text-ink">Changed:</strong> the text and the
              outline are rebuilt. The page’s own title may change. Comments that lose their link
              to a paragraph move to the end of Comments. Other modes may still describe the old
              text. Some results may disappear or update automatically. If you share this article,
              readers get the new version on their next visit.
            </p>
            <p className="tw:m-0 tw:mb-3 tw:text-ink-faint">
              It takes a few minutes. If the page cannot be fetched, the article stays as it is. You
              can’t switch back to the old text afterwards.
            </p>
          </div>
          <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
            <Button
              type="button"
              ref={yesRef}
              variant="outline"
              size="sm"
              className="tone-positive"
              aria-describedby={detailsId}
              onClick={() => void go()}
            >
              {asking === "retry" ? "Yes, try again" : "Yes, fetch it again"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="tone-negative"
              onClick={() => {
                restoreFocus.current = true;
                setPending(null);
              }}
            >
              Cancel
            </Button>
          </div>
        </fieldset>
      ) : null}

      {failed?.refused && !asking && job === null && !starting ? <WhatCameBack refused={failed.refused} /> : null}

      {/* The article on this tab is still the old one: ResetArticle.tsx says why. */}
      {finished && job === null && !starting && !failed ? (
        <p role="status" className="tw:m-0 tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <span className="tw:text-foreground">Fetched again. Reload the page to read the new version.</span>
          <Button type="button" variant="outline" size="xs" onClick={() => location.reload()}>
            Reload
          </Button>
        </p>
      ) : null}
    </div>
  );
}

/**
 * **What a refused re-fetch brought back, and the owner's choice** (plan
 * 270102a). The title and opening are a stranger's words: drawn as text, in the
 * author's face, inside a quotation that says whose they are.
 */
function WhatCameBack({ refused }: { refused: NonNullable<StepFailure["refused"]> }) {
  const headingId = useId();
  const costId = useId();
  const count = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "word" : "words"}`;
  return (
    <section
      aria-labelledby={headingId}
      className="tw:rounded-md tw:border tw:border-rule-strong tw:bg-surface-raised tw:p-3"
    >
      <h4 id={headingId} className="tw:m-0 tw:mb-2 tw:text-sm tw:font-semibold tw:text-ink">
        Is this the article you wanted?
      </h4>
      <p className="tw:m-0 tw:mb-2 tw:text-ink-faint">
        This is what the page says now. It may be a rewritten article, or only a paywall, a sign-in
        page or an error page. It has {count(refused.words)}; your copy has {count(refused.oldWords)}.
      </p>
      <blockquote
        dir="auto"
        className={`${voiceClass("author")} tw:m-0 tw:mb-2 tw:border-l-2 tw:border-rule-strong tw:pl-3 tw:break-words`}
      >
        <p className="tw:m-0 tw:font-semibold">{refused.title || "(no title)"}</p>
        <p className="tw:m-0">{refused.opening}…</p>
      </blockquote>
      <p id={costId} className="tw:m-0 tw:mb-3 tw:text-ink-faint">
        If you replace it, <strong className="tw:font-semibold tw:text-ink">every comment, highlight
        and bookmark on this article loses its place</strong> and moves to the end of Comments. None
        is deleted. You can’t switch back to the old text afterwards.
      </p>
      <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="tone-negative"
          aria-describedby={costId}
          onClick={refused.replace}
        >
          Replace it anyway
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={refused.keep}>
          Keep the old text
        </Button>
      </div>
    </section>
  );
}

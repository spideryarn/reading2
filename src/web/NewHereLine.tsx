/**
 * **One small line for a reader on their first article**, in place of the
 * guide opening by itself:
 *
 * > B And actually that idea of just the small line at the top for people who
 * > are new might even be better (and less confusing/intrusive) on the
 * > desktop/larger screens as well.
 * >
 * > — Greg, 2026-12-27, spya-z0yatm (q-twxy86)
 *
 * The words are the button, and open the guide; the cross puts the line away.
 * Either is for good (new-here.ts). docs/project/url-state.md § An article
 * never opened before; plan 261227d.
 */
import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";
import { useMadeFor } from "./lib/made-for.js";
import { viewAsNonce } from "./lib/view-as.js";
import { newHereDone, retireNewHere } from "./new-here.js";

/** The line's one verb, or `null` for no line. */
export type NewHere = { done: () => void } | null;

/**
 * Whether to draw it. `firstArticle` is the server's answer: `true` when the
 * reader has opened no other article, `null` when this read cannot say (an
 * offline copy, an older server).
 *
 * **A `false` puts the line away in this browser too.** A preloaded copy of
 * the first article can still say `true` a moment after a second was opened.
 */
export function useNewHere(firstArticle: boolean | null): NewHere {
  const readerId = useMadeFor();
  /* An administrator looking at somebody's shelf is not the one who is new. */
  const mine = viewAsNonce() === null;
  const [away, setAway] = useState(() => newHereDone(readerId));
  useEffect(() => {
    if (mine && firstArticle === false) retireNewHere(readerId);
  }, [mine, firstArticle, readerId]);
  const done = useCallback(() => {
    retireNewHere(readerId);
    setAway(true);
  }, [readerId]);
  return mine && firstArticle === true && !away ? { done } : null;
}

export function NewHereLine({ onOpen, onDone }: { onOpen: () => void; onDone: () => void }) {
  return (
    /* `note`, not a live region: SmallScreenHint.tsx says why, and it is the
       same strip with the same close. */
    <div className="small-screen-hint new-here" role="note">
      <button
        type="button"
        className="new-here-open"
        onClick={() => {
          onDone();
          onOpen();
        }}
      >
        New here? <span>See what you can do with this article</span>
      </button>
      <button
        type="button"
        className="small-screen-hint-close"
        aria-label="Dismiss this line"
        data-tip="Dismiss"
        onClick={onDone}
      >
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  );
}

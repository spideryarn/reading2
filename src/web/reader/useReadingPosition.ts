/**
 * **Where the reader is in the page, in both directions**: `?at=` scrolls the
 * prose, and the prose writes `?at=` back once the reader stops moving.
 *
 * Lifted out of `App.tsx` unchanged on 2026-09-06, in the shape the mode
 * controllers established a day earlier: a unit with its own reason to change
 * moves into a file of its own, keeping its code byte-for-byte, so `App.tsx`
 * stops knowing what is inside it. The pure half it leans on is still
 * position.ts. See
 * docs/plans/260906c-separate-article-access-reader-composition-and-mode-controllers.md.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { throttle, useQueryState } from "nuqs";
import type { Block, BlockId } from "../../types.js";
import { atParam, currentAt } from "../params.js";
import {
  abandonScroll,
  arriveAt,
  arrivalAnchor,
  clearArrivalAnchor,
  glideTarget,
  realignArrival,
  scrollToBlock,
  scrollToTop,
  stickyOffset,
  watchBarVisibility,
} from "../scroll.js";
import { positionToWrite, readingRow, type Section } from "../position.js";
import { noteReadingPlace } from "../last-view.js";
import { beginJump, beginReturn, type JumpEnded } from "../keynav.js";
import type { JumpAim } from "../flash.js";
import { blockRow, rowsForBlockIds } from "../rows.js";
import { isContentHidden, isFoldedAway, isRowHidden, subscribeFold, visibleNear } from "../fold.js";

/**
 * Reading position, both ways: the URL scrolls the page, and the page writes the
 * URL once the reader stops moving. Returns the one function anything should use
 * to jump somewhere deliberately.
 *
 * `synced` is the whole trick. Scrolling writes the URL and the URL scrolls the
 * page, so without a record of the value both sides already agree on, every
 * scroll bounces off the restore effect and scrolls again. It is set by whichever
 * side moved first; the other then recognises the value as its own and does
 * nothing.
 *
 * The pure half — which block counts as "the section you are in", and why it is
 * a section rather than an offset — is in position.ts. Written by
 * spideryarn2-cd, 2026-08-25.
 */
export function useReadingPosition(sections: Section[], blocks: Block[], layoutKey: string) {
  const [at, setAt] = useQueryState("at", atParam);
  const synced = useRef<BlockId | null>(null);
  /* StrictMode tears down and replays a mounted effect. If that teardown ended
     this effect's own kept arrival, the replay must take it again even though
     `synced` already equals `at`. A real reader movement ends the hold first and
     therefore leaves no replay marker. */
  const replayArrival = useRef<BlockId | null | undefined>(undefined);
  /** The last value the spy itself wrote, which the address may not show for another 300ms — § `notePlace`. */
  const wrote = useRef<BlockId | null | undefined>(undefined);
  /** The paragraph `notePlace` last named, and the `?at=` it was under — what the re-anchor below goes back to. */
  const noted = useRef<{ at: BlockId; block: BlockId } | null>(null);
  /* The article's block → row index. The spy needs it to ask which section the
     address's current value lies in, which is no longer the same question as
     what the value *is*: a jump may have put a paragraph there. One pass over
     an array the caller already holds. */
  const rowOf = useMemo(() => new Map(blocks.map((b, i) => [b.id, i])), [blocks]);

  // URL → page: first load, back/forward, pasted link.
  useEffect(() => {
    const replay = replayArrival.current === at;
    replayArrival.current = undefined;
    if (at === synced.current && !replay) return;
    synced.current = at;
    /* `scrollToTop`, not a bare `window.scrollTo` — Back with a glide still in
       flight would otherwise arrive at the top and be dragged forward again by
       the jump it had just undone. scroll.ts § scrollToTop.

       **`arriveAt`, which holds the block at the top until the reader moves**
       (plan 261019a, report spya-qspg5a). On a cold load the prose face lands
       seconds after this scroll and rewraps every row above the block; with no
       hold, the spy wrote the section above into `?at=` and into the reader's
       memory of the article, and each reopen started a section further back. */
    if (at === null) {
      scrollToTop();
      return;
    }
    const release = arriveAt(at);
    return () => {
      if (release()) replayArrival.current = at;
    };
  }, [at]);

  /**
   * **Turn the phone, and you are still reading the same section.**
   *
   * Greg, 2026-09-12 (Sentry SPIDERYARN-READING2-41): *"if I switch from
   * portrait to landscape … it takes me to other bits of the article and I sort
   * of lose my place."* Stage 3 of
   * docs/plans/260916a-back-to-where-you-were-survives-a-mode-change.md.
   *
   * A rotation keeps `window.scrollY` in **pixels** and reflows the prose to a
   * new measure, so the pixel the reader was on is now a different paragraph.
   * Nothing here used to answer that, and the one thing that noticed made it
   * worse: the spy below re-runs on every `layoutKey` change and calls
   * `measure()` immediately, so the app's response to a reflow was to *write
   * down where the reflow had left the reader* — overwriting `?at=`, the only
   * record of where they had been. The reader lost their place and the address
   * agreed with the loss.
   *
   * This is the other way round. On a layout change the **address is the truth**
   * and the page is put back under it. `?at=` usually names the start of
   * the section (position.ts § `positionToWrite` writes only when the section
   * changes), so within it the page goes back to the paragraph the spy last
   * noted at the reading line, which is what a reopen restores too.
   *
   * **The paragraph since 2026-12-24** (plan 261224c): the command bar's text
   * size rows rewrap the article under somebody partway down a section, and
   * each press went back to the section's start, screens above. The note is
   * used only under the `?at=` it was made for, with no glide on its way
   * elsewhere, and while its row is drawn: `scrollToBlock` opens a fold to
   * reach what is in it, and does nothing for a row that has gone.
   * A deliberate jump or return also discards the note, even if `?at=` stays the same.
   *
   * ## The three things that decide whether it acts
   *
   *  - **`layoutKey` changed and `at` did not.** When `at` changed too, the
   *    restore effect above owns the move: it is what handles Back, Forward and
   *    a pasted link, and a traversal that changes both would otherwise be two
   *    movers on one page, disagreeing the moment either changed. "Skip the
   *    first render" was the first draft of this guard and it was wrong for
   *    exactly that reason — arrival is not the only thing that effect owns.
   *    GPT Sol's fourth finding, 2026-09-16.
   *  - **`at` is not null.** Above the first section there is no section to
   *    hold, and the top of the page is where the browser's own restoration is
   *    already right.
   *  - **Nothing else may still be travelling.** `scrollToBlock` works out a
   *    destination in pixels and `glide` spends ~200ms going to that number, so
   *    a reflow mid-flight leaves it aiming at a layout that no longer exists.
   *    `abandonScroll()` first, then an instant move: there is no stale pixel
   *    left to land on. The plan's first draft *skipped* the re-anchor while a
   *    glide was in flight, which is precisely when the stale number needs
   *    overriding. GPT Sol's second finding.
   *
   *    **And `abandonScroll` is not redundant beside the move that follows it**,
   *    though it looks it: every path of `scrollToBlock` cancels an in-flight
   *    glide *except the one that matters here*, which is `if (!row) return` —
   *    a `?at=` naming a block this article no longer has, after a
   *    re-extraction. That is precisely the case where nothing else would stop
   *    the stale pixel, and the reader would be carried off to it by a layout
   *    they had just left.
   *
   * The one window this does not cover is the ~50ms between a tap and nuqs
   * flushing the jump's push, in which `?at=` still names the origin: rotate
   * inside it and the reader is put back where they started rather than where
   * they were going. Said plainly rather than defended — it is a 50ms window on
   * a gesture that takes a second, and "the jump did not happen" is recoverable
   * by tapping again.
   *
   * **`useLayoutEffect`, not `useEffect`**, so the correction happens before the
   * browser paints. A passive effect would show the reader one frame of the
   * wrong paragraph, which is a flicker they would read as the app losing their
   * place — the very complaint this answers.
   */
  const laidOut = useRef<{ layoutKey: string; at: BlockId | null } | null>(null);
  useLayoutEffect(() => {
    const was = laidOut.current;
    laidOut.current = { layoutKey, at };
    if (was === null) return; // arrival: the restore effect above owns it
    if (was.layoutKey === layoutKey) return; // nothing reflowed
    if (was.at !== at) {
      /* The address moved too — not ours. A centred arrival belonged to the
         geometry it landed in, and the restore effect is taking the reader
         elsewhere, so its hold ends here. */
      clearArrivalAnchor();
      return;
    }
    /* **A centred arrival the reader has not left is put back where it
       landed**, centred again, and goes on holding — not left to the section
       `?at=` names, whose start can be a screen or more above it. Found on a
       Skim figure stop deep in a long section: the controls bar appearing after
       a `?stop=` link's arrival re-anchored to the section's start and left the
       figure below the window (plan 261017d). The arrival is the finer truth
       while it holds, as `positionToWrite` already treats it. Until then this
       ended the hold and re-anchored to `?at=`, because a reflow moves the
       block off the centre without a scroll event; re-centring it keeps that
       true — without the hold lapsing while the spy below measures
       (`realignArrival`). */
    if (realignArrival()) return;
    if (at === null) return; // nothing to hold at the top
    const place = glideTarget() === null && noted.current?.at === at ? noted.current.block : at;
    const drawn = blockRow(place) !== null && !isContentHidden(place);
    abandonScroll();
    scrollToBlock(drawn ? place : at, "auto");
  }, [layoutKey, at]);

  // Page → URL, once the reader stops moving.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `layoutKey` is the trigger, not an input — a column toggle reflows every row with no scroll event, so the effect re-runs to look the rows up again and measure once.
  useEffect(() => {
    /* One pass over the table, not one document scan per section — see
       rows.ts. This loop was 38.1% of all script time on a 2,046-block
       article, and the largest single reason a mode switch there cost 4.7
       seconds (Sentry SPIDERYARN-READING2-1M). */
    const rows = rowsForBlockIds(sections.map((s) => s.blockId));
    /* Every block's row too, for the paragraph at the reading line — looked up
       once here in the same single pass, and read a dozen at a time by binary
       search (position.ts § `readingRow`). */
    const blockRows = rowsForBlockIds(blocks.map((b) => b.id));
    /**
     * **Tell the reader's memory of the article which paragraph they are on**
     * (last-view.ts § The paragraph, not only the section; plan 261019a,
     * report spya-qspg5a). Only once the page is the reader's own: a jump in
     * flight or a held arrival is a place we put them, already in `?at=`, and
     * while an arrival is still settling the line may be over the wrong
     * paragraph altogether.
     *
     * **And only while this spy's value is the address's, or is its own
     * write still in nuqs's queue.** On a reopen, `useLastView` puts the
     * remembered `?at=` on the address in a layout effect, after this hook's
     * first render read the bare one: the first measurement still holds
     * `null`, and noting "the top" from it erased the paragraph it was about
     * to restore. A value the address has never had is not the reader's yet.
     */
    const notePlace = () => {
      const at = synced.current;
      if (at !== currentAt() && at !== wrote.current) return;
      if (at === null) return noteReadingPlace({ at: null, block: null });
      const row = readingRow(
        blockRows.length,
        (i) => blockRows[i]?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY,
        stickyOffset() + 1,
        (i) => {
          const b = blocks[i];
          return b === undefined || isRowHidden(b.id);
        },
      );
      const id = row === null ? undefined : blocks[row]?.id;
      const block = id === undefined ? null : (visibleNear(id) as BlockId | null);
      noted.current = { at, block: block ?? at };
      noteReadingPlace(noted.current);
    };
    let frame = 0;
    const measure = () => {
      frame = 0;
      /* Every rule this makes is in position.ts, and it is pure so that the one
         that matters can be watched failing — an untested guard against a race
         is the shape silent-success.md is about.

         `jumpInFlight` is read out here rather than passed inline because
         arguments are evaluated before the call, so an inline version would do
         a rect read per section on every frame of a jump only to have the
         function throw the answer away. The rects are the expensive half of
         this measurement (performance.md). GPT Sol, 2026-08-30. */
      const jumpInFlight = glideTarget() !== null;
      const anchored = (arrivalAnchor()?.id as BlockId | undefined) ?? null;
      const settled = !jumpInFlight && anchored === null;
      /* Shutting a stretch can leave the address holding a block inside it,
         and so can folding a heading over a paragraph a jump put there.
         Canonicalise that held value before asking whether the measured
         section changed (fold.ts § `visibleFrom`, § `visibleNear`):
         `positionToWrite` deliberately returns null while two ids are in the
         same section, but the hidden id must still be replaced or the next
         restore would open the stretch, or the fold, again. */
      const held =
        synced.current === null ? null : (visibleNear(synced.current) as BlockId | null);
      const next = positionToWrite({
        sections,
        rowOf,
        tops: jumpInFlight
          ? []
          : rows.map((el) =>
              el ? el.getBoundingClientRect().top : Number.POSITIVE_INFINITY,
            ),
        line: stickyOffset() + 1,
        jumpInFlight,
        atTop: window.scrollY <= stickyOffset(),
        held,
        anchored,
        /* A folded section start is never written: restoring it would unfold
           it (scroll.ts § `scrollToBlock`). fold.ts. `isFoldedAway`, not
           `isRowHidden`: the first section starts on the masthead's echo, which
           is hidden with its section still on screen, and skipping it wrote
           the next section while the reader was in the first. */
        skip: (i) => {
          const s = sections[i];
          return s !== undefined && isFoldedAway(s.blockId);
        },
      });
      if (next === null) {
        if (held !== synced.current) {
          synced.current = held;
          wrote.current = held;
          void setAt(held);
        }
        if (settled) notePlace();
        return;
      }
      /* **A section that starts in a shut stretch is written as its first
         block after the stretch**, never as the stub (fold.ts § `visibleFrom`;
         plan review of 261018a, F6), and a trailing stretch as the block
         before it (§ `visibleNear`). The restore effect and the re-anchor
         above both go through `scrollToBlock`, which opens a stretch for any
         block of it: a reload, or a turned phone, would have opened it under a
         reader who had only scrolled past its stub. A finer block inside the
         section is a value this spy already leaves standing (position.ts §
         `positionToWrite`). */
      const at = next.at === null ? null : (visibleNear(next.at) as BlockId | null);
      synced.current = at;
      wrote.current = at;
      void setAt(at);
      if (settled) notePlace();
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    /* Folding moves rows without a scroll event, and can fold away the very
       section `?at=` names — which a later reflow would then restore, and so
       unfold. fold.ts § `subscribeFold`. */
    const unfold = subscribeFold(onScroll);
    measure(); // a column toggle reflows every row without the reader scrolling
    return () => {
      unfold();
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [sections, blocks, rowOf, setAt, layoutKey]);

  /* The controls bar gets out of the way while you read forwards — scroll.ts
     § watchBarVisibility, and shell.css § the bar that leaves while you read
     for what a hidden bar looks like.

     **At every width since 2026-09-07**, where this used to say "on a viewport
     short enough for 44px to matter". Greg asked for it on a laptop too, and the
     media query the watcher used to ask went with the gate
     (docs/plans/260907b-the-top-bar-leaves-while-you-read-at-every-width.md).
     The *dock's* half of the same switch is still narrow-only, which is the one
     thing about it that is still a small-screen fact.

     A second scroll listener rather than a branch inside the one above, and
     deliberately: that one exists to keep `?at=` in step with the reader and
     owns React state, this one touches nothing but a `data-` attribute and
     causes no renders at all.

     They do schedule their own rAF callbacks rather than sharing one, so this
     is a second frame callback per scroll — said plainly because an earlier
     version of this comment claimed the pair cost one between them, which was
     simply false (GPT Sol, 2026-08-27). What is no longer true is the sentence
     that followed it, that a laptop installs no listener and pays nothing:
     it does now, and performance.md § two things this changes prices it — the
     listener is passive, coalesced to one callback per painted frame, and its
     body is arithmetic on three numbers with no DOM read in it.

     Mounted with no dependencies because it depends on nothing — it re-reads
     the world every frame it runs. */
  useEffect(() => watchBarVisibility(), []);

  // A jump is the one scroll that pushes history: Back must not undo scrolling,
  // but flinging yourself across the article is a deliberate act. The debounce is
  // cancelled too, so a click isn't sluggish.
  //
  // `throttle(0)`, not `undefined`: nuqs resolves this option with `??`, so an
  // explicit undefined here falls straight through to atParam's
  // `debounce(POSITION_SETTLE_MS)` and cancels nothing. throttle(0) aborts the
  // pending debounce. Caught by exactOptionalPropertyTypes — see
  // docs/project/typechecking.md.
  //
  // It does **not** write the URL on the spot, which this comment used to claim.
  // nuqs's queue resets `timeMs` to its own default (50ms outside Safari) and
  // `push` only ever raises it, so `throttle(0)` cannot lower the floor: the
  // write lands within ~50ms, on a later task. Nothing here minds — the scroll
  // starts immediately and the chip is drawn from the entry, not from the
  // address — but a test that waited one tick for it was a coin toss until
  // tests/jump-history.test.ts § settled said so.
  //
  // **The push also has to say where the reader was**, so that a chip can offer
  // them the way back on a device with no Back button. That is `beginJump`
  // (keynav.ts, beside the measurement it uses; the stamp itself is
  // jump-history.ts): it measures the origin (never `?at=`, which is stale by
  // design in three separate ways), arms it, makes this one push, and scrolls.
  // The predecessor's `?at=` is rewritten by `watchHistoryWrites`, which is the
  // thing nuqs's flush eventually calls; a second `setAt` here would be
  // overwritten by this one inside nuqs's queue and would silently do nothing.
  //
  // `synced` is set **only when the jump happened** and only after the fact,
  // which is safe because nuqs defers the push to a later task: React cannot
  // have re-rendered with the new `at` before this line runs. A refused jump
  // must leave it alone, or the restore effect would stop recognising the
  // position the reader is actually standing at.
  const jumpTo = useCallback(
    /* `aim`: a passage key, or a quote to paint on landing — flash.ts § `JumpAim`.
       `ended`: told when the jump is over, moved or not — keynav.ts § `JumpEnded`.
       The Diagram's step buttons are the caller that needs it (Reader.tsx §
       `followTo`). */
    (blockId: BlockId, aim?: JumpAim, ended?: JumpEnded) => {
      const moved = beginJump(blocks, blockId, (id) => {
        void setAt(id, { history: "push", limitUrlUpdates: throttle(0) });
      }, aim, ended);
      if (moved) {
        synced.current = blockId;
        /* As in `returnToOrigin`: with reduced motion this move is instant too,
           so no glide says the note is out of date. */
        noted.current = null;
      }
    },
    [blocks, setAt],
  );

  // The return chip's press: back to where the last jump started, moving only
  // the position (keynav.ts § `beginReturn`). `synced` is set for the reason it
  // is after a jump — `beginReturn` has already moved the page, and the restore
  // effect must recognise the value rather than move it again.
  const returnToOrigin = useCallback(() => {
    const at = beginReturn((id) => {
      void setAt(id, { history: "push", limitUrlUpdates: throttle(0) });
    });
    if (at !== undefined) {
      synced.current = at;
      /* A return moves instantly and may leave ?at= unchanged. Until the
         spy measures again, its paragraph belongs to before that move. */
      noted.current = null;
    }
  }, [setAt]);

  // `at` goes out as well as `jumpTo` because it is half of the answer to
  // "where should this link land" — the other half being `?note=`, which the
  // caller has and this hook does not. See arrivalTarget in scroll.ts.
  //
  // `rowOf` goes out because `ReturnChip` asks the same question of it that the
  // spy does — which section is this block in — and a second `new Map` over
  // every block in the article, kept in step by nothing, is two indexes that
  // can disagree.
  return { at, jumpTo, returnToOrigin, rowOf };
}

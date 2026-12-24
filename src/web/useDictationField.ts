/**
 * **Dictation, wired to a text box.** The three lines a box needs.
 *
 * [`useDictation`](./useDictation.ts) owns the microphone and knows nothing
 * about text. This owns the text and knows nothing about microphones. A box
 * adopts dictation like so:
 *
 * ```tsx
 * const transcribe = useReaderTranscriber();
 * const dictate = useDictationField({
 *   value, onChange, box,
 *   context: { kind: "article", slug },
 *   transcribe,
 *   report: dictationReporter("profile"),
 * })
 * <textarea ref={box} readOnly={dictate.readOnly} … />
 * <DictationStrip {...dictate.strip} />
 * ```
 *
 * `transcribe` is the seam that lets the fleet dashboard reuse this file rather
 * than copy it; the product's answer is always `useReaderTranscriber` from
 * [dictation-upload.ts](./dictation-upload.ts). [transcriber.ts](./transcriber.ts)
 * says why it is a parameter.
 *
 * ## One span, and that is the whole idea
 *
 * A dictation puts words in one place and later replaces them with better
 * words. So this keeps a range — `[from, to)` — of what the current dictation
 * has contributed. Live phrases extend it; the transcript replaces it.
 *
 * The reason that is worth a named concept is what it deletes. On Chromium the
 * span holds the recogniser's guesses and the transcript overwrites them; on
 * Safari and Firefox the span is **empty and sits at the caret**, and the
 * transcript "replaces" nothing at all — which is an insertion. Two situations
 * that look entirely different from the reader's side are one line of code, and
 * there is no branch to get wrong.
 *
 * ## The box is closed while the words are on their way
 *
 * Greg, 2026-08-27, on the two seconds between stopping and the good transcript
 * arriving:
 *
 * > Perhaps replace/disable the text box with a loading spinner? And/or just
 * > add the audio input at the cursor?
 *
 * Both, and together they delete a problem rather than manage it. The plan
 * before this note carried a rule for what to do when the reader edited the
 * live text during those two seconds — whether to replace anyway, whether to
 * offer the better version, how to tell an edit from a re-render. With the box
 * closed there is no such thing as an edit during the gap and the rule is not
 * needed.
 *
 * **`readOnly`, not `disabled`.** `disabled` takes the box out of the tab
 * order, drops the selection, and greys it out as though it were broken;
 * `readOnly` refuses typing and leaves everything else alone.
 *
 * It does **not**, by itself, keep the focus — an earlier draft of this comment
 * said it did, and GPT Sol's review was right that clicking a separate button
 * has already blurred the box before `readOnly` is ever applied. So `toggle`
 * puts the focus and the caret back explicitly. And `readOnly` stops *typing*
 * and nothing else: it does not stop a controlled re-render from elsewhere, and
 * it does not stop Enter submitting a form. Those are guarded where they live —
 * see the content check on `span`, and `readOnly` on the send button in the
 * chat composer.
 */
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { DictationKeeper, DictationReporter, Transcriber } from "./transcriber.js";
import { type UseDictation, useDictation } from "./useDictation.js";

/**
 * **How long a Stop press waits for a second one**, on a box that takes a
 * double press. Nothing changes on screen while it waits — the microphone stays
 * on and the button is still Stop — so the second press lands on what the first
 * one did, however fast the transcriber answers.
 *
 * It used to be a window *after* Stop (600 ms), and the first press changed the
 * button to a spinner and, when the words came back inside the window, put the
 * layout back before the second press arrived (Greg, spya-j5h3cb: *"as soon as
 * I click the first of the two double-click clicks, it automatically kind of
 * changes the UI"*). 300 ms is his ceiling — *"a very short delay, maybe 300
 * milliseconds at most"* — because every single Stop on such a box now waits
 * this long. Plan 261011y.
 */
export const DOUBLE_PRESS_MS = 300;

export interface UseDictationField {
  dictation: UseDictation;
  /** True while the transcript is on its way. Put it on the box. */
  readOnly: boolean;
  /**
   * **A dictation is in progress: do not send, and disable what would.**
   * `readOnly || dictation.armed` — the microphone is on, or it has just gone
   * off and the transcript is on its way. The two are different moments and
   * never both true, and a box that sends has to refuse in both: guard
   * `readOnly` alone and Enter mid-sentence sends the rough live guesses, or on
   * Safari and Firefox nothing that was said at all (docs/project/dictation.md
   * § Adding it to another box).
   *
   * Use this rather than writing the pair out: the guard that names only one
   * half is the bug this file's docs record twice. Not for the box itself — that
   * takes `readOnly`, so the reader can still type while the microphone is on.
   * tests/dictation-field-busy.test.tsx.
   */
  busy: boolean;
  /**
   * Start or stop dictating. **Use this rather than `dictation.toggle`**: it
   * notes where the caret was first, and pressing the button is the moment the
   * box loses the focus.
   */
  toggle(): void;
  /**
   * **The box's own done action, pressed while the microphone is involved** —
   * Send while still talking, or while the words are on their way. Stops the
   * microphone if it is on, and runs `onDone` once the transcript is in the
   * box, under exactly the rules of a double press on Stop: only if real words
   * landed, and only for the same `doneKey`. Does nothing on an idle box or one
   * with no `onDone`. Before this, a box's done action refused silently while
   * `busy`, and on an iPad that read as a dead Send button (reports
   * spya-t9qu3v, spya-exhqqr; plan 261010f).
   */
  finishThenDone(): void;
  /**
   * **The box's Send, Enter and form submit, all of them: wire them here.**
   * Idle, it runs `onDone`; while the microphone is on or its words are on
   * their way, it is `finishThenDone` — stop, wait for the transcript, send it.
   * So a box's Send stays live while dictating rather than refusing (Greg,
   * spya-gjcyq3: *"automatically click the Stop Dictating button + click the
   * Send button for them in one fell swoop"*). The box keeps its own send as
   * `onDone`, with its own refusals, `busy` among them. Plan 261103b;
   * tests/dictation-boxes-send-through-submit.test.ts holds every box to it.
   */
  submit(): void;
  /** A double press was taken: the box will send when the words arrive. */
  sendingAfter: boolean;
  /**
   * **A press asked for a send, and the dictation ended without one** — the
   * upload failed, nothing was heard, the words were refused. Hand it to
   * `DictationStrip` as `unsent`, which adds "Nothing was sent." Cleared when
   * words land (a Try again), a new dictation starts, Send is pressed again or
   * the box moves to another `doneKey`.
   */
  unsent: boolean;
  /**
   * **This box takes a double press on Stop at all** (it was given an
   * `onDone`, and did not turn the double press down), so the button's card can say so before the reader needs it.
   * Hand it to `DictationButton` as `doubleStop`.
   */
  doubleStop: boolean;
}

export function useDictationField<C>({
  value,
  onChange,
  onCommit,
  onDone,
  doubleStop = true,
  doneKey,
  box,
  context,
  transcribe,
  report,
  keep,
}: {
  value: string;
  onChange(next: string): void;
  /**
   * The end of a dictation, including a failed ending. `delivered` means a
   * real transcript was accepted into the box; an error message alone cannot
   * establish that (a successful ending can retain a warning).
   */
  onCommit?(delivered: boolean): void;
  /**
   * **The box's own done action** — Send, Answer, Save — exactly as its button
   * calls it, with all its own refusals. Given one, a double press on Stop runs
   * it once the transcript has arrived (Greg, spya-rp8676). It is called from
   * an effect, on the render after the dictation ended, so it sees the box
   * with the words in it and `busy` false. **Return `false` when it refuses**
   * words that did land (too long, nothing changed), so a Send pressed while
   * dictating is told "Nothing was sent." (`unsent`).
   */
  onDone?(): boolean | void;
  /**
   * **`false` for a done action a double press on Stop must not run**, though
   * the box's own button may: Illustrated's Paint again, a paid repaint (Greg's
   * "A" to q-eqajp0, plan 261223b). Stop then stops at once, as on a box with
   * no `onDone`. `submit` and `finishThenDone` do not read it.
   */
  doubleStop?: boolean;
  /**
   * **What the box is about, if that can change under it** — the comment's id,
   * the quiz question's. A double press is a wish to send *this* one; if the
   * key has moved by the time the words arrive, nothing is sent. The comment
   * dialog and the quiz panel reuse one mounted box across comments and
   * questions (GPT Sol's plan review of 261005a, F1).
   */
  doneKey?: string | undefined;
  box: RefObject<HTMLTextAreaElement | HTMLInputElement | null>;
  /**
   * Where this dictation is going, passed through to {@link transcribe}
   * untouched. Generic because this file is shared with the fleet dashboard,
   * whose context names a session rather than an article — see
   * [transcriber.ts](./transcriber.ts).
   */
  context: C;
  /** How a recording becomes words. The product passes `useReaderTranscriber()`'s bound sender. */
  transcribe: Transcriber<C>;
  /**
   * Who hears about a failure besides the reader. The product passes
   * `dictationReporter(<this box's surface>)` from
   * [dictation-report.ts](./dictation-report.ts).
   */
  report: DictationReporter<C>;
  /**
   * Where a copy is kept until the words are in the box, so a closed tab does
   * not lose a dictation. The product passes `keepDictation(<this box's name>)`;
   * see [dictation-keep.ts](./dictation-keep.ts).
   */
  keep?: DictationKeeper<C>;
}): UseDictationField {
  /**
   * The value as of *now*, rather than as of the last render.
   *
   * Two confirmed phrases can arrive between renders — the recogniser does not
   * wait for React — and reading `value` fresh each time meant the second
   * overwrote the first.
   */
  const live = useRef(value);
  live.current = value;

  /**
   * What this dictation has put in, as `[from, to)` — and **the text we put
   * there**, so that a replacement can check it is still replacing its own
   * words.
   *
   * The box is `readOnly` for the whole of the gap, so in the ordinary run of
   * things this check never fires. GPT Sol's plan review (item 3) is why it is
   * here anyway: `readOnly` stops *typing*, and nothing else. A pending profile
   * save can land its older response into the same controlled value; changing
   * the comment being looked at clears the follow-up box through React state.
   * Both would leave our offsets pointing at somebody else's characters, and
   * splicing there would corrupt text nobody dictated.
   *
   * So the offsets are a plan and this is the proof. If the proof fails the
   * transcript is dropped and the box is left alone, which is the safe way
   * round to be wrong: the reader keeps the rough words rather than losing
   * whatever replaced them.
   */
  const span = useRef<{ from: number; to: number; text: string } | null>(null);
  /**
   * Where the words go, captured at the press.
   *
   * Read here rather than lazily inside `put`, because pressing the button
   * moves the focus out of the box. `selectionStart` does survive a blur, but
   * relying on that leaves the insertion point at the mercy of whatever else
   * touches the selection in between, and this costs one number.
   */
  const pressedAt = useRef<number | null>(null);
  /**
   * The value of the box when the dictation ended, so that a **retry** arriving
   * later can prove `pressedAt` still points where it used to.
   *
   * The `span` proof cannot cover this: `span` is null by the time a retry's
   * transcript lands, because the dictation it belonged to is over. So a reader
   * who edits the box while reading the failure — which is exactly when they
   * would — moves every offset under a number nobody re-checked, and the
   * transcript is spliced into the middle of a word. GPT Sol's code review, R1.
   *
   * When the proof fails the offset is abandoned rather than the transcript:
   * the words go in at the caret. Wrong place, right words, and the reader can
   * see where it went — which is the safe way round to be wrong.
   */
  const valueAtEnd = useRef<string | null>(null);
  /**
   * **The rough words a failed dictation left in the box**, as its `span` was
   * when it ended — so that a retry's transcript replaces them, as the first
   * try's would have, instead of landing beside them and putting the sentence
   * in the box twice (qi-qxkryezr). Only an ending that delivered nothing sets
   * it, and only a retry's transcript reads it.
   *
   * Proved before use, like `span`: at its old offsets if the box is unchanged
   * since the end; otherwise at one unique occurrence only while the old text
   * around it still anchors it, or when the rough phrase itself is a
   * distinctive multi-word phrase. A bare `yes` appearing once elsewhere is
   * not proof: it may be text the reader wrote after deleting the rough word.
   * Words the reader has corrected are theirs now, and the transcript goes in
   * at the caret beside them, which is the safe way round to be wrong.
   */
  const spent = useRef<{ from: number; to: number; text: string } | null>(null);
  const findSpent = useCallback(
    (current: string, stale: boolean): { from: number; to: number } | null => {
      const s = spent.current;
      if (!s?.text) return null;
      if (!stale && current.slice(s.from, s.to) === s.text) return s;
      const i = current.indexOf(s.text);
      if (i < 0 || current.indexOf(s.text, i + 1) >= 0) return null;
      const ended = valueAtEnd.current;
      if (ended === null) return null;
      const prefix = ended.slice(0, s.from);
      const suffix = ended.slice(s.to);
      const before = current.slice(0, i);
      const after = current.slice(i + s.text.length);
      const contextMatches = before.endsWith(prefix) && after.startsWith(suffix);
      const trimmed = s.text.trim();
      const distinctive = trimmed.length >= 12 && trimmed.split(/\s+/).length >= 2;
      if (!contextMatches || (prefix.length === 0 && suffix.length === 0 && !distinctive)) return null;
      return { from: i, to: i + s.text.length };
    },
    [],
  );

  /**
   * **A double press on Stop**, in three small facts. `held` is a Stop press
   * still waiting {@link DOUBLE_PRESS_MS} for a second one; `wantSend` is that
   * the second press came (or the box's own Send was pressed mid-dictation),
   * and what the box was about then; `delivered` is that this ending put a real
   * transcript in the box. Only a wish and a delivery together send — so a
   * failed upload, an empty transcript, a transcript refused because the box
   * changed, and a later Try again all send nothing.
   *
   * **The held Stop is not withdrawn by a new `doneKey` or a recogniser
   * restart.** The reader pressed Stop, and the expiry stops whatever is still
   * armed then; only the wish to send is tied to the key. Bound to a phase it
   * would have been cancelled by Chromium's recogniser returning to `opening`
   * after a pause, leaving the microphone on (GPT Sol's plan review, F2, F4).
   * **Nor by a change of microphone**: the hook restarts on the new device by
   * itself, and that capture is still the one the reader pressed Stop on. The
   * code review proposed binding the hold to a capture generation so the
   * replacement would carry on; that ignores the press, so it was not taken
   * (plan 261011y).
   */
  const held = useRef<ReturnType<typeof setTimeout> | null>(null);
  /* What the box was about at the first press. The generation distinguishes a
     target that changed away and back from one that never changed. */
  const heldKey = useRef<{ key: string | undefined; generation: number } | null>(null);
  const clearHeld = useCallback(() => {
    if (held.current !== null) clearTimeout(held.current);
    held.current = null;
    heldKey.current = null;
  }, []);
  useEffect(() => clearHeld, [clearHeld]);
  const wantSend = useRef<{ key: string | undefined; generation: number } | null>(null);
  const delivered = useRef(false);
  const [sendingAfter, setSendingAfter] = useState(false);
  /* A press asked for a send and the dictation ended without one: say so,
     until something makes it stale (`unsent` on the result says what). */
  const [unsent, setUnsent] = useState(false);
  const key = useRef(doneKey);
  key.current = doneKey;
  const keyGeneration = useRef(0);
  const previousKey = useRef(doneKey);
  useEffect(() => {
    if (previousKey.current === doneKey) return;
    previousKey.current = doneKey;
    keyGeneration.current += 1;
    /* A reused box now means something else. Withdraw both an offered second
       press and one already accepted immediately, rather than merely refusing
       it at the eventual ending: the new target must not accept the old
       target's Stop, and the strip must not keep promising a send that cannot
       happen. This also makes Feedback's shut render final even if it is
       opened again before the transcript returns. */
    wantSend.current = null;
    delivered.current = false;
    setSendingAfter(false);
    setUnsent(false);
  }, [doneKey]);
  /* **The send is an effect, not a call.** Every box's send closes over its
     render's value and refuses while `busy`; called from `onEnd` it would see
     the value from before the transcript, and refuse without a word. The bump
     below is in the same tick as the hook's own return to idle, so the next
     render has both, and `done` is that render's `onDone`. */
  const [sendTick, setSendTick] = useState(0);
  const done = useRef(onDone);
  done.current = onDone;
  const takesDoubleStop = onDone !== undefined && doubleStop;
  const sentTick = useRef(0);
  const sendKey = useRef<{ key: string | undefined; generation: number } | null>(null);
  useEffect(() => {
    if (sendTick === sentTick.current) return;
    sentTick.current = sendTick;
    /* The action is deferred so it sees the landed transcript and idle phase.
       That also gives a reused box one last chance to change targets: a parent
       can move to the next question in the same React batch as `onEnd`, after
       the check below but before this effect. Never call that target's latest
       `onDone` for words spoken to the previous one. */
    const target = sendKey.current;
    if (
      target === null ||
      target.key !== key.current ||
      target.generation !== keyGeneration.current
    ) return;
    /* `false` is the box refusing the words that landed — too long, unchanged —
       and the reader pressed Send for them, so the strip says nothing went
       (GPT Sol's code review of 261103b, F1). */
    if (done.current?.() === false) setUnsent(true);
  }, [sendTick]);

  const commit = useRef(onCommit);
  commit.current = onCommit;
  const change = useRef(onChange);
  change.current = onChange;

  /**
   * Put `text` where the dictation's words go, and remember where that was.
   *
   * @param replaceSpan replace everything this dictation has contributed so
   * far, rather than adding to it. That is the transcript's arrival; a live
   * phrase adds.
   */
  const put = useCallback(
    (text: string, replaceSpan: boolean) => {
      const el = box.current;
      const current = live.current;
      const held = span.current;

      /* Somebody else moved the text under us. See the note on `span`. */
      if (held && current.slice(held.from, held.to) !== held.text) return false;

      /* No span: either the very first phrase of a dictation, or a retry's
         transcript arriving after one ended. `stale` is only ever true in the
         second case — see `valueAtEnd`. */
      const stale = valueAtEnd.current !== null && valueAtEnd.current !== current;
      const remembered = stale ? null : pressedAt.current;
      /* A retry's transcript replaces the failed session's rough words, if
         they are still there. See `spent`. */
      const rough = !held && replaceSpan ? findSpent(current, stale) : null;
      const at = held
        ? replaceSpan
          ? held.from
          : held.to
        : (rough?.from ?? remembered ?? el?.selectionStart ?? current.length);
      const until = held && replaceSpan ? held.to : (rough?.to ?? at);
      spent.current = null;

      /* A space between phrases, unless we are at the very start or there is
         already whitespace there. The recogniser hands back "the evidence" with
         no leading space, and three phrases in a row would otherwise read
         "the evidencenot the historyplease". */
      const needsSpace = at > 0 && !/\s$/.test(current.slice(0, at)) && !/^\s/.test(text);
      const insert = `${needsSpace ? " " : ""}${text}`;
      const next = current.slice(0, at) + insert + current.slice(until);

      const from = held?.from ?? at;
      const caret = at + insert.length;
      live.current = next;
      span.current = { from, to: caret, text: next.slice(from, caret) };
      change.current(next);

      requestAnimationFrame(() => {
        /* Only if the box still has the focus. Moving the selection in an
           element the reader has since clicked away from would yank the caret
           back to a box they had left. */
        if (el && document.activeElement === el) el.setSelectionRange(caret, caret);
      });
      return true;
    },
    [box, findSpent],
  );

  const dictation = useDictation({
    onText: (text) => put(text, false),
    /* **Replaces, never appends.** On Chromium the span holds the recogniser's
       guesses and this is the correction; on Safari and Firefox the span is
       empty and this is the insertion. One line either way. */
    onTranscript: (text) => {
      const landed = put(text, true);
      if (landed) {
        delivered.current = true;
        /* Words in the box (a Try again that worked): there is something to send now. */
        setUnsent(false);
      }
      return landed;
    },
    onEnd: () => {
      const landed = delivered.current;
      /* Read and cleared here, at every ending, so a wish to send never
         outlives the ending it was made for. */
      const wish = wantSend.current;
      const send =
        wish !== null &&
        delivered.current &&
        wish.key === key.current &&
        wish.generation === keyGeneration.current;
      /* Rough words with no transcript over them: a retry's to replace. */
      spent.current = delivered.current ? null : span.current;
      wantSend.current = null;
      delivered.current = false;
      setSendingAfter(false);
      /* Only a wish for *this* target: one whose box has moved on was not
         refused, it was withdrawn, and the box now means something else. */
      setUnsent(
        wish !== null && !send && wish.key === key.current && wish.generation === keyGeneration.current,
      );
      if (send) {
        sendKey.current = wish;
        setSendTick((n) => n + 1);
      }
      /* If the hook immediately restarts on a newly chosen device, it does so
         without another field-button press. Continue after the words this
         session kept, rather than reusing the caret from its original press and
         inserting the restarted session in front of them. A failed session
         with no live words has no span, so its retry still keeps the original
         insertion point. */
      if (span.current) pressedAt.current = span.current.to;
      span.current = null;
      valueAtEnd.current = live.current;
      /* **`pressedAt` is deliberately kept**, where the span is not.
         They answer different questions and only one of them has gone stale: the
         span is *what this dictation put in the box*, which is now committed and
         must never be spliced over again; `pressedAt` is *where the reader's
         caret was when they pressed*, which is still where a retry's words
         belong. Pressing the microphone again overwrites it, and nothing else
         reads it, so keeping it costs nothing.

         Cleared, this meant a retry inserted wherever the caret happened to be
         — which after a failure is wherever the reader clicked while reading
         the error. GPT Sol's plan review, F4. */
      commit.current?.(landed);
    },
    context,
    transcribe,
    report,
    ...(keep && { keep }),
  });

  /* The hook as of the latest render, for a held Stop that expires after it. */
  const latest = useRef(dictation);
  latest.current = dictation;

  /**
   * **Put the focus back where the words are going.** The header used to claim
   * that `readOnly` "keeps focus"; GPT Sol pointed out that this is only true
   * relative to `disabled` — clicking a separate button has already blurred the
   * box, so there was no focus left for `readOnly` to keep. The caret is
   * restored along with it.
   */
  const refocus = useCallback(() => {
    requestAnimationFrame(() => {
      const el = box.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      const at = pressedAt.current;
      if (at !== null) el.setSelectionRange(at, at);
    });
  }, [box]);

  const finishThenDone = useCallback(() => {
    if (!done.current) return;
    const d = latest.current;
    if (!d.armed && !d.transcribing) return;
    /* A held Stop is this press's to finish. */
    clearHeld();
    /* **The wish before the stop**, because a stop can end the session in the
       same turn (Safari has no live recogniser to wait for), and an `onEnd`
       that ran first would find no wish and the words would land unsent. */
    wantSend.current = { key: key.current, generation: keyGeneration.current };
    setSendingAfter(true);
    /* Stop it, unless the cap already has: a press there must never reach the
       hook's start branch (`toggle` below, and the hook's own grace). */
    const capped = d.endsAt !== null && Date.now() >= d.endsAt;
    if (d.armed && !capped) d.toggle();
  }, [clearHeld]);

  const submit = useCallback(() => {
    setUnsent(false);
    const d = latest.current;
    if (d.armed || d.transcribing) finishThenDone();
    else done.current?.();
  }, [finishThenDone]);

  const toggle = useCallback(() => {
    const d = latest.current;
    /* **A press at or past the cap was aimed at a Stop the cap has already
       pressed.** This render still says `armed`, so without this the press
       would hold a Stop, and a second one would send a dictation nobody asked
       to send. The hook ignores the press too (`CAP_PRESS_GRACE_MS`); this is
       the half that keeps the field's own state out of it. GPT Sol's code
       review of 261007b, C1. */
    if (d.armed && d.endsAt !== null && Date.now() >= d.endsAt) {
      clearHeld();
      return;
    }
    if (d.armed) {
      /* The second press of a double press: stop now, and send once the words
         are in. */
      if (held.current !== null) {
        /* The box moved to something else between the presses: the words were
           spoken to the old target, so this is an ordinary Stop. */
        const target = heldKey.current;
        if (
          !done.current ||
          target === null ||
          target.key !== key.current ||
          target.generation !== keyGeneration.current
        ) {
          clearHeld();
          d.toggle();
        } else finishThenDone();
        refocus();
        return;
      }
      if (takesDoubleStop) {
        /* **The Stop press, held** for a second one. The focus stays on the
           button, so Enter or Space pressed twice is a double press too (GPT
           Sol's plan review, F3); it goes back to the box when the hold ends. */
        heldKey.current = { key: key.current, generation: keyGeneration.current };
        held.current = setTimeout(() => {
          clearHeld();
          const current = latest.current;
          if (current.armed && (current.endsAt === null || Date.now() < current.endsAt)) current.toggle();
          refocus();
        }, DOUBLE_PRESS_MS);
        return;
      }
      d.toggle();
      refocus();
      return;
    }
    /* A moved offer may be the only copy of the reader's words. The hook
       refuses that start; keep the ended dictation's caret/value proof and
       focus until a new start is actually accepted. */
    /* The old session can fail between the two physical presses. Consume that
       second press instead of starting a fresh dictation under a button that
       changed from Stop to Dictate during the gesture. */
    if (held.current !== null) {
      clearHeld();
      refocus();
      return;
    }
    if (d.toggle() === false) return;
    wantSend.current = null;
    delivered.current = false;
    /* A press during the previous session's transcription supersedes that
       session. Its rough Chromium words stay in the box, but they are now
       ordinary text: the new session's authoritative transcript must replace
       only what the new session contributes. The stale session never reaches
       `onEnd`, so this boundary has to be made at the press itself. */
    span.current = null;
    /* Nor may its transcript replace the failed one's words: those are the
       reader's now, and the retry that could have replaced them has gone. */
    spent.current = null;
    pressedAt.current = box.current?.selectionStart ?? null;
    /* A new press: there is no ended dictation to be stale relative to. */
    valueAtEnd.current = null;
    refocus();
  }, [box, clearHeld, finishThenDone, refocus, takesDoubleStop]);

  /* Derived, not stored. The box is closed exactly while the hook says a
     transcript is on its way — one source, so there is no state to leave locked
     when a dictation ends in a way nobody anticipated. */
  const readOnly = dictation.transcribing;

  /* **A wish never crosses into another session.** Every session begins in
     `opening`, including the one the hook starts by itself when the reader
     picks another microphone, which ends the old session without an `onEnd`
     to clear the wish. GPT Sol's plan review of 261010f, F6. A held Stop is
     deliberately not cleared here: see `held`. Nor do another session's
     words replace the failed one's rough words (`spent`). */
  const phase = dictation.phase;
  useEffect(() => {
    if (phase !== "opening") return;
    spent.current = null;
    wantSend.current = null;
    setSendingAfter(false);
    setUnsent(false);
  }, [phase]);
  /* `spent`, the old caret and its value proof belong to the retry offer, not
     merely to this mounted field. Discarding that offer — or ending without a
     retryable failure — makes the visible rough words ordinary reader text.
     Clear the three together once the hook is idle with no offer. During a
     retry `canRetry` is false too, but its `transcribing` phase keeps the proof
     alive until the answer arrives. This also prevents a recovered tape from
     an earlier page borrowing the discarded session's replacement span. */
  /* **A wish still standing at idle was never answered.** The hook goes idle
     and calls `onEnd` in the same synchronous step on every ending that has
     one, and `onEnd` consumes the wish — so a wish seen here belongs to an
     ending without one: a Try again that failed or heard nothing. Left, it
     would send on the next Try again that worked, which nobody pressed Send
     for (GPT Sol's plan review of 261103b, P1). */
  useEffect(() => {
    if (phase !== "idle" || wantSend.current === null) return;
    /* A microtask later, not now: a render between going idle and `onEnd` in
       the same synchronous step (a caller's `flushSync`, a test's stand-in
       hook) must not take a wish its ending is about to answer. Still idle and
       still standing then: unanswered. */
    let live = true;
    queueMicrotask(() => {
      const wish = wantSend.current;
      if (!live || wish === null || latest.current.phase !== "idle") return;
      wantSend.current = null;
      setSendingAfter(false);
      setUnsent(wish.key === key.current && wish.generation === keyGeneration.current);
    });
    return () => {
      live = false;
    };
  }, [phase]);
  const canRetry = dictation.canRetry;
  useEffect(() => {
    if (phase !== "idle" || canRetry) return;
    spent.current = null;
    pressedAt.current = null;
    valueAtEnd.current = null;
  }, [canRetry, phase]);
  return {
    dictation,
    readOnly,
    busy: readOnly || dictation.armed,
    toggle,
    finishThenDone,
    submit,
    sendingAfter,
    unsent,
    doubleStop: takesDoubleStop,
  };
}

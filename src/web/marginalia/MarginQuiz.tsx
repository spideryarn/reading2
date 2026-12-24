/**
 * **Quiz's questions in the margin, answered there.**
 *
 * > Yes, let's try and avoid having to jump away from marginalia mode to the
 * > learn mode, because that'll take us out the flow. … Make the voice button
 * > very easy to access, and then some kind of nice feedback, visual feedback
 * > actually, it might be quite important, not gamification. But just some of
 * > that sense of satisfaction of, you know, turning it a subtle green or
 * > whatever.
 * >
 * > — Greg, 2026-10-29 (spya-jzgrua)
 *
 * Until plan 261029i a press on a question here opened Learn › Quiz at it. Now
 * it opens a small answer box under the question, in the margin; *Open in
 * Quiz* is one line in that box, for the walk and the premise. The reference
 * answer was there only too until 2026-12-24 (Greg's spya-z9qkzq); it is now
 * the band's own disclosure at the foot of the box, shut every time a box
 * opens. A microphone on the question line opens the box and starts listening
 * in the same press. **An answered question turns a quiet green**, and stays
 * green. Since plan 261029m (Greg's spya-v2aehw, his answer to q-cj0fv8) a
 * question the hidden check judged right *this visit* turns a deeper green, and
 * one answered more than a few days ago drains to a faint wash with a clock:
 * time to recall it again. Its box then opens **empty**, so the second try is
 * from memory, with the earlier answer one press away (`quiz-recall.ts`).
 *
 * The marking is `useQuizMark`, the band's own, so the mark's terminal
 * contract, its kept answer and the page-wide one-mark-per-question claim are
 * the band's. What reaches here without going through `memo(TableView)` is
 * `MarginQuizContext`, `MarginCiteActions`' arrangement.
 */
import { createContext, useContext, useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Check, CircleCheck, History, LoaderCircle, MessageCircleQuestionMark, Mic, SendHorizontal } from "lucide-react";
import { type BlockId, MAX_QUIZ_ANSWER_CHARS, type QuizQuestion, type QuizQuestionId } from "../../types.js";
import { QuizMarkText, RecallLine, ReferenceAnswer, showEarlierAnswer } from "../QuizPanel.js";
import { DictationButton, DictationStrip, TalkLabel } from "../DictationStrip.js";
import { keepDictation } from "../dictation-keep.js";
import { useReaderTranscriber } from "../dictation-upload.js";
import { dictationReporter } from "../dictation-report.js";
import { useDictationField } from "../useDictationField.js";
import { useFitTextarea } from "../useFitTextarea.js";
import { type QuizMarkSource, useQuizMark } from "../useQuiz.js";
import { daysSince, type QuizLook, quizLook, quizLookClass, quizLookFor, quizLookSpoken } from "../quiz-recall.js";
import { ControlTip, Tooltip } from "../Tooltip.js";
import { withVoice } from "../voice.js";

/**
 * **What a Quiz line in the margin needs to be answered there.** The owner's
 * only: the Reader provides it for the article's owner, and without it the
 * lines are what they were, a press that opens Quiz.
 *
 * Narrow on purpose (GPT Sol's plan review, F4): `useQuizRead` hands back a
 * new object on every owner render, so a context holding it would wake every
 * Quiz line beside the prose on any render of the reading view. These fields
 * change only when the quiz or its answers do.
 */
export interface MarginQuiz extends QuizMarkSource {
  slug: string;
  /** The article moved under these questions; answering is refused, as in the band. */
  stale: boolean;
  /** Every block, id to text — what the mark's citation chips are checked against. */
  blocks: Map<string, string>;
  onJump(id: BlockId): void;
}

export const MarginQuizContext = createContext<MarginQuiz | null>(null);

/** One block's questions. */
export function QuizNote({
  batchId,
  questions,
  onOpen,
}: {
  batchId: string;
  questions: readonly QuizQuestion[];
  /** Learn › Quiz at one question — the prose line's press (Reader.tsx § `openQuizAt`). */
  onOpen?: ((batchId: string, questionId: QuizQuestionId) => void) | undefined;
}) {
  const ctx = useContext(MarginQuizContext);
  return (
    <div className="marg-quiz">
      <span className="marg-stamp" data-marg-tip="quiz">Quiz</span>
      {/* Keyed by batch, so a replacement batch starts with nothing open and
          the old mark aborted by the unmount (Sol F2). */}
      {ctx && ctx.quiz?.batchId === batchId ? (
        <Answerable key={batchId} ctx={ctx} batchId={batchId} questions={questions} onOpen={onOpen} />
      ) : (
        questions.map((q) => (
          <button
            key={q.id}
            type="button"
            className="marg-quiz-q"
            data-marg-tip="quiz"
            data-marg-voice="ai"
            disabled={onOpen === undefined}
            onClick={() => onOpen?.(batchId, q.id)}
          >
            <MessageCircleQuestionMark size={12} aria-hidden="true" className="marg-quiz-icon" />
            <span className={withVoice("marg-quiz-text", "ai")}>{q.question}</span>
          </button>
        ))
      )}
    </div>
  );
}

/**
 * The answerable lines. One box open per block; opening another, or closing
 * this one, takes the mark with it, aborting one still arriving — the band's
 * Next, for the band's reason (one live request, and nobody is reading it).
 */
function Answerable({
  ctx,
  batchId,
  questions,
  onOpen,
}: {
  ctx: MarginQuiz;
  batchId: string;
  questions: readonly QuizQuestion[];
  onOpen?: ((batchId: string, questionId: QuizQuestionId) => void) | undefined;
}) {
  const { slug, stale, kept } = ctx;
  const { attempt, mark, clearAttempt, showKept } = useQuizMark(slug, ctx);
  const [openId, setOpenId] = useState<QuizQuestionId | null>(null);
  const [typed, setTyped] = useState("");
  /** The open question's reference answer, asked for. Shut by `show`, every time. */
  const [showAnswer, setShowAnswer] = useState(false);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const boxId = useId();

  const open = openId ? questions.find((q) => q.id === openId) : undefined;
  /* Read once a render: a line that turns due while the page sits open waits
     for the next render, which is soon enough for a three-day rule. */
  const now = Date.now();
  const openLook = open ? quizLook(kept.get(open.id), now) : "none";
  const mine = open && attempt?.questionId === open.id ? attempt : null;
  const marking = mine?.status === "marking";
  const tooLong = typed.length > MAX_QUIZ_ANSWER_CHARS;
  const superseded = mine !== null && typed.trim() !== mine.answer;

  const submit = (): boolean => {
    /* The band's refusals (QuizPanel § `submit`): not while the microphone is
       involved, and not on an empty, long or in-flight answer, or a stale
       quiz. `false` tells the field, which says "Nothing was sent." */
    if (dictate.busy || !open) return false;
    const answer = typed.trim();
    if (answer === "" || tooLong || marking || stale) return false;
    void mark(open.id, answer);
    return true;
  };

  const transcribe = useReaderTranscriber();
  const dictate = useDictationField({
    value: typed,
    onChange: setTyped,
    box,
    context: { kind: "article", slug },
    transcribe,
    report: dictationReporter("quiz"),
    /* The band's key for the same question: it is the same answer. It is also
       the binding a transcript is delivered by (useDictation.ts § `elsewhere`),
       which is why `talk` below renders the box before it starts. */
    keep: keepDictation(`quiz:${slug}:${openId ?? ""}`),
    onDone: () => submit(),
    doneKey: openId ?? undefined,
  });
  /* Not the microphone: Answer while dictating stops it and answers once the
     words land (`dictate.submit`, spya-gjcyq3). */
  const cannotAnswer = (!dictate.busy && !typed.trim()) || tooLong || marking || stale;

  useFitTextarea(box, typed, open !== undefined);

  /**
   * Open one question's box, closing another's, **with its kept answer already
   * in it** — put back here, in the press, rather than by an effect after it,
   * so a microphone press on an answered question adds to the answer rather
   * than racing it (Sol F3).
   */
  const show = (id: QuizQuestionId | null) => {
    /* The active dictation is bound to this question's keeper key. Hiding its
       Stop control or moving the box would make the eventual transcript
       `elsewhere`, so a pointer follows Escape's refusal while it is busy. */
    if (dictate.busy) return;
    if (id === openId) return;
    clearAttempt();
    /* As the band's `move`: left open, it would meet the next question with
       its answer already showing. */
    setShowAnswer(false);
    const earlier = id ? kept.get(id) : undefined;
    /* **A due question opens empty** (plan 261029m): putting the old answer
       back would turn a recall into a re-read. `showEarlier` is the press that
       brings it. */
    const recall = earlier !== undefined && quizLook(earlier, Date.now()) === "due";
    setTyped(recall ? "" : (earlier?.answer ?? ""));
    setOpenId(id);
    if (id && earlier && !recall) showKept(id);
    focusBox.current = id !== null;
  };

  /** *Show my earlier answer*, on a due question — `showEarlierAnswer`'s rule. */
  const showEarlier = () => {
    if (!open || dictate.busy || marking) return;
    showEarlierAnswer(open.id, kept, typed, setTyped, showKept);
    queueMicrotask(() => {
      const el = box.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  };

  /* **The box takes the focus when it opens**, so a reader who opened it with
     Enter can type at once (the browser check found the focus left on the
     question). A ref rather than an effect on `openId` alone, so a box that
     opened for another reason (a remount) does not steal the focus. */
  const focusBox = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `openId` is the trigger, not an input — the box it opened is read from `box.current` after the render. Without it the effect never runs again.
  useEffect(() => {
    if (!focusBox.current || !box.current) return;
    focusBox.current = false;
    const el = box.current;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [openId]);

  /** Escape closes the box and hands the focus back to its question. */
  const closeFromKeyboard = (id: QuizQuestionId) => {
    if (dictate.busy || marking) return;
    show(null);
    queueMicrotask(() => document.getElementById(`${boxId}-q-${id}`)?.focus());
  };

  /* **An answer that arrives after the box opened** — the read landed late —
     goes in only if the box is still empty and has no mark of its own: the
     band's restoring rule. */
  const keptHere = open ? kept.get(open.id) : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the open question's kept answer changes, or when dictation ends and a refused restore may now go ahead; the guards read the rest
  useEffect(() => {
    if (!open || !keptHere || dictate.busy) return;
    /* A due row stays hidden until the reader asks, even if this surface is
       waiting on another surface. The fresh winner will rerun the effect. */
    if (quizLook(keptHere, Date.now()) === "due") return;
    /* A collision is a temporary explanation, not a competing mark. Replace
       it when the winning surface publishes the kept answer, while leaving
       this surface's draft alone so the reader can still compare or edit it. */
    if (attempt?.claimedElsewhere) {
      showKept(open.id);
      return;
    }
    if (attempt !== null || typed !== "") return;
    setTyped(keptHere.answer);
    showKept(open.id);
  }, [keptHere, dictate.busy]);

  /**
   * **One press to talk** — Greg's *"make the voice button very easy to
   * access"*. Two things have to be true when `toggle` runs, and both are why
   * this renders synchronously first (`flushSync`):
   *
   * - **The press is still the press.** Safari grants the microphone only
   *   inside the gesture, and `toggle` asks for it synchronously.
   * - **The dictation is bound to this question's box.** A dictation keeps
   *   the box it was started for and delivers its words only there
   *   (useDictation.ts § `elsewhere`). Started before the render, it would be
   *   bound to the empty key of no question open, and its transcript refused
   *   the moment this question's box appeared. GPT Sol's plan review thought
   *   `flushSync` unnecessary; this is the reason it is not.
   *
   * If the browser still refuses, dictation shows its own failure and the
   * box's microphone works as usual.
   */
  const talk = (id: QuizQuestionId) => {
    if (dictate.busy) return;
    if (id !== openId) flushSync(() => show(id));
    dictate.toggle();
  };

  return (
    <>
      {questions.map((q) => {
        const one = kept.get(q.id);
        const isOpen = q.id === openId;
        const look = quizLookFor(one, now, isOpen ? typed : "");
        const lookClass = quizLookClass(look);
        return (
          <div
            key={q.id}
            className={`marg-quiz-item${lookClass ? ` ${lookClass}` : ""}${isOpen ? " marg-quiz-open" : ""}`}
          >
            <div className="marg-quiz-row">
              <button
                type="button"
                id={`${boxId}-q-${q.id}`}
                className="marg-quiz-q"
                data-marg-tip="quiz"
                data-marg-voice="ai"
                aria-expanded={isOpen}
                aria-controls={isOpen ? `${boxId}-${q.id}` : undefined}
                onClick={() => show(isOpen ? null : q.id)}
              >
                <LookIcon look={look} />
                <span id={`${boxId}-text-${q.id}`} className={withVoice("marg-quiz-text", "ai")}>
                  {q.question}
                </span>
                {look !== "none" && (
                  <span className="sr-only">{quizLookSpoken(look, one ? daysSince(one.answeredAt, now) : 0)}</span>
                )}
              </button>
              {dictate.dictation.supported && !isOpen && !stale && (
                <Tooltip
                  placement="top"
                  content={
                    <ControlTip
                      head="Answer out loud"
                      what="Opens the answer box under this question and starts listening."
                      how="Talk, then press Stop. Press Stop twice to have the answer marked as soon as the words are in."
                    />
                  }
                >
                  <button
                    type="button"
                    className="marg-quiz-talk"
                    aria-label="Answer out loud"
                    aria-describedby={`${boxId}-text-${q.id}`}
                    disabled={dictate.busy}
                    onClick={() => talk(q.id)}
                  >
                    <Mic size={14} aria-hidden="true" />
                  </button>
                </Tooltip>
              )}
            </div>
            {isOpen && (
              // biome-ignore lint/a11y/noStaticElementInteractions: keyboard boundary for the child controls, not a focusable control itself
              <div
                className="marg-quiz-answer"
                id={`${boxId}-${q.id}`}
                /* The reference disclosure and its evidence take focus too.
                   Keep their keys inside the box: article navigation listens
                   on window, and Escape belongs to the whole open box. */
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Escape") {
                    e.preventDefault();
                    closeFromKeyboard(q.id);
                  }
                }}
              >
                <textarea
                  ref={box}
                  className="marg-quiz-box"
                  value={typed}
                  rows={2}
                  placeholder="A line is enough"
                  aria-label="Your answer"
                  readOnly={dictate.readOnly}
                  disabled={marking || stale}
                  onChange={(e) => setTyped(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                      e.preventDefault();
                      dictate.submit();
                    }
                  }}
                />
                <div className="marg-quiz-actions">
                  {/* **The microphone first**, before Answer: the box a reader
                      is most likely to talk into (Greg's "very easy to
                      access"). */}
                  {dictate.dictation.supported && (
                    <span className="quiz-mic">
                      <DictationButton
                        dictation={dictate.dictation}
                        toggle={dictate.toggle}
                        disabled={marking || stale}
                        sendingAfter={dictate.sendingAfter}
                        doubleStop={dictate.doubleStop}
                      />
                      <TalkLabel field={dictate} className="quiz-mic-label" />
                    </span>
                  )}
                  <Tooltip
                    placement="top"
                    content={
                      <ControlTip
                        head="Answer"
                        what="Have your answer marked against the article."
                        how="Cmd+Enter or Ctrl+Enter in the box does the same."
                      />
                    }
                  >
                    <button
                      type="button"
                      className="chat-send quiz-go"
                      aria-label={marking ? "Marking…" : "Answer"}
                      aria-busy={marking || undefined}
                      aria-disabled={cannotAnswer || undefined}
                      onClick={cannotAnswer ? undefined : dictate.submit}
                    >
                      {marking ? <LoaderCircle className="cmt-spinner" size={16} /> : <SendHorizontal size={16} />}
                    </button>
                  </Tooltip>
                  {onOpen && (
                    <button type="button" className="marg-quiz-more" onClick={() => onOpen(batchId, q.id)}>
                      Open in Quiz
                    </button>
                  )}
                </div>
                {tooLong && <p className="gloss-error">That is longer than {MAX_QUIZ_ANSWER_CHARS} characters.</p>}
                {openLook === "due" && !mine && one && (
                  <RecallLine answeredAt={one.answeredAt} disabled={dictate.busy || marking} onShow={showEarlier} />
                )}
                <DictationStrip dictation={dictate.dictation} sendingAfter={dictate.sendingAfter} unsent={dictate.unsent} />
                {mine && (
                  <QuizMarkText
                    attempt={mine}
                    superseded={superseded}
                    emptied={typed.trim() === ""}
                    blocks={ctx.blocks}
                    onJump={ctx.onJump}
                    quoteAnswer={mine.restored === true && openLook === "due"}
                  />
                )}
                <ReferenceAnswer
                  question={q}
                  open={showAnswer}
                  onToggle={() => setShowAnswer((v) => !v)}
                  onJump={ctx.onJump}
                />
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

/**
 * The line's mark: a question mark, a tick, a ringed tick for *right*, a clock
 * for *due*. `quiz-recall.ts` says which; quiz.css colours them.
 */
function LookIcon({ look }: { look: QuizLook }) {
  switch (look) {
    case "none":
      return <MessageCircleQuestionMark size={12} aria-hidden="true" className="marg-quiz-icon" />;
    case "answered":
      return <Check size={12} aria-hidden="true" className="marg-quiz-icon marg-quiz-tick" />;
    case "right":
      return <CircleCheck size={12} aria-hidden="true" className="marg-quiz-icon marg-quiz-tick" />;
    case "due":
      return <History size={12} aria-hidden="true" className="marg-quiz-icon marg-quiz-due" />;
    default: {
      const never: never = look;
      return never;
    }
  }
}

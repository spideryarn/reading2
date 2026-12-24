/**
 * **The guide's greeting: our words, and no model call.**
 *
 * What the reader says in answer is saved only when the guide offers it and
 * they press (GuideSaveOffer.tsx, plan
 * docs/plans/261009q-the-guide-offers-to-save-your-reason-and-about-you-in-your-words.md).
 * Before that plan, a button under their first message, *Keep this as why
 * you're reading*, saved that message verbatim; the offer replaced it.
 *
 * Plan docs/plans/261009i-the-guide-greets-in-chat-takes-live-and-a-bar-row.md,
 * after Greg's report (2026-10-09, `spya-s6qhzv`): *"It shows the input box
 * for why you're reading this, and so I put in some text in there, and then I
 * was like, well, now what? … if we're in a chat interface, I want to use the
 * chat interface."* Until then (plan 261007j) the greeting held an autosaving
 * box. Now it asks its question in the conversation, the reader answers in the
 * composer, and the words are what `guideGreeting` (./guide-greeting.ts)
 * chooses from `GET /api/reader?slug=`.
 *
 * Drawn as the conversation's opening while it is empty, and kept above the
 * turns for as long as this conversation stays mounted, so the reader's first
 * message is visibly an answer to it. A guide opened with turns already in it
 * shows no greeting: one rebuilt from today's profile above last week's
 * answers would be a message nobody sent (GPT Sol's F5 on the plan).
 *
 * The words are the app's, set in the app's face; the title is the author's
 * and the quoted lines are the reader's, each in its own (docs/project/fonts.md).
 */
import { ArrowLeft, ChevronDown, Compass, Ellipsis } from "lucide-react";
import { useState } from "react";
import type { Mode } from "../modes.js";
import { ModeCards, useOpenableModes } from "./GuideModes.js";
import { GuideTour } from "./GuideTour.js";
import { Link } from "./Link.js";
import type { Greeting, GreetingRun } from "./guide-greeting.js";
import { MODE_ICON } from "./mode-icons.js";
import { PROFILE_HREF } from "./router.js";

/**
 * **Two questions to press, while the guide is empty** — plan
 * docs/plans/261009u-the-guide-offers-next-steps-as-buttons-and-a-press-to-start-an-action.md.
 * Greg, 2026-10-09 (`spya-pqaftb`): *"other buttons could include help me
 * clarify my intent, suggest some tools or modes … frame this in terms of user
 * value and not use jargon … if it's early in the conversation, we probably
 * rely more on built-ins and defaults"*.
 *
 * Each sends its words as the reader's first message, so what they pressed is
 * what the transcript shows. Drawn whatever is stored: with no reason, *Where
 * should I start?* still gets a concrete place first; the guide may then make
 * one guess about why they are reading. Later answers carry the guide's own
 * next steps instead (GuideNextSteps.tsx).
 *
 * *What is this piece about?* replaced *How could I read this well?* in plan
 * docs/plans/261019p-guide-chat-plainer.md: it is what a newcomer asks first
 * (Greg, `spya-yt2v73`), and the guide answers it with one sentence of
 * orientation and Summary as a map, never the argument. It is first because
 * every naive reader shown the greeting pressed it first
 * (docs/investigations/261224a). *Help me work out what I want from this* went
 * in plan 261224b: Greg, *"maybe we only need one or two"* (`spya-byavx3`), and
 * the greeting has just asked that question itself.
 */
export const GUIDE_STARTS = ["What is this piece about?", "Where should I start?"] as const;

/** The modes the greeting puts forward, as big buttons (GuideModes.tsx). */
export const GUIDE_MODES: readonly Mode[] = ["structure", "summary", "glossary", "learn"];

/**
 * The way out of all of it, as a button: *"what do I press to just read the
 * article?"* came back in every round, and on a phone the guide covers it.
 */
const JUST_READ: readonly Mode[] = ["plain"];

/**
 * **What a newcomer needs to be told once**, each a line with its own picture
 * rather than a paragraph (Greg: *"lots of small snippets with visual
 * elements"*, `spya-byavx3`). The icons are the bar's own, *…* for More,
 * where Glossary is.
 *
 * The last is a promise the page has to keep: a guide nothing was sent to is
 * begun again when the reader comes back (ConversationModes.tsx, plan 261224b).
 */
function Hints() {
  return (
    <ul className="guide-hints">
      <li>
        <span className="guide-hint-icons" aria-hidden="true">
          <MODE_ICON.structure size={13} />
          <MODE_ICON.summary size={13} />
          <Ellipsis size={13} />
        </span>
        <span>All of these, and more, are in the bar at the bottom.</span>
      </li>
      <li>
        <span className="guide-hint-icons" aria-hidden="true">
          <ArrowLeft size={13} />
        </span>
        <span>After opening one, your browser’s Back button brings you back here.</span>
      </li>
    </ul>
  );
}

function HowItWorks() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="chat-suggest-btn guide-how" aria-expanded={open} onClick={() => setOpen(!open)}>
        How Spideryarn works
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && <GuideTour />}
    </>
  );
}

function Run({ run }: { run: GreetingRun }) {
  if (run.voice === "title") return <span className="guide-greeting-title">{run.text}</span>;
  if (run.voice === "reader") return <span className="guide-greeting-reader">{run.text}</span>;
  return <>{run.text}</>;
}

export function GuideGreeting({
  greeting,
  starts,
  onAsk,
}: {
  greeting: Greeting;
  /** The conversation is still empty, so the questions to press are drawn. */
  starts: boolean;
  onAsk(question: string): void;
}) {
  const openable = useOpenableModes(GUIDE_MODES);
  return (
    <div className="chat-suggest guide-greeting" role="note" aria-label="The guide's greeting">
      <div className="guide-greeting-bubble">
        <Compass size={14} aria-hidden="true" className="guide-greeting-icon" />
        <div>
          {greeting.paragraphs.map((paragraph, i) => (
            <p key={i} className="chat-empty-hint">
              {paragraph.map((run, j) => (
                <Run key={j} run={run} />
              ))}
            </p>
          ))}
          {greeting.invitesProfile && (
            <p className="chat-empty-hint">
              If you tell me a little about yourself, here or on your <Link href={PROFILE_HREF}>profile</Link>, I
              can fit my suggestions to you.
            </p>
          )}
        </div>
      </div>
      {starts && (
        <ul className="guide-starts">
          {GUIDE_STARTS.map((start) => (
            <li key={start}>
              <button type="button" className="chat-suggest-btn" onClick={() => onAsk(start)}>
                {start}
              </button>
            </li>
          ))}
        </ul>
      )}
      {openable.length > 0 && (
        <>
          <p className="guide-tour-head">Or open one of these</p>
          <ModeCards modes={GUIDE_MODES} />
          <ModeCards modes={JUST_READ} as="list" />
          <Hints />
        </>
      )}
      <HowItWorks />
    </div>
  );
}

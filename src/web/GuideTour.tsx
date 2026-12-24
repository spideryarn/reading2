/**
 * **How Spideryarn works, in small pieces, with nothing asked of a model** —
 * what the guide's greeting opens in place: what a mode is, then
 * questions to open: every mode in the bar, and a few that Help answers.
 *
 * > a button for help me understand how Spideryarn works that would give
 * > two-line descriptions of the modes - or better still, little sketches of
 * > what they'll look like.
 * >
 * > — Greg, 2026-11-22, `spya-byavx3`
 *
 * **The modes are the reader's own bar's** (`visibleModes`), in its order. Not
 * the guide's door, which adds Referee for a reader who says they are
 * refereeing (chip-door.ts): the tour would name a mode their bar does not have.
 *
 * **The answers are a chunk fetched on opening** (GuideAnswers.tsx). It fails in
 * here, not in the conversation: the modes stay, and a line says where Help is.
 * Plan docs/plans/261224b-first-open-guide-modes-as-buttons-and-a-tour.md.
 */
import { ChevronRight } from "lucide-react";
import { type ComponentType, useEffect, useState } from "react";
import { visibleModes } from "./Dock.js";
import { ModeCards } from "./GuideModes.js";
import { helpHref } from "./help/help-anchors.js";
import { PageLink } from "./help/help-parts.js";
import { useExperimental } from "./useExperimental.js";

const loadAnswers = () => import("./GuideAnswers.js").then((m) => m.GuideAnswers);

export function GuideTour() {
  const { on } = useExperimental();
  const [Answers, setAnswers] = useState<ComponentType | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    loadAnswers().then(
      (answers) => live && setAnswers(() => answers),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, []);
  return (
    <div className="guide-tour">
      <p className="guide-tour-what">
        Each button opens a <strong>mode</strong>: a panel that helps you with the article in one way. The article
        itself never changes, and you can ignore any mode you don’t need.
      </p>
      {/* Shut, because a dozen rows open is where every reader stopped. */}
      <details className="guide-tour-question">
        <summary>
          <ChevronRight size={14} aria-hidden="true" />
          What does each mode do?
        </summary>
        <ModeCards modes={visibleModes(on, undefined).map((m) => m.mode)} as="list" />
      </details>
      {Answers !== null && <Answers />}
      <p className="chat-empty-hint guide-tour-more">
        {failed ? "The answers didn’t load, but they are in Help: " : "More in Help: "}
        <PageLink href={helpHref("first-article")}>Your first article</PageLink>
      </p>
    </div>
  );
}

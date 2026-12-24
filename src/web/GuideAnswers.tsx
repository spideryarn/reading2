/**
 * **The tour's ready-written answers, which are pages of Help** — read from
 * their own files and drawn by Help's renderer, so there is one copy to keep
 * true and nothing is asked of a model.
 *
 * > For some of the things they're going to ask, we can have pre-canned
 * > responses perhaps, i.e. sort of cached, if they're going to be the same
 * > every time, so that they're instant.
 * >
 * > — Greg, 2026-11-22, `spya-byavx3`
 *
 * A chunk of its own because Help's renderer brings every page of Help with it,
 * and that stays out of the first download (tests/eager-client-graph.test.ts).
 * GuideTour.tsx fetches it when the tour is opened.
 * Plan docs/plans/261224b-first-open-guide-modes-as-buttons-and-a-tour.md.
 */
import { ChevronRight } from "lucide-react";
import type { FaqId } from "./help/help-anchors.js";
import { renderHelpMarkdown } from "./help/help-markdown.js";
import { HELP_FAQ_PAGES } from "./help/help-pages.js";

/** What newcomers asked in the reader rounds (docs/investigations/261224a), as Help answers it. */
export const TOUR_QUESTIONS = [
  "faq-is-the-ai-reading-for-me",
  "faq-does-a-mode-use-my-allowance",
  "faq-who-sees-what-i-type",
  "faq-why-slow-first-time",
] as const satisfies readonly FaqId[];

export function GuideAnswers() {
  return (
    <>
      {TOUR_QUESTIONS.map((id) => (
        <details key={id} className="guide-tour-question">
          <summary>
            <ChevronRight size={14} aria-hidden="true" />
            {HELP_FAQ_PAGES[id].title}
          </summary>
          <div className="guide-tour-answer">{renderHelpMarkdown(HELP_FAQ_PAGES[id].body, id)}</div>
        </details>
      ))}
    </>
  );
}

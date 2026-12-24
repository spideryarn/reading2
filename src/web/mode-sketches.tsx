/**
 * **A small drawing of what each mode looks like**, for the guide's greeting
 * and its tour (GuideGreeting.tsx, GuideTour.tsx).
 *
 * > better still, little sketches of what they'll look like
 * >
 * > — Greg, 2026-11-22, `spya-byavx3`
 *
 * Every one is laid out as the app is: the mode's panel on the left, the
 * article's lines on the right, and Marginalia's notes right of those. The
 * orange is what the mode adds. Drawn by hand as SVG rather than shrunk from
 * Help's screenshots, which cannot be read at this size and have one theme.
 *
 * A `Record` over `Mode`, so a new mode does not compile until it has one.
 * Decoration: the name and the line beside it say the same in words, so the
 * drawing is hidden from a screen reader.
 * Plan docs/plans/261224b-first-open-guide-modes-as-buttons-and-a-tour.md.
 */
import type { ReactNode } from "react";
import type { Mode } from "../modes.js";

/** Lines of text: one bar for each width, `gap` apart. */
function Lines({ x, y, widths, gap = 6, mark = false }: { x: number; y: number; widths: readonly number[]; gap?: number; mark?: boolean }) {
  return (
    <>
      {widths.map((w, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing; the lines have no identity but their place
        <rect key={i} x={x} y={y + i * gap} width={w} height={2} rx={1} className={mark ? "sk-mark" : "sk-line"} />
      ))}
    </>
  );
}

/** The article's own column, right of a panel. */
const ARTICLE = <Lines x={48} y={8} widths={[26, 24, 26, 20, 26, 22]} />;

/** A panel on the left, holding what the mode shows, beside the article. */
function Panel({ children }: { children: ReactNode }) {
  return (
    <>
      <rect x={3} y={4} width={38} height={40} rx={3} className="sk-panel" />
      {children}
      {ARTICLE}
    </>
  );
}

const DRAWN: Readonly<Record<Mode, ReactNode>> = {
  plain: <Lines x={20} y={8} widths={[40, 38, 40, 32, 40, 36]} />,
  structure: (
    <Panel>
      <Lines x={8} y={10} widths={[14, 14, 14, 14, 14]} gap={7} />
      <rect x={7} y={15} width={16} height={6} rx={1.5} className="sk-wash" />
      <Lines x={27} y={13} widths={[10, 8, 10]} mark />
    </Panel>
  ),
  summary: (
    <Panel>
      <Lines x={9} y={13} widths={[26, 24, 26, 14]} mark />
    </Panel>
  ),
  diagram: (
    <Panel>
      <path d="M22 16 L13 30 M22 16 L31 30" className="sk-stroke" />
      <rect x={16} y={10} width={12} height={7} rx={2} className="sk-mark" />
      <rect x={7} y={29} width={12} height={7} rx={2} className="sk-line" />
      <rect x={25} y={29} width={12} height={7} rx={2} className="sk-line" />
    </Panel>
  ),
  skim: (
    <>
      <Lines x={20} y={8} widths={[40, 38, 40, 32, 40, 36]} />
      <Lines x={20} y={14} widths={[38]} mark />
      <Lines x={20} y={32} widths={[40]} mark />
      <path d="M13 15 C5 20 5 28 12 32 M9 32 L13 33 L13 28" className="sk-stroke" />
    </>
  ),
  quotes: (
    <Panel>
      <Lines x={14} y={11} widths={[22, 18]} />
      <Lines x={14} y={28} widths={[22, 14]} />
      <rect x={9} y={10} width={2} height={10} rx={1} className="sk-mark" />
      <rect x={9} y={27} width={2} height={10} rx={1} className="sk-mark" />
    </Panel>
  ),
  glossary: (
    <Panel>
      <Lines x={9} y={10} widths={[12]} mark />
      <Lines x={9} y={15} widths={[26]} />
      <Lines x={9} y={23} widths={[9]} mark />
      <Lines x={9} y={28} widths={[24]} />
      <Lines x={9} y={36} widths={[14]} mark />
      <rect x={56} y={23} width={11} height={1.5} className="sk-mark" />
    </Panel>
  ),
  faq: (
    <Panel>
      <text x={8} y={19} className="sk-text">?</text>
      <text x={8} y={35} className="sk-text">?</text>
      <Lines x={17} y={12} widths={[19, 13]} />
      <Lines x={17} y={28} widths={[19, 15]} />
    </Panel>
  ),
  explanations: (
    <Panel>
      <rect x={8} y={13} width={28} height={20} rx={2} className="sk-wash" />
      <Lines x={12} y={17} widths={[20, 18, 12]} mark />
      <path d="M36 23 L47 21" className="sk-stroke" />
    </Panel>
  ),
  ideas: (
    <Panel>
      <circle cx={11} cy={13} r={2} className="sk-mark" />
      <circle cx={11} cy={24} r={2} className="sk-mark" />
      <circle cx={11} cy={35} r={2} className="sk-mark" />
      <Lines x={17} y={12} widths={[19, 16, 18]} gap={11} />
    </Panel>
  ),
  timeline: (
    <Panel>
      <path d="M12 9 L12 39" className="sk-stroke" />
      <circle cx={12} cy={13} r={2.5} className="sk-mark" />
      <circle cx={12} cy={24} r={2.5} className="sk-mark" />
      <circle cx={12} cy={35} r={2.5} className="sk-mark" />
      <Lines x={19} y={12} widths={[17, 13, 16]} gap={11} />
    </Panel>
  ),
  referee: (
    <Panel>
      <path d="M8 13 L10 15 L14 10 M8 25 L10 27 L14 22" className="sk-stroke" />
      <rect x={8} y={33} width={5} height={5} rx={1} className="sk-panel" />
      <Lines x={18} y={12} widths={[18, 15, 17]} gap={12} />
    </Panel>
  ),
  sources: (
    <Panel>
      <text x={7} y={16} className="sk-text sk-text-small">1</text>
      <text x={7} y={27} className="sk-text sk-text-small">2</text>
      <text x={7} y={38} className="sk-text sk-text-small">3</text>
      <Lines x={14} y={12} widths={[22, 19, 21]} gap={11} />
    </Panel>
  ),
  search: (
    <Panel>
      <rect x={7} y={9} width={30} height={8} rx={2} className="sk-panel" />
      <Lines x={11} y={12} widths={[12]} mark />
      <Lines x={9} y={24} widths={[26, 22, 25]} />
      <rect x={47} y={18.5} width={20} height={5} rx={1} className="sk-wash" />
      <rect x={52} y={30.5} width={20} height={5} rx={1} className="sk-wash" />
    </Panel>
  ),
  chat: (
    <Panel>
      <rect x={15} y={9} width={21} height={8} rx={3} className="sk-wash" />
      <Lines x={9} y={23} widths={[24, 26, 16]} />
    </Panel>
  ),
  learn: (
    <Panel>
      <text x={8} y={18} className="sk-text">?</text>
      <Lines x={17} y={13} widths={[18]} />
      <rect x={9} y={24} width={26} height={6} rx={2} className="sk-panel" />
      <rect x={9} y={33} width={26} height={6} rx={2} className="sk-wash" />
    </Panel>
  ),
  marginalia: (
    <>
      <Lines x={8} y={8} widths={[36, 34, 36, 28, 36, 32]} />
      <Lines x={54} y={8} widths={[18, 13]} gap={5} mark />
      <Lines x={54} y={27} widths={[16, 18]} gap={5} mark />
    </>
  ),
};

export function ModeSketch({ mode }: { mode: Mode }) {
  return (
    <svg viewBox="0 0 80 48" className="mode-sketch" aria-hidden="true" focusable="false">
      {DRAWN[mode]}
    </svg>
  );
}

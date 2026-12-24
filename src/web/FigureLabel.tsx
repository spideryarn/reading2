/**
 * **A figure named on a row**: the kind's icon, then the author's caption in
 * the author's face, or our *"Figure 2"* in ours when it has none. One
 * component for Skim's Figures walk, a figure stop on Skim's route, and
 * Structure's Figures list. The rules are `.fig-label*` in structure-mode.css,
 * beside `.fig-mark`'s.
 *
 * The icon says the kind for the eye; a caption need not, so a screen reader is
 * told (plan 261017d).
 */
import { type Figure, FIGURE_NOUN, type FigureKind, figureName } from "../figures.js";
import { FIGURE_ICON } from "./FigureMark.js";
import { type Voice, voiceClass } from "./voice.js";

/** A figure's words: its caption, the author's, else its name, ours. */
export function figureLabel(figure: Figure): { text: string; voice: Voice } {
  return figure.caption ? { text: figure.caption, voice: "author" } : { text: figureName(figure), voice: "ui" };
}

export function FigureLabel({
  kind,
  text,
  voice,
  captioned,
}: {
  kind: FigureKind;
  text: string;
  voice: Voice;
  /** Whether `text` is a caption, which may not say what kind of thing it captions. */
  captioned: boolean;
}) {
  const Icon = FIGURE_ICON[kind];
  return (
    <span className="fig-label">
      <Icon size={14} aria-hidden="true" className="fig-label-icon" />
      {captioned && <span className="sr-only">{FIGURE_NOUN[kind]}: </span>}
      <span className={`fig-label-text ${voiceClass(voice)}`}>{text}</span>
    </span>
  );
}

/**
 * **A section path, outermost first**: *Methods › Participants*. Drawn by both
 * of Skim's walks (SkimPanel.tsx, modes/skim/FiguresWalk.tsx) and over each
 * group in Structure's Figures list (StructureFigures.tsx).
 */
import { Fragment } from "react";
import { type Voice, voiceClass } from "./voice.js";

/** One title on a row's section path, and whose words it is — tree.ts § `titleVoice`. */
export interface PlaceStep {
  title: string;
  voice: Voice;
}

/** A path as one line of text: what a screen reader hears, and what "same place as the row above" compares. */
export function placeText(place: readonly PlaceStep[]): string {
  return place.map((step) => step.title).join(" › ");
}

/** Each title in its own voice and the › between them ours. */
export function PlaceSteps({ place }: { place: readonly PlaceStep[] }) {
  return place.map((step, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed ancestry, outermost first; position is its identity.
    <Fragment key={i}>
      {i > 0 && " › "}
      <span className={voiceClass(step.voice)}>{step.title}</span>
    </Fragment>
  ));
}

/**
 * **Text size, bigger and smaller, as the command bar names them** — the words
 * of the bar's *Bigger text* and *Smaller text* rows, and what Enter does. Greg, 2026-12-20
 * (spya-s05wxp):
 *
 * > A way to increase/decrease the font size in the reader app, accessible
 * > from command bar
 *
 * A second door to the one setting, as the Appearance rows are
 * (appearance-commands.ts): the press is `setComfort` (reading-comfort.ts), the
 * function /profile's Text size radios call, and it moves one place along that
 * control's own list of sizes.
 *
 * **A step leaves the bar open**, unlike an Appearance row, so a second Enter
 * takes a second step. The sentence under the box names the new size, or says
 * there is no further to go.
 *
 * docs/plans/261224c-text-size-commands-in-the-command-bar.md.
 */
import { APPEARANCE_NOT_SAVED } from "./appearance-commands.js";
import type { ActionOutcome, Command } from "./command-match.js";
import { TEXT_SIZE, TEXT_SIZE_LABEL, type TextSize } from "./reading-comfort.js";

type Direction = "bigger" | "smaller";

/* What both answer to, so `font size` lists the pair rather than half of it.
   *Text size* is /profile's name for the setting and only a nickname here: a
   label starting with *Text* would take `text` from Plain, whose nickname it is
   (tests/command-match-mode-aliases.test.ts). */
const SHARED = ["text size", "font size", "zoom", "text zoom", "type size"];

const WORDS: Record<
  Direction,
  { readonly label: string; readonly description: string; readonly aliases: readonly string[]; readonly atTheEnd: string }
> = {
  bigger: {
    label: "Bigger text",
    description: "Make all the text one step bigger on this device.",
    aliases: [
      "bigger font",
      "larger text",
      "larger font",
      "increase text size",
      "increase font size",
      "make the text bigger",
      "zoom in",
      ...SHARED,
    ],
    atTheEnd: "That is the largest size.",
  },
  smaller: {
    label: "Smaller text",
    description: "Make all the text one step smaller on this device.",
    aliases: [
      "smaller font",
      "decrease text size",
      "decrease font size",
      "reduce text size",
      "reduce font size",
      "make the text smaller",
      "zoom out",
      ...SHARED,
    ],
    atTheEnd: "That is the smallest size.",
  },
};

/** The next size that way, or `undefined` at the end of the list, which runs from smallest to largest. */
function stepFrom(current: TextSize, direction: Direction): TextSize | undefined {
  return TEXT_SIZE.values[TEXT_SIZE.values.indexOf(current) + (direction === "bigger" ? 1 : -1)];
}

/**
 * **The two rows, for the size in force.** `set` saves, repaints at once, and
 * answers whether the save reached the device.
 *
 * Both are always offered, at either end too, so `bigger` at the largest size
 * gets an answer rather than *No command matches.* The size in force is the
 * row's `marker`, not part of its description (command-match.ts §
 * `CommandWords.marker` says why). `typedOnly` and `opensOnly: false` for
 * appearance-commands.ts's reasons.
 */
export function textSizeRows(current: TextSize, set: (size: TextSize) => boolean): readonly Command[] {
  return (["bigger", "smaller"] as const).map((direction): Command => {
    const { label, description, aliases, atTheEnd } = WORDS[direction];
    return {
      kind: "action",
      id: `text-size-${direction}`,
      label,
      description,
      marker: `now ${TEXT_SIZE_LABEL[current]}`,
      aliases,
      generates: false,
      typedOnly: true,
      opensOnly: false,
      run: (): ActionOutcome => {
        const next = stepFrom(current, direction);
        if (next === undefined) return { kind: "stay", message: atTheEnd };
        const saved = set(next);
        const now = `Text size: ${TEXT_SIZE_LABEL[next]}.`;
        return { kind: "stay", message: saved ? now : `${now} ${APPEARANCE_NOT_SAVED}` };
      },
    };
  });
}

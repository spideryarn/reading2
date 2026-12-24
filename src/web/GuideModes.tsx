/**
 * **A mode as a big button in the guide's greeting** — a sketch of it, its
 * icon and name as the bottom bar has them, and one line on when to use it.
 *
 * > Perhaps it can also offer nice big clickable buttons (with icons and
 * > tooltips) that point to a few of the main modes, e.g. Structure, Summary.
 * >
 * > — Greg, 2026-11-22, `spya-byavx3`
 *
 * **No words of its own but one tag.** The headline is `MODE_DOES`, the line
 * Help's *Reach for it when…* (`MODE_WHEN`), the tooltip the catalogue's two
 * halves, the name `MODE_LABEL`, the icon `MODE_ICON`: change a mode there and
 * this follows.
 *
 * **The press is a chip's press.** The token is the one a guide's own `mode`
 * step uses, so `chipFor` decides, at the draw and again at the press, whether
 * this reader can open it here; a mode it refuses draws nothing. Drawing one
 * starts nothing.
 *
 * *Can take a minute* is what the bar and the chips mark `generates`: the same
 * fact (`ModeTarget.generates`), in a newcomer's words. No reader in the rounds
 * could say what *generates* meant, and two took it for a charge
 * (docs/investigations/261224a). Not *AI-written*, which was tried: it is false
 * of Quotes, whose words are the author's.
 * Plan docs/plans/261224b-first-open-guide-modes-as-buttons-and-a-tour.md.
 */
import { useRef, useState } from "react";
import { MODE_CATALOG } from "../mode-catalog.js";
import type { Mode } from "../modes.js";
import { MODE_LABEL } from "../title-text.js";
import { chipFor, type ChatChip } from "./chat-commands.js";
import { useChatCommands } from "./CommandChip.js";
import { type CommandExecutor, formatProposalToken, NOT_HERE, runProposal } from "./command-proposal.js";
import { MODE_DOES, MODE_WHEN } from "./help/help-mode-when.js";
import { MODE_ICON } from "./mode-icons.js";
import { ModeSketch } from "./mode-sketches.js";
import { ControlTip, Tooltip, TooltipGroup } from "./Tooltip.js";

/** On a card whose mode may start work when it is opened. */
export const CAN_WAIT = "can take a minute";

const NO_BLOCKS: ReadonlyMap<string, string> = new Map();

/** The chip a press on this mode would run, or `null` where it cannot be opened. */
function modeChip(mode: Mode, commands: CommandExecutor): ChatChip | null {
  return chipFor(formatProposalToken({ id: "mode", key: `mode:${mode}` }), commands, NO_BLOCKS);
}

/** `modes`, less any this reader cannot open here now. */
export function useOpenableModes(modes: readonly Mode[]): readonly Mode[] {
  const commands = useChatCommands();
  return commands === null ? [] : modes.filter((mode) => modeChip(mode, commands) !== null);
}

/**
 * `cards`: the greeting's four, a headline and a name, because the sentence was
 * the part every reader skipped. `list`: the tour's rows, with the sentence.
 */
export function ModeCards({ modes, as = "cards" }: { modes: readonly Mode[]; as?: "cards" | "list" }) {
  const commands = useChatCommands();
  const shown = useOpenableModes(modes);
  if (commands === null || shown.length === 0) return null;
  return (
    <TooltipGroup delay={{ open: 300, close: 120 }} timeoutMs={400}>
      <ul className={as === "list" ? "guide-modes guide-modes-list" : "guide-modes"}>
        {shown.map((mode) => (
          <li key={mode}>
            <ModeCard mode={mode} commands={commands} says={as === "list"} />
          </li>
        ))}
      </ul>
    </TooltipGroup>
  );
}

function ModeCard({ mode, commands, says }: { mode: Mode; commands: CommandExecutor; says: boolean }) {
  const [said, setSaid] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const Icon = MODE_ICON[mode];
  const chip = modeChip(mode, commands);
  if (chip === null) return null;
  const press = async () => {
    if (inFlight.current) return;
    /* Asked again now, not remembered from the draw (CommandChip.tsx § `press`). */
    const now = modeChip(mode, commands);
    if (!now?.enabled) return setSaid(NOT_HERE);
    inFlight.current = true;
    try {
      const outcome = runProposal(commands.runners, now.proposal);
      if (outcome === null) return setSaid(NOT_HERE);
      if (outcome instanceof Promise) setPending(true);
      const settled = await outcome;
      setSaid(settled.kind === "stay" ? settled.message : null);
    } catch {
      setSaid("That mode didn’t open. Please try again.");
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  };
  const { description, how } = MODE_CATALOG[mode];
  return (
    <>
      <Tooltip placement="top" content={<ControlTip head={MODE_LABEL[mode]} what={description} how={how} />}>
        <button type="button" className="guide-mode" disabled={!chip.enabled || pending} aria-busy={pending} onClick={press}>
          <ModeSketch mode={mode} />
          <span className="guide-mode-words">
            <span className="guide-mode-does">{MODE_DOES[mode]}</span>
            <span className="guide-mode-name">
              <Icon size={13} aria-hidden="true" />
              {MODE_LABEL[mode]}
              {chip.target?.generates && <span className="guide-mode-wait">{CAN_WAIT}</span>}
            </span>
            {says && <span className="guide-mode-when">When {MODE_WHEN[mode]}.</span>}
          </span>
        </button>
      </Tooltip>
      {(pending || said !== null) && (
        <span className="cmd-chip-said" role="status">
          {pending ? "Opening…" : said}
        </span>
      )}
    </>
  );
}

/**
 * v0.2 of the fleet dashboard: putting a keystroke into somebody's session.
 *
 * THIS IS THE ONLY PART OF THE DASHBOARD THAT CAN DO HARM, and it is mostly
 * guards. Everything else here reads. Direction and the measured constraints:
 * docs/project/overseer-direction.md § Constraints already established, and
 * docs/reusable/agent-fleet-dashboard.md § "Talking to a session", which is the
 * same story with the day it cost attached.
 *
 * WHAT IS SETTLED, AND IS NOT REOPENED HERE:
 *
 *  - **`tmux send-keys` is the channel.** It is the only one proven: `Down` then
 *    `Enter` answered a real trust dialog on 2026-09-07.
 *  - **The Claude inbox socket does not deliver from an outside process.** That
 *    claim was retracted the same day — the socket accepts the connection and
 *    returns no error whether the token is right, wrong or absent, and nothing
 *    arrives. Nothing in this file may grow a second channel on it.
 *  - **A Codex batch job cannot receive a keystroke at all**, and **a bare shell
 *    would EXECUTE the text**. Both of those are now stated once, as data, in
 *    `HARNESS_CAPABILITIES` in `tools/overseer/harness.ts` — which harness can
 *    be sent prose, which can be sent a dialog answer, which can only be
 *    watched, and the sentence to show a reader for every refusal. **That table
 *    is the owner of those facts; this file must not restate them.** The
 *    refusal `verifyTarget` returns for a non-Claude pane is still written out
 *    inline below rather than read from the table — that wiring is deliberately
 *    held until `fleet-approval-binding`'s restructure of this file lands, by
 *    agreement with that session and with `claude-agents-dashboard`, because a
 *    sentence swap is not worth a merge conflict in the middle of somebody
 *    else's diff. Nothing behavioural is waiting on it.
 *
 * SO EVERY ENTRY POINT REFUSES RATHER THAN DEGRADES. Each returns
 * `{ok:true,…} | {ok:false, reason}`, never throws a refusal away, and never
 * takes the second-best action when the first is unavailable. A dashboard that
 * says "sent" and did nothing is worse than one that says "no": the reader of a
 * "sent" goes away.
 *
 * THE FAILURE THIS FILE IS DESIGNED AGAINST is not "the keystroke did not
 * arrive". It is **the right text delivered to the wrong session**. A pane
 * outlives the agent that was in it, tmux ids come round again when the server
 * restarts, `respawn-pane` reuses a pane id for a new process, and pids are
 * recycled by the kernel within days. So a target is not an address, it is an
 * address PLUS an expectation, and both halves are re-checked against live tmux
 * and the live process table in the moment before the keys go out. See
 * `verifyTarget` for what is compared and `KNOWN GAPS` at the bottom of this
 * comment for what that still cannot cover.
 *
 * NO IMPORT SIDE EFFECTS. Nothing at module scope runs a command; `realIo()` is
 * a function, and the default is built per call. Importing this file from a test
 * must not touch tmux — the same rule status.ts and page.ts are written to.
 *
 * KNOWN GAPS, stated here rather than discovered later:
 *
 *  - **A window remains between the last check and the send.** tmux has no
 *    compare-and-send, so there is no way to close it. It is milliseconds — the
 *    last check in every entry point here is now the one adjacent to the send,
 *    which is what Sol's F4 was about — and the realistic race is not the clock
 *    but another person or agent answering the same dialog from the terminal.
 *  - **THE ANCESTRY AND THE ARGV ARE TWO OBSERVATIONS AND NOTHING BINDS THEM TO
 *    ONE PROCESS GENERATION.** `verifyTarget` reads the parent table from `ps`,
 *    filters candidates against that snapshot, and then reads each survivor's
 *    *current* `/proc/<pid>/cmdline`. If a pid exited and were recycled in
 *    between, stale ancestry would say "under this pane" while fresh argv said
 *    "session A", and the two halves would be about different processes. GPT
 *    Sol's STEER-P0-02, **weighed and deliberately not fixed** — which is a
 *    judgement, so here is the domain it was made in rather than a claim that
 *    it cannot happen:
 *
 *    Measured on this box, 2026-09-08: `pid_max` is 4,194,304 and 3,842
 *    processes were forked in 60 seconds (64/s) at an ordinary load, so the pid
 *    space wraps about every **18 hours**. The gap between the two reads is one
 *    `execFileSync` plus a `readFileSync` — sub-millisecond to a few ms — so a
 *    specific candidate pid being reissued inside it is order 1e-8, and the
 *    process that got it would ALSO have to be a `claude` carrying this exact
 *    conversation's uuid for the splice to grant anything. That arithmetic is
 *    about THIS box: a kernel back on the old 32,768 default would wrap in
 *    minutes rather than hours, and the number moves by three orders of
 *    magnitude (still not milliseconds).
 *
 *    The fix that would close it is `/proc/<pid>/stat`'s start time (field 22)
 *    read beside the argv and compared against a start time carried in the
 *    ancestry snapshot (`ps -o pid=,ppid=,lstart=`), so both observations name
 *    the same generation. Not built, for three reasons and the third is the
 *    deciding one. It widens `SteerIo`'s process-table contract for a race
 *    nobody has seen. It would not actually be complete — the ancestry WALK
 *    reads each parent from the same snapshot, so a recycled *intermediate* pid
 *    splices the chain just as well, and binding that needs a start time for
 *    every row rather than for the candidates. And the gap above is
 *    structurally the same race, bigger, needing no pid wrap at all, and is
 *    stated here as unclosable and accepted: a partial fix that reads as a
 *    complete one is worse than a paragraph, because the next person stops
 *    looking. If it is ever built, it belongs with a pidfd, not with a second
 *    snapshot.
 *  - **We verify the pane, not the foreground process group.** `send-keys`
 *    delivers to the pane's tty and whichever process group is in front reads
 *    it. On this box `#{pane_current_command}` is `bash` for every Claude
 *    session, and `/proc`'s `tpgid` is no better: measured 2026-09-08 on
 *    `%1999`, `%2085` and `%2166`, Claude, the pane's bash and any child all
 *    sit in ONE process group, so `pgrp` = `sid` = `tpgid` = `pane_pid` for all
 *    of them. If a verified Claude has shelled out to something in the
 *    foreground, our text goes to that instead, and nothing here can see it.
 *    `paneSurface` narrows this and does not close it: see its own comment.
 *
 *    **`verifyTarget` now narrows one case of it and does not close that
 *    either.** GPT Sol's STEER-P0-01: a second, INTERACTIVE claude under the
 *    same pane is a second candidate for the keystrokes, and the screen check
 *    cannot separate them because both draw the same empty input box. Where we
 *    can see one, we refuse (`competing-claude`). What that does not cover is a
 *    competing claude whose argv never mentions this uuid, because the
 *    candidate list comes from `pgrep -f -- <uuid>` and it is not in it — a
 *    plain `claude` somebody started in the pane by hand is the shape. Widening
 *    to *every* descendant of the pane would see those; it was not taken here,
 *    because it means an argv read per descendant on a pane that may have
 *    dozens, to cover a launch nothing in this repo performs. Stated so the
 *    next person weighs it rather than assuming it was covered.
 *
 *    **DO NOT REBUILD THE `~/.claude/sessions/<pid>.json` GUARD.** It was built
 *    on 2026-09-08, against that file's `status` field reading `shell`, on the
 *    assumption that `shell` means a program of Claude's is in front of the
 *    tty. It does not, and the guard was removed the same day. GPT Sol read the
 *    installed Claude Code 2.1.263 binary and found what writes it — the
 *    expression is `_D==="idle"&&ZQr?"shell"`, i.e.
 *    `baseStatus === "idle" && hasUnfinishedLocalBash`, and `local_bash`
 *    includes a BACKGROUNDED task. So `shell` is true of the commonest healthy
 *    state on this box: Claude sitting at an empty prompt, ready to be messaged,
 *    with a dev server or a test run backgrounded behind it.
 *
 *    Two things that mistake cost, both worth keeping. The signal's NAME was
 *    read as its meaning, without checking what produced it — the file is
 *    another application's private state and its vocabulary is not ours. And
 *    the argument for shipping it, *"it can only ever ADD a refusal, so it
 *    cannot break anything"*, is **false**: it cannot cause an unsafe send, but
 *    a long-running background job would have refused every message to that
 *    session indefinitely, and `drain.ts` would have put the same queued item
 *    back on every pass until it aged out. A guard that only refuses can still
 *    destroy availability, and here it would have starved the queue.
 *  - **PANE TEXT IS NOT PROVENANCE.** Everything this file reads off a screen —
 *    the question, its material, the input box — was printed by the very
 *    process we are deciding whether to type at. An agent that prints a
 *    plausible menu, or a plausible input box, produces a capture the parser
 *    accepts. Sol's F6, and it is not fixable by tightening a parser; it is
 *    fixed by a structured source of question identity, or accepted explicitly.
 *  - **We see one screenful.** `capturePane` is `capture-pane -p` with no `-S`,
 *    so a dialog taller than the pane arrives as a fragment. `pane.ts` catches
 *    the common case — Claude Code v2.1.263 draws a dialog's outer border solid
 *    and its inner separators dashed, so a topmost DASHED rule means the
 *    capture starts mid-dialog and the material comes back `unreadable`, which
 *    `sameMaterial` refuses. **That is an observation about one build, not a
 *    promise**: if a future Claude Code draws inner separators solid, a clipped
 *    dialog starts reading as complete and NOTHING GOES RED, because every
 *    fixture here is a frozen capture of the old build. Deliberately not fixed
 *    by capturing scrollback (`-S -N`): Claude Code redraws a dialog on every
 *    frame, so history holds many partial copies of it, and `materialAbove`
 *    would bound the body at a rule belonging to an earlier frame — turning a
 *    refusal into a confident, WRONG body, which is the wrong direction to be
 *    wrong in. The right fix is a `clipped` signal out of `pane.ts` (was the
 *    material's top border the first line of the capture?), not a wider window.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import {
  capturePane,
  type CaptureForm,
  grantsPermission,
  isPaneId,
  paneSurface,
  type OptionKey,
  type PaneDialog,
  type PaneMaterial,
} from "./pane.js";
import { fromProcCmdline, readClaudeCommandLine, type FaithfulCommandLine } from "./claude-argv.js";
import type { FleetStatus } from "./status.js";

/**
 * The dialog arm, which is the only one worth answering.
 *
 * An alias of `pane.ts`'s own name since 2026-09-08 rather than a second
 * `Extract` of the same union: two spellings of one type are two things to keep
 * in step, and `paneSurface` hands this out directly.
 */
export type SeenQuestion = PaneDialog;

/**
 * Where to send, and who we believe is there.
 *
 * THREE IDENTIFIERS, NOT ONE, and each rules out a different substitution:
 *
 *  - `paneId` (`%2108`) is the ADDRESS. tmux's `-t` will happily resolve a
 *    session name instead, and a name is reassigned when a session dies — the
 *    hardest-won rule in overseer-direction.md. `pane.ts`'s `isPaneId` makes
 *    refusing anything else structural rather than a convention.
 *  - `sessionId` (`$1643`) is tmux's own session handle, and it is what the
 *    dashboard row is keyed by. Checking it catches a pane that has been moved
 *    between sessions (`join-pane`, `move-pane` — both keep the pane id) and
 *    catches a stale row built against a previous tmux server, where `%12` and
 *    `$9` come round again together but never in the same pairing.
 *  - `claudeSessionId` is the CONVERSATION, and it is the only one of the three
 *    that survives `gjd-remote resume`. A resumed session is the same pane and
 *    the same tmux session running a different conversation; without this field
 *    a message aimed at what somebody read ten minutes ago lands in whatever is
 *    there now. It is required for that reason, not optional with a fallback.
 *
 * `panePid` stays optional, and the dashboard row does now carry it (`FleetRow`,
 * since 2026-09-08 — tmux is asked for `#{pane_pid}` in the same listing that
 * gives us the pane handle). It catches `respawn-pane`, which keeps the pane id
 * and starts a new process, the one way a pane's contents change identity
 * without the pane id changing. It is optional rather than required because a
 * pid tmux would not tell us must degrade to "no respawn check" rather than
 * making the row unsteerable: every other guard here still applies. Supply it
 * when you have it, which is nearly always.
 */
export type SteerTarget = {
  /** tmux pane handle: `%` and digits. */
  paneId: string;
  /** tmux session handle: `$` and digits. */
  sessionId: string;
  /** The `claude --session-id` uuid expected to be running in that pane. */
  claudeSessionId: string;
  /** `#{pane_pid}` as the caller last saw it. Verified when present. */
  panePid?: number;
};

/**
 * Why we did not send.
 *
 * A code AND a sentence: the code is for a caller deciding what to do (retry
 * after a refresh, or stop), the sentence is for the person reading the page,
 * who needs to know whether the box is broken or their view is stale.
 */
export type RefusalCode =
  /** The target is not shaped like an address at all. A bug in the caller. */
  | "bad-target"
  /** The status the caller derived says this is not a Claude session at a pane. */
  | "declared-not-steerable"
  /** The message is empty, or holds bytes that are keystrokes rather than text. */
  | "bad-text"
  /** tmux or the process table could not be asked, so nothing can be believed. */
  | "box-unreadable"
  /** The pane is not there any more. */
  | "pane-gone"
  /** The pane is there and is not the one we were promised. */
  | "wrong-pane"
  /** The pane is scrolled back into copy mode, where keys are editor commands. */
  | "pane-in-copy-mode"
  /** No live `claude --session-id <expected>` under that pane. */
  | "no-claude-in-pane"
  /**
   * The conversation we were promised IS under that pane — and so is a second,
   * interactive `claude` that is a different conversation, or one whose command
   * line we could not read.
   *
   * GPT Sol's STEER-P0-01. `send-keys` addresses a PANE, not a process, and
   * whichever process group is in front reads it — which this file cannot
   * determine (the header's second KNOWN GAP). With two Claudes under one pane
   * we have no way to say which of them the keystrokes reach, and the screen
   * check cannot tell us: both draw the same empty input box. So the honest
   * answer is to refuse, and it is not a claim that anything is broken.
   *
   * Its own code rather than `no-claude-in-pane`, because the remedy is
   * different in kind: the session is alive and well and a person can talk to
   * it at the terminal; what is missing is our ability to say where a keystroke
   * would land.
   */
  | "competing-claude"
  /**
   * A `claude` is under that pane and WE COULD NOT READ ITS COMMAND LINE — an
   * unknown flag, a flag missing its value. **This is a claim about our parser,
   * not about the fleet**, and it is its own code for exactly that reason:
   * collapsing it into `no-claude-in-pane` tells a person their session is gone
   * when what happened is that `claude` grew a flag we do not know. GPT Sol's
   * P1-2 on docs/plans/260908h. The sentence names the flag, because
   * `claude-argv.ts` puts it in the reading's `why`.
   */
  | "claude-unreadable"
  /**
   * The claude for this conversation is running under `--print`. It read its
   * prompt once at startup and will never read the tty again, so the text would
   * sit in the pane unread. Headless beats session identity — D5 in
   * docs/plans/260908h's settled table, and the same rule
   * `HARNESS_CAPABILITIES["claude-headless"]` states one level up.
   */
  | "claude-headless"
  /** The pane is not showing Claude Code's input box, so free text is not text. */
  | "not-at-input"
  /** The pane is asking a question, and a message typed at one is an answer to it. */
  | "pane-is-asking"
  /**
   * The input box already has text in it, so a message would be typed onto the
   * END of somebody's and the Enter would submit the concatenation. Astra's
   * A10; proved live on 2026-09-08, when a box holding `DRAFT-ALPHA` took
   * `OMEGA-SENT-BY-DASHBOARD` onto it and the agent answered a user turn
   * neither half of which anybody wrote.
   *
   * **NOT `not-at-input`**, though it is the same family, because the remedy is
   * different and it is the remedy a code is for: `not-at-input` means the
   * screen is the wrong kind of thing and looking again is the move, and this
   * one means the screen is right and the box is busy — wait, or go to the
   * terminal. It is also reached by a session that has never been messaged,
   * whose box holds a greyed hint rather than anybody's text; the two are
   * indistinguishable in a capture and the sentence says so.
   */
  | "input-not-empty"
  /** The pane is no longer asking anything. */
  | "question-gone"
  /** The pane is asking something else, or asking it differently. */
  | "question-changed"
  /**
   * Answering would grant a permission rather than take a turn in a
   * conversation, so the page will not do it. Fable's line, and the only
   * discrimination that lets any of this be switched on: pane text as
   * executable UI is acceptable when execution means *a user turn*, and not
   * when it means *grant a permission*. A forged menu can make you send a digit
   * to an agent that was already misbehaving; it cannot mint an approval.
   */
  | "grants-permission"
  /** The chosen option is not one of the options. */
  | "no-such-option"
  /** tmux refused the send, and NOTHING reached the pane. */
  | "send-failed"
  /** tmux refused partway, so SOME keystrokes reached the pane and the rest did not. */
  | "send-partial"
  /** tmux neither succeeded nor cleanly failed, so we cannot say what arrived. */
  | "send-unknown";

export type Refusal = { code: RefusalCode; why: string };

/**
 * How much of the sequence reached the pane. Sol's F17.
 *
 * **A failed send is not a non-send**, and treating the two the same is how the
 * dashboard told somebody "nothing happened" while their message sat in an
 * agent's input box waiting for the next Enter anybody pressed. The three arms
 * are the three genuinely different things a caller has to say to a person:
 *
 *  - `none` — nothing arrived. Retrying is safe.
 *  - `partial` — something arrived and the sequence did not finish. **The text
 *    may be sitting in the input box unsent.** Retrying appends to it. The only
 *    honest instruction is "go and look at the terminal".
 *  - `unknown` — the first call neither returned nor cleanly failed, which is
 *    what a timeout or a killed child looks like. tmux may have delivered
 *    before it died. Same instruction, less information.
 *
 * It is a required field on every refusal rather than an optional one so that a
 * new refusal path has to state it. `none` is the overwhelmingly common answer
 * — every check in this file refuses before anything is sent — but it is the
 * answer that must be *given*, not the one that is inherited by omission.
 */
export type Delivery = "none" | "partial" | "unknown";

/** What was proved true in the moment before sending. Worth logging. */
export type Verified = {
  paneId: string;
  sessionId: string;
  /** The pane's live process, which is what ancestry was walked from. */
  panePid: number;
  /** The pid of the Claude that answers to `claudeSessionId`. */
  claudePid: number;
};

/**
 * A refusal, plus what it left behind.
 *
 * `sent` IS THE CALLS THAT COMPLETED, not the ones that were planned, and on a
 * refusal it is nearly always empty. Together with `delivery` it is the whole
 * answer to "is the message in their input box?", which is the question a
 * partial send raises and a bare `ok:false` cannot answer.
 *
 * **`sent` CONTAINS THE MESSAGE.** The literal-text call is
 * `send-keys -t %10 -l -- <the whole message>`, so this field is the message,
 * and this module's promise is that the message never reaches a log. It goes
 * back to the client that supplied it, which already has it. **Anything logging
 * this must log `describeSend(sent)` instead** — that is what it is for.
 */
export type SteerFailure = {
  ok: false;
  reason: Refusal;
  delivery: Delivery;
  sent: readonly (readonly string[])[];
};

/**
 * The result. `sent` is the exact argv of every tmux invocation that COMPLETED,
 * in order, because "what did you actually press" is the first question anybody
 * asks about a session that did something surprising, and reconstructing it
 * from prose is guesswork. On the `ok:true` arm that is every call; on the
 * failure arm it is the prefix that got through.
 */
export type SteerResult = { ok: true; verified: Verified; sent: readonly (readonly string[])[] } | SteerFailure;

function no(code: RefusalCode, why: string): SteerFailure {
  return { ok: false, reason: { code, why }, delivery: "none", sent: [] };
}

/** A refusal decided elsewhere — `checkText`, `steerableStatus` — as a failure. */
function refuse(reason: Refusal): SteerFailure {
  return { ok: false, reason, delivery: "none", sent: [] };
}

/**
 * One send, described without its contents, for a log line.
 *
 * The header promises that nothing here logs a word of what people say to their
 * agents, and Sol's F17 found two ways that promise was already broken: Node's
 * child-process error message contains the argv, and `sent` IS the argv. This
 * is the safe rendering — everything after `-l --` becomes a character count —
 * and it exists so that the honest thing and the convenient thing are the same
 * line of code at the call site.
 */
export function describeSend(sent: readonly (readonly string[])[]): string {
  return sent
    .map((call) => {
      const cut = call.indexOf("--");
      if (cut === -1 || !call.includes("-l")) return call.join(" ");
      const chars = call.slice(cut + 1).join(" ").length;
      return `${call.slice(0, cut + 1).join(" ")} <${chars} characters>`;
    })
    .join(" ; ");
}

/* ------------------------------------------------------------------ *
 * Shapes. Checked at runtime because every one of these fields can
 * arrive in a JSON body from a browser, where the TypeScript type is a
 * comment.
 * ------------------------------------------------------------------ */

const SESSION_HANDLE = /^\$\d+$/;
/** Same shape gjd-remote-tmux.ts insists on before it will join to `claude agents`. */
const CLAUDE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function checkTarget(target: SteerTarget): Refusal | null {
  if (!isPaneId(target.paneId)) {
    return { code: "bad-target", why: `'${target.paneId}' is not a tmux pane id` };
  }
  if (!SESSION_HANDLE.test(target.sessionId)) {
    return { code: "bad-target", why: `'${target.sessionId}' is not a tmux session handle` };
  }
  if (!CLAUDE_UUID.test(target.claudeSessionId)) {
    return { code: "bad-target", why: "the expected Claude session id is not a session id" };
  }
  if (target.panePid !== undefined && !(Number.isSafeInteger(target.panePid) && target.panePid > 0)) {
    return { code: "bad-target", why: `'${target.panePid}' is not a pid` };
  }
  return null;
}

/**
 * Which statuses may be steered at all, from what the status pass derived.
 *
 * This is the caller's claim and it is checked FIRST because it is free and
 * because its refusal is the informative one: "that row is a shell" tells the
 * reader why the box is greyed out, where the live check would only say "no
 * Claude in that pane".
 *
 * `waiting` is refused even though it is a Claude session: it means one of our
 * own job scripts is sitting on a `sleep` and Claude is not running yet, so
 * keystrokes would go to the job script's shell. `unknown` is refused because
 * the whole point of that arm is that nobody could determine the state, and the
 * agents call failing turns EVERY Claude row unknown at once.
 *
 * The `never` is load-bearing in the same way `triageRank`'s is: an eighth
 * `SessionState` arm stops compiling here, so somebody decides whether it may be
 * typed into rather than inheriting a yes.
 */
export function steerableStatus(status: FleetStatus): Refusal | null {
  switch (status.kind) {
    case "needs-you":
    case "working":
    case "idle":
      return null;
    case "waiting":
      return { code: "declared-not-steerable", why: "it is parked on a scheduled sleep, not at a Claude prompt" };
    case "no-claude":
      return { code: "declared-not-steerable", why: "its Claude has exited" };
    case "shell":
      return { code: "declared-not-steerable", why: "it is a shell, which would EXECUTE the message" };
    case "unknown":
      return { code: "declared-not-steerable", why: `the box could not say what it is doing: ${status.why}` };
    default: {
      const never: never = status;
      return never;
    }
  }
}

function hasControlChar(text: string): boolean {
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/**
 * Text a person typed, checked for the things that are keystrokes rather than
 * words.
 *
 * **A newline is a submit, not a line break.** Claude Code's input box sends on
 * Enter, so a two-line message delivered literally is two messages, the first of
 * them half a sentence. Refusing is the honest answer; silently joining the
 * lines would change what the person wrote, and sending it anyway would post a
 * fragment.
 *
 * The other control characters are worse and rarer: a literal `\x03` or `\x1b`
 * in the text is Ctrl-C or Escape arriving at the far end. `-l` stops tmux
 * interpreting the NAME "C-c", which is the common case (see `sendMessage`); it
 * does nothing about the byte itself.
 */
export function checkText(text: string): Refusal | null {
  if (text.trim() === "") return { code: "bad-text", why: "the message is empty" };
  if (/[\n\r]/.test(text)) {
    return {
      code: "bad-text",
      why: "the message has more than one line, and each newline would submit it early",
    };
  }
  // C0 and DEL. Written as a code-point loop rather than a character class:
  // a control character in a SOURCE file is a byte grep cannot see and a
  // reviewer cannot read, and this repo has been bitten by writing one.
  // Tab counts: it is Claude Code's amend key, not an indent.
  if (hasControlChar(text)) {
    return { code: "bad-text", why: "the message contains a control character, which is a keystroke" };
  }
  if (text.length > 4000) {
    return { code: "bad-text", why: `the message is ${text.length} characters, and the limit is 4000` };
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * The box, behind an interface, so every refusal above and below can be
 * tested with fabricated strings and no tmux.
 * ------------------------------------------------------------------ */

/**
 * The six things this module needs from the machine, as RAW OUTPUT.
 *
 * Raw rather than parsed on purpose: the parsing is the part that can be wrong
 * about a live box, so it belongs on this side of the seam where a fixture can
 * drive it. A fake that returned already-parsed records would test everything
 * except the code that reads tmux.
 */
export type SteerIo = {
  /** `tmux list-panes -a -F <PANE_FIELDS>`. Throws when tmux cannot be asked. */
  listPanes(): string;
  /**
   * The pane's visible text. Throws when the pane is gone.
   *
   * `form` is required so that each caller says which it reads: `sendMessage`
   * needs `"attributes"` to tell a dim ghost suggestion from a draft, and
   * `answerQuestion` keeps `"text"`, the form the dashboard read the dialog in.
   */
  capture(paneId: string, form: CaptureForm): string;
  /**
   * `pgrep -a -f -- <uuid>`, or "" when nothing matched.
   *
   * A CANDIDATE FINDER AND NOTHING MORE. It is deliberately wider than the
   * question being asked — it matches anything whose command line mentions the
   * uuid at all, an agent grepping for it included — because pgrep prints argv
   * FLATTENED WITH SPACES and a flattened command line cannot be read back into
   * arguments. `cmdline` below is what decides. See `isClaudeForSession`.
   */
  claudeCandidates(claudeSessionId: string): string;
  /** The conversation tmux says this session is on NOW, or null when it says none. */
  conversationOf(tmuxSessionId: string): string | null;
  /** `ps -eo pid=,ppid=`. */
  processParents(): string;
  /**
   * `/proc/<pid>/cmdline` verbatim: the process's argv, NUL-separated.
   *
   * `null` means the process is gone, which is a normal answer between a pgrep
   * and this read and not an error. Anything else throws, because a process
   * table we cannot read is not a process table that says no.
   */
  cmdline(pid: number): string | null;
  /** Runs `tmux <args…>`. Throws when tmux refuses. */
  sendKeys(args: readonly string[]): void;
};

/**
 * The fields, in the order the parser expects.
 *
 * `list-panes -a` TAKES NO TARGET, which is the point: there is no target to get
 * wrong, and it costs one tmux invocation for the whole box rather than one per
 * pane. The same reasoning as `SESSION_FIELDS` in gjd-remote-tmux.ts, where the
 * per-target version silently printed three empty fields for two months.
 */
export const PANE_FIELDS = "#{pane_id}|#{session_id}|#{pane_pid}|#{pane_dead}|#{pane_in_mode}";

export function realIo(): SteerIo {
  const run = (args: readonly string[], cmd = "tmux"): string =>
    execFileSync(cmd, [...args], { encoding: "utf8", timeout: 10_000, maxBuffer: 8 * 1024 * 1024 });
  return {
    listPanes: () => run(["list-panes", "-a", "-F", PANE_FIELDS]),
    capture: (paneId, form) => capturePane(paneId, form),
    claudeCandidates: (claudeSessionId) => {
      try {
        // THE PATTERN IS THE UUID ALONE, not `--session-id <uuid>`. Two reasons,
        // and both are Sol's F3. A pattern that looks like the option pair reads
        // as though it had verified the option pair, and it has not — pgrep
        // matches a regex against argv joined by spaces, where an option and its
        // value are indistinguishable from one argument containing a space. And
        // it would MISS `--session-id=<uuid>`, which is the same request. So
        // this asks the cheap, wide question and `isClaudeForSession` asks the
        // exact one. The uuid is hex and hyphens, so there is no metacharacter.
        //
        // pgrep exits 1 when nothing matched, which execFileSync throws on. That
        // is "no candidates", not "could not look" — the distinction the rest of
        // this area keeps writing comments about — so it is caught HERE and
        // nowhere wider, and any other failure still propagates as unreadable.
        return run(["-a", "-f", "--", claudeSessionId], "pgrep");
      } catch (e) {
        const status = (e as { status?: unknown }).status;
        if (status === 1) return "";
        throw e;
      }
    },
    conversationOf: (tmuxSessionId) => {
      // The whole environment, because asking for one missing variable is an error like any other.
      const prefix = "CLAUDE_SESSION_ID=";
      const line = run(["show-environment", "-t", tmuxSessionId]).split("\n").find((l) => l.startsWith(prefix));
      return line === undefined ? null : line.slice(prefix.length);
    },
    processParents: () => run(["-eo", "pid=,ppid="], "ps"),
    cmdline: (pid) => {
      if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error(`not a pid: ${pid}`);
      try {
        return readFileSync(`/proc/${pid}/cmdline`, "utf8");
      } catch (e) {
        // The process exited between the pgrep and this read. Common, and not a
        // failure: it is simply not the Claude we are looking for any more.
        // ESRCH is what the kernel returns for a pid that is mid-teardown.
        const code = (e as { code?: unknown }).code;
        if (code === "ENOENT" || code === "ESRCH") return null;
        throw e;
      }
    },
    sendKeys: (args) => {
      run(args);
    },
  };
}

/* ------------------------------------------------------------------ *
 * Reading the box.
 * ------------------------------------------------------------------ */

export type PaneRecord = {
  paneId: string;
  sessionId: string;
  panePid: number;
  dead: boolean;
  inMode: boolean;
};

/**
 * `list-panes` output into records, or null if ANY line is not one.
 *
 * STRICT, for the reason `parseSessions` is strict: a listing we half-understand
 * is a listing whose absences we would reason from, and "your pane is not there"
 * is the conclusion a half-parse reaches. One malformed line fails the lot.
 */
export function parsePanes(out: string): PaneRecord[] | null {
  const records: PaneRecord[] = [];
  for (const line of out.split("\n")) {
    if (line.trim() === "") continue;
    const parts = line.split("|");
    if (parts.length !== 5) return null;
    const [paneId, sessionId, pid, dead, inMode] = parts as [string, string, string, string, string];
    if (!isPaneId(paneId)) return null;
    if (!SESSION_HANDLE.test(sessionId)) return null;
    if (!/^\d{1,10}$/.test(pid)) return null;
    if (dead !== "0" && dead !== "1") return null;
    if (inMode !== "0" && inMode !== "1") return null;
    records.push({ paneId, sessionId, panePid: Number(pid), dead: dead === "1", inMode: inMode === "1" });
  }
  return records;
}

/** `ps -eo pid=,ppid=` into child → parent. Null if any line is not two numbers. */
export function parseParents(out: string): Map<number, number> | null {
  const parents = new Map<number, number>();
  for (const line of out.split("\n")) {
    if (line.trim() === "") continue;
    const m = /^\s*(\d{1,10})\s+(\d{1,10})\s*$/.exec(line);
    if (!m) return null;
    parents.set(Number(m[1]), Number(m[2]));
  }
  return parents.size === 0 ? null : parents;
}

/**
 * `pgrep -a -f` output into pids, and DELIBERATELY NOTHING ELSE.
 *
 * This used to decide, and deciding here was Sol's F3. pgrep prints a command
 * line with its arguments joined by spaces, and once they are joined there is
 * no way to get them back: `claude --session-id A` and
 * `claude --session-id B "--session-id A"` are the same text with the same
 * substring in it, and the second one is a DIFFERENT CONVERSATION with the
 * first one's uuid sitting in its initial prompt. gjd-remote puts a launch
 * prompt into argv, so that is not a hypothetical shape.
 *
 * So this function reads pids and forms no opinion. The opinion is
 * `isClaudeForSession`, over real argv from `/proc`. Everything the old version
 * checked here — the substring, argv[0] — is checked there instead, on
 * arguments rather than on a rendering of them. A second, weaker copy of the
 * same test living here would only invite somebody to trust it.
 */
export function candidatePids(pgrepOut: string): number[] {
  const pids: number[] = [];
  for (const line of pgrepOut.split("\n")) {
    const m = /^(\d{1,10}) (.+)$/.exec(line.trim());
    if (!m) continue;
    pids.push(Number(m[1]));
  }
  return pids;
}

/**
 * `argvOf` USED TO LIVE HERE and did the NUL split by hand. It was line for
 * line `claude-argv.ts`'s `fromProcCmdline` minus the fidelity tag — the same
 * split, the same trailing-empty pop, the same reason for keeping an interior
 * empty — so it went on 2026-09-08 rather than being kept as a second copy of
 * one rule. Its edge cases are tested in `tests/fleet-claude-argv.test.ts`.
 *
 * What arrives in its place is a `FaithfulCommandLine`, and that is not
 * cosmetic: `isClaudeForSession` presses Enter in somebody's live terminal, so
 * the compiler refuses to hand it a `ps`-flattened line, where the quoting is
 * already gone and a prompt is indistinguishable from a run of options.
 */

/**
 * Is this argv a live Claude for exactly this conversation, and may it be typed
 * at?
 *
 * THE POINT IS THE WORD "ARGUMENT". The old test asked whether the flattened
 * command line CONTAINED `--session-id <uuid>`, which the initial prompt of a
 * different conversation can satisfy — Sol's F3, and the consequence is a
 * message delivered to the wrong agent, which is the exact failure this whole
 * file exists to prevent. The grammar now lives in `claude-argv.ts`, shared with
 * `tools/overseer/harness.ts` and `tools/overseer/work.ts`, so `claude`'s flag
 * set is stated once instead of three times: argv[0]'s basename must be
 * `claude`, everything after a bare `--` is positional, and a flag whose arity
 * we do not know makes the whole line unreadable rather than being skipped over.
 * docs/plans/260908h.
 *
 * **WHERE THE OPTION REGION ENDS IS THAT MODULE'S QUESTION, NOT THIS ONE'S**,
 * and it is deliberately not restated here. It was measured on 2026-09-08 that
 * real `claude` 2.1.263 reads options AFTER a positional — `claude some-prompt
 * --version` prints the version — so any rule stated in two places would be
 * wrong in one of them the day the module settles it. This file depends on the
 * four arms of the reading, not on how they are computed.
 *
 * **THIS RETURNS FIVE ANSWERS AND NOT A BOOLEAN**, which is GPT Sol's P1-2 and
 * the whole reason the shared reader was worth building. A boolean collapses
 * *we could not read that command line* into *there is no claude here*, and
 * `verifyTarget` then tells a person their session has gone when what actually
 * happened is that `claude` grew a flag we do not know. Fail-closed is not the
 * same as fail-loud; `unreadable` is both, and it carries the flag's name.
 *
 * **The fifth arm arrived the same way, one round later.** `no` was covering
 * *not a `claude` at all* and *a different live conversation* at once, and
 * `verifyTarget` — which is where it matters, because a second conversation may
 * be the one in front of the pane's terminal — could not get the distinction
 * back afterwards. STEER-P0-01, and the same lesson as P1-2: a collapsed answer
 * looks safe until somebody downstream needs the half that was thrown away.
 *
 * The policy this file keeps, over the reading the module hands back:
 *
 *  - **every `--session-id` before the boundary must agree**, and one of them
 *    must be ours. Two that differ is a command line whose meaning depends on
 *    which one the CLI's parser keeps, and guessing "the first" would answer yes
 *    to `--session-id <ours> --session-id <theirs>`, which is a message
 *    delivered to `theirs`. Two IDENTICAL ids are accepted — whichever the CLI
 *    keeps, it is the same conversation, so there is nothing to guess. D2 in
 *    docs/plans/260908h's settled table; this file used to refuse those too.
 *  - **`--print` beats session identity.** A headless run read its prompt once
 *    and will never look at the tty again, so a message would sit in the pane
 *    unread. This file never looked at `--print` before, and what kept that safe
 *    was a downstream screen check that was not written to defend it. D5.
 *
 * What this still cannot see: which conversation that process is *serving* now.
 * argv is fixed at exec, and `/resume` inside a running Claude changes the
 * conversation without changing a byte of it. That is a gap in the model, not
 * in this function, and it is the reason `claudeSessionId` is re-read from tmux
 * rather than trusted from the page.
 */
export type ClaudeForSession =
  /** A live, interactive `claude` for exactly this conversation. */
  | { match: "yes" }
  /**
   * NOTHING A KEYSTROKE IN THIS PANE COULD REACH. Not a `claude` at all (the
   * gjd-remote job shell, a `grep` that mentions the uuid), a `claude`
   * subcommand that prints and exits, or a `claude` for some other conversation
   * running under `--print` — which read its prompt at exec and never looks at
   * a terminal. A fact about the process, and the arm that lets the caller send
   * anyway.
   *
   * **THIS ARM USED TO MEAN MORE THAN IT DOES NOW, and that was Sol's
   * STEER-P0-01.** It also covered *a different live conversation*, which is
   * the one thing here that CAN be sitting in front of that tty — so the caller
   * had no way to tell "a wrapper script" from "somebody else's Claude", and
   * accepted our own pid while a second Claude owned the terminal. See
   * `other-claude`.
   */
  | { match: "no" }
  /** This conversation's claude, under `--print`. Nothing typed at it is read. */
  | { match: "headless" }
  /**
   * A live, interactive `claude` that is NOT this conversation.
   *
   * It reads a terminal, it is a descendant of the pane we are about to type
   * into, and `send-keys` goes to whichever process group is in front — which
   * this file cannot determine (see the header's second KNOWN GAP). So its
   * presence is a reason to refuse even when the conversation we WERE promised
   * is also there: "the right text delivered to the wrong session" is the
   * failure this file exists to prevent, and a second Claude is the shape of it.
   *
   * A different id, two ids that differ, or no id at all all land here: each is
   * a conversation that is not the one we were asked for.
   */
  | { match: "other-claude"; why: string }
  /** We could not read the command line. A fact about OUR PARSER, and `why` names it. */
  | { match: "unreadable"; why: string };

export function isClaudeForSession(line: FaithfulCommandLine, claudeSessionId: string): ClaudeForSession {
  const reading = readClaudeCommandLine(line);
  switch (reading.kind) {
    case "not-claude":
      return { match: "no" };
    // `claude agents` is a command, not a conversation. Nothing is listening,
    // and it carries no session id, so it can never be ours. NOT `other-claude`
    // for the same reason: `subcommand`'s own doc in claude-argv.ts is *a
    // command, not a session; nothing may be typed at it*, so it is not a
    // competing owner of the terminal either.
    case "subcommand":
      return { match: "no" };
    case "unreadable":
      return { match: "unreadable", why: reading.why };
    case "session": {
      // A SET OVER EVERY OCCURRENCE, not the first and not the count. `A A` is
      // one conversation; `A A B` is not, and a rule that looked at the first
      // two would let that through in the granting direction.
      const distinct = new Set(reading.sessionIds);
      const ours = distinct.size === 1 && distinct.has(claudeSessionId);

      // **HEADLESS IS CHECKED BEFORE IDENTITY, and it has to be**: a `--print`
      // run never reads a tty, whosever conversation it is, so it can neither
      // be steered nor steal a keystroke. That is what keeps this refusal
      // affordable — `scripts/run-claude.ts` spawns exactly this as a CHILD of
      // the session that dispatched it, routinely quoting the dispatcher's own
      // uuid in the prompt, so every delegating session has one of these under
      // its pane for the length of the sub-run.
      if (reading.headless) return ours ? { match: "headless" } : { match: "no" };

      if (ours) return { match: "yes" };
      const ids = [...distinct];
      return {
        match: "other-claude",
        why:
          ids.length === 0
            ? "an interactive `claude` carrying no --session-id at all"
            : `an interactive \`claude\` carrying --session-id ${ids.join(", ")}`,
      };
    }
    default: {
      const never: never = reading;
      throw new Error(`unhandled claude reading ${JSON.stringify(never)}`);
    }
  }
}

/**
 * Is `pid` a descendant of `ancestor` (or the same process)?
 *
 * Bounded at 32 hops and stops on a pid it has already seen, because a process
 * table read one line at a time can contain a cycle that did not exist at any
 * instant, and an unbounded walk over it hangs the request. Same bound and same
 * reason as the walk in `buildSessionScript`.
 */
export function descendsFrom(pid: number, ancestor: number, parents: ReadonlyMap<number, number>): boolean {
  let cur = pid;
  const seen = new Set<number>();
  for (let hops = 0; hops < 32; hops++) {
    if (cur === ancestor) return true;
    if (seen.has(cur)) return false;
    seen.add(cur);
    const next = parents.get(cur);
    if (next === undefined || next <= 1) return false;
    cur = next;
  }
  return false;
}

/**
 * WHAT EVERY CANDIDATE UNDER THE PANE TURNED OUT TO BE.
 *
 * The loop used to stop at its first `yes` and keep three loose locals for the
 * rest. It cannot stop any more — STEER-P0-01 is a candidate that only the
 * OTHER side of a `yes` can see — so what it gathers is named, and each field
 * says what it licenses. Everything here is "the first one seen", because these
 * fields decide a sentence rather than an action; the pids are for the log and
 * for the sentence.
 */
type PaneCandidates = {
  /** A live, interactive claude for the conversation we were promised. */
  ours: number | undefined;
  /** Our conversation, under `--print`. It is not listening; D5. */
  headless: number | undefined;
  /** A different live conversation, which may be the one in front of the tty. */
  competitor: { pid: number; why: string } | undefined;
  /** A claude whose command line our own parser could not read. */
  unreadable: { pid: number; why: string } | undefined;
};

/**
 * Read the argv of every candidate under the pane, and say what each one was.
 *
 * **IT DOES NOT STOP AT A `yes`.** It used to, and that was GPT Sol's
 * STEER-P0-01: the pane holds our Claude A, A has started a Claude B whose
 * prompt quotes A's uuid (so pgrep returns both), and whichever of them the loop
 * met first decided the answer. With A first it accepted and never looked —
 * while B was the one in front of the terminal, showing an ordinary empty input
 * box that the screen check happily approves. Reading them all costs one
 * `/proc` read per candidate, on a list the ancestry filter has already cut to
 * this pane; stopping early bought nothing and hid the one fact worth having.
 *
 * THROWS rather than refusing, because "a process table we cannot read" is the
 * caller's `box-unreadable` and not a verdict about anybody's session.
 */
function readCandidates(underPane: readonly number[], claudeSessionId: string, io: SteerIo): PaneCandidates {
  const found: PaneCandidates = { ours: undefined, headless: undefined, competitor: undefined, unreadable: undefined };
  for (const pid of underPane) {
    const raw = io.cmdline(pid);
    // null is "it exited between the pgrep and now", which is a no rather than a
    // failure. Every other reason to be unable to read an argv is a box we
    // cannot believe, and is thrown.
    if (raw === null) continue;
    const verdict = isClaudeForSession(fromProcCmdline(raw), claudeSessionId);
    // FIRST OF EACH KIND, not last, so the answer does not depend on pid order —
    // which is the property the old `break` failed to have.
    if (verdict.match === "yes" && found.ours === undefined) found.ours = pid;
    if (verdict.match === "headless" && found.headless === undefined) found.headless = pid;
    if (verdict.match === "other-claude" && found.competitor === undefined) {
      found.competitor = { pid, why: verdict.why };
    }
    if (verdict.match === "unreadable" && found.unreadable === undefined) {
      found.unreadable = { pid, why: verdict.why };
    }
  }
  return found;
}

/**
 * The pane holds our conversation AND something else that may be in front of
 * the terminal — or it does not, and we may send.
 *
 * `null` IS THE ONLY THING THAT LETS A KEYSTROKE OUT of `verifyTarget`, which
 * is why it is a function returning a refusal rather than two `if`s in the
 * caller: both reasons to refuse a pane that *does* contain our session live
 * here, together, and adding a third is an edit to one place.
 *
 * The unreadable arm refuses too, and that is deliberate rather than
 * over-caution: an argv our parser cannot read may be a second interactive
 * Claude, and this function's whole question is whether anything else could be
 * reading that tty. It is `claude-unreadable` rather than `competing-claude`
 * because the honest sentence names our parser — the same distinction P1-2
 * bought below.
 */
function contendedPane(target: SteerTarget, found: PaneCandidates): SteerFailure | null {
  if (found.competitor !== undefined) {
    return no(
      "competing-claude",
      `pane ${target.paneId} holds session ${target.claudeSessionId} AND a second live claude` +
        ` (pid ${found.competitor.pid}, ${found.competitor.why}). A keystroke goes to the pane, not` +
        ` to a process, so which of them would read it cannot be determined from here`,
    );
  }
  if (found.unreadable !== undefined) {
    return no(
      "claude-unreadable",
      `pane ${target.paneId} holds session ${target.claudeSessionId} AND another claude` +
        ` (pid ${found.unreadable.pid}) whose command line this cannot read, so whether it too is` +
        ` reading that terminal is unknown: ${found.unreadable.why}`,
    );
  }
  return null;
}

/**
 * No claude under this pane that we may type at — and WHICH of the three that
 * is, because they are three different things to tell a person.
 *
 * **THE ORDER IS THE ORDER OF HOW MUCH EACH ONE KNOWS**, and it is not
 * arbitrary. A headless claude carrying this exact conversation's id is a
 * positive identification of what is in the pane. An unreadable command line is
 * our parser saying it cannot tell — a claim about US, and reporting it as
 * `no-claude-in-pane` would be a false claim about the fleet (GPT Sol's P1-2).
 * "Nothing here" is what is left when neither of those was seen.
 *
 * All three refuse and nothing is ever sent, so the difference is only the
 * sentence — but the sentence is the product. Split out of `verifyTarget`
 * because it is three branches that answer one question and the caller has
 * fifteen of its own.
 */
function noUsableClaude(target: SteerTarget, found: PaneCandidates, instead: string | null): SteerFailure {
  const headlessPid = found.headless;
  const unreadable = found.unreadable?.why;
  if (headlessPid !== undefined) {
    return no(
      "claude-headless",
      `the claude for session ${target.claudeSessionId} under pane ${target.paneId} is running with` +
        ` \`--print\`: it read its prompt once at startup and never reads the terminal again, so a` +
        ` message would sit there unread`,
    );
  }
  if (unreadable !== undefined) {
    return no(
      "claude-unreadable",
      `a claude under pane ${target.paneId} has a command line this cannot read, so whether it is` +
        ` session ${target.claudeSessionId} is unknown: ${unreadable}`,
    );
  }
  // STILL `no-claude-in-pane` WHEN THE ONLY CLAUDE THERE IS SOMEBODY ELSE'S,
  // and only the sentence got better. The code answers "can this row be
  // steered", and the answer is the same no it always was. `competing-claude`
  // is for the strictly worse case above, where ours is there too and the
  // choice between them cannot be made.
  const missing = `no live claude for session ${target.claudeSessionId} is running under pane ${target.paneId}`;
  if (instead === null) return no("no-claude-in-pane", missing);
  return no(
    "no-claude-in-pane",
    `${missing}; what is there is ${instead}. \`claude agents --json\` on the box says which conversation` +
      ` that pid is on. If it is ours, /exit it and run \`claude --resume ${target.claudeSessionId}\` there;` +
      ` if not, tmux's CLAUDE_SESSION_ID for ${target.sessionId} is out of date`,
  );
}

/**
 * The live Claude under this pane, whatever conversation it is on, as words for a refusal.
 *
 * `claudeCandidates` searches for the id we EXPECT, so a Claude whose command line names another one
 * is invisible to it, and the refusal used to say nothing was there (2026-12-28: a session copied to
 * another account by hand). This looks at everything under the pane instead. It only ever feeds a
 * sentence: the refusal is already decided, so nothing here can let a key out, and a process that
 * cannot be read is skipped rather than changing the answer.
 */
function claudeUnderPane(panePid: number, parents: ReadonlyMap<number, number>, io: SteerIo): string | null {
  let unreadable: string | null = null;
  for (const pid of [panePid, ...parents.keys()]) {
    if (!descendsFrom(pid, panePid, parents)) continue;
    let raw: string | null;
    try {
      raw = io.cmdline(pid);
    } catch {
      continue;
    }
    if (raw === null) continue;
    const reading = readClaudeCommandLine(fromProcCmdline(raw));
    if (reading.kind === "unreadable") {
      // An unreadable helper can appear before the interactive Claude; prefer a process whose
      // conversation we can name, keeping this one only if nothing more useful can be read.
      unreadable ??= `pid ${pid}, a claude whose command line names no conversation this can read (${reading.why.slice(0, 120)})`;
      continue;
    }
    if (reading.kind !== "session" || reading.headless) continue;
    const ids = [...new Set(reading.sessionIds)];
    return `pid ${pid}, a live claude started ${ids.length === 0 ? "with no conversation id" : `as ${ids.join(", ")}`}`;
  }
  return unreadable;
}

/**
 * Everything above, against the live box, in the moment before we send.
 *
 * WHAT IT COMPARES, and what each one rules out:
 *
 *  1. the pane still exists → the session did not end between the page render
 *     and the tap;
 *  2. it belongs to the expected tmux session → the pane was not moved into
 *     another session, and this row is not from a previous tmux server where the
 *     same two numbers meant different things;
 *  3. it is not dead, and not in copy mode → keys will reach a program at all,
 *     rather than a corpse or the copy-mode key table, where `q` is quit and
 *     every character of a message is an editor command;
 *  4. its process is the pid we were promised, when we were promised one →
 *     `respawn-pane` did not replace the contents under the same pane id;
 *  5. a live `claude --session-id <expected uuid>` is a descendant of that
 *     pane's process → the pane still holds THIS conversation. This is the one
 *     that does the real work. It refuses a bare shell, a Codex batch job, a
 *     pane whose Claude has exited, and — the case none of the others catch — a
 *     pane that has been resumed into a DIFFERENT conversation since the caller
 *     read it;
 *  6. and **nothing else that could be reading that terminal is under it** —
 *     `send-keys` addresses the pane, so a second, interactive claude down there
 *     is a second candidate for our keystrokes and there is no way from here to
 *     say which of them gets them. Sol's STEER-P0-01; `contendedPane`.
 *
 * ANCESTRY FIRST, THEN `/proc`, and the order is not a micro-optimisation. The
 * ancestry filter is arithmetic over a table we already have, so it costs
 * nothing and usually leaves one candidate; the argv read is a syscall per
 * candidate against a process that may exit underneath it. Doing the cheap
 * narrowing first means a box with forty agents on it reads the argv of the one
 * or two under THIS pane rather than of every process that mentioned the uuid.
 * (It used to say "reads one `cmdline`", which stopped being true when the loop
 * below stopped breaking at its first match — see STEER-P0-01 there. It reads
 * every candidate under the pane now, and that is the point of it.)
 *
 * Together those pin address, container, process and conversation. What they
 * cannot pin is which process group is reading the tty (see the file header —
 * (6) narrows that gap to the case we can SEE, and does not close it), and the
 * milliseconds after the last check.
 */
export function verifyTarget(target: SteerTarget, io: SteerIo): { ok: true; verified: Verified } | SteerFailure {
  const shape = checkTarget(target);
  if (shape) return refuse(shape);

  let panes: PaneRecord[] | null;
  let parents: Map<number, number> | null;
  let candidates: number[];
  try {
    panes = parsePanes(io.listPanes());
    parents = parseParents(io.processParents());
    candidates = candidatePids(io.claudeCandidates(target.claudeSessionId));
  } catch (e) {
    return no("box-unreadable", `could not read this box's panes or processes: ${(e as Error).message}`);
  }
  if (panes === null) return no("box-unreadable", "tmux listed its panes in a shape this cannot read");
  if (parents === null) return no("box-unreadable", "the process table could not be read");

  const pane = panes.find((p) => p.paneId === target.paneId);
  if (!pane) return no("pane-gone", `pane ${target.paneId} is not on this box any more`);
  if (pane.sessionId !== target.sessionId) {
    return no(
      "wrong-pane",
      `pane ${target.paneId} is in session ${pane.sessionId} now, not ${target.sessionId}`,
    );
  }
  if (pane.dead) return no("pane-gone", `pane ${target.paneId} is dead`);
  if (pane.inMode) {
    return no("pane-in-copy-mode", `pane ${target.paneId} is scrolled back, where keys are copy-mode commands`);
  }
  if (target.panePid !== undefined && target.panePid !== pane.panePid) {
    return no(
      "wrong-pane",
      `pane ${target.paneId} is running pid ${pane.panePid} now, not ${target.panePid} — it was respawned`,
    );
  }

  // THE CALLER'S ID CAME FROM A LISTING THAT MAY BE A MINUTE OLD. `gjd-remote move` changes this
  // before it ends the Claude, while the process still answers to the old id, so that a message
  // cannot start work in a session that is about to stop.
  let conversation: string | null;
  try {
    conversation = io.conversationOf(pane.sessionId);
  } catch (e) {
    return no("box-unreadable", `the session's conversation could not be read: ${(e as Error).message}`);
  }
  if (conversation !== target.claudeSessionId) {
    return no("no-claude-in-pane", `session ${target.sessionId} is on conversation ${conversation ?? "(none)"} now, not ${target.claudeSessionId}; the list this came from may be behind, so try again in a minute`);
  }

  const tree = parents;
  const underPane = candidates.filter((pid) => descendsFrom(pid, pane.panePid, tree));

  let found: PaneCandidates;
  try {
    found = readCandidates(underPane, target.claudeSessionId, io);
  } catch (e) {
    return no("box-unreadable", `a process's command line could not be read: ${(e as Error).message}`);
  }

  const claudePid = found.ours;
  if (claudePid === undefined) return noUsableClaude(target, found, claudeUnderPane(pane.panePid, tree, io));
  const contended = contendedPane(target, found);
  if (contended) return contended;

  return {
    ok: true,
    verified: { paneId: pane.paneId, sessionId: pane.sessionId, panePid: pane.panePid, claudePid },
  };
}

/* ------------------------------------------------------------------ *
 * Sending.
 * ------------------------------------------------------------------ */

/**
 * The keystrokes for one parsed option.
 *
 * `digit` sends the digit and NOTHING ELSE: a numbered Claude Code dialog acts
 * on the digit immediately, and a following Enter would land in whatever screen
 * the choice opened. `selected` sends Enter alone, which is why it is its own
 * arm rather than zero presses.
 *
 * **`arrows` SENDS ITS MOVES AND ITS ENTER IN ONE tmux CALL** — `send-keys -t %10
 * Down Down Enter` — and that is Sol's F5. It was two calls, and between them
 * was a window in which anybody attached to that terminal could move the
 * highlight: the arrows would land on one option and the Enter would choose
 * another. One call also removes the failure where the arrows are accepted and
 * the Enter is refused, leaving a menu with the cursor silently moved.
 *
 * **THIS IS NOT ATOMICITY AND MUST NOT BE READ AS IT.** tmux queues the keys
 * into the pane's input as one command, so nothing of ours interleaves; it does
 * not stop the program in the pane, or a human at the keyboard, acting between
 * the `Down` and the `Enter` being read. What went away is a window we were
 * opening ourselves. The rest of the race is in the KNOWN GAPS at the top.
 *
 * Returns a refusal for a `presses` count that could not have come from a parse
 * — this option can arrive as JSON from a browser, where the union is a comment.
 */
export function keysFor(paneId: string, key: OptionKey): { ok: true; keys: string[][] } | { ok: false; reason: Refusal } {
  const t = ["send-keys", "-t", paneId];
  switch (key.via) {
    case "digit":
      if (!/^[1-9]$/.test(key.digit)) {
        return no("no-such-option", `'${key.digit}' is not a menu digit`);
      }
      return { ok: true, keys: [[...t, "-l", "--", key.digit]] };
    case "arrows": {
      if (key.key !== "Down" && key.key !== "Up") {
        return no("no-such-option", "an arrow option must move Down or Up");
      }
      // A parse produces presses = the distance in lines between the cursor and
      // the option, so anything past a screenful is not something we parsed.
      if (!Number.isSafeInteger(key.presses) || key.presses < 1 || key.presses > 40) {
        return no("no-such-option", `${key.presses} arrow presses is not a distance in a menu`);
      }
      return { ok: true, keys: [[...t, ...Array(key.presses).fill(key.key), "Enter"]] };
    }
    case "selected":
      return { ok: true, keys: [[...t, "Enter"]] };
    default: {
      const never: never = key;
      return never;
    }
  }
}

/**
 * Everything a subprocess failure may say, with the argv taken out.
 *
 * **NEVER `e.message`, AND NEVER `e.stderr`.** Node builds a child-process error
 * message by pasting the whole command line into it, and the command line of
 * the call this module cares most about is
 * `send-keys -t %10 -l -- <the person's message>`. So the obvious, idiomatic,
 * everywhere-else-correct `${(e as Error).message}` puts the message into the
 * refusal, into the HTTP body, and into the server log — in a file whose header
 * promises it never logs a word of what people say to their agents. Sol's F17,
 * and the reason there is a function here rather than a template string.
 *
 * What survives is what a person debugging actually needs and argv never
 * appears in: the errno, the exit status, the signal. When there is none of
 * that, the honest answer is that there is none of that.
 */
function subprocessFailure(e: unknown): string {
  const err = e as { code?: unknown; status?: unknown; signal?: unknown };
  const bits: string[] = [];
  if (typeof err.code === "string" && err.code !== "") bits.push(`error ${err.code}`);
  if (typeof err.status === "number") bits.push(`exit status ${err.status}`);
  if (typeof err.signal === "string" && err.signal !== "") bits.push(`killed by ${err.signal}`);
  return bits.length > 0 ? bits.join(", ") : "no diagnostic beyond the failure itself";
}

/**
 * Might this failure have delivered anyway?
 *
 * A timeout or a killed child is the ambiguous case: `execFileSync` gives up on
 * a process it has already started, and tmux may well have queued the keys
 * before it died. An ordinary non-zero exit is not ambiguous — tmux said no.
 * The whole point of the distinction is that "we do not know" is a thing this
 * module is allowed to say, and "it failed" is not allowed to stand in for it.
 */
function mayHaveLanded(e: unknown): boolean {
  const err = e as { code?: unknown; signal?: unknown };
  if (err.code === "ETIMEDOUT") return true;
  return typeof err.signal === "string" && err.signal !== "";
}

/** What `fire` did: the calls that completed, and why it stopped if it did. */
type Fired = {
  sent: readonly (readonly string[])[];
  refusal: { reason: Refusal; delivery: Delivery } | null;
};

/**
 * Runs a list of tmux calls, stopping at the first that fails, and REPORTING
 * WHAT GOT THROUGH.
 *
 * The old version returned one refusal code for all three outcomes, and the
 * route turned all three into the same 409. That reads to a person as "nothing
 * happened", and for the middle case it is false in the most expensive
 * direction available: if the literal-text call succeeds and the Enter does
 * not, the message is sitting in that agent's input box, unsent, and the next
 * Enter anybody presses — theirs, ours, a retry from this dashboard — submits
 * it. Sol's F17.
 */
function fire(io: SteerIo, calls: readonly (readonly string[])[]): Fired {
  const sent: (readonly string[])[] = [];
  for (const [i, call] of calls.entries()) {
    try {
      io.sendKeys(call);
    } catch (e) {
      const detail = subprocessFailure(e);
      if (i > 0) {
        return {
          sent,
          refusal: {
            delivery: "partial",
            reason: {
              code: "send-partial",
              why:
                `tmux ${mayHaveLanded(e) ? "neither completed nor cleanly refused" : "refused"} call ${i + 1} of ` +
                `${calls.length}, after ${i} had already gone through (${detail}). Part of the sequence arrived` +
                `${mayHaveLanded(e) ? " and the rest cannot be accounted for" : " and the rest did not"} — anything ` +
                "typed is sitting in that session's input box unsent. Look at the terminal rather than retrying.",
            },
          },
        };
      }
      if (mayHaveLanded(e)) {
        return {
          sent,
          refusal: {
            delivery: "unknown",
            reason: {
              code: "send-unknown",
              why:
                `tmux neither completed nor cleanly refused the first call (${detail}), so it cannot be ` +
                "said whether anything reached the pane. Look at the terminal rather than retrying.",
            },
          },
        };
      }
      return {
        sent,
        refusal: {
          delivery: "none",
          reason: { code: "send-failed", why: `tmux refused the send and nothing reached the pane (${detail})` },
        },
      };
    }
    sent.push(call);
  }
  return { sent, refusal: null };
}


/**
 * Free text to a session that is at a prompt.
 *
 * **`-l`, and the Enter as a separate call.** Without `-l` tmux looks the
 * argument up as a KEY NAME first, and the common steering words are key names:
 * measured on this box on 2026-09-08, `tmux send-keys -t %2164 -- "C-c"` killed
 * the process in the pane. With `-l` the same string arrives as three
 * characters. `--` then stops a message beginning with `-` being read as a flag.
 * There is no shell anywhere in this path — `execFile`, not `exec` — so a `;` or
 * a backtick in the message is only ever text.
 *
 * `declaredStatus` is what the caller's own status pass concluded. It is not
 * trusted: it is checked, and then everything it claims is checked again against
 * the live box by `verifyTarget`. It is required rather than optional so that a
 * caller cannot get a send by simply not mentioning what it knew.
 *
 * ORDER: the text, the caller's own status, live identity, and THEN the screen.
 * The screen check is last because it is the one that must be adjacent to the
 * send — `verifyTarget` runs three commands with ten-second timeouts, and a
 * dialog that opened during those seconds is a dialog our message would answer.
 * Everything before it is either free or slow-and-stable; this one is one tmux
 * call and is about a thing that changes frame by frame.
 */
export function sendMessage(
  target: SteerTarget,
  text: string,
  declaredStatus: FleetStatus,
  io: SteerIo = realIo(),
): SteerResult {
  const bad = checkText(text);
  if (bad) return refuse(bad);
  const declared = steerableStatus(declaredStatus);
  if (declared) return refuse(declared);

  const check = verifyTarget(target, io);
  if (!check.ok) return check;

  // WITH ATTRIBUTES (`-e`), because the box's emptiness depends on them: Claude
  // Code's ghost suggestion is dim text in an empty box, and a plain capture
  // reads it as a draft (2026-10-10, postmortem 261010b). Sending over it is
  // safe: the suggestion is drawn only while the input is empty and the first
  // keystroke hides it, so the Enter submits our text alone.
  let capture: string;
  try {
    capture = io.capture(target.paneId, "attributes");
  } catch (e) {
    return no("pane-gone", `pane ${target.paneId} could not be read: ${(e as Error).message}`);
  }
  // ONE READING OF THE SCREEN, AND A SWITCH THAT MUST BE EXHAUSTIVE. This used
  // to be two questions asked of one capture — `parsePane` for the dialog and
  // `inputSurface` for the box — which is two chances to reach different
  // conclusions about the same pixels.
  //
  // `empty-input` IS THE ONLY ARM THAT PROCEEDS, and that is the narrowing
  // Astra asked for: prose used to be established by an ABSENCE ("we did not
  // recognise a dialog, and there is a box-shaped thing"), and is now
  // established positively, by strictly more evidence than answering a dialog
  // needs. The `never` is what keeps it that way — a fifth arm added to
  // `PaneSurface` stops this compiling, so somebody decides whether prose may
  // be typed at it rather than inheriting a yes.
  const surface = paneSurface(capture);
  switch (surface.kind) {
    case "empty-input":
      break;
    // Its own code, because it is the one refusal a person can act on: the
    // session is asking them something, and the answer is to answer it rather
    // than to type at it.
    case "dialog":
      return no(
        "pane-is-asking",
        `pane ${target.paneId} is asking a question, and a message typed at one would answer it`,
      );
    // A10, and it is not a delivery failure but an authorship one: the text
    // would be typed onto the END of what is already there and the Enter would
    // submit the concatenation, as one user turn that nobody wrote.
    case "occupied-input":
      return no(
        "input-not-empty",
        `pane ${target.paneId} has ${surface.lines} line${surface.lines === 1 ? "" : "s"} of text already in ` +
          `its input box; a message sent now would be added to the end of it and submitted as one`,
      );
    case "unrecognised":
      return no("not-at-input", `pane ${target.paneId} is not showing an input box: ${surface.why}`);
    default: {
      const never: never = surface;
      return never;
    }
  }

  const calls = [
    ["send-keys", "-t", target.paneId, "-l", "--", text],
    ["send-keys", "-t", target.paneId, "Enter"],
  ];
  const fired = fire(io, calls);
  if (fired.refusal) {
    return { ok: false, reason: fired.refusal.reason, delivery: fired.refusal.delivery, sent: fired.sent };
  }
  return { ok: true, verified: check.verified, sent: fired.sent };
}

/**
 * Are these the same dialog?
 *
 * Prompt, material, option count, every label, every consequence AND every key.
 * The keys are compared as well as the labels because a cursor menu's
 * keystrokes are relative to where the cursor is: the same four options with the
 * highlight moved one row is the same QUESTION but a different ANSWER, and it
 * means something else is driving that pane right now — which is the moment to
 * stop, not the moment to recompute.
 *
 * `material` is the addition of 2026-09-08 and it is the load-bearing half:
 * `prompt` is only the sentence below the dialog's last rule, so two writes of
 * the same path with different contents used to compare equal, and an answer
 * meant for one would have been delivered to the other.
 */
export function sameQuestion(a: SeenQuestion, b: SeenQuestion): boolean {
  if (a.prompt !== b.prompt) return false;
  if (!sameMaterial(a.material, b.material)) return false;
  if (a.options.length !== b.options.length) return false;
  return a.options.every((opt, i) => {
    const other = b.options[i];
    if (!other || other.label !== opt.label) return false;
    if (other.consequence !== opt.consequence) return false;
    return JSON.stringify(other.key) === JSON.stringify(opt.key);
  });
}

/**
 * Two materials are the same only when we READ both and they hash the same.
 *
 * `unreadable` never equals anything, INCLUDING ANOTHER `unreadable`. Two
 * screens we could not read are not evidence that they are the same screen, and
 * this function's answer is what stands between a stale page and a keystroke.
 * Failing here costs a refusal the person can retry; passing here costs an
 * approval of something nobody saw.
 */
function sameMaterial(a: PaneMaterial, b: PaneMaterial): boolean {
  switch (a.kind) {
    case "read":
      return b.kind === "read" && a.fingerprint === b.fingerprint;
    case "no-material":
      return b.kind === "no-material";
    case "unreadable":
      return false;
    default: {
      const never: never = a;
      return never;
    }
  }
}

/**
 * Choose one option of a dialog the caller has read.
 *
 * THE PANE IS RE-CAPTURED AND RE-PARSED HERE, and the answer is refused unless
 * it is still the same dialog. That is the whole difference between this and a
 * digit fired from a stale page: a `2` sent to a session that has stopped asking
 * does not vanish, it lands in the input box as the text "2" and sits there
 * until the next thing that agent is told, and the person who tapped it is shown
 * a success.
 *
 * **The keys sent are the ones the fresh parse produced**, not the ones in
 * `seen`. They are equal — `sameQuestion` has just insisted on it — so this
 * changes no behaviour; it means the bytes going to the pane came out of the
 * parser rather than out of an HTTP body, and nothing here has to trust a
 * hand-written `OptionKey`.
 *
 * ORDER: shape, the caller's own status, the live identity check, and THEN
 * capture, compare and send. **The capture is last, and that is Sol's F4.** It
 * used to come first, ahead of `verifyTarget` — which runs three commands, each
 * with a ten-second timeout. So the dialog was read, then up to thirty seconds
 * of process-table work happened, and then keys computed from a screen that old
 * were sent to whatever was on the screen now. A dialog that is answered from
 * the terminal during that window leaves the next screen to receive our digit.
 *
 * Everything between the capture and the send is now arithmetic in this
 * process: parse, compare, build argv. The window that is left is milliseconds
 * and cannot be removed — tmux has no compare-and-send.
 */
export function answerQuestion(
  target: SteerTarget,
  seen: SeenQuestion,
  optionIndex: number,
  declaredStatus: FleetStatus,
  io: SteerIo = realIo(),
): SteerResult {
  const shape = checkTarget(target);
  if (shape) return refuse(shape);
  const declared = steerableStatus(declaredStatus);
  if (declared) return refuse(declared);
  if (!Number.isSafeInteger(optionIndex) || optionIndex < 0 || optionIndex >= seen.options.length) {
    return no("no-such-option", `there is no option ${optionIndex} in a ${seen.options.length}-option dialog`);
  }

  const check = verifyTarget(target, io);
  if (!check.ok) return check;

  let capture: string;
  try {
    capture = io.capture(target.paneId, "text");
  } catch (e) {
    return no("pane-gone", `pane ${target.paneId} could not be read: ${(e as Error).message}`);
  }
  // THE SAME READING `sendMessage` USES, so the two entry points cannot come to
  // different conclusions about one capture. `answerQuestion` requires the
  // `dialog` arm exactly as `sendMessage` requires `empty-input`.
  const surface = paneSurface(capture);
  if (surface.kind !== "dialog") {
    return no("question-gone", `pane ${target.paneId} is not asking anything now`);
  }
  const now = surface.question;
  if (!sameQuestion(seen, now)) {
    return no("question-changed", `pane ${target.paneId} is asking something else now`);
  }
  // FROM THE FRESH CAPTURE, NEVER FROM THE REQUEST BODY. The client's copy of
  // `gate` is advisory and `parseQuestion` recomputes it anyway; this one is
  // computed on the box, on the screen as it is NOW, which is the only reading
  // a forged body cannot reach.
  //
  // AFTER `sameQuestion` rather than before it, and the order is about the
  // sentence rather than the safety — both arms refuse and nothing is sent
  // either way. When the dialog on screen has been replaced, "the pane is
  // asking something else now" is the true and useful thing to say; "this would
  // grant a permission" would describe a dialog the person never saw. Once
  // `sameQuestion` has passed, `gate` is a pure function of fields it has just
  // compared, so this is a statement about the dialog they are looking at.
  //
  // `unknown` is refused alongside `permission`: that arm is conservative
  // rather than neutral, and every dialog we have not positively identified as
  // an agent's own question lands in it — the harness's own settings menus
  // included.
  if (grantsPermission(now.gate)) {
    return no("grants-permission", `answering this would grant a permission rather than take a turn: ${now.gate.why}`);
  }

  const option = now.options[optionIndex];
  if (!option) return no("no-such-option", `there is no option ${optionIndex}`);
  const keys = keysFor(target.paneId, option.key);
  if (!keys.ok) return refuse(keys.reason);

  const fired = fire(io, keys.keys);
  if (fired.refusal) {
    return { ok: false, reason: fired.refusal.reason, delivery: fired.refusal.delivery, sent: fired.sent };
  }
  return { ok: true, verified: check.verified, sent: fired.sent };
}

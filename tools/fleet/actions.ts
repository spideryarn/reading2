/**
 * v0.5 of the fleet dashboard: the things you can DO to a session, as typed
 * values rather than as buttons.
 *
 * Greg's list, 2026-09-08: "continue, compact, pull, push, remove worktree,
 * exit, run unix sleep for 1h/3h/5h/10h, get input from Fable/GPT Sol and then
 * use your judgment, and anything else you can think of" — plus, for Box
 * Health, "kill anything that's safe to do", "kill all the running tests", and
 * a staggered resource broadcast. Direction:
 * docs/project/overseer-direction.md § What Greg asked for on 2026-09-08.
 * Stages: docs/plans/260907e-agent-fleet-dashboard.md § v0.5 and § v0.5c.
 *
 * WHY THIS IS DATA AND NOT A BUTTON HANDLER. The orchestrator is eventually a
 * coordinator AGENT, not Greg with a mouse (his decision, 2026-09-08). A
 * program cannot synthesise a click, so every action exists here as a value
 * with an id, and the page and the coordinator both go through `actionById`.
 * `ACTIONS` is JSON-serialisable on purpose: the client can render the whole
 * vocabulary from `/api/actions` rather than keeping a second copy of it.
 *
 * THE LINE THIS FILE IS BUILT AROUND, and the reason `Action` is a union
 * rather than a record with an optional `text`:
 *
 *  - **spoken** — a SENTENCE you would have typed. It goes out through
 *    `sendMessage` in steer.ts and the agent decides what to do with it. If the
 *    agent ignores it, nothing happened.
 *  - **enacted** — an effect OUTSIDE the conversation. `remove worktree` and
 *    `exit` delete a directory and kill a process whether or not anybody
 *    cooperates. These are commands this tool runs.
 *  - **broadcast** — a sentence to MANY sessions, where each recipient's
 *    sentence is DIFFERENT because the pause is staggered. It cannot be a
 *    `text: string`, which is why it is its own arm and not a spoken action
 *    with a fan-out flag.
 *
 * A caller that has an `Action` cannot read `.text` off it without narrowing,
 * and cannot hand an enacted action to `sendMessage`. That is the whole point:
 * "remove the worktree" typed at an agent is a request; run here it is a
 * deletion, and the two must not be confusable at the seam.
 *
 * NOTHING HERE RUNS ANYTHING. `plan*` returns argv for somebody else to run,
 * `killVerdict` judges a process record somebody else read. No child process,
 * no import side effects, no module-scope work — the rule steer.ts, status.ts
 * and state.ts are all written to, and for the same reason: importing this from
 * a test must not touch the box.
 *
 * KNOWN GAPS, stated here rather than discovered later:
 *
 *  - **A spoken action is a request, and there is no receipt.** We can prove
 *    the keystrokes went to the right pane (steer.ts does); we cannot prove the
 *    agent read the sentence, agreed with it, or acted on it. Anything that
 *    reports "paused for 40 minutes" off the back of a broadcast is inventing
 *    it.
 *  - **`killVerdict` judges a SNAPSHOT.** Between the `ps` that produced the
 *    record and the `kill` that acts on it, the pid can be recycled. That
 *    window is the same one steer.ts documents and cannot be closed from
 *    outside the kernel; it is narrowed by re-reading immediately before, not
 *    eliminated.
 */
import { posix } from "node:path";

import { externalWorktreeRoot, isPlainAbsolutePath, worktreePlace } from "../../scripts/worktree-roots.js";
import { descendsFrom } from "./steer.js";
/* The vocabulary's own shapes live in wire.ts, because the browser renders the
   buttons from what this file describes and cannot import a module that reaches
   node:child_process. Re-exported so every existing `from "./actions.js"`
   import keeps working. */
import type {
  Action as WireAction,
  ActionId as WireActionId,
  ActionScope as WireActionScope,
  BroadcastAction as WireBroadcastAction,
  BroadcastActionId as WireBroadcastActionId,
  EnactedAction as WireEnactedAction,
  EnactedActionId as WireEnactedActionId,
  Speaker,
  SpokenAction,
  Stagger as WireStagger,
} from "./wire.js";

export type { Speaker, SpokenAction, SpokenActionId } from "./wire.js";

/* ------------------------------------------------------------------ *
 * The vocabulary.
 * ------------------------------------------------------------------ */

/* `SpokenActionId` and `SpokenAction` are in wire.ts and re-exported above. */

export type ActionScope = WireActionScope;
export type EnactedActionId = WireEnactedActionId;
export type BroadcastActionId = WireBroadcastActionId;
export type ActionId = WireActionId;
export type EnactedAction = WireEnactedAction;
export type BroadcastAction = WireBroadcastAction;
export type Action = WireAction;
export type Stagger = WireStagger;

/* ------------------------------------------------------------------ *
 * The words.
 *
 * Each one is reviewed as PROSE, so they are written out in full rather than
 * assembled from fragments. A sentence composed at runtime is a sentence
 * nobody read before it was sent to thirty-six agents.
 * ------------------------------------------------------------------ */

/**
 * "Continue" alone is a weak instruction, and this is the whole reason the
 * texts are in a reviewed file rather than in an `onClick`.
 *
 * An agent that has stopped has usually stopped for a reason it can still
 * name, and the expensive failure on this box is not the stopped agent — it is
 * Fable's, quoted in the direction doc: the one working confidently on the
 * wrong thing. So "continue" asks for one sentence of orientation first, which
 * costs a line and surfaces a lost thread now instead of in twenty minutes,
 * and it explicitly licenses "I am finished", because an agent told only to
 * continue will invent work rather than contradict you.
 */
const CONTINUE_TEXT =
  "Carry on with the task you were given. Before you do, say in one sentence what you are resuming and what the next concrete step is, so that if you have lost the thread we both find out now rather than in twenty minutes. If you are actually finished, say so and stop — do not invent more work to have something to continue with.";

/**
 * `/compact` with instructions, because a bare one keeps what it guesses is
 * important. What a mid-task agent must not lose is the brief, the plan doc,
 * which files it has changed and what is still failing; what it can afford to
 * lose is tool output and file contents, which are one `Read` away.
 */
const COMPACT_TEXT =
  "/compact Keep the original brief, the plan doc and where you are in it, the files you have changed, the decisions you have already made and why, and anything still failing. Drop tool output, file contents you could re-read, and search results.";

const PULL_TEXT =
  "Merge the latest trunk into your branch before you go any further: git fetch origin && git merge origin/dev. Always merge, never rebase. If it conflicts, treat the conflict as a proposal rather than an edit — read the history behind both sides, keep the best of both, and show me what you propose before you change anything. Then re-run npm test and npm run typecheck, because the tree you were reasoning about has moved under you.";

const PUSH_TEXT =
  "Commit what you have finished and push it: run npm run check:staged-revert, then git add -- <any new files> && git commit -F <msg> -- <all your files>, then git push origin HEAD:dev. Commit only your own files by name in that one command — never git add -A, git add . or git commit -a, and never put git reset in front of it. Afterwards read git status rather than the success line: a hand-typed pathspec can silently drop a file. If nothing is actually ready, say so instead of committing something to look busy.";

const RUN_CHECKS_TEXT =
  "Run npm test and npm run typecheck now and tell me the result. Redirect the output to a file and grep it for failures rather than piping it through tail — the last two lines of typecheck are always a tick, and tail throws away the list of failing files, which is the only part you need. Re-run any failing file on its own before you believe it: this box goes red from contention, and most red batches are the box rather than your change.";

/**
 * The antidote to the failure Fable named, and the most valuable button here.
 *
 * It asks for the *justification* as well as the state, because "what are you
 * doing" is answered fluently by an agent forty minutes into the wrong thing.
 * The last clause is CLAUDE.md's own rule, asked the way Greg asks it: his
 * answer is often a fifth option nobody offered.
 */
const REPORT_STATUS_TEXT =
  "Stop and report before you do anything else, in four short lines: what you are building right now, why you believe that is the task you were given, what is left, and what you need from me. Do not resume until you have written it. If what you are building is the hard version of something that a small product decision — dropping a case, changing a default — would mostly remove, say that too, because that is often the answer I would give.";

const EASE_OFF_TEXT =
  "The box is short of resources right now: load and memory are both high and processes are being OOM-killed, so a job you start may die halfway and report nothing. Stop anything you can cheaply restart later — a test run, a browser, a dev server, a paid review — do not start anything that forks a worker per core, and stick to reading and editing files until I tell you the pressure is off. If something long is already most of the way through, say so and let it finish rather than losing the work.";

/**
 * The sleep texts, and the machinery question behind them.
 *
 * **`gjd-remote --wait` cannot do this.** It creates a session NOW and starts
 * Claude LATER — the pane runs one of our job scripts sitting on a `sleep`,
 * which is what produces `SessionState.waiting` with its `secondsLeft`. That
 * is a state in which Claude is not running yet, so `steerableStatus` refuses
 * to type into it at all: `--wait` is a way to schedule a session that does not
 * exist, not a way to pause a conversation that does. Pausing a live
 * conversation without losing it is therefore necessarily a spoken action.
 *
 * So the sentence has to name the mechanism, because every obvious mechanism on
 * this box is broken in a way the agent will not discover until it has already
 * lost the wait (measured, and written up in the fleet's own memory):
 *
 *  - a foreground `sleep` is capped at 600 seconds by the Bash tool;
 *  - a background waiter is OOM-killed on this box without warning — one died
 *    at 63 minutes with load 17.7, well under any threshold anybody checks;
 *  - `Monitor` and `ScheduleWakeup` both cap at one hour;
 *  - a `CronCreate` one-shot is scheduled inside the Claude process, so it
 *    cannot be OOM-killed, and it is the only mechanism that resumes THIS
 *    conversation with its context.
 *
 * **Two one-shots, not one**, a few minutes apart: waiting and having silently
 * died look identical from outside, which is docs/reusable/silent-success.md's
 * whole subject, and a second alarm is the cheapest insurance there is.
 */
function sleepText(hours: number): string {
  return `Pause for about ${hours} hours before you do anything else, and say so in your reply. Do not use a foreground sleep — the Bash tool caps at 600 seconds — and do not use a background waiter or a Monitor: this box OOM-kills background waiters without warning, and Monitor caps at an hour. Arm two CronCreate one-shots a few minutes apart, both about ${hours} hours from now, so that one dying silently does not lose the wait; tell me the two times you set, then stop your turn. When you wake, merge origin/dev first and re-read whatever you were part way through, because the tree will have moved.`;
}

const ASK_OPUS_TEXT =
  "Get Opus's input on the decision in front of you, then use your own judgment. Spawn a subagent with model: \"opus\" and hand it the actual evidence — the diff, the file, the two options and what each costs — rather than a summary of them, and ask it to arbitrate between them rather than to agree with you. Then tell me what it said, whether you are taking it, and why. Opus is the same family as you, so this is product and design input; it is not the cross-family technical review, which is GPT Sol's job.";

const ASK_SOL_TEXT =
  "Get GPT Sol's input on the decision in front of you, then use your own judgment: npx tsx scripts/run-codex.ts --model sol --effort high --timeout-minutes 45 --prompt-file <prompt> --output <answer>, with a fresh --output path, because a killed run still writes its answer file and a stale review is indistinguishable from a new one. Hand it the scoped diff, the results file and the script that produced any number you are quoting, not just prose. Check the exit code AND that the answer arrived, since a review that returned nothing looks exactly like one that found nothing. Then check each finding yourself — some are wrong — and tell me which you are taking and which you are refusing, and why.";

const WRAP_UP_TEXT =
  "Bring this to a good stopping point rather than starting anything new. Finish the change you are in the middle of, run npm test and npm run typecheck, commit your own files by name and push with git push origin HEAD:dev, then tell me in three lines what landed, what is unfinished, and what the next agent would need to know to pick it up. Do not remove your worktree — run npm run worktree:check and tell me what it said, and let me do the removal.";

const STOP_AND_ASK_TEXT =
  "Stop where you are and do not decide this one yourself. Write down the decision you are about to make, the options you can see and what each one costs, and your own recommendation with how confident you are, then wait for me rather than proceeding. If a small product change — dropping a case, changing a default, accepting a worse edge case — would take most of the engineering out, say that first, because it is usually the answer.";

/**
 * The broadcast sentence, per recipient.
 *
 * Two things it does that a fixed sentence cannot. It tells the agent that its
 * number is deliberately different from everybody else's and asks it not to
 * round — an agent handed "pause for 37 minutes" will otherwise helpfully make
 * it 40, and forty is what everybody else rounds to as well, which is the
 * failure the stagger exists to prevent. And it asks for a check of `uptime`
 * and `free -g` on waking, so that thirty-six agents resuming into a box that
 * is still on fire do not all start a test suite.
 */
function broadcastText(minutes: number): string {
  return `The box is out of resources: load and memory are both high and processes are being OOM-killed, so anything you start now may die halfway and report nothing. First, stop anything you can cheaply restart later — a test run, a browser, a dev server, a paid review — and say what you stopped. Then pause for ${minutes} minutes before doing anything else: arm two CronCreate one-shots about ${minutes} minutes from now, tell me the times, and stop your turn. That ${minutes} is deliberately different for every agent so that we do not all resume in the same second, so please do not round it. When you wake, check uptime and free -g before you start anything heavy.`;
}

/* ------------------------------------------------------------------ *
 * The catalogue.
 * ------------------------------------------------------------------ */

const SPOKEN: readonly SpokenAction[] = [
  {
    effect: "spoken",
    id: "continue",
    scope: "session",
    label: "Continue",
    summary: "Resume, after saying in one sentence what is being resumed.",
    text: CONTINUE_TEXT,
    form: "prose",
    needsConfirm: false,
  },
  {
    effect: "spoken",
    id: "compact",
    scope: "session",
    label: "Compact",
    summary: "/compact, told what to keep and what to drop.",
    text: COMPACT_TEXT,
    form: "slash-command",
    // Compaction is not reversible from inside the conversation, and unlike a
    // sentence the agent cannot decline it.
    needsConfirm: true,
  },
  {
    effect: "spoken",
    id: "pull",
    scope: "session",
    label: "Pull latest",
    summary: "Merge origin/dev, treat a conflict as a proposal, re-run the checks.",
    text: PULL_TEXT,
    form: "prose",
    needsConfirm: false,
  },
  {
    effect: "spoken",
    id: "push",
    scope: "session",
    label: "Commit & push",
    summary: "Commit own files by name and push to dev.",
    text: PUSH_TEXT,
    form: "prose",
    // It writes to the shared trunk. Not irreversible, but externally visible,
    // which is the line the direction doc draws for what deserves a second tap.
    needsConfirm: true,
  },
  {
    effect: "spoken",
    id: "run-checks",
    scope: "session",
    label: "Run checks",
    summary: "npm test and npm run typecheck, read properly.",
    text: RUN_CHECKS_TEXT,
    form: "prose",
    needsConfirm: false,
  },
  {
    effect: "spoken",
    id: "report-status",
    scope: "session",
    label: "Where are you?",
    summary: "What you are building, why you think it is the task, what is left, what you need.",
    text: REPORT_STATUS_TEXT,
    form: "prose",
    needsConfirm: false,
  },
  {
    effect: "spoken",
    id: "ease-off",
    scope: "session",
    label: "Ease off",
    summary: "The box is loaded — drop what is cheap to restart.",
    text: EASE_OFF_TEXT,
    form: "prose",
    needsConfirm: false,
  },
  {
    effect: "spoken",
    id: "sleep-1h",
    scope: "session",
    label: "Sleep 1h",
    summary: "Pause an hour, with two CronCreate one-shots.",
    text: sleepText(1),
    form: "prose",
    needsConfirm: false,
  },
  {
    effect: "spoken",
    id: "sleep-3h",
    scope: "session",
    label: "Sleep 3h",
    summary: "Pause three hours, with two CronCreate one-shots.",
    text: sleepText(3),
    form: "prose",
    needsConfirm: false,
  },
  {
    effect: "spoken",
    id: "sleep-5h",
    scope: "session",
    label: "Sleep 5h",
    summary: "Pause five hours, with two CronCreate one-shots.",
    text: sleepText(5),
    form: "prose",
    needsConfirm: false,
  },
  {
    effect: "spoken",
    id: "sleep-10h",
    scope: "session",
    label: "Sleep 10h",
    summary: "Pause ten hours, with two CronCreate one-shots.",
    text: sleepText(10),
    form: "prose",
    needsConfirm: false,
  },
  {
    effect: "spoken",
    // The id predates Fable's retirement (Greg, 2026-09-28); it stays because it is on the wire.
    id: "ask-fable",
    scope: "session",
    label: "Ask Opus",
    summary: "Product judgment from Opus, then use your own.",
    text: ASK_OPUS_TEXT,
    form: "prose",
    needsConfirm: false,
  },
  {
    effect: "spoken",
    id: "ask-sol",
    scope: "session",
    label: "Ask GPT Sol",
    summary: "Cross-family technical review, then use your own judgment.",
    text: ASK_SOL_TEXT,
    form: "prose",
    // It costs money and forty-five minutes of a loaded box.
    needsConfirm: true,
  },
  {
    effect: "spoken",
    id: "wrap-up",
    scope: "session",
    label: "Wrap up",
    summary: "Reach a stopping point, push, and hand over.",
    text: WRAP_UP_TEXT,
    form: "prose",
    needsConfirm: false,
  },
  {
    effect: "spoken",
    id: "stop-and-ask",
    scope: "session",
    label: "Stop and ask",
    summary: "Do not decide this one — write the options and wait.",
    text: STOP_AND_ASK_TEXT,
    form: "prose",
    needsConfirm: false,
  },
];

const ENACTED: readonly EnactedAction[] = [
  {
    effect: "enacted",
    id: "remove-worktree",
    scope: "session",
    label: "Remove worktree",
    summary: "Delete this agent's working tree, after the check that git cannot do.",
    needsConfirm: true,
    gate:
      "worktree:check must exit 0 for the tree first. git status is not that check: data/ and .env.local are gitignored, so a clean status reports 'safe' over the top of work nothing else has a copy of, and git worktree remove refuses over modified and untracked files but not over ignored ones.",
  },
  {
    effect: "enacted",
    id: "kill-session",
    scope: "session",
    label: "Exit (kill session)",
    summary: "gjd-remote kill — the conversation ends and does not come back.",
    needsConfirm: true,
    gate:
      "The tmux session handle and name must still be paired as the dashboard last saw them. Names are reassigned when a session dies, so a kill addressed by name alone can land on a session that took the name afterwards.",
  },
  {
    effect: "enacted",
    id: "kill-test-suites",
    scope: "box",
    label: "Kill test suites",
    summary: "SIGTERM every vitest runner on the box.",
    needsConfirm: true,
    gate:
      "Each pid must satisfy the vitest-runner rule and none of the standing refusals. The suites are the biggest single lever on this box and the one whose loss costs least — a killed run is re-runnable, and the agents are already told to read a killed status as no information.",
  },
  {
    effect: "enacted",
    id: "kill-safe-processes",
    scope: "box",
    label: "Kill what is safe",
    summary: "SIGTERM only processes matching a named safety rule.",
    needsConfirm: true,
    gate:
      "Each pid must match one of the named rules in SAFE_KILL_RULES and none of the standing refusals. 'Safe' is that list and nothing else — never a judgement made at the moment of the click.",
  },
];

const BROADCASTS: readonly BroadcastAction[] = [
  {
    effect: "broadcast",
    id: "resource-broadcast",
    scope: "box",
    label: "Broadcast: ease off, staggered",
    summary: "Tell every steerable session the box is loaded, each with its own resume time.",
    needsConfirm: true,
    // Five minutes at the near end because a shorter pause does not relieve
    // anything; sixty at the far end because that is Greg's "up to an hour".
    stagger: { minMinutes: 5, windowMinutes: 60 },
  },
];

export const ACTIONS: readonly Action[] = [...SPOKEN, ...ENACTED, ...BROADCASTS];

/**
 * An id off the wire into an action, or null.
 *
 * The parameter is `string` rather than `ActionId` deliberately: this is the
 * boundary where a JSON body from a browser arrives, and there the union is a
 * comment. Everything past this point has a real `Action`.
 */
export function actionById(id: string): Action | null {
  return ACTIONS.find((a) => a.id === id) ?? null;
}

/** The actions offered on a session row. */
export function sessionActions(): readonly Action[] {
  return ACTIONS.filter((a) => a.scope === "session");
}

/** The actions offered on the Box Health panel. */
export function boxActions(): readonly Action[] {
  return ACTIONS.filter((a) => a.scope === "box");
}

/* ------------------------------------------------------------------ *
 * Rendering the words.
 * ------------------------------------------------------------------ */

/**
 * Who is speaking, which the receiving agent must be able to tell.
 *
 * From the wide review (A12): "An Overseer message must not acquire Greg's
 * authority by arriving as a user turn." Every message reaches an agent as an
 * ordinary user turn, which is the most authoritative thing in its context, so
 * a coordinator's proposal and Greg's instruction are indistinguishable unless
 * the text says which it is. A model's recommendation must not mint its own
 * approval.
 *
 * The type itself is in wire.ts and re-exported at the top of this file; the
 * prefixes below are the runtime half and stay here.
 */

const SPEAKER_PREFIX: Record<Exclude<Speaker, "agent">, string> = {
  greg: "[Greg, via the fleet dashboard] ",
  overseer: "[The Overseer — an automated coordinator, NOT Greg. Weigh this as a suggestion from a peer, and push back if it is wrong for what you are doing.] ",
  // Wording agreed with the session that RECEIVES it, 2026-09-09. It says that
  // nothing is being asked, because unlike the two above, nothing is. See
  // `Speaker` in wire.ts for why this is a third arm rather than a reuse, and
  // for the rule that it splits rather than softens if it ever carries an
  // instruction.
  dashboard:
    "[The fleet dashboard, reporting an event. Nobody is asking you for anything: a person started a new session from the web UI, and this is the record of it.] ",
  // A scheduled systemd job on the box (box-health, worktree-sweep), plan
  // 261010d. It reports a measurement and, at most, names the runbook step; it
  // is never Greg and never a session, and the prefix says both.
  box: "[A scheduled job on the box -- not Greg, not a session. It reports what it measured; what to do about it is your runbook's call.] ",
};

/**
 * A name `agent`'s prefix may carry: a tmux session name as this fleet makes
 * them (`fbab12-short-description`, `Overseer`). Deliberately narrow — no
 * spaces, brackets, quotes or control characters — because it is spliced into
 * the one line that says who is speaking, and a name that could close the
 * bracket could write a second, false one after it. A name outside it is not
 * mended: the sender sends no name, and the prefix says "an unnamed session".
 */
export function isSenderName(v: unknown): v is string {
  return typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9._:@+-]{0,63}$/.test(v);
}

/**
 * The line in front of an `agent`'s message — another Claude or Codex session
 * that ran `gjd-remote tell` (plan 261011e). In the `overseer` prefix's style,
 * because it is the same claim: a peer is speaking, not Greg, and nothing it
 * says carries his authority — the 2026-10-10 session that would not take the
 * Overseer's go-ahead because "only Greg" could lift a hold is the case it is
 * worded against.
 */
function agentPrefix(from: string | null): string {
  const who = from !== null && isSenderName(from) ? `'${from}'` : "an unnamed session";
  return `[From another Claude or Codex session, ${who}, via gjd-remote tell — NOT Greg, and it carries none of Greg's authority. Weigh this as a suggestion from a peer, and push back if it is wrong for what you are doing.] `;
}

/**
 * The line saying who is speaking. `from` is read for `agent` alone, the one
 * arm that names its sender; every other arm's line is fixed. One function so
 * that every renderer below goes through it, and a sixth arm fails to compile
 * in `SPEAKER_PREFIX` rather than falling through somewhere.
 */
export function speakerPrefix(speaker: Speaker, from: string | null = null): string {
  return speaker === "agent" ? agentPrefix(from) : SPEAKER_PREFIX[speaker];
}

/** What actually goes to `sendMessage` for a spoken action. */
export function renderSpoken(action: SpokenAction, speaker: Speaker): string {
  // A slash command must be the first thing on the line or Claude Code will not
  // run it, so it cannot carry a prefix. That is a real hole in the attribution
  // rule and it is named rather than papered over: `/compact` from the Overseer
  // is indistinguishable from `/compact` from Greg. It is also the one action
  // whose text contains no instruction to be weighed, so the cost is small.
  if (action.form === "slash-command") return action.text;
  return speakerPrefix(speaker) + action.text;
}

/**
 * Whether a free-text message would reach Claude Code as a command rather than
 * as words to weigh. Leading whitespace is trimmed first because Claude Code
 * does the same.
 */
export function isSlashCommandText(text: string): boolean {
  return text.trimStart().startsWith("/");
}

/**
 * What actually goes to `sendMessage` for a FREE-TEXT message — or why nothing
 * does.
 *
 * The attribution rule is about who is speaking, and it does not care whether
 * the words came from the reviewed vocabulary or from a text box. A free-text
 * message is in fact the more dangerous half: `SPOKEN`'s sentences were read by
 * Greg before they were ever an action, and this text was not read by anybody.
 *
 * **The slash-command hole is NOT widened to arbitrary text, and that is the
 * one decision in here.** `renderSpoken` names a real hole — a slash command
 * must be first on the line, so `/compact` cannot carry a prefix — and its cost
 * is small precisely because `COMPACT_TEXT` is a fixed, reviewed string with no
 * instruction in it. Free text has neither property: `/loop 5m <anything>` is
 * a slash command whose argument is prose, so letting any speaker send an
 * unprefixed `/…` would turn a named exception into a general way to speak in
 * Greg's voice. So a slash command is unprefixed when GREG is speaking, and
 * refused when anybody else is.
 *
 * **The retreat, for a coordinator that needs one:** the vocabulary is where a
 * slash command belongs. `/compact` is already in it and goes out unprefixed
 * under the exception above; a second one is a reviewed entry in `SPOKEN`, not
 * a string assembled at the call site.
 *
 * This is not an authentication boundary and must not be read as one — anything
 * that can reach the dashboard can claim to be Greg. It stops an HONEST
 * automated caller acquiring Greg's authority by omission or by accident, which
 * is the failure A12 names; the boundary that stops a dishonest one is the
 * Tailscale-only bind, and it is somewhere else.
 */
export function renderMessage(text: string, speaker: Speaker, from: string | null = null): { ok: true; text: string } | { ok: false; why: string } {
  if (isSlashCommandText(text)) {
    if (speaker === "greg") return { ok: true, text };
    return {
      ok: false,
      why: "a message beginning with '/' is a command to Claude Code rather than words to weigh, and it cannot carry the line saying who is speaking — only Greg may send one, and an automated caller should use an action from the vocabulary instead",
    };
  }
  return { ok: true, text: speakerPrefix(speaker, from) + text };
}

/**
 * How many minutes THIS recipient is asked to pause for.
 *
 * Spread evenly across `[minMinutes, windowMinutes]`, so the first recipient
 * resumes at the near end and the last at the far end, and the fleet comes back
 * over the whole window instead of in one second.
 *
 * `total === 1` gets the near end rather than a division by zero: one agent
 * asked to pause is not a stagger, and making it wait the full hour because it
 * is the only one would be perverse.
 *
 * ROUNDING CANNOT COLLAPSE THE SPREAD while there are more minutes than
 * recipients: the spacing is at least one minute, and rounding is monotone, so
 * adjacent values stay distinct. When there are more recipients than minutes it
 * genuinely cannot, and duplicates are the honest outcome rather than a bug —
 * tests/fleet-actions.test.ts pins both cases.
 */
export function staggerMinutes(index: number, total: number, stagger: Stagger): number {
  const { minMinutes, windowMinutes } = stagger;
  if (!Number.isSafeInteger(index) || index < 0) return minMinutes;
  if (!Number.isSafeInteger(total) || total <= 1 || index >= total) return minMinutes;
  const span = windowMinutes - minMinutes;
  if (span <= 0) return minMinutes;
  return Math.round(minMinutes + (span * index) / (total - 1));
}

/** The recipient's position in the fan-out. Both halves are needed to stagger. */
export type Recipient = { index: number; total: number };

/**
 * What goes to ONE recipient of a broadcast.
 *
 * **Render at delivery, never at enqueue.** The minutes are relative to the
 * moment the agent reads them, so a broadcast that sat in a queue for twenty
 * minutes and then said "pause for five" has told an agent to resume before the
 * ones that went out first. queue.ts stores the action, not the sentence, for
 * exactly this reason.
 */
export function renderBroadcast(action: BroadcastAction, to: Recipient, speaker: Speaker): string {
  const minutes = staggerMinutes(to.index, to.total, action.stagger);
  return speakerPrefix(speaker) + broadcastText(minutes);
}

/**
 * One line about any action, with the `never` that makes a new arm a compile
 * error rather than an inherited default.
 *
 * The `never` is the point of the function as much as the string is: the day
 * somebody adds a fourth effect — an action that runs a command AND says
 * something, say — this stops compiling and they have to decide what it is,
 * instead of it falling through to "spoken" and being typed at an agent.
 */
export function describeAction(action: Action): string {
  switch (action.effect) {
    case "spoken":
      return `${action.label}: a message to one session${action.form === "slash-command" ? ", run by Claude Code rather than judged by the agent" : ""}`;
    case "enacted":
      return `${action.label}: this tool runs a command, whether or not the agent cooperates`;
    case "broadcast":
      return `${action.label}: a message to every steerable session, staggered over ${action.stagger.windowMinutes} minutes`;
    default: {
      const never: never = action;
      return never;
    }
  }
}

/* ------------------------------------------------------------------ *
 * Plans: argv for an enacted action, or a refusal.
 * ------------------------------------------------------------------ */

/**
 * How a runner decides whether a step passed.
 *
 *  - `exit-zero` — the ordinary gate. A non-zero exit stops the plan.
 *  - `stdout-has-line` — the output must contain this line, trimmed, exactly.
 *    Used to bind a name to a handle before acting on the name.
 *  - `stdout-has-record` — an exact NUL-terminated record, without trimming.
 *    Used for git's -z porcelain, where whitespace belongs to the path.
 *  - `best-effort` — a failure is recorded and the plan continues. Only for
 *    kills, where "that pid is already gone" is the ordinary case and not an
 *    error.
 */
export type StepPass = { kind: "exit-zero" } | { kind: "stdout-has-line"; line: string } | { kind: "stdout-has-record"; record: string } | { kind: "best-effort" };

export type Step = {
  argv: readonly string[];
  cwd: string;
  /** Why this step is here, for the log and for the person reading the confirm. */
  why: string;
  pass: StepPass;
};

/**
 * An enacted action's commands, in order.
 *
 * THE RUNNER'S CONTRACT, which is not expressible in the type and so is written
 * here: run the steps in order, stop at the first that fails its `pass` unless
 * that pass is `best-effort`, and never run a later step after an earlier one
 * failed. A runner that ran step 2 after step 1's `worktree:check` said no
 * would delete an agent's only copy of a day's work, and every guard in this
 * file would have passed.
 *
 * No shell, anywhere: argv arrays for `execFile`, so a directory name with a
 * space or a semicolon in it is a directory name.
 */
export type Plan = { action: EnactedAction; steps: readonly Step[] };

export type PlanRefusalRule =
  | "bad-input"
  | "not-a-worktree"
  | "never-the-primary-checkout"
  | "no-pids";

export type PlanResult = { ok: true; plan: Plan } | { ok: false; rule: PlanRefusalRule; why: string };

function planNo(rule: PlanRefusalRule, why: string): PlanResult {
  return { ok: false, rule, why };
}

type WorktreeEnv = Readonly<Record<string, string | undefined>>;

function isAbsolutePosix(p: string): boolean {
  return p.startsWith("/") && !p.includes("\0");
}

/** Trailing slashes off, so two spellings of the same directory compare equal. */
function normalizeDir(p: string): string {
  return p.length > 1 ? p.replace(/\/+$/, "") : p;
}

/**
 * Is this path inside one of the places worktrees live?
 *
 * The places are scripts/worktree-roots.ts's, and there are two since
 * 2026-10-05: `<primary>/.claude/worktrees/<name>` and, on the box,
 * `/var/tmp/spideryarn-worktrees/<name>`. Until that file existed this function
 * knew only the first, and the dashboard could not remove a new tree.
 *
 * A cheap structural guard against a plan pointed at a home directory or a
 * checkout, and no more than that: **the shape of a path says nothing about
 * whose worktree it is**, which is what the plan's first step asks git. A
 * worktree created somewhere else is refused rather than removed, which is the
 * safe direction to be wrong in: the cost of a false "no" is that somebody
 * removes it by hand.
 */
export function isUnderWorktreesDir(dir: string, env: WorktreeEnv = process.env): boolean {
  return worktreePlace(dir, env) !== null;
}

/** A git ref name we are willing to put on a command line. */
function looksLikeBranch(branch: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._\/-]{0,200}$/.test(branch) && !branch.includes("..");
}

/**
 * Remove a worktree: prove whose it is, check, then remove that directory.
 *
 * `primaryDir` is the APP's primary checkout, which need not be the one this code
 * is in: the registration, the check and the remover are all the app's.
 *
 * **Steps 1 and 2 make three independent claims into one.** The page sends a
 * directory and a branch. Step 1 asks this repository's git whether the
 * directory is one of its registered worktrees — by the tree's root, exactly as
 * git spells it — and step 2 asks which branch that tree is on. Without step 1
 * a tree of some OTHER repository that happened to be on a branch of the same
 * name would have its data checked, and ours removed. That could not arise while
 * the route insisted on `<primary>/.claude/worktrees/`; the external root is
 * shared by shape alone, so git is asked instead (GPT Sol, plan review of
 * 261005l). A spelling git does not use — a symlinked path — fails step 1, which
 * is a refusal and the safe direction.
 *
 * **Step 3 is the whole reason this is an enacted action and not a sentence.**
 * `npm run worktree:check` exists because `data/` and `.env.local` are
 * gitignored, so a clean `git status` reports "safe" over the top of a pipeline
 * run that cost money — and `git worktree remove` refuses over modified and
 * untracked files but NOT over ignored ones, so for the case that matters most
 * nothing else is looking. It exits 0 for safe, 1 for blocked, 2 for "could not
 * even look", and all three are handled by `exit-zero`: an unknown is a
 * blocker, which is the check's own rule. **It is the primary's copy, run with
 * `--root <tree>`** since 2026-10-05 (qi-k2jjejb2): `npm run worktree:check`
 * standing in the tree needed the tree's own `tsx`, and a tree under the
 * external root that was never set up has none, so the plan stopped here and
 * the page could not remove it. `--root` refuses anything that is not the top
 * of one of this repository's work trees, and step 1 has already asked git.
 *
 * Step 4 is `scripts/worktree-remove.ts` standing in that directory, with no
 * branch selector: two registrations can share a branch, and a branch can move
 * after step 2 (GPT Sol, code review of 261005l; until then it was
 * `worktree:sweep -- remove --branch`, a thin forward to the same function).
 * **It is the PRIMARY's copy of the script, run by the primary's `tsx`**, which
 * is what `.claude/hooks/worktree-remove.sh` does and for its reasons: the
 * tree's own copy is as old as its branch and is the code being deleted, and a
 * tree under the external root that was never set up has no `tsx` at all. It
 * re-runs every guard including a fresh fetch, so a verdict from ten minutes
 * ago cannot cascade. Two of its
 * refusals are worth knowing before somebody reports them as bugs: it will not
 * remove a worktree whose session is still alive, that a process is running in,
 * or whose liveness could not be checked, however merged it looks; and it will
 * not remove one whose branch is not an ancestor of `origin/dev`.
 * **A refusal from any step is the system working**, not a failure to route
 * around.
 */
export function planRemoveWorktree(
  action: EnactedAction,
  input: { dir: string; branch: string; primaryDir: string },
  env: WorktreeEnv = process.env,
): PlanResult {
  if (action.id !== "remove-worktree") return planNo("bad-input", `planRemoveWorktree was given the '${action.id}' action`);
  const dir = normalizeDir(input.dir);
  const primaryDir = normalizeDir(input.primaryDir);
  if (!isAbsolutePosix(dir)) return planNo("bad-input", `'${input.dir}' is not an absolute path`);
  if (!isPlainAbsolutePath(primaryDir)) return planNo("bad-input", `'${input.primaryDir}' is not a plain absolute path`);
  if (dir === primaryDir) return planNo("never-the-primary-checkout", "that directory is the primary checkout, not a worktree");
  const place = worktreePlace(dir, env);
  if (place === null) {
    return planNo(
      "not-a-worktree",
      `'${dir}' is not a plain path under a .claude/worktrees/ directory or under ${externalWorktreeRoot(env)}/, so this refuses to remove it`,
    );
  }
  if (!looksLikeBranch(input.branch)) return planNo("bad-input", `'${input.branch}' is not a branch name this will put on a command line`);
  // Every step is about the TREE, whichever directory inside it the row was in.
  const tree = place.root;

  return {
    ok: true,
    plan: {
      action,
      steps: [
        {
          argv: ["git", "worktree", "list", "--porcelain", "-z"],
          cwd: primaryDir,
          why: "Is that directory a registered worktree of THIS repository? Its path only looks like one, and removal will run in that directory.",
          pass: { kind: "stdout-has-record", record: `worktree ${tree}` },
        },
        {
          argv: ["git", "-C", tree, "rev-parse", "--abbrev-ref", "HEAD"],
          cwd: primaryDir,
          why: "Is that branch the one actually checked out in that directory? dir and branch arrive from the page as two independent claims, and only this makes them one.",
          pass: { kind: "stdout-has-line", line: input.branch },
        },
        {
          argv: [`${primaryDir}/node_modules/.bin/tsx`, `${primaryDir}/scripts/worktree-check.ts`, "--root", tree],
          cwd: primaryDir,
          why: "Is anything in there that exists nowhere else? git status cannot answer this: data/ and .env.local are gitignored, and an unknown counts as a blocker. It is the primary checkout's copy of worktree:check, told which tree: one that was never set up has no dependencies to run its own.",
          pass: { kind: "exit-zero" },
        },
        {
          argv: [`${primaryDir}/node_modules/.bin/tsx`, `${primaryDir}/scripts/worktree-remove.ts`],
          cwd: tree,
          why: "The guarded removal of this directory, which re-runs its own classification and a fresh fetch. It is the primary checkout's copy of the remover, standing in the tree: selecting by branch could remove a different tree if the branch moved after the pairing check, and the tree's own copy is the code being deleted.",
          pass: { kind: "exit-zero" },
        },
      ],
    },
  };
}

/**
 * Kill a session: prove the name still means this session, then let
 * `gjd-remote` do it.
 *
 * **The verify step exists because `gjd-remote kill` takes a NAME**, and the
 * hardest-won rule in the direction doc is that names are reassigned when a
 * session dies. gjd-remote resolves the name to a handle and kills the handle,
 * which closes the window inside itself; what it cannot know is that the name
 * meant something else when the dashboard rendered the row. So step 1 asks tmux
 * for the live `<handle> <name>` pairs and the runner requires ours to be among
 * them. That is the "execution generation" the direction doc asks for, spelled
 * as data.
 *
 * We do not grow a second way to kill. `gjd-remote kill` reads the Claude uuid
 * before killing so the log records it, and matching by uuid is what makes
 * `gjd-remote log` able to say what was killed after `ls` has renamed it.
 */
export function planKillSession(action: EnactedAction, input: { name: string; sessionId: string; toolDir: string }): PlanResult {
  if (action.id !== "kill-session") return planNo("bad-input", `planKillSession was given the '${action.id}' action`);
  const toolDir = normalizeDir(input.toolDir);
  if (!isAbsolutePosix(toolDir)) return planNo("bad-input", `'${input.toolDir}' is not an absolute path`);
  if (!/^\$\d+$/.test(input.sessionId)) return planNo("bad-input", `'${input.sessionId}' is not a tmux session handle`);
  // tmux session names on this box are slugs and job stamps. A name with a
  // newline in it would break the line comparison below, and one starting with
  // `-` would be read as a flag.
  if (input.name === "" || input.name.startsWith("-") || /[\s\0]/.test(input.name)) {
    return planNo("bad-input", `'${input.name}' is not a session name this will put on a command line`);
  }

  return {
    ok: true,
    plan: {
      action,
      steps: [
        {
          argv: ["tmux", "list-sessions", "-F", "#{session_id} #{session_name}"],
          cwd: toolDir,
          why: "Does that name still mean that session? Names are reassigned when a session dies, and a kill on a recycled name is not an error you get to take back.",
          pass: { kind: "stdout-has-line", line: `${input.sessionId} ${input.name}` },
        },
        {
          argv: ["npx", "tsx", "scripts/gjd-remote.ts", "kill", input.name],
          cwd: toolDir,
          why: "gjd-remote's own kill, which records the Claude uuid in the log before the session goes.",
          pass: { kind: "exit-zero" },
        },
      ],
    },
  };
}

/**
 * SIGTERM a list of pids somebody has already judged.
 *
 * **A list of pids, never a pattern.** `pkill -f vite` on this box takes out
 * every other agent's dev server, and `pkill -f <string>` matches the shell
 * running it. The caller resolves candidates to records, runs each through
 * `killVerdict`, and hands the survivors here.
 *
 * TERM and not KILL, and no escalation. A vitest run given TERM tears down its
 * workers and releases its lockfiles; `-9` leaves them. If a process survives
 * TERM, that is worth a second look by a person rather than a second signal
 * fired automatically.
 *
 * Every step is `best-effort`, because a pid that exited between the scan and
 * the signal is the ordinary case: `kill` exits non-zero for it, and treating
 * that as a failure would abandon the rest of the list.
 */
export function planKillProcesses(action: EnactedAction, input: { pids: readonly number[]; cwd: string }): PlanResult {
  if (action.id !== "kill-test-suites" && action.id !== "kill-safe-processes") {
    return planNo("bad-input", `planKillProcesses was given the '${action.id}' action`);
  }
  const cwd = normalizeDir(input.cwd);
  if (!isAbsolutePosix(cwd)) return planNo("bad-input", `'${input.cwd}' is not an absolute path`);
  if (input.pids.length === 0) return planNo("no-pids", "nothing matched the rule, so there is nothing to kill");
  for (const pid of input.pids) {
    // pid 1 is init and a negative pid is a PROCESS GROUP — `kill -TERM -1`
    // signals every process the user may signal, which on this box is the whole
    // fleet. Refusing the batch rather than filtering it: a caller that handed
    // us a -1 does not know what it is holding.
    if (!Number.isSafeInteger(pid) || pid <= 1) return planNo("bad-input", `${pid} is not a pid this will signal`);
  }

  return {
    ok: true,
    plan: {
      action,
      steps: input.pids.map((pid) => ({
        argv: ["kill", "-TERM", String(pid)],
        cwd,
        why: `SIGTERM ${pid}. Already gone is not a failure.`,
        pass: { kind: "best-effort" } as StepPass,
      })),
    },
  };
}

/* ------------------------------------------------------------------ *
 * "Safe to kill" as a rule with a name.
 * ------------------------------------------------------------------ */

/**
 * One process, as `ps` and `/proc` describe it.
 *
 * Raw fields rather than a verdict, for the reason `SteerIo` returns raw
 * output: the classifying is the part that can be wrong, so it belongs on this
 * side of the seam where a fixture can drive it.
 *
 * `comm` IS TRUNCATED TO 15 CHARACTERS by the kernel and can contain a space —
 * measured on this box, the tmux server's is `tmux: server`, a supabase
 * postgres wrapper's is `.postgres-wrapp`, and a vitest node's is
 * `node-MainThread`. Every rule below is written against that reality rather
 * than against a tidy program name.
 */
export type ProcRecord = {
  pid: number;
  ppid: number;
  /** `ps -o comm=`. Truncated to 15 chars; may contain a space. */
  comm: string;
  /** `ps -o args=`. The whole command line. */
  args: string;
  /** `readlink /proc/<pid>/cwd`, or null when it could not be read. */
  cwd: string | null;
  rssKiB: number;
  etimeSeconds: number;
};

/** Whose ancestry we must not cut, and where the pid tree comes from. */
export type KillContext = {
  /** This process. `parseParents` from steer.ts produces the map. */
  selfPid: number;
  parents: ReadonlyMap<number, number>;
};

/** Reasons a kill is refused, whatever else is true of the process. */
export type KillRefusalRule =
  /** pid 0 or 1, or a negative number, which `kill` reads as a process group. */
  | "pid-out-of-range"
  /** It is us, or something we are running inside. Killing it kills the killer. */
  | "self-or-ancestor"
  /** Its program is on the protected list: an agent, the terminal multiplexer, a database. */
  | "protected-program"
  /** Nothing matched. The default, and the reason this file is a list rather than a judgement. */
  | "no-rule-matched";

/** The named rules under which a process may be killed. */
export type SafeKillRule =
  /**
   * Its working directory has been deleted out from under it. The strongest
   * available evidence of an orphan — rule 2 of diagnose-box-resources.md's
   * four questions — and it is what a removed worktree leaves behind.
   */
  | "cwd-deleted"
  /**
   * A browser started with `--remote-debugging-pipe` whose launcher has exited.
   * The pipe died with the parent, so **nothing can reconnect to it**, which is
   * exactly the distinction that doc draws: a `--remote-debugging-port` browser
   * outlives its launcher on purpose and a live session can reattach, so that
   * one is not safe and is not matched here.
   */
  | "orphaned-debug-pipe-browser";

/** The rule under which a test suite may be killed. */
export type TestSuiteRule = "vitest-runner";

export type KillRule = SafeKillRule | TestSuiteRule;

export const SAFE_KILL_RULES: readonly SafeKillRule[] = ["cwd-deleted", "orphaned-debug-pipe-browser"];

export type KillVerdict =
  | { kill: true; rule: KillRule; why: string }
  | { kill: false; refusal: KillRefusalRule; why: string };

/**
 * Programs that are never killed by this tool, matched on a prefix of `comm`.
 *
 * A prefix because `comm` is truncated to 15 characters, so a longer protected
 * name arrives cut short; matching a prefix means a program whose first
 * characters look protected is refused rather than killed, which is the
 * direction to be wrong in.
 *
 * **`claude` is on this list**, and that is the entry that matters: a Claude
 * process with a deleted working directory still holds somebody's context, and
 * ending it is `kill-session`'s job with `kill-session`'s confirmation, never a
 * side effect of a box-health sweep.
 */
export const PROTECTED_COMM_PREFIXES: readonly string[] = [
  "systemd",
  "init",
  "sshd",
  "tmux",
  "mosh-server",
  "claude",
  "postgres",
  ".postgres",
  "docker",
  "containerd",
  "cron",
  "atd",
  "sudo",
  "su",
  "login",
  "agetty",
  "nginx",
  "dbus",
  "gpg-agent",
  "beam.smp",
];

function isProtected(comm: string): boolean {
  const name = comm.trim().toLowerCase();
  return PROTECTED_COMM_PREFIXES.some((p) => name.startsWith(p));
}

/**
 * `readlink /proc/<pid>/cwd` marks a removed directory with a ` (deleted)`
 * suffix. Anchored at the end, because a directory can legitimately be called
 * `notes (deleted)` and the kernel's marker is always last.
 */
export function hasDeletedCwd(cwd: string | null): boolean {
  return cwd !== null && / \(deleted\)$/.test(cwd);
}

/**
 * Split a command line into tokens for looking at argv[0] and argv[1].
 *
 * Naive on whitespace, and that is fine for what it is used for: an argument
 * containing a space cannot make a token END with `/node_modules/.bin/vitest`
 * unless it really is that path, and the rules below only ever ask whether some
 * token has that shape.
 */
function tokens(args: string): string[] {
  return args.trim().split(/\s+/).filter((t) => t !== "");
}

/**
 * Is this the process that runs a vitest suite?
 *
 * **Matched on an EXECUTABLE PATH, never on the string "vitest" appearing
 * anywhere.** That is the trap diagnose-box-resources.md names twice: `pgrep -f
 * <name>` matches command lines rather than programs, and on 2026-09-04 it
 * counted 162 "chrome" processes that were mostly MCP servers whose arguments
 * mentioned chrome. An agent editing `vitest.config.ts`, or running
 * `grep -r vitest`, has "vitest" on its command line and must not be killed for
 * it.
 *
 * The argument position matters too: `vim /repo/node_modules/.bin/vitest`
 * names a Vitest executable path, but argv[0] says the process is an editor.
 * Searching every token would turn that editor into a kill candidate.
 *
 * The real shapes on this box, measured 2026-09-08:
 *
 *   sh   -c vitest run
 *   node /home/greg/.../<worktree>/node_modules/.bin/vitest run
 *
 * We match the second and not the first. Killing the node makes the `sh -c`
 * that is waiting on it exit by itself; killing the `sh` would orphan the node,
 * which is the wrong half to take.
 */
export function isVitestRunner(proc: Pick<ProcRecord, "args">): boolean {
  const parts = tokens(proc.args);
  const matchesVitestPath = (part: string): boolean =>
    part.endsWith("/node_modules/.bin/vitest") ||
    part.endsWith("/node_modules/vitest/vitest.mjs") ||
    /\/node_modules\/vitest\/dist\/.*\.m?js$/.test(part);
  // Keep this a subset of the old lexical matcher: normalisation may reject a
  // traversal out of Vitest, but must never create a new kill match.
  const isVitestExecutable = (part: string): boolean =>
    matchesVitestPath(part) && matchesVitestPath(posix.normalize(part));

  const argv0 = parts[0];
  if (argv0 === undefined) return false;
  if (isVitestExecutable(argv0)) return true;

  const argv0Basename = argv0.slice(argv0.lastIndexOf("/") + 1);
  if (argv0Basename !== "node" && argv0Basename !== "nodejs") return false;

  // A bare option not listed here refuses classification. Node adds both flags
  // and value-taking options over time; guessing either arity can skip the real
  // script and turn a later Vitest-shaped argument into a kill match.
  const optionsWithoutSeparateValues = new Set([
    "--",
    "-c",
    "--check",
    "-i",
    "--interactive",
    "--abort-on-uncaught-exception",
    "--inspect",
    "--inspect-brk",
    "--inspect-wait",
    "--experimental-import-meta-resolve",
    "--experimental-vm-modules",
    "--enable-source-maps",
    "--no-warnings",
    "--trace-warnings",
    "--trace-deprecation",
    "--watch",
    "--watch-preserve-output",
  ]);
  const optionsWithSeparateValues = new Set([
    "--require",
    "-r",
    "--import",
    "--conditions",
    "-C",
    "--loader",
    "--experimental-loader",
    "--title",
    "--icu-data-dir",
    "--diagnostic-dir",
    "--inspect-port",
    "--debug-port",
    "--redirect-warnings",
    "--openssl-config",
  ]);
  const nodeModesWithoutAnEntryPoint = new Set(["-e", "--eval", "-p", "--print", "--run", "--test"]);
  for (let i = 1; i < parts.length; i += 1) {
    const part = parts[i];
    if (part === undefined) return false;
    if (
      nodeModesWithoutAnEntryPoint.has(part) ||
      part.startsWith("--eval=") ||
      part.startsWith("--print=") ||
      part.startsWith("--run=") ||
      (/^-[ep].+/.test(part) && part !== "--")
    ) return false;
    if (part !== "-" && part.startsWith("-")) {
      const hasInlineValue = part.includes("=") || /^-[rC].+/.test(part);
      if (hasInlineValue || optionsWithoutSeparateValues.has(part)) continue;
      if (optionsWithSeparateValues.has(part)) {
        i += 1;
        continue;
      }
      return false;
    }
    return isVitestExecutable(part);
  }
  return false;
}

/** Is this one of the exact browser program names used by the kill rule? */
export function isBrowserProgram(proc: Pick<ProcRecord, "comm">): boolean {
  const name = proc.comm.trim().toLowerCase();
  // An exact match on the program name. `chrome_crashpad` is a real comm on
  // this box (16 of them right now) and is not a browser; a prefix test would
  // have taken it.
  return name === "chrome" || name === "chromium" || name === "google-chrome";
}

/**
 * A browser whose launcher has gone and which nothing can reattach to.
 *
 * All three conditions are load-bearing. `--remote-debugging-pipe` rather than
 * `--remote-debugging-port`, because the port variant is designed to outlive
 * its launcher and a live session can reconnect to it — on 2026-09-04 an
 * orphaned-looking browser turned out to belong to a session with 15 live
 * processes. `ppid === 1` because that is what "the launcher exited" looks
 * like, and it is evidence rather than proof, which is why it is paired with
 * the pipe. And `comm` rather than `args`, so the MCP servers currently running
 * on this box with `--browser chrome` in their arguments — which are not
 * browsers — do not match.
 */
export function isOrphanedDebugPipeBrowser(proc: ProcRecord): boolean {
  if (!isBrowserProgram(proc)) return false;
  if (proc.ppid !== 1) return false;
  return proc.args.includes("--remote-debugging-pipe");
}

export type KillPolicy = "safe-to-kill" | "test-suites";

/**
 * May this process be killed under this policy?
 *
 * **THE REFUSALS ARE CHECKED FIRST AND THEY WIN.** A vitest run whose parent is
 * this very server, or a `claude` with a deleted working directory, is refused
 * however well it matches. That ordering is the file's one real safety
 * property, and the test that proves it is the one that feeds a matching
 * process that is also protected and asserts the refusal.
 *
 * The `never` on the policy switch means a third policy cannot inherit
 * `safe-to-kill`'s rules by accident.
 */
export function killVerdict(proc: ProcRecord, policy: KillPolicy, ctx: KillContext): KillVerdict {
  if (!Number.isSafeInteger(proc.pid) || proc.pid <= 1) {
    return { kill: false, refusal: "pid-out-of-range", why: `${proc.pid} is not a pid this will ever signal` };
  }
  // `descendsFrom(selfPid, proc.pid, …)` is true when proc is US or an ancestor
  // of us. Reused from steer.ts rather than written again: it is bounded at 32
  // hops and stops on a repeated pid, because a process table read a line at a
  // time can contain a cycle that existed at no instant.
  if (descendsFrom(ctx.selfPid, proc.pid, ctx.parents)) {
    return { kill: false, refusal: "self-or-ancestor", why: `pid ${proc.pid} is this process or something it is running inside` };
  }
  if (isProtected(proc.comm)) {
    return { kill: false, refusal: "protected-program", why: `'${proc.comm.trim()}' is on the protected list and is never killed here` };
  }

  switch (policy) {
    case "test-suites":
      if (isVitestRunner(proc)) {
        return { kill: true, rule: "vitest-runner", why: `pid ${proc.pid} is a vitest runner; a killed suite is re-runnable` };
      }
      return { kill: false, refusal: "no-rule-matched", why: `pid ${proc.pid} is not a vitest runner` };
    case "safe-to-kill":
      if (hasDeletedCwd(proc.cwd)) {
        return { kill: true, rule: "cwd-deleted", why: `pid ${proc.pid} is running in a directory that has been deleted: ${proc.cwd}` };
      }
      if (isOrphanedDebugPipeBrowser(proc)) {
        return {
          kill: true,
          rule: "orphaned-debug-pipe-browser",
          why: `pid ${proc.pid} is a browser on a debugging PIPE whose launcher has exited, so nothing can reconnect to it`,
        };
      }
      return { kill: false, refusal: "no-rule-matched", why: `pid ${proc.pid} matches no rule in SAFE_KILL_RULES` };
    default: {
      const never: never = policy;
      return never;
    }
  }
}

/** Every process the policy would kill, with the rule that licensed each one. */
export function selectForKill(
  procs: readonly ProcRecord[],
  policy: KillPolicy,
  ctx: KillContext,
): { pid: number; rule: KillRule; why: string }[] {
  const chosen: { pid: number; rule: KillRule; why: string }[] = [];
  for (const proc of procs) {
    const verdict = killVerdict(proc, policy, ctx);
    if (verdict.kill) chosen.push({ pid: proc.pid, rule: verdict.rule, why: verdict.why });
  }
  return chosen;
}

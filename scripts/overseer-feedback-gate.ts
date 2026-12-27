#!/usr/bin/env -S npx tsx
/**
 * **Is there anything for the feedback sweep to do?** Asked by
 * scripts/overseer-tools/feedback-sweep-once.sh before it starts Claude, so that a day with
 * no new feedback costs nothing (docs/plans/261227a). Read-only.
 *
 *     npx tsx scripts/overseer-feedback-gate.ts
 *
 * Exit 0: there is work, listed one per line. Exit 10: every reading worked and there is none.
 * **Anything else: it could not tell**, which the wrapper makes the unit's failure. 10 and not 1,
 * so that a crash is never read as "nothing to do".
 *
 * It keeps no memory of what an earlier sweep was given. Work one of them left, because the box
 * was busy or its session died, is work again at the next (Sol's R4); each kind ends when a note,
 * a question, an `acted:` line or a running session says so.
 */
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { runAppCommand } from "../tools/fleet/app-command.js";
import { feedbackCommand, type FeedbackDocument } from "../tools/overseer/feedback-list.js";
import { type IdeaItem, isDispatchable, type QueueView, readQueue, viewOf } from "../tools/overseer/idea-queue.js";
import { idsNamed, questionsCommand, type QuestionsDocument } from "./overseer-questions.js";

export const NOTHING = 10;
const HOUR = 60 * 60 * 1000;
/** The needs check tells the Overseer of a reply within minutes; this is its time to act or queue it before a sweep does. */
export const REPLY_AGE_MS = 2 * HOUR;
/** Wider than the sweep's own 30 days: a report must not age out of being noticed. */
const SINCE = "90d";

export type GateInput = {
  feedback: FeedbackDocument;
  questions: QuestionsDocument;
  queue: QueueView;
  /** The names of the box's live sessions. Asked only when a queue item says one has the work. */
  liveSessions: () => ReadonlySet<string>;
  nowMs: number;
};

/** What there is to do, one line each: fixed words and ids, never a reader's words, because the prompt carries it. */
export function feedbackWork({ feedback, questions, queue, liveSessions, nowMs }: GateInput): string[] {
  const all = [...queue.items, ...queue.settled].map((item) => ({ item, named: idsNamed(item.metadata.source) }));
  const naming = (id: string): IdeaItem[] => all.filter(({ named }) => named.has(id)).map(({ item }) => item);
  const work: string[] = [];

  /* Nobody has it, or whoever had it is gone and left no record. A queue item alone never settles anything. */
  const unfinished = (what: string, key: string, shared: boolean): void => {
    const items = shared ? [] : naming(key);
    if (items.length === 0) {
      work.push(`${what}: no record of it, and no queue item names it`);
      return;
    }
    if (items.some((item) => item.needsGreg && item.lifecycle === "queued")) return;
    for (const item of items) {
      // Ready to dispatch is said below, once per item.
      if (item.lifecycle === "queued" && isDispatchable(queue, item)) return;
      if (item.lifecycle === "dispatched" && item.dispatchedTo !== null && liveSessions().has(item.dispatchedTo)) return;
    }
    work.push(`${what}: no record of it, and ${items.map((item) => `${item.id} is ${stateOf(item)}`).join(", ")}`);
  };
  for (const report of feedback.reports) unfinished(`report ${report.id}`, report.id, report.shared);
  if (feedback.addenda === null) work.push("addenda: production has no table for them, so how many are waiting is unknown");
  else for (const one of feedback.addenda.left) unfinished(`addendum ${one.id} to report ${one.reportId}`, `addendum:${one.id}`, one.shared);

  for (const { item, named } of all) {
    const about = named.size > 0 || /(?:^|[^a-z0-9])q-[a-z0-9]{6}(?![a-z0-9])/.test(item.metadata.source ?? "");
    if (about && isDispatchable(queue, item)) work.push(`queue item ${item.id}: about feedback, and ready to dispatch`);
  }
  for (const reply of questions.replies) {
    if (nowMs - Date.parse(reply.createdAt) >= REPLY_AGE_MS) unfinished(`reply ${reply.id} to question ${reply.questionId}`, reply.id, false);
  }
  const each = (ids: readonly string[], say: (id: string) => string): void => void work.push(...ids.map(say));
  each(questions.waitingWithoutQuestion, (id) => `report ${id}: waiting on Greg, and no open question asks him`);
  each(questions.incompleteSplits, (id) => `report ${id}: split, and a part has no note`);
  each(questions.unpublished, (id) => `question ${id}: not published, so Greg cannot see it`);
  each(questions.differs, (id) => `question ${id}: its published copy is not what its file says`);
  each([...new Set([...feedback.problems, ...questions.unreadableNotes])], (problem) => `note header unreadable: ${problem}`);
  return work;
}

function stateOf(item: IdeaItem): string {
  if (item.lifecycle === "dispatched") return `with session ${item.dispatchedTo ?? "(none named)"}, which is not running`;
  if (item.lifecycle === "queued") return item.authority.kind === "authorized" ? "edited since it was authorised" : "not authorised";
  return item.lifecycle;
}

function liveSessionNames(): ReadonlySet<string> {
  const run = spawnSync("tmux", ["list-sessions", "-F", "#{session_name}"], { encoding: "utf8", timeout: 10_000 });
  if (run.status !== 0) throw new Error(`which sessions are running could not be read: ${run.stderr?.trim() || run.error?.message || `tmux exited ${String(run.status)}`}`);
  return new Set(run.stdout.split("\n").filter((name) => name !== ""));
}

async function main(): Promise<number> {
  const read = readQueue();
  const queue = viewOf(read);
  if (queue === null) throw new Error(`the Overseer's queue cannot be read: ${read.kind === "unreadable" ? read.why : ""}`);
  if (queue.problems.length > 0) throw new Error(`the Overseer's queue has ${queue.problems.length} problem(s), so it may be missing items`);
  const [feedback, questions] = await Promise.all([runAppCommand(feedbackCommand(SINCE)), runAppCommand(questionsCommand)]);
  if (!feedback.ok) throw new Error(feedback.why);
  if (!questions.ok) throw new Error(questions.why);
  const work = feedbackWork({ feedback: feedback.value, questions: questions.value, queue, liveSessions: liveSessionNames, nowMs: Date.now() });
  console.log(`read ${feedback.value.read.reports} report(s) since ${feedback.value.since}, ${questions.value.replies.length} unacted reply(ies)`);
  for (const one of work) console.log(one);
  if (work.length === 0) {
    console.log("nothing for the sweep to do");
    return NOTHING;
  }
  console.log(`${work.length} thing(s) for the sweep`);
  return 0;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (cause: unknown) => {
      console.error(`feedback gate: cannot tell whether there is work: ${cause instanceof Error ? cause.message : String(cause)}`);
      process.exitCode = 2;
    },
  );
}

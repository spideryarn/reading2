#!/usr/bin/env -S npx tsx
/**
 * **Which feedback nobody has taken**: every report and addendum in production that
 * no `docs/user-feedback/` note and no queue item's `source` names.
 *
 *     npx tsx scripts/overseer-feedback.ts [--since 30d | 12h | <ISO date>]
 *
 * The feedback sweep starts here (docs/project/feedback-reports.md). Read-only. It
 * asks the app for its half by command, so it says nothing the app's database did
 * not (tools/overseer/feedback-list.ts).
 *
 * Exit 0: the list, possibly empty. Exit 2: production, the notes or the queue could
 * not be read, which is **not** "nothing to do".
 *
 * With `OVERSEER_FEEDBACK_RECEIPT` set to a path, a list that was read leaves its last
 * line there. scripts/overseer-tools/feedback-sweep-once.sh calls no sweep a success
 * without it.
 */
import path from "node:path";
import { parseArgs } from "node:util";

import { runAppCommand } from "../tools/fleet/app-command.js";
import { writeAtomically } from "../tools/overseer/jsonl.js";
import { feedbackCommand, queueEntries, renderFeedbackList } from "../tools/overseer/feedback-list.js";
import { readQueue } from "../tools/overseer/idea-queue.js";

async function main(): Promise<number> {
  const refuse = (why: string): number => {
    console.error(why);
    return 2;
  };
  let since: string | undefined;
  try {
    since = parseArgs({ options: { since: { type: "string" } } }).values.since;
  } catch (cause) {
    return refuse(`${(cause as Error).message}\nusage: overseer-feedback.ts [--since 30d | 12h | <ISO date>]`);
  }
  /* The queue first: one that cannot be read stops the run before production is asked. */
  const queue = queueEntries(readQueue());
  if (!queue.ok) return refuse(queue.why);
  const answer = await runAppCommand(feedbackCommand(since));
  if (!answer.ok) return refuse(answer.why);
  const lines = renderFeedbackList(answer.value, queue.entries);
  console.log(lines.join("\n"));
  const receipt = process.env["OVERSEER_FEEDBACK_RECEIPT"] ?? "";
  if (receipt !== "") {
    try {
      // Whole or not at all; the last word is what feedback-sweep-once.sh looks for.
      writeAtomically(receipt, path.dirname(receipt), `${lines.at(-1)}\ncomplete\n`);
    } catch (cause) {
      // The list stands; the sweep will be reported failed, which is the safe side.
      console.error(`the list above was read, but its receipt could not be written: ${(cause as Error).message}`);
    }
  }
  return 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (cause: unknown) => {
    console.error(cause instanceof Error ? cause.message : String(cause));
    process.exitCode = 2;
  },
);

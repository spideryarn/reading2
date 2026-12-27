/**
 * What the app says is waiting among Greg's questions and replies, read by command:
 * `scripts/feedback-questions.ts --json` there. The feedback gate and the needs check both ask.
 */
import type { AppCommand } from "../tools/fleet/app-command.js";

export type QuestionsDocument = {
  target: string;
  replies: { id: string; questionId: string; title: string | null; createdAt: string }[];
  unpublished: string[];
  differs: string[];
  waitingWithoutQuestion: string[];
  incompleteSplits: string[];
  unreadableNotes: string[];
  abuse: string[];
};

const QUESTIONS_SCHEMA = 1;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isTexts = (v: unknown): v is string[] => Array.isArray(v) && v.every((one) => typeof one === "string" && one !== "");
const isReply = (v: unknown): v is QuestionsDocument["replies"][number] =>
  isRecord(v) &&
  typeof v["id"] === "string" &&
  /^spya-[a-z0-9]{6}$/.test(v["id"]) &&
  typeof v["questionId"] === "string" &&
  /^q-[a-z0-9]{6}$/.test(v["questionId"]) &&
  (v["title"] === null || typeof v["title"] === "string") &&
  typeof v["createdAt"] === "string" &&
  Number.isFinite(Date.parse(v["createdAt"]));

export const questionsCommand: AppCommand<QuestionsDocument> = {
  what: `Greg's questions and replies (feedback-questions v${QUESTIONS_SCHEMA})`,
  script: "feedback-questions.ts",
  args: ["--json"],
  timeoutMs: 120_000,
  maxBytes: 4 * 1024 * 1024,
  env: ["PGSSLROOTCERT"],
  parse(raw) {
    const no = (why: string) => ({ ok: false, why }) as const;
    if (!isRecord(raw) || raw["kind"] !== "feedback-questions") return no("it is not a feedback-questions document");
    if (raw["schema"] !== QUESTIONS_SCHEMA) return no(`it is schema ${JSON.stringify(raw["schema"])} and this build reads ${QUESTIONS_SCHEMA}`);
    if (typeof raw["target"] !== "string" || !Array.isArray(raw["replies"]) || !raw["replies"].every(isReply)) return no("its target or replies are incomplete");
    for (const list of ["unpublished", "differs", "waitingWithoutQuestion", "incompleteSplits", "unreadableNotes", "abuse"]) {
      if (!isTexts(raw[list])) return no(`its ${list} is not a list of names`);
    }
    return { ok: true, value: raw as unknown as QuestionsDocument };
  },
};

/** Every report, addendum and reply id a queue item's `source` names, as `spya-…` or `addendum:spya-…`. */
export function idsNamed(source: string | null): Set<string> {
  return new Set([...(source ?? "").matchAll(/(?:^|[^a-z0-9])((?:addendum:)?spya-[a-z0-9]{6})(?![a-z0-9])/g)].map((match) => match[1] as string));
}

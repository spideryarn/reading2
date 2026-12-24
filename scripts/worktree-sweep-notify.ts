/**
 * How the worktree sweep tells the Overseer: it runs the control plane's
 * `scripts/box-notify.ts`, which owns the address, the envelope and the retries.
 *
 * Two calls, because the envelope has to be on disk between them
 * (worktree-sweep-daily.ts § deliverSweepPending). The envelope is the control
 * plane's and is handed back exactly as it came.
 *
 * **What a command that failed means differs.** `prepare` sends nothing, so no
 * answer is `not-sent`. `post` may have been stopped after the message went, so no
 * answer is `uncertain`, and the same envelope is posted again next time.
 */
import { askControlPlane, type Question } from "./control-plane.js";

export type SweepEnvelope = Readonly<Record<string, unknown>>;

export type NotifyOutcome =
  | { kind: "sent"; to: string }
  /** Nothing was typed. A new envelope is safe. */
  | { kind: "not-sent"; why: string }
  /** It may have been typed. Only this envelope may be posted again. */
  | { kind: "uncertain"; why: string }
  /** It can no longer be known. Do not post it again. */
  | { kind: "abandoned"; why: string };

export type Prepared = { kind: "ready"; envelope: SweepEnvelope; to: string } | { kind: "not-sent"; why: string };

export type SweepNotifier = { prepare(text: string): Prepared; post(envelope: SweepEnvelope, to: string): NotifyOutcome };

const COMMON = { script: "box-notify.ts", maxBytes: 1024 * 1024, kind: "box-notify", schema: 1 } as const;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

/** One read of the dashboard, which waits 20 s at most. */
export const prepareQuestion = (text: string): Question<Prepared> => ({
  ...COMMON,
  what: "who to tell (box-notify v1)",
  args: ["prepare"],
  input: text,
  timeoutMs: 60_000,
  parse({ outcome }) {
    if (!isRecord(outcome)) return null;
    const { kind, envelope, to, why } = outcome;
    if (kind === "ready" && isRecord(envelope) && isText(to)) return { kind, envelope, to };
    return kind === "not-sent" && isText(why) ? { kind, why } : null;
  },
});

/** Three tries of 90 s with 30 s between them, and room to start. */
export const postQuestion = (envelope: SweepEnvelope, to: string): Question<NotifyOutcome> => ({
  ...COMMON,
  what: "whether the message went (box-notify v1)",
  args: ["post"],
  input: JSON.stringify({ envelope, to }),
  timeoutMs: 8 * 60_000,
  parse({ outcome }) {
    if (!isRecord(outcome)) return null;
    const { kind, to: sentTo, why } = outcome;
    if (kind === "sent") return isText(sentTo) ? { kind, to: sentTo } : null;
    return (kind === "not-sent" || kind === "uncertain" || kind === "abandoned") && isText(why) ? { kind, why } : null;
  },
});

export function boxNotifier(env: NodeJS.ProcessEnv = process.env): SweepNotifier {
  return {
    prepare(text) {
      const asked = askControlPlane(prepareQuestion(text), env);
      return asked.ok ? asked.value : { kind: "not-sent", why: asked.why };
    },
    post(envelope, to) {
      const asked = askControlPlane(postQuestion(envelope, to), env);
      return asked.ok ? asked.value : { kind: "uncertain", why: asked.why };
    },
  };
}

/** The journal line for an outcome. */
export function describeNotify(o: NotifyOutcome): string {
  switch (o.kind) {
    case "sent":
      return `told the Overseer (${o.to})`;
    case "not-sent":
      return `NOT told the Overseer, nothing typed — ${o.why}`;
    case "uncertain":
      return `delivery to the Overseer UNCERTAIN — ${o.why}`;
    case "abandoned":
      return `delivery to the Overseer cannot be confirmed, and this copy of the message will not be sent again — ${o.why}`;
    default: {
      const unreachable: never = o;
      return String(unreachable);
    }
  }
}

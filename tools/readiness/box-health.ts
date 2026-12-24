/** Whether the box is well enough to run a full check. The control plane measures and judges; this asks it. */
import { askControlPlane, type Question } from "../../scripts/control-plane.js";

const LEVELS = ["ok", "strained", "critical", "unknown"] as const;

/** Never without a reason, whatever the level. */
export type BoxHealth = { level: (typeof LEVELS)[number]; reasons: string[] };

export const BOX_HEALTH_QUESTION: Question<BoxHealth> = {
  what: "the box's health (box-health v1)",
  script: "box-health-report.ts",
  args: [],
  // Its slowest probe may take 10 s; the rest are quick.
  timeoutMs: 60_000,
  maxBytes: 1024 * 1024,
  kind: "box-health",
  schema: 1,
  parse(document) {
    const { level, reasons } = document;
    const known = LEVELS.find((one) => one === level);
    if (known === undefined || !Array.isArray(reasons) || reasons.length === 0) return null;
    return reasons.every((r): r is string => typeof r === "string" && r.trim() !== "") ? { level: known, reasons } : null;
  },
};

/** No answer is `unknown`, which the loop already treats as a reason not to run. */
export function readBoxHealth(env: NodeJS.ProcessEnv = process.env): BoxHealth {
  const asked = askControlPlane(BOX_HEALTH_QUESTION, env);
  return asked.ok ? asked.value : { level: "unknown", reasons: [asked.why] };
}

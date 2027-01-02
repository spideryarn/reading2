/**
 * **How often does a labels answer break its format, as pairs and under a schema?**
 * docs/investigations/270101a-labels-answer-shape-pairs-or-schema.md.
 *
 * ```
 * npx tsx evals/labels-answer-shape/run.ts --out <dir> --arms pairs,schema --draws 1 <slug>...   # paid
 * ```
 *
 * Two arms over production's own batches (`planBatches`) of articles in the local database:
 * - `pairs`: `labels/3`, `[[n, "…"], …]` asked for in prose, nothing enforcing it;
 * - `schema`: `labels/4`, `[{"n": 1, "label": "…"}, …]` under a strict JSON schema.
 *
 * Each row holds counts only. The raw answers go to `<dir>` too, which should be outside the repo:
 * a label says what somebody's article says.
 */
import fs from "node:fs";
import path from "node:path";
import { loadEnvLocal } from "../../src/env.js";
import { isMain } from "../../src/is-main.js";

const PAIRS_OUTPUT = `JSON only, no prose, no code fence. An array of [number, label] pairs, in order,
with exactly one pair for every numbered paragraph and no others:

{"labels": [[1, "..."], [2, "..."], [3, "..."]]}`;
type Arm = "pairs" | "schema";

/** Only labels/3 needs conversion. Let production diagnose malformed answers itself. */
export function forReplay(raw: string, arm: Arm): string {
  if (arm === "schema") return raw;
  try {
    const parsed = JSON.parse(raw) as { labels?: unknown } | null;
    if (!Array.isArray(parsed?.labels)) return raw;
    const labels = parsed.labels.map((entry: unknown) => {
      const pair = asPair(entry, "pairs");
      return pair ? { n: pair[0], label: pair[1] } : null;
    });
    return JSON.stringify({ labels });
  } catch {
    return raw;
  }
}

function asPair(entry: unknown, arm: Arm): [unknown, unknown] | undefined {
  if (arm === "pairs") {
    return Array.isArray(entry) && entry.length === 2 ? [entry[0], entry[1]] : undefined;
  }
  if (typeof entry !== "object" || entry === null || Object.keys(entry).length !== 2 ||
      !("n" in entry) || !("label" in entry)) return undefined;
  return [entry.n, entry.label];
}

/** What is wrong with an answer, as counts. Never a label. */
export function faultsOf(raw: string, arm: Arm, asked: number): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (k: string): void => {
    out[k] = (out[k] ?? 0) + 1;
  };
  let labels: unknown;
  try {
    labels = (JSON.parse(raw.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "")) as { labels?: unknown }).labels;
  } catch {
    return { unparseable: 1 };
  }
  if (!Array.isArray(labels)) return { "not-a-list": 1 };
  const seen = new Set<number>();
  for (const e of labels as unknown[]) {
    const pair = asPair(e, arm);
    if (!pair) {
      add(arm === "pairs" && Array.isArray(e) ? `not-a-pair(length ${e.length})` : `not-a-pair(${typeof e})`);
      continue;
    }
    const [n, label] = pair;
    if (typeof n !== "number" || !Number.isInteger(n)) { add(`not-an-integer(${typeof n})`); continue; }
    if (seen.has(n)) { add("twice"); continue; }
    seen.add(n);
    if (n < 1 || n > asked) add("out-of-range");
    else if (typeof label !== "string" || label.trim() === "") add("empty");
  }
  for (let n = 1; n <= asked; n++) if (!seen.has(n)) add("missing");
  return out;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const take = (flag: string): string => {
    const i = args.indexOf(flag);
    if (i === -1 || args[i + 1] === undefined) throw new Error(`${flag} is required`);
    return args.splice(i, 2)[1]!;
  };
  const out = take("--out");
  const arms = take("--arms").split(",") as Arm[];
  const draws = Number(take("--draws"));
  loadEnvLocal();
  const { default: PQueue } = await import("p-queue");
  const labels = await import("../../src/labels.js");
  const { environmentOwnerId, runAsOwner } = await import("../../src/owner.js");
  const { streamMessage, messageText } = await import("../../src/messages-stream.js");
  const { withMessagesJsonSchema } = await import("../../src/messages-structured-output.js");
  const { collectSpend, totalSpend } = await import("../../src/ai-spend.js");
  const { costStore } = await import("../../src/store/ai-calls.js");
  const { closeDb } = await import("../../src/db/client.js");
  const { loadArticle } = await import("../../src/store/index.js");
  fs.mkdirSync(out, { recursive: true });
  const ownerId = environmentOwnerId();
  /* `labels/3`'s prompt is production's with its last paragraph put back. */
  const head = labels.SYSTEM.slice(0, labels.SYSTEM.indexOf("\nOUTPUT\n") + "\nOUTPUT\n\n".length);
  const queue = new PQueue({ concurrency: 20 });
  await runAsOwner(ownerId, async () => {
    for (const slug of args) {
      const { tree, blocks } = await loadArticle(slug);
      const outline = labels.renderOutline(tree);
      labels.planBatches(tree, blocks).forEach((batch, at) => {
        const { shared, own } = labels.batchParts(batch, blocks, outline);
        for (const arm of arms) for (let draw = 0; draw < draws; draw++) void queue.add(async () => {
          const body = {
            max_tokens: labels.labelCallBudget(batch.blocks.length),
            thinking: { type: "adaptive" as const },
            output_config: { effort: "low" as const },
            system: arm === "pairs" ? head + PAIRS_OUTPUT : labels.SYSTEM,
            messages: [{ role: "user" as const, content: [
              { type: "text" as const, text: shared, cache_control: { type: "ephemeral" as const } },
              { type: "text" as const, text: own },
            ] }],
          };
          const { result, report } = await collectSpend(async () => {
            try {
              const m = await streamMessage("labels", arm === "schema" ? withMessagesJsonSchema(body, labels.LABELS_OUTPUT_SCHEMA) : body, { power: "standard" }).finalMessage();
              const raw = messageText(m);
              fs.writeFileSync(path.join(out, `${slug}-${at}-${arm}-${draw}.raw.txt`), raw);
              const faults = m.stop_reason === "end_turn" ? faultsOf(raw, arm, batch.blocks.length) : { [String(m.stop_reason)]: 1 };
              /* The shift check, on the good entries only. */
              const by: Record<string, string> = {};
              try {
                for (const e of (JSON.parse(raw) as { labels: unknown[] }).labels) {
                  const pair = asPair(e, arm);
                  if (!pair) continue;
                  const [n, label] = pair;
                  if (typeof n !== "number" || !Number.isInteger(n)) continue;
                  const b = batch.blocks[n - 1];
                  if (b && typeof label === "string") by[b.id] = label;
                }
              } catch { /* counted above */ }
              let shifted = false;
              try { labels.detectShift(by, batch); } catch { shifted = true; }
              /* `vocab`: share of a label's content words found in its own paragraph; `words`: mean length. */
              const prose = batch.blocks.filter((b) => by[b.id] && !labels.isHeading(b));
              const shares = prose.map((b) => {
                const own = labels.contentWords(b.text); const w = [...labels.contentWords(by[b.id]!)];
                return w.length ? w.filter((x) => own.has(x)).length / w.length : 1;
              });
              const mean = (xs: number[]): number => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
              return { faults, shifted, vocab: mean(shares), words: mean(prose.map((b) => by[b.id]!.split(/\s+/).length)) };
            } catch (err) {
              return { failed: String(err).slice(0, 200) };
            }
          }, { attribution: { scopeKind: "eval", ownerId }, sink: (s) => costStore.record(s) });
          const sum = (pick: (c: (typeof report.calls)[number]) => number | null | undefined): number => report.calls.reduce((t, c) => t + (pick(c) ?? 0), 0);
          fs.appendFileSync(path.join(out, "rows.jsonl"), `${JSON.stringify({
            slug, batch: at, arm, draw, asked: batch.blocks.length, ...result,
            thinking: sum((c) => c.reasoningTokens), output: sum((c) => c.outputTokens), ms: sum((c) => c.ms),
            usd: report.calls.length ? totalSpend(report.calls).nanos / 1e9 : null,
          })}\n`);
        });
      });
    }
    await queue.onIdle();
  });
  await closeDb();
  const rows = fs.readFileSync(path.join(out, "rows.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as
    { arm: Arm; failed?: string; faults?: Record<string, number>; shifted?: boolean; vocab: number; words: number; thinking: number; output: number; ms: number; usd: number | null });
  for (const arm of ["pairs", "schema"] as const) {
    const mine = rows.filter((r) => r.arm === arm && !r.failed);
    const kinds: Record<string, number> = {};
    for (const r of mine) for (const k of Object.keys(r.faults ?? {})) kinds[k] = (kinds[k] ?? 0) + 1;
    const avg = (pick: (r: (typeof rows)[number]) => number): string => (mine.reduce((t, r) => t + pick(r), 0) / Math.max(1, mine.length)).toFixed(3);
    console.log(arm, `answers ${mine.length}`, `call failures ${rows.filter((r) => r.arm === arm && r.failed).length}`, "answers with", kinds,
      `shifted ${mine.filter((r) => r.shifted).length}`, `vocab ${avg((r) => r.vocab)} words ${avg((r) => r.words)} thinking ${avg((r) => r.thinking)} output ${avg((r) => r.output)} ms ${avg((r) => r.ms)} usd ${avg((r) => r.usd ?? 0)}`);
  }
}

if (isMain(import.meta.url)) await main();

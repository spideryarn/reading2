/**
 * **Does production's shift check flag these labels?** Free: no model call.
 *
 * ```
 * npx tsx evals/labels-answer-shape/replay.ts <dir of run.ts> [<slug>...]
 * ```
 *
 * Every raw answer `run.ts` kept goes through production's parser and then `detectShift`, a short
 * one by what it did answer. Each slug's stored labels are judged too, as labels that should pass.
 * Prints the flagged ones and the totals, never a label.
 */
import fs from "node:fs";
import path from "node:path";
import { loadEnvLocal } from "../../src/env.js";
import type { Batch } from "../../src/labels.js";

const [dir, ...slugs] = process.argv.slice(2);
if (dir === undefined) throw new Error("which directory of raw answers?");
loadEnvLocal();
const { BatchIncomplete, detectShift, parseLabels, planBatches } = await import("../../src/labels.js");
const { environmentOwnerId, runAsOwner } = await import("../../src/owner.js");
const { loadArticle } = await import("../../src/store/index.js");
const { closeDb } = await import("../../src/db/client.js");

const totals = { answers: 0, unusable: 0, stored: 0, flagged: 0 };
function judge(where: string, labels: Record<string, string>, batch: Batch): void {
  try {
    detectShift(labels, batch);
  } catch (err) {
    totals.flagged++;
    console.log(where, err instanceof Error ? err.message : err);
  }
}

/** `labels/3`'s pairs as `labels/4`'s entries, so both arms meet the same parser. */
function asEntries(raw: string): string {
  const { labels } = JSON.parse(raw) as { labels: unknown[] };
  return JSON.stringify({ labels: labels.map((e) => (Array.isArray(e) && e.length === 2 ? { n: e[0], label: e[1] } : e)) });
}

await runAsOwner(environmentOwnerId(), async () => {
  const plans = new Map<string, Batch[]>();
  const batchesOf = async (slug: string): Promise<Batch[]> => {
    let plan = plans.get(slug);
    if (!plan) {
      const { tree, blocks } = await loadArticle(slug);
      plan = planBatches(tree, blocks);
      plans.set(slug, plan);
    }
    return plan;
  };
  for (const file of fs.readdirSync(dir)) {
    const [, slug, at] = /^(.*)-(\d+)-(?:pairs|schema)-\d+\.raw\.txt$/.exec(file) ?? [];
    if (slug === undefined) continue;
    const batch = (await batchesOf(slug))[Number(at)]!;
    totals.answers++;
    try {
      judge(file, parseLabels(asEntries(fs.readFileSync(path.join(dir, file), "utf8")), batch), batch);
    } catch (err) {
      if (!(err instanceof BatchIncomplete)) throw err;
      if (err.shortfall) judge(file, err.shortfall.partial, batch);
      else totals.unusable++;
    }
  }
  for (const slug of slugs) {
    const { tree } = await loadArticle(slug);
    const labels: Record<string, string> = {};
    for (const n of Object.values(tree.nodes)) if (n.navLabel && n.range[0] === n.range[1]) labels[n.range[0]] = n.navLabel;
    (await batchesOf(slug)).forEach((batch, at) => {
      totals.stored++;
      judge(`${slug}, stored, batch ${at}`, labels, batch);
    });
  }
});
console.log(totals);
await closeDb();

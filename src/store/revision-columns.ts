/**
 * **The columns of `article_revisions` that new code reads, as a projection.**
 *
 * During an expand and contract rename (plan 261009w) a renamed column keeps
 * its old name in the table, declared in src/db/schema.ts only so that
 * `drizzle-kit generate` does not propose dropping it, and a trigger keeps it
 * equal to the new one. Nothing should read it. A bare `.select()` or a
 * `revision: articleRevisions` projection would, and would then carry it into
 * whatever the row feeds: the export bundle's `content/revision.json` above all
 * (plan 261009w § After GPT Sol's plan review, F6 and F8).
 *
 * So a read that wants the whole row selects `ACTIVE_REVISION_COLUMNS`, and
 * its row type is `ActiveRevisionRow`. A contract migration drops the legacy
 * columns and empties `LEGACY_REVISION_COLUMNS`, and this file stays,
 * empty-handed, for the next rename.
 */
import { getTableColumns } from "drizzle-orm";
import { articleRevisions } from "../db/schema.js";

/**
 * The retired names, as their `schema.ts` keys. `legacyTweets` is the `tweets`
 * column, the thread's before 2026-12-27 (plan
 * docs/plans/261227e-finish-three-renames-thread-dig-deeper-bibliography-tool.md),
 * which that plan's contract drops. Plan 261009w's three went with its own,
 * plan 261227b.
 */
export const LEGACY_REVISION_COLUMNS = ["legacyTweets"] as const;

export type LegacyRevisionColumn = (typeof LEGACY_REVISION_COLUMNS)[number];

type AllColumns = ReturnType<typeof getTableColumns<typeof articleRevisions>>;

/** Every column but the legacy ones, as a drizzle projection. */
export const ACTIVE_REVISION_COLUMNS: Omit<AllColumns, LegacyRevisionColumn> = (() => {
  const all: Partial<AllColumns> = { ...getTableColumns(articleRevisions) };
  for (const name of LEGACY_REVISION_COLUMNS) delete all[name];
  return all as Omit<AllColumns, LegacyRevisionColumn>;
})();

/** A whole revision row as new code sees it: no legacy columns. */
export type ActiveRevisionRow = Omit<typeof articleRevisions.$inferSelect, LegacyRevisionColumn>;

/**
 * Read a page Bibliography's retired *Look it up* kept, for chat's
 * `read_cited_work`. The list reads the same rows in `loadBibliography`
 * (src/store/pg.ts). Nothing writes new finds since plan 261227e.
 *
 * ## What may be logged from this file
 *
 * Nothing, and nothing is. The URL, the title and the lookup's quotes are what
 * somebody's article cites.
 */

import { and, eq } from "drizzle-orm";

import { getDb } from "../db/client.js";
import { citationFinds } from "../db/schema.js";
import type { CitationFind } from "../types.js";
import { findFromRow } from "./citation-lookup-row.js";
import type { CitationFindStore } from "./contracts.js";
import { guardDbStore } from "./db-errors.js";
import { articleIdForOwned } from "./pg.js";

const rawPgCitationFindStore: CitationFindStore = {
  async load(slug: string, entryId: string): Promise<CitationFind | null> {
    const articleId = await articleIdForOwned(slug);
    const [row] = await getDb()
      .select()
      .from(citationFinds)
      .where(and(eq(citationFinds.articleId, articleId), eq(citationFinds.entryId, entryId)))
      .limit(1);
    return row ? findFromRow(row) : null;
  },
};

/** Guarded where it is built, not where it is selected — src/store/db-errors.ts. */
export const pgCitationFindStore: CitationFindStore = guardDbStore("citation-finds", rawPgCitationFindStore);

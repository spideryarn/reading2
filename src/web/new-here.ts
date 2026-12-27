/**
 * **Whether the "New here?" line has been put away**, by reader. The line is
 * NewHereLine.tsx; who is new is the server's answer, `firstArticle` on the
 * owner's article read (src/routes.ts). Plan 261227d.
 *
 * Not in the address, because it is a dismissal and nobody should send one,
 * and not a column, because it matters only until a second article is opened.
 * `localStorage`, keyed by the reader as the view memory is (last-view.ts),
 * because two readers can share a browser. **Also in this page's memory**, so
 * that a storage which refuses costs the line coming back on the next visit
 * and not on the next article.
 */
import { storageReader } from "./lib/storage-reader.js";

const doneHere = new Set<string>();

export function newHereKey(readerId: string | null): string {
  return `spya.newHereDone.${storageReader(readerId)}`;
}

export function newHereDone(readerId: string | null): boolean {
  const key = newHereKey(readerId);
  if (doneHere.has(key)) return true;
  try {
    return window.localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

/** Never again for this reader in this browser. */
export function retireNewHere(readerId: string | null): void {
  const key = newHereKey(readerId);
  if (newHereDone(readerId)) return;
  doneHere.add(key);
  try {
    window.localStorage.setItem(key, "1");
  } catch {
    /* This page's memory has it. */
  }
}

/** For tests: what a reload does to this page's memory. */
export function forgetNewHere(): void {
  doneHere.clear();
}

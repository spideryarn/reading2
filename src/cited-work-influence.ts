/**
 * **A cited work's influence: the one read path** — the panel's bar, threshold
 * and order (src/web/BibliographyPanel.tsx) and chat's `article_bibliography`
 * (src/chat-tools.ts) both read it here, so a stored number outside 0–1 is
 * *unknown* in every one of them.
 *
 * The number is the list's own, the model's memory, and absent when it was not
 * confident (plan 261003m). A kept *Dig deeper* answer could put one read from
 * the web before it until 2026-12-27 (plan 261227e).
 *
 * Browser-safe: imports nothing.
 */
export function influenceOf(work: { influence?: number | undefined }): number | undefined {
  const value: unknown = work.influence;
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1 ? value : undefined;
}

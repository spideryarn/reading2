/**
 * **A labels answer as the model writes it**, from `[number, label]` pairs, which are easier to
 * read, and to get wrong on purpose, in a test.
 *
 * A two-element array becomes `{"n": …, "label": …}` with its values untouched, so `["4", "…"]` is
 * still a number written as a string. Anything else is passed through as it is: an entry of the
 * wrong shape, or `labels` that are not a list.
 */
export function labelsAnswer({ labels }: { labels: unknown }): string {
  const entry = (p: unknown): unknown => (Array.isArray(p) && p.length === 2 ? { n: p[0], label: p[1] } : p);
  return JSON.stringify({ labels: Array.isArray(labels) ? labels.map(entry) : labels });
}

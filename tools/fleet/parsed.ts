/** What a reader makes of a document: its value, or which part could not be used. No imports, so the browser's build can share it. */
export type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly why: string };

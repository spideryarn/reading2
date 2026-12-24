/**
 * **What the fleet dashboard's build wrote**: {@link BUILD_FILES_FILE}, every
 * file it emitted with its length and sha256.
 *
 * Taken from the bundle **in memory** rather than read back off the disk, since
 * a list made by reading the disk would agree with whatever the disk happened to
 * hold. It is written last, so its presence means the build finished. It does
 * not say what the build read: `build-stamp.ts` observes the checkout, and a
 * hand-run build can still consume an untracked file.
 *
 * Nothing in this repo reads the file. Its one reader, the readiness runner's
 * check of the bundle on disk, went with that runner's build of this client
 * (plan 261223a, slices 1d and 1e).
 */
import { createHash } from "node:crypto";

/** Beside `index.html` in `tools/fleet/web/dist/`, and written after everything else. */
export const BUILD_FILES_FILE = "build-files.json";

export type BuildFile = {
  /** Relative to the dist directory, with forward slashes, as rollup names it. */
  path: string;
  bytes: number;
  sha256: string;
};

export type BuildFilesManifest = { schema: 1; files: BuildFile[] };

const sha256 = (content: Uint8Array): string => createHash("sha256").update(content).digest("hex");

/**
 * The manifest for a set of emitted files. A string is measured as the UTF-8
 * it is written as, which is what rollup writes.
 */
export function buildFilesManifest(
  emitted: Iterable<{ path: string; content: string | Uint8Array }>,
): BuildFilesManifest {
  const files: BuildFile[] = [];
  for (const { path: name, content } of emitted) {
    const bytes = typeof content === "string" ? Buffer.from(content, "utf8") : content;
    files.push({ path: name, bytes: bytes.byteLength, sha256: sha256(bytes) });
  }
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { schema: 1, files };
}

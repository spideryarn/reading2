/** What the fleet dashboard's build records about the files it wrote (`tools/fleet/build-files.ts`). */
import { describe, expect, test } from "vitest";

import { buildFilesManifest } from "../tools/fleet/build-files.js";

describe("buildFilesManifest", () => {
  test("records each file's length in bytes and its sha256, sorted by path", () => {
    expect(buildFilesManifest([
      { path: "b.txt", content: "é" },
      { path: "a.txt", content: "abc" },
      { path: "c.bin", content: new Uint8Array([0x61, 0x62, 0x63]) },
    ])).toEqual({
      schema: 1,
      files: [
        { path: "a.txt", bytes: 3, sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad" },
        /* Two bytes, not one character: measured as the UTF-8 that is written. */
        { path: "b.txt", bytes: 2, sha256: "4a99557e4033c3539de2eb65472017cad5f9557f7a0625a09f1c3f6e2ba69c4c" },
        { path: "c.bin", bytes: 3, sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad" },
      ],
    });
  });
});

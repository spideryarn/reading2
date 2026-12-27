/**
 * **A work's influence: the one read path** — src/cited-work-influence.ts. The
 * list's own number, or unknown; a number outside 0–1 is unknown too, never a
 * bar off the end of its track.
 */
import { describe, expect, it } from "vitest";

import { influenceOf } from "../src/cited-work-influence.js";

describe("influenceOf", () => {
  it("is the list's own number, 0 included", () => {
    expect(influenceOf({ influence: 0.5 })).toBe(0.5);
    expect(influenceOf({ influence: 0 })).toBe(0);
    expect(influenceOf({ influence: 1 })).toBe(1);
  });

  it("is unknown when the list has none", () => {
    expect(influenceOf({})).toBeUndefined();
  });

  it("is unknown for a value that is not a number in 0–1", () => {
    for (const influence of [Number.NaN, 8000, -1, Number.POSITIVE_INFINITY, "0.5", null]) {
      expect(influenceOf({ influence } as { influence?: number })).toBeUndefined();
    }
  });
});

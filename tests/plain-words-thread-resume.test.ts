import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, it, vi } from "vitest";

const { writeThread } = vi.hoisted(() => ({
  writeThread: vi.fn(async () => ({
    thread: { posts: [{ text: "A replacement that should never be bought." }] },
    inputTokens: 10,
    outputTokens: 10,
  })),
}));

vi.mock("../src/article-thread.js", async (original) => ({
  ...await original<typeof import("../src/article-thread.js")>(),
  generateArticleThread: writeThread,
}));
vi.mock("../src/store/index.js", async (original) => ({
  ...await original<typeof import("../src/store/index.js")>(),
  loadArticle: async () => ({ blocks: [], tree: {}, meta: { title: "A fixture" } }),
}));

import { generate } from "../evals/plain-words/artefacts.js";

it("resumes an arm saved before the Thread rename without buying its thread again", async () => {
  const arm = `thread-resume-test-${randomUUID()}`;
  const dir = path.join(import.meta.dirname, "../evals/results/plain-words/artefacts", arm);
  const oldFile = path.join(dir, "tweets.json");
  const saved = JSON.stringify({ generator: "tweets", items: [{ text: "Already paid for." }] });
  await mkdir(dir, { recursive: true });
  await writeFile(oldFile, saved);
  try {
    await generate(arm, new Set(["thread"]));
    expect(writeThread).not.toHaveBeenCalled();
    expect(await readFile(oldFile, "utf8")).toBe(saved);
    await expect(readFile(path.join(dir, "thread.json"))).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

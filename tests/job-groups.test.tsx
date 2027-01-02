// @vitest-environment jsdom
/**
 * The add box's jobs, grouped by article and shut to one line each.
 *
 * Greg, 2026-11-24 (spya-cxn87p): the list of work showed a dozen cards for one
 * article, each headed by its slug. What must hold: the row names the article,
 * the row says what is going on, and nothing that needs the reader (a failure,
 * a stalled tab, a slow step, a Stop that came too late) is hidden by its being
 * shut. docs/plans/261224d-the-add-box-groups-its-jobs-by-article.md.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DRIVER_STALLED, KEEP_A_TAB_OPEN, RUNNING_A_WHILE, STOP_CAME_TOO_LATE } from "../src/job-state.js";
import type { Job, JobStep } from "../src/types.js";
import { AddArticle, JobCard } from "../src/web/AddArticle.js";
import { articleName, groupJobs, summarise, type ShelfTitle } from "../src/web/job-groups.js";
import type { UseJobs } from "../src/web/useJobs.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/* After this file imported AddArticle, so nothing here counts as earlier unless
   it is given a `finishedAt` in the past on purpose. */
const NOW = Date.now() + 60_000;
const ago = (ms: number) => new Date(NOW - ms).toISOString();

const glossary = (over: Partial<JobStep> = {}): JobStep => ({
  name: "glossary",
  label: "Writing the glossary",
  status: "pending",
  ...over,
});

const job = (id: string, over: Partial<Job> = {}): Job => ({
  id,
  ownerId: "00000000-0000-4000-8000-00000000c0de" as Job["ownerId"],
  slug: "working-with-ai-spya-k3m9qt",
  status: "queued",
  createdAt: ago(60_000),
  steps: [glossary()],
  ...over,
});
const running = (id: string, over: Partial<Job> = {}): Job =>
  job(id, {
    status: "running",
    steps: [glossary({ status: "running", startedAt: ago(14_000) })],
    ...over,
  });
const failed = (id: string, over: Partial<Job> = {}): Job =>
  job(id, {
    status: "error",
    error: "Nope.",
    finishedAt: ago(1000),
    steps: [glossary({ status: "error", error: "The model said no." })],
    ...over,
  });

const words = (jobs: Job[]) => summarise(jobs, NOW).parts.map((p) => p.text);

describe("what an article is called", () => {
  const all = { title: "Read by a step", url: "https://www.example.org/essay/", upload: { id: "u", filename: "draft.pdf" } };

  it("is the shelf's title, then the job's, then the address, then the file, then the slug", () => {
    expect(articleName(job("a", all), "On the shelf")).toBe("On the shelf");
    expect(articleName(job("a", all))).toBe("Read by a step");
    expect(articleName(job("a", { url: all.url, upload: all.upload }))).toBe("example.org/essay");
    expect(articleName(job("a", { upload: all.upload }))).toBe("draft.pdf");
    expect(articleName(job("a"))).toBe("working-with-ai-spya-k3m9qt");
  });

  it("does not take a blank title for a name", () => {
    expect(articleName(job("a", { ...all, title: "  " }), " ")).toBe("example.org/essay");
  });
});

describe("grouping", () => {
  it("puts one article's jobs together, in the order the list first reaches each", () => {
    const groups = groupJobs(
      [job("a", { slug: "x" }), job("b", { slug: "y" }), job("c", { slug: "x" })],
      new Map([["y", { title: "Why", voice: "author" }]]),
    );
    expect(groups.map((g) => [g.slug, g.name, g.jobs.map((j) => j.id)])).toEqual([
      ["x", "x", ["a", "c"]],
      ["y", "Why", ["b"]],
    ]);
  });

  it("borrows a name from whichever of its jobs has one, a title before an address", () => {
    const [group] = groupJobs(
      [job("a", { url: "https://example.org/essay" }), job("b", { title: "The title" })],
      new Map(),
    );
    expect(group?.name).toBe("The title");
  });

  it("borrows an address when no job has a title", () => {
    const [group] = groupJobs([job("a"), job("b", { url: "https://example.org/essay" })], new Map());
    expect(group?.name).toBe("example.org/essay");
  });
});

describe("the one-line summary", () => {
  it("says the step, how long, what waits and what failed", () => {
    expect(words([running("a"), job("b"), job("c"), failed("d")])).toEqual([
      "Writing the glossary",
      "14s",
      "2 waiting",
      "1 failed",
    ]);
    expect(summarise([failed("d")], NOW).parts).toEqual([{ text: "1 failed", danger: true }]);
  });

  it("counts the other running jobs, stopped ones and a Stop still landing", () => {
    expect(words([running("a"), running("b")])).toEqual(["Writing the glossary", "14s", "1 more running"]);
    expect(words([job("a", { status: "cancelled" })])).toEqual(["1 stopped"]);
    expect(words([running("a", { cancelling: true })])).toEqual(["Stopping…"]);
  });

  it("says Done only when there is nothing else to say", () => {
    const done = job("a", { status: "done", finishedAt: ago(1000) });
    expect(words([done])).toEqual(["Done"]);
    expect(words([done, job("b")])).toEqual(["1 waiting"]);
  });
});

/* ------------------------------------------------------------- on screen -- */

const posed = (over: Partial<UseJobs>): UseJobs => ({
  jobs: [],
  loaded: true,
  error: null,
  driverFailures: {},
  lastFailure: () => null,
  add: async () => null,
  addUpload: async () => null,
  run: async () => null,
  reset: async () => null,
  cancel: async () => undefined,
  replace: async () => null,
  retry: async () => null,
  forget: async () => undefined,
  ...over,
});

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const TITLES: ReadonlyMap<string, ShelfTitle> = new Map([
  ["working-with-ai-spya-k3m9qt", { title: "Working with AI", voice: "reader" }],
]);
const draw = (queue: Partial<UseJobs>, titles: ReadonlyMap<string, ShelfTitle> = TITLES) =>
  act(() => root.render(<AddArticle queue={posed(queue)} titles={titles} />));
const rows = () => [...host.querySelectorAll<HTMLButtonElement>("[data-job-group]")];
const press = (el: HTMLElement | undefined) => act(() => el?.click());
const text = () => host.textContent ?? "";

describe("the box", () => {
  it("draws one shut row per article, named, and opens to the cards", () => {
    draw({ jobs: [running("a"), job("b", { url: "https://example.org/essay" })] });
    expect(rows()).toHaveLength(1);
    expect(rows()[0]?.getAttribute("aria-expanded")).toBe("false");
    expect(text()).toContain("Working with AI");
    expect(text()).toContain("Writing the glossary");
    expect(text()).toContain("1 waiting");
    expect(text()).not.toContain("spya-k3m9qt");
    expect(text(), "a card is showing in a shut group").not.toContain("Stop");

    press(rows()[0]);
    expect(rows()[0]?.getAttribute("aria-expanded")).toBe("true");
    expect(text().match(/Stop/g)).toHaveLength(2);
    expect(text().match(/Working with AI/g), "the title is repeated on every card").toHaveLength(1);
    expect(host.querySelectorAll('a[href="https://example.org/essay"]')).toHaveLength(1);
  });

  it("puts a shelf title in its own voice, and any other name in the app's", () => {
    draw({ jobs: [running("a"), running("b", { slug: "other", url: "https://example.org/essay" })] });
    const names = rows().map((r) => [...r.querySelectorAll("span")].find((s) => s.className.includes("voice-")));
    expect(names.map((n) => [n?.textContent, n?.className.match(/voice-\w+/)?.[0]])).toEqual([
      ["Working with AI", "voice-reader"],
      ["example.org/essay", "voice-ui"],
    ]);
  });

  it("keeps an upload's file name once the article has a title", () => {
    draw({ jobs: [running("a", { upload: { id: "u", filename: "draft.pdf" } })] });
    press(rows()[0]);
    expect(text()).toContain("draft.pdf");
  });

  it("counts the seconds while shut, though the job on the wire never changes", () => {
    draw({ jobs: [running("a")] });
    expect(text()).toContain("14s");
    act(() => vi.advanceTimersByTime(31_000));
    expect(text()).toContain("45s");
  });

  it("does not hide a failure, a stalled tab, a slow step or a late Stop by being shut", () => {
    draw({
      jobs: [
        running("a", { steps: [glossary({ status: "running", startedAt: ago(3_600_000) })] }),
        failed("b"),
        job("c", { status: "done", finishedAt: ago(1000), stopCameTooLate: true }),
      ],
      driverFailures: { a: 9 },
    });
    expect(rows()[0]?.getAttribute("aria-expanded")).toBe("false");
    for (const said of ["1 failed", DRIVER_STALLED, RUNNING_A_WHILE, STOP_CAME_TOO_LATE]) {
      expect(text()).toContain(said);
    }
    press(rows()[0]);
    expect(text().split(DRIVER_STALLED), "said on the row and on the card").toHaveLength(2);
  });

  it("stays open when its jobs go and more arrive", () => {
    draw({ jobs: [running("a")] });
    press(rows()[0]);
    draw({ jobs: [] });
    expect(rows()).toHaveLength(0);
    draw({ jobs: [running("b")] });
    expect(rows()[0]?.getAttribute("aria-expanded")).toBe("true");
  });

  it("says once that a tab must stay open", () => {
    draw({ jobs: [running("a"), running("b", { slug: "other" })] });
    expect(rows()).toHaveLength(2);
    expect(text().split(KEEP_A_TAB_OPEN)).toHaveLength(2);
  });

  it("groups the earlier work too, counting articles", () => {
    const old = ago(3_600_000);
    draw({
      jobs: [
        failed("a", { finishedAt: old }),
        failed("b", { finishedAt: old }),
        failed("c", { finishedAt: old, slug: "other" }),
      ],
    });
    expect(rows()).toHaveLength(0);
    expect(text()).toContain("Earlier work on 2 articles");
    expect(text()).toContain("3 failed");
    press([...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Earlier work")));
    expect(rows()).toHaveLength(2);
    expect(text()).toContain("Working with AI");
  });
});

it("a card on its own is headed by the address while there is no title", () => {
  act(() =>
    root.render(
      <JobCard job={running("a", { url: "https://example.org/essay" })} queue={posed({})} onHide={() => undefined} />,
    ),
  );
  expect(text()).toContain("example.org/essay");
  expect(text()).not.toContain("spya-k3m9qt");
});

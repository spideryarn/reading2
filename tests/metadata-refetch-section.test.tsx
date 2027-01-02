// @vitest-environment jsdom
/**
 * **Metadata's *Fetch from the web again* row** (RefetchArticle.tsx) — plan
 * 261228d, Greg's `spya-reusv7`: a page that has changed since it was added.
 *
 * Mounted through `Metadata`, as tests/metadata-reset-section.test.tsx is and for
 * its reason: what goes wrong here is wiring. The request must be the shelf's own
 * (`{ slug, force: ["fetch"] }`), the first press must only ask, and *Start
 * again*'s job, which also lists `fetch`, must not light this row up.
 */
import { act, createElement } from "react";
import { NuqsAdapter } from "nuqs/adapters/react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STEP_ORDER } from "../src/step-order.js";
import type { Article, Job, StageState, StepName } from "../src/types.js";

vi.mock("../src/web/lib/supabase.js", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { access_token: "t" } } }),
      refreshSession: async () => ({ data: { session: { access_token: "t" } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  },
  googleSignInAvailable: false,
}));

/* The bar is not what is under test, and with the switch on it would draw the
   experimental modes too. */
/* The bar is stubbed; the module's helpers are real — Metadata.tsx calls
   `withPanel` from it, and a factory that names only `Dock` throws on the rest. */
vi.mock("../src/web/Dock.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/web/Dock.js")>()),
  Dock: () => null,
}));

/** Whether the experimental switch reads as on. */
let experimentalOn = true;
vi.mock("../src/web/useExperimental.js", () => ({
  useExperimental: () => ({
    on: experimentalOn,
    since: experimentalOn ? "2026-09-01T00:00:00.000Z" : null,
    loaded: true,
    signedIn: true,
    saving: false,
    error: null,
  }),
}));

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  }),
});

const { Metadata } = await import("../src/web/Metadata.js");
const { jobEngine } = await import("../src/web/jobEngine.js");

const SLUG = "a-piece";
const SOURCE = "https://www.example.com/a-piece";
const RESET_URL = `/api/article/${SLUG}/reset`;
const IMPORT_STEPS: StepName[] = ["fetch", "extract", "blocks", "structure", "assets"];

const ARTICLE: Article = {
  highPowerSince: null,
  titleOverridden: false,
  meta: { slug: SLUG, title: "A piece", url: SOURCE },
  blocks: [
    {
      id: "spya-aaaaaa",
      tag: "p",
      kind: "text",
      text: "The first paragraph.",
      words: 3,
      html: "<p>The first paragraph.</p>",
      gistable: true,
    },
  ],
  assets: undefined,
  navLabelStatus: "ready",
  sourceGuess: undefined,
  tree: {
    version: "t",
    generator: "t",
    slug: SLUG,
    rootId: "n0",
    nodes: {
      n0: {
        id: "n0",
        depth: 0,
        parent: null,
        children: [],
        range: ["spya-aaaaaa", "spya-aaaaaa"],
        title: "A piece",
      },
    },
  },
};

/** Which steps the metadata endpoint currently says have run. */
let ran: Set<StepName>;
/** Steps with an artefact that is present but no longer current. */
let stale: Set<StepName>;
/** Every body posted to the reset route, parsed, in order. */
let resets: unknown[];
/** Every `POST /api/jobs` body — a reset must not go through that route. */
let jobPosts: unknown[];
/** What `POST /api/jobs` answers. */
let postAnswer: () => Response;
/** The id of every `POST /api/jobs/:id/advance`, in order. */
let advances: string[];
/** What `GET /api/jobs` answers. */
let jobList: Job[];
/** What the reset route answers, when it is not the ordinary 202. */
let resetAnswer: (() => Response) | null;
/** How many times `GET /api/metadata/:slug` has been asked for. */
let metadataReads: number;
/** The id of every `POST /api/jobs/:id/retry`, in order. */
let retries: string[];
/** Every other `/api/jobs/:id…` write, as `METHOD url`. */
let jobWrites: string[];
/** What the replace route answers. */
let replaceAnswer: () => Response;
/** What the retry route answers. */
let retryAnswer: () => Response;

let host: HTMLDivElement;
let root: Root;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function answerRetry(id: string): Promise<Response> {
  retries.push(id);
  return Promise.resolve(retryAnswer());
}

function answerReset(body: BodyInit | null | undefined): Promise<Response> {
  resets.push(JSON.parse(String(body ?? "null")));
  return Promise.resolve(
    resetAnswer ? resetAnswer() : json({ jobId: "job-reset", regenerate: [] }, 202),
  );
}

function stages(): StageState[] {
  return STEP_ORDER.map((step) => ({
    step,
    label: `Doing ${step}`,
    outputs: [`data/${SLUG}/${step}.json`],
    done: ran.has(step) && !stale.has(step),
    ranAt: ran.has(step) ? "2026-09-01T00:00:00.000Z" : null,
    startedAt: ran.has(step) ? "2026-08-31T23:59:52.000Z" : null,
    bytes: null,
  }));
}

function resetJob(
  id: string,
  status: Job["status"] = "queued",
  regenerate: StepName[] = [],
): Job {
  return {
    id,
    ownerId: "owner" as Job["ownerId"],
    slug: SLUG,
    steps: IMPORT_STEPS.map((name) => ({
      name,
      label: `Doing ${name}`,
      status: "pending" as const,
    })),
    status,
    createdAt: "2026-09-28T00:00:00.000Z",
    ...(status === "done" ? { finishedAt: "2026-09-28T00:00:01.000Z" } : {}),
    reset: { regenerate },
  };
}

/** The job the press makes: the whole import, every step forced. */
function fetchJob(id: string, status: Job["status"]): Job {
  const { reset: _none, ...job } = resetJob(id, status);
  return {
    ...job,
    url: SOURCE,
    steps: job.steps.map((step) => ({ ...step, force: true })),
    ...(status === "error" ? { error: "The site did not answer." } : {}),
  };
}

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  experimentalOn = true;
  ran = new Set<StepName>([...IMPORT_STEPS, "labels", "arc", "glossary", "quotes", "faq"]);
  stale = new Set<StepName>();
  resets = [];
  jobPosts = [];
  postAnswer = () => json(fetchJob("job-fetch", "queued"));
  advances = [];
  jobList = [];
  resetAnswer = null;
  metadataReads = 0;
  retries = [];
  jobWrites = [];
  replaceAnswer = () => json(fetchJob("job-replace", "queued"), 202);
  retryAnswer = () => json(fetchJob("job-retry", "queued"));
  jobEngine.reset();

  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (url.startsWith("/api/metadata/")) {
      metadataReads++;
      return Promise.resolve(
        json({
          slug: SLUG,
          dir: `data/${SLUG}`,
          stages: stages(),
          comments: 0,
          profile: null,
          purpose: null,
          archivedAt: null,
        }),
      );
    }
    if (url === RESET_URL && method === "POST") {
      return answerReset(init?.body);
    }
    const retried = /^\/api\/jobs\/([^/]+)\/retry$/.exec(url);
    if (retried && method === "POST") {
      return answerRetry(retried[1] ?? "");
    }
    if (/^\/api\/jobs\/[^/]+\/replace$/.test(url) || (method === "DELETE" && url.startsWith("/api/jobs/"))) {
      jobWrites.push(`${method} ${url}`);
      return Promise.resolve(method === "DELETE" ? json({}) : replaceAnswer());
    }
    const advanced = /^\/api\/jobs\/([^/]+)\/advance$/.exec(url);
    if (advanced && method === "POST") {
      advances.push(advanced[1] ?? "");
      const job = jobList.find((j) => j.id === advanced[1]) ?? resetJob(advanced[1] ?? "");
      /* Busy, so the drive loop waits rather than spinning inside the test. */
      return Promise.resolve(json({ job, ran: null, busy: true, done: false }));
    }
    if (url === "/api/jobs" && method === "POST") {
      jobPosts.push(JSON.parse(String(init?.body ?? "null")));
      return Promise.resolve(postAnswer());
    }
    if (url === "/api/jobs") {
      return Promise.resolve(json({ jobs: jobList }));
    }
    return Promise.resolve(json({}));
  });

  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  jobEngine.reset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function open(article: Article = ARTICLE): Promise<void> {
  history.replaceState(null, "", `/read/${SLUG}/metadata`);
  await act(async () => {
    root.render(
      createElement(
        NuqsAdapter,
        null,
        createElement(Metadata, {
          slug: SLUG,
          article,
          onRenamed: () => {},
          onVisibility: () => {},
        }),
      ),
    );
  });
  await settle();
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise((go) => setTimeout(go, 0));
    });
  }
}

const card = (): HTMLElement | null => host.querySelector<HTMLElement>("[data-refetch]");

function button(text: string): HTMLButtonElement | undefined {
  return [...(card()?.querySelectorAll("button") ?? [])].find((b) =>
    (b.textContent ?? "").includes(text),
  );
}

async function press(b: HTMLButtonElement | HTMLInputElement | undefined | null): Promise<void> {
  expect(b, "nothing to press").toBeTruthy();
  await act(async () => b?.click());
  await settle();
}

/** The confirm's Yes, once it is open. */
const YES = "Yes, fetch it again";

describe("Fetch from the web again", () => {
  it("is there without the experimental switch, and says which site", async () => {
    experimentalOn = false;
    await open();
    expect(card()?.textContent).toContain("example.com");
    expect(card()?.closest("[data-section]")?.getAttribute("data-section")).toBe("AI processing");
    expect(button("Fetch again")).toBeTruthy();
  });

  it("puts the web fetch first even when Start again is available", async () => {
    await open();
    const reset = host.querySelector("[data-reset]");
    expect(reset).toBeTruthy();
    expect(card()!.compareDocumentPosition(reset!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("is absent where there is no web address to fetch", async () => {
    await open({ ...ARTICLE, meta: { slug: SLUG, title: "A piece" } });
    expect(card()).toBeNull();
    await act(async () => root.unmount());
    root = createRoot(host);
    await open({ ...ARTICLE, meta: { slug: SLUG, title: "A piece", url: "file:///Users/a/piece.pdf" } });
    expect(card()).toBeNull();
  });

  it("asks first, then posts the shelf's own request once and drives the job", async () => {
    /* As sign-in does: a queued job nobody drives never runs. */
    jobEngine.start("reader-1");
    await open();
    await press(button("Fetch again"));
    expect(jobPosts).toEqual([]);
    const text = card()?.textContent ?? "";
    expect(text).toContain("Kept");
    expect(text).toContain("comments");
    expect(text).toContain("Changed");
    const yes = button(YES);
    const described = document.getElementById(yes?.getAttribute("aria-describedby") ?? "");
    expect(described?.textContent).toContain("Changed");

    jobList = [fetchJob("job-fetch", "queued")];
    await act(async () => {
      yes?.click();
      yes?.click();
    });
    await settle();
    /* No `steps`: the server's own import list, as the shelf's button asks. */
    expect(jobPosts).toEqual([{ slug: SLUG, force: ["fetch"] }]);
    expect(resets).toEqual([]);
    expect(advances, "the job was never driven").toContain("job-fetch");
    expect(button(YES)).toBeUndefined();
  });

  it("Cancel posts nothing", async () => {
    await open();
    await press(button("Fetch again"));
    expect(document.activeElement).toBe(button(YES));
    await press(button("Cancel"));
    expect(jobPosts).toEqual([]);
    expect(button("Fetch again")).toBeTruthy();
    expect(document.activeElement).toBe(button("Fetch again"));
  });

  it("ignores a first import, a local upload and a fetch without a rebuild", async () => {
    await open();
    await act(async () => jobEngine.receive([]));
    const first = fetchJob("first", "running");
    const jobs: Job[] = [
      { ...first, steps: first.steps.map(({ force, ...step }) => step) },
      {
        ...fetchJob("early", "running"),
        steps: first.steps.map((step) =>
          step.name === "structure" ? { ...step, headingsFirst: true } : step,
        ),
      },
      { ...fetchJob("upload", "running"), upload: { id: "file", filename: "saved.html" } },
      { ...fetchJob("raw", "running"), steps: first.steps.slice(0, 1) },
    ];
    for (const job of jobs) {
      await act(async () => jobEngine.receive([job]));
      expect(button("Fetch again"), job.id).toBeTruthy();
      await act(async () => jobEngine.receive([{ ...job, status: "done" }]));
      expect(button("Reload"), job.id).toBeUndefined();
    }
  });

  it.each(["running", "done"] as const)("retires a confirm when another tab's job arrives %s", async (status) => {
    await open();
    await act(async () => jobEngine.receive([]));
    await press(button("Fetch again"));
    await act(async () => jobEngine.receive([fetchJob("other", status)]));
    expect(button(YES)).toBeUndefined();
    await act(async () => jobEngine.receive([fetchJob("other", "done")]));
    expect(button(YES)).toBeUndefined();
    expect(button("Reload")).toBeTruthy();
    expect(jobPosts).toEqual([]);
  });

  it.each(["error", "cancelled"] as const)("does not revive a stale Retry or success after a later %s", async (status) => {
    await open();
    await act(async () => jobEngine.receive([]));
    await act(async () => jobEngine.receive([fetchJob("old", "done")]));
    expect(button("Reload")).toBeTruthy();
    await act(async () => jobEngine.receive([fetchJob("first", "running")]));
    await act(async () => jobEngine.receive([fetchJob("first", "error")]));
    expect(button("Reload")).toBeUndefined();
    await press(button("Retry"));
    await act(async () => jobEngine.receive([fetchJob("second", "running")]));
    await act(async () => jobEngine.receive([fetchJob("second", status)]));
    expect(button("Yes, try again")).toBeUndefined();
    expect(button("Retry")).toBeTruthy();
    expect(button("Reload")).toBeUndefined();
    await act(async () => jobEngine.receive([]));
    expect(button("Reload")).toBeUndefined();
    expect(retries).toEqual([]);
  });

  it("offers a reload when it finishes, and reads the metadata again", async () => {
    await open();
    await act(async () => jobEngine.receive([]));
    const before = metadataReads;
    await act(async () => jobEngine.receive([fetchJob("job-fetch", "running")]));
    expect(button("Fetch again")).toBeUndefined();
    await act(async () => jobEngine.receive([fetchJob("job-fetch", "done")]));
    await settle();
    expect(card()?.textContent).toContain("Reload the page to read the new version");
    expect(metadataReads).toBeGreaterThan(before);
  });

  it("stays quiet through a Start again, which reads our stored copy", async () => {
    await open();
    await act(async () => jobEngine.receive([]));
    await act(async () => jobEngine.receive([resetJob("job-reset", "running")]));
    expect(button("Fetch again")).toBeTruthy();
    await act(async () => jobEngine.receive([resetJob("job-reset", "done")]));
    await settle();
    expect(card()?.textContent).not.toContain("Reload the page");
  });

  it("asks again before a Retry, and does not promise to skip anything", async () => {
    await open();
    await act(async () => jobEngine.receive([]));
    await act(async () => jobEngine.receive([fetchJob("job-fetch", "running")]));
    jobList = [fetchJob("job-fetch", "error")];
    await act(async () => jobEngine.receive(jobList));
    await settle();
    expect(card()?.textContent).toContain("The site did not answer.");
    const retry = button("Retry");
    expect(retry?.getAttribute("data-tip")).toBe("Fetch the page again and start over");
    await press(retry);
    expect(retries).toEqual([]);
    const yes = button("Yes, try again");
    await act(async () => {
      yes?.click();
      yes?.click();
    });
    expect(retries).toEqual(["job-fetch"]);
    await act(async () => jobEngine.receive([fetchJob("job-retry", "done")]));
    expect(button("Reload")).toBeTruthy();
  });
});

/** Plan 270102a. The words in `shown` are a stranger's. */
describe("a re-fetch that came back with different text", () => {
  const refusedJob = (id = "refused"): Job => ({
    ...fetchJob(id, "error"),
    error: "The page came back different. Go to Metadata. [jb-all-new]",
    refused: {
      shown: {
        title: "<b>Subscribe</b> to read",
        words: 41,
        oldWords: 5200,
        opening: '<img src="x" onerror="alert(1)"> You have no free articles left',
      },
    },
  });

  it("is offered only after that refusal", async () => {
    await open();
    await act(async () => jobEngine.receive([fetchJob("plain", "running")]));
    await act(async () => jobEngine.receive([fetchJob("plain", "error")]));
    expect(button("Retry")).toBeTruthy();
    expect(button("Replace it anyway")).toBeUndefined();
  });

  it("shows enough to judge, as text, and says what it costs", async () => {
    jobList = [refusedJob()];
    /* Opened after the failure, as somebody the shelf card sent here would. */
    await open();
    await act(async () => jobEngine.receive(jobList));
    const text = card()?.textContent ?? "";
    for (const said of ["<b>Subscribe</b> to read", "41 words", "5,200 words", "You have no free articles left", "paywall", "error page"]) {
      expect(text).toContain(said);
    }
    expect(card()?.querySelector("blockquote img, blockquote b")).toBeNull();
    expect(text).not.toContain("Go to Metadata");
    const described = document.getElementById(button("Replace it anyway")?.getAttribute("aria-describedby") ?? "");
    expect(described?.textContent).toContain("every comment");
    expect(described?.textContent).toContain("end of Comments");
  });

  it("posts the job's id once, whatever the double click", async () => {
    await open();
    await act(async () => jobEngine.receive([refusedJob()]));
    const replace = button("Replace it anyway");
    jobList = [refusedJob(), { ...fetchJob("job-replace", "queued"), createdAt: "2026-09-29T00:00:00.000Z" }];
    await act(async () => {
      replace?.click();
      replace?.click();
    });
    await settle();
    expect(jobWrites).toEqual(["POST /api/jobs/refused/replace"]);
    expect(jobPosts).toEqual([]);
    expect(button("Replace it anyway")).toBeUndefined();
  });

  it("Keep the old text dismisses the job", async () => {
    await open();
    await act(async () => jobEngine.receive([refusedJob()]));
    await press(button("Keep the old text"));
    expect(jobWrites).toEqual(["DELETE /api/jobs/refused"]);
  });

  it("Keep the old text answers every refusal of this article, not only the last", async () => {
    await open();
    const again = { ...refusedJob("again"), createdAt: "2026-09-29T00:00:00.000Z" };
    await act(async () => jobEngine.receive([again, refusedJob()]));
    await press(button("Keep the old text"));
    expect(jobWrites.sort()).toEqual(["DELETE /api/jobs/again", "DELETE /api/jobs/refused"]);
  });

  it("says why when the offer is spent, and stops offering", async () => {
    await open();
    await act(async () => jobEngine.receive([refusedJob()]));
    jobList = [refusedJob()];
    replaceAnswer = () => json({ error: "No such job" }, 404);
    await press(button("Replace it anyway"));
    expect(card()?.textContent).toContain("No such job");
    expect(button("Replace it anyway")).toBeUndefined();
  });

  /* Found in the browser: the shelf card still sends the reader here. */
  it("survives a later attempt that failed, which changed nothing", async () => {
    await open();
    await act(async () =>
      jobEngine.receive([refusedJob(), { ...fetchJob("later", "error"), createdAt: "2026-09-29T00:00:00.000Z" }]),
    );
    expect(button("Replace it anyway")).toBeTruthy();
  });

  it("is gone once something later has fetched", async () => {
    await open();
    await act(async () =>
      jobEngine.receive([refusedJob(), { ...fetchJob("later", "done"), createdAt: "2026-09-29T00:00:00.000Z" }]),
    );
    expect(button("Replace it anyway")).toBeUndefined();
  });

  it("drops a watched refusal when another tab finishes a later fetch between polls", async () => {
    await open();
    await act(async () => jobEngine.receive([fetchJob("refused", "running")]));
    await act(async () => jobEngine.receive([refusedJob()]));
    expect(button("Replace it anyway")).toBeTruthy();
    await act(async () => jobEngine.receive([
      { ...fetchJob("later", "done"), createdAt: "2026-09-29T00:00:00.000Z" },
      refusedJob(),
    ]));
    expect(button("Replace it anyway")).toBeUndefined();
  });
});

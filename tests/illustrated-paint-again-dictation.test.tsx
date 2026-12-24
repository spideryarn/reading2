// @vitest-environment jsdom
/**
 * **Paint again, pressed while dictating, stops the microphone, waits for the
 * words, then repaints with them** — Greg's "A" to q-eqajp0 (spya-yvysnu), plan
 * docs/plans/261223b-paint-again-while-dictating-stops-the-microphone-and-repaints.md.
 *
 * **A repaint is a paid run**, so most of this file is about the presses that
 * must buy nothing: words that never came, words the note cannot hold, a double
 * press on Stop. What is counted is `POST /api/jobs`, the request that spends.
 *
 * The view, the field and the dictation hook are the real ones; only the
 * recorder, the transcriber and the server are stand-ins.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Block, BlockId } from "../src/types.js";
import type { TranscriptionResult } from "../src/web/transcriber.js";
import { captureHeldStops, type HeldStops } from "./helpers/held-stop.js";

let calls: Array<(result: TranscriptionResult) => void> = [];
vi.mock("../src/web/dictation-upload.js", () => ({
  useReaderTranscriber: () => transcribe,
}));
vi.mock("../src/web/dictation-report.js", () => ({ dictationReporter: () => () => {} }));
/* One function for the life of the file, as the real hook's is for a reader. */
const transcribe = () => new Promise<TranscriptionResult>((resolve) => calls.push(resolve));

const { IllustratedView } = await import("../src/web/IllustratedView.js");
const { jobEngine } = await import("../src/web/jobEngine.js");
const { resetMicrophoneLock } = await import("../src/web/mic-lock.js");

const PROSE = "The mind is not a machine that can be taken apart and reassembled at will.";
const BLOCKS: Block[] = [
  { id: "spya-b0" as BlockId, tag: "p", kind: "text", text: PROSE, words: 14, html: `<p>${PROSE}</p>`, gistable: true },
];
const ILLUSTRATED = {
  version: "illustrated/1",
  generator: "a-model",
  illustrator: "openai/gpt-image-2",
  style: "An illuminated manuscript page.",
  profileHash: null,
  plates: [
    {
      sceneId: "overview",
      title: "The whole argument",
      prompt: "A vellum page.",
      vignettes: [{ block: "spya-b0", quote: "not a machine that can be taken apart", depicts: "A clockwork skull" }],
      image: { sha256: "a".repeat(64), ext: "jpeg", bytes: 73_000, width: 1024, height: 1536 },
    },
  ],
};

class FakeRecorder {
  static instances: FakeRecorder[] = [];
  static isTypeSupported(type: string) {
    return type.startsWith("audio/webm");
  }
  state: "inactive" | "recording" = "inactive";
  mimeType = "audio/webm;codecs=opus";
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() {
    FakeRecorder.instances.push(this);
  }
  start() {
    this.state = "recording";
  }
  stop() {
    if (this.state === "inactive") return;
    this.state = "inactive";
    setTimeout(() => this.onstop?.(), 0);
  }
}

interface Posted {
  steps?: string[];
  force?: string[];
  illustrationNote?: string;
}
let posted: Posted[] = [];
/** What `GET /api/jobs` answers; a test may put a run in it mid-dictation. */
let jobs: unknown[] = [];
let clock = 0;
let holds: HeldStops;
let host: HTMLDivElement;
let root: Root;
/* The paint hold is kept per slug for the life of the tab, so each test has its own. */
let slugs = 0;
let slug = "";

function serving({ painted = true }: { painted?: boolean } = {}): void {
  vi.stubGlobal("fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
    const u = String(url);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (init?.method === "POST" && /\/api\/jobs$/.test(u)) posted.push(JSON.parse(String(init.body)) as Posted);
    if (/\.jpeg$/.test(u)) return new Response(new Blob([new Uint8Array([0xff, 0xd8])]), { status: 200 });
    if (u.includes("/api/illustrated/")) {
      return painted
        ? json({ illustrated: ILLUSTRATED, stale: false, outdated: false, profileChanged: false })
        : json({}, 404);
    }
    if (u.includes("/api/sketch/")) {
      return json({ sketch: { version: 1, scenes: [] }, outdated: false, stale: false, profileChanged: false });
    }
    if (u.includes("/advance")) return json({ job: null, ran: null, busy: false, done: true });
    if (u.includes("/api/jobs")) return json({ jobs });
    return json({});
  });
  jobEngine.start("reader-1");
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  slug = `painted-${++slugs}`;
  posted = [];
  jobs = [];
  calls = [];
  clock = 0;
  FakeRecorder.instances = [];
  resetMicrophoneLock();
  jobEngine.reset();
  URL.createObjectURL = vi.fn(() => "blob:spideryarn/plate-1");
  URL.revokeObjectURL = vi.fn();
  const base = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => base + clock);
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.stubGlobal(
    "MediaStream",
    class {
      constructor(private tracks: unknown[] = []) {}
      getAudioTracks() {
        return this.tracks;
      }
    },
  );
  vi.stubGlobal(
    "AudioContext",
    class {
      state = "running";
      resume = async () => {};
      createMediaStreamSource = () => ({ connect: () => {}, disconnect: () => {} });
      createAnalyser = () => ({ fftSize: 2048, getFloatTimeDomainData: () => {}, disconnect: () => {} });
    },
  );
  vi.stubGlobal("SpeechRecognition", undefined);
  vi.stubGlobal("webkitSpeechRecognition", undefined);
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: async () => {
        const track = {
          readyState: "live",
          addEventListener: () => {},
          removeEventListener: () => {},
          stop: () => {},
        };
        return { getAudioTracks: () => [track], getTracks: () => [track] };
      },
    },
  });
  holds = captureHeldStops();
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}
async function mount(): Promise<void> {
  act(() => root.render(<IllustratedView slug={slug} blocks={BLOCKS} onJump={() => {}} />));
  await settle();
  expect(posted, "arriving bought nothing").toEqual([]);
}
const button = (text: string): HTMLButtonElement => {
  const found = [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.includes(text));
  if (!found) throw new Error(`no button saying ${text}`);
  return found;
};
const mic = (): HTMLButtonElement => {
  const found = host.querySelector<HTMLButtonElement>("button.prof-mic");
  if (!found) throw new Error("no microphone");
  return found;
};
const note = () => host.querySelector<HTMLTextAreaElement>("#ill-steer-note")?.value;
async function press(b: HTMLButtonElement): Promise<void> {
  act(() => b.click());
  await settle();
}
/** The microphone on, and three seconds of something said into it. */
async function talk(): Promise<void> {
  await press(mic());
  expect(mic().getAttribute("aria-label")).toBe("Stop dictating");
  clock += 3000;
  act(() => FakeRecorder.instances.at(-1)?.ondataavailable?.({ data: new Blob([new Uint8Array(300)]) }));
}
async function answer(result: TranscriptionResult): Promise<void> {
  const call = calls.at(-1);
  if (!call) throw new Error("nothing was sent to be transcribed");
  act(() => call(result));
  await settle();
}
const ok = (text: string): TranscriptionResult => ({ ok: true, text });
const failed: TranscriptionResult = {
  ok: false,
  message: "We couldn't reach the server to transcribe that. [mic-offline]",
  retryable: true,
};

describe("Paint again, pressed while the microphone is on", () => {
  it("stops the microphone, waits for the words, then repaints once with them", async () => {
    serving();
    await mount();
    await talk();
    expect(button("Paint again").disabled, "live while dictating").toBe(false);
    await press(button("Paint again"));
    expect(FakeRecorder.instances.at(-1)?.state, "the microphone is off").toBe("inactive");
    expect(host.textContent).toContain("then painting again");
    expect(posted, "nothing is bought before the words").toEqual([]);
    await answer(ok("Fewer scenes, bigger lettering."));
    expect(posted).toHaveLength(1);
    expect(posted[0]?.steps).toEqual(["illustrated"]);
    expect(posted[0]?.force).toEqual(["illustrated"]);
    expect(posted[0]?.illustrationNote).toBe("Fewer scenes, bigger lettering.");
  });

  it("buys one repaint however many times it is pressed while the words are on their way", async () => {
    serving();
    await mount();
    await talk();
    await press(button("Paint again"));
    await press(button("Paint again"));
    await press(button("Paint again"));
    await answer(ok("A map."));
    expect(posted).toHaveLength(1);
  });

  it("after Stop, while the words are on their way, repaints once they land", async () => {
    serving();
    await mount();
    await talk();
    await press(mic());
    await press(button("Paint again"));
    expect(posted).toEqual([]);
    await answer(ok("A map."));
    expect(posted).toHaveLength(1);
    expect(posted[0]?.illustrationNote).toBe("A map.");
  });
});

describe("when the words do not come through, nothing is repainted", () => {
  it("a failed transcription buys nothing and says so, and a Try again that works still buys nothing", async () => {
    serving();
    await mount();
    await talk();
    await press(button("Paint again"));
    await answer(failed);
    expect(posted).toEqual([]);
    expect(host.textContent).toContain("Nothing was painted.");
    await press(button("Try again"));
    await answer(ok("A map."));
    expect(note(), "the words are in the box, for the reader to read").toBe("A map.");
    expect(posted, "and nobody pressed Paint again for them").toEqual([]);
    await press(button("Paint again"));
    expect(posted, "until they do").toHaveLength(1);
  });

  it("a recording with no words in it buys nothing", async () => {
    serving();
    await mount();
    await talk();
    await press(button("Paint again"));
    await answer(ok(""));
    expect(posted).toEqual([]);
    expect(host.textContent).toContain("Nothing was painted.");
  });

  it("words that make the note too long buy nothing, and stay in the box", async () => {
    serving();
    await mount();
    await talk();
    await press(button("Paint again"));
    await answer(ok("word ".repeat(90).trim()));
    expect(posted).toEqual([]);
    expect(host.textContent).toContain("at most 400");
    expect(host.textContent).toContain("Nothing was painted.");
  });

  it("a painting already under way elsewhere is not bought twice", async () => {
    serving();
    await mount();
    await talk();
    await press(button("Paint again"));
    jobs = [running()];
    act(() => jobEngine.poke());
    await settle();
    expect(host.querySelector(".ill-busy"), "the other tab's run is on screen").not.toBeNull();
    await answer(ok("A map."));
    expect(posted).toEqual([]);
    expect(host.textContent).toContain("Nothing was painted.");
  });
});

describe("what stays as it was", () => {
  it("a double press on Stop stops the microphone and repaints nothing", async () => {
    serving();
    await mount();
    await talk();
    act(() => mic().click());
    expect(holds.pending(), "Stop does not wait for a second press").toBe(0);
    act(() => mic().click());
    await settle();
    expect(FakeRecorder.instances, "nor does the second press start a new recording").toHaveLength(1);
    await answer(ok("A map."));
    expect(note()).toBe("A map.");
    expect(posted).toEqual([]);
  });

  it("with no picture yet, Paint the argument waits for the microphone", async () => {
    serving({ painted: false });
    await mount();
    expect(button("Paint the argument").disabled).toBe(false);
    await talk();
    expect(button("Paint the argument").disabled).toBe(true);
  });
});

/** Another tab's run of the same step on this article. */
function running(): unknown {
  const at = new Date().toISOString();
  return {
    id: "job-elsewhere",
    slug,
    status: "running",
    createdAt: at,
    startedAt: at,
    steps: [{ name: "illustrated", label: "Painting the argument", status: "running", startedAt: at }],
  };
}

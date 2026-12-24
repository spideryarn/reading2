// @vitest-environment jsdom
/**
 * **The other half of tests/what-the-enter-key-promises.test.tsx.**
 *
 * That file sweeps the source and asks whether every text box has *decided* what
 * its Enter key says — which is the omission guard, and it is worth having. What
 * it cannot do is press the key. Its "labels no textarea Send unless Enter
 * really sends" case compares one list of names to another, so deleting the
 * handler and keeping the attribute leaves it green, and a keyboard would then
 * say Send over a key that inserts a newline. GPT Sol, 2026-09-04, finding 5.
 *
 * So this file mounts the real components and presses the real key.
 *
 * **What jsdom can and cannot do here**, because the difference decides the
 * shape of every case below. It dispatches key events and React's handlers run,
 * so anything our own `onKeyDown` does — `preventDefault`, moving focus, calling
 * `submit` — is directly observable. It does **not** implement a form's implicit
 * submission, so "Enter in a single-line field submits the form" is the
 * platform's promise and not ours; where a box relies on it, what is asserted is
 * the submit handler itself, and the `enterKeyHint` sweep is what pins the
 * promise on the box. The same honesty the Feedback dialog's `showModal` stub
 * is written with.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ClientComment } from "../src/web/useComments.js";
import type { LiveApi } from "../src/web/live/useLiveConversation.js";
import { DELAY } from "../src/web/Tooltip.js";

/* ------------------------------------------------------------- the mocks -- */

/**
 * **The microphone, as two booleans**, so a test can put the box in each of the
 * states that must refuse to send. The real hook opens a device.
 */
const mic = { supported: true, armed: false, transcribing: false };
/**
 * Each `submit` made while the microphone was involved: the real field stops it
 * and runs `onDone` once the words land (tests/dictation-finish-then-done.test.tsx
 * proves that half). Here, that the box's Send, Enter and form reach it.
 */
const finishing: string[] = [];
vi.mock("../src/web/useDictationField.js", () => ({
  useDictationField: (opts: { onDone?: () => void }) => {
    const busy = mic.transcribing || mic.armed;
    return {
      dictation: { ...mic, toggle: () => {} },
      readOnly: mic.transcribing,
      busy,
      toggle: () => {},
      submit: () => {
        if (busy) finishing.push(mic.armed ? "armed" : "transcribing");
        else opts.onDone?.();
      },
    };
  },
}));
vi.mock("../src/web/DictationStrip.js", () => ({
  DictationButton: () => null,
  DictationStrip: () => null,
}));

/* The real addresses, with only the route faked: the command bar reads several
   of them as it loads, and a hand-written list went stale each time one was added. */
vi.mock("../src/web/router.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/web/router.js")>()),
  useRoute: () => ({ kind: "read", slug: "a-piece", view: "article" }),
  parseRoute: () => ({ kind: "read", slug: "a-piece", view: "article" }),
}));

vi.mock("../src/web/lib/api.js", () => ({
  apiFetch: async () => new Response("{}", { status: 200 }),
  fetchOk: async () => new Response(null, { status: 200 }),
  readJson: async () => ({}),
  failure: async (res: Response) => new Error(await res.text()),
}));

/** What the sign-in form would call. Recorded rather than run. */
const signIns: { email: string; password: string }[] = [];
vi.mock("../src/web/lib/supabase.js", () => ({
  supabase: {
    auth: {
      signInWithPassword: async (creds: { email: string; password: string }) => {
        signIns.push(creds);
        return { data: {}, error: null };
      },
      signInWithOAuth: async () => ({ data: {}, error: null }),
      /* lib/session.ts subscribes when it is first imported. */
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  },
  googleSignInAvailable: false,
  callbackUrl: () => "https://example.com/auth",
}));

const { Composer } = await import("../src/web/ChatPanel.js");
const { CommentDialog } = await import("../src/web/CommentDialog.js");
const { SignInControls } = await import("../src/web/SignInControls.js");
const { CandidatesPanel } = await import("../src/web/CandidatesPanel.js");

/* ----------------------------------------------------------- the harness -- */

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mic.armed = false;
  mic.transcribing = false;
  finishing.length = 0;
  signIns.length = 0;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/**
 * A soft keyboard covering `covered` px of an 800px layout viewport, as iOS
 * reports it: the visual viewport shrinks and the layout viewport does not.
 * `0` is a desk. src/web/useVisualViewport.ts § `putKeyboardAway`.
 */
function softKeyboard(covered: number): void {
  vi.stubGlobal("innerHeight", 800);
  vi.stubGlobal("visualViewport", { height: 800 - covered, offsetTop: 0, scale: 1 });
}

/**
 * Type into a controlled box the way a person does.
 *
 * React tracks the last value it wrote on the node, so assigning `.value`
 * directly is swallowed as a no-op; the setter off the prototype is the standard
 * way round it. Same helper as tests/feedback-dialog.test.tsx.
 */
function type(el: HTMLTextAreaElement | HTMLInputElement, text: string): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Press a key, and hand back the event so a case can ask what became of it. */
function press(el: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  act(() => {
    el.dispatchEvent(e);
  });
  return e;
}

/* ------------------------------------------------- the chat composer box -- */

/**
 * `chat-input` — the box the whole app's Enter-sends convention is named after,
 * and the one Greg's report reached through the Feedback dialog.
 */
describe("the chat composer", () => {
  const sent: string[] = [];

  function mount(busy: boolean, live?: LiveApi): HTMLTextAreaElement {
    sent.length = 0;
    act(() => {
      root.render(
        createElement(Composer, {
          slug: "a-piece",
          keepAs: "chat:a-piece:t1",
          onSend: (question: string) => sent.push(question),
          busy,
          focusNonce: 0,
          focused: { current: 0 },
          draft: "",
          onDraft: () => {},
          live,
        }),
      );
    });
    const box = host.querySelector<HTMLTextAreaElement>("textarea.chat-input");
    if (!box) throw new Error("no composer");
    return box;
  }

  const sendButton = () => host.querySelector<HTMLButtonElement>("button.chat-send");

  it("sends on Enter, which is what its keyboard says it will do", () => {
    const box = mount(false);
    type(box, "Why does the hippocampus care?");
    const e = press(box, "Enter");

    expect(sent).toEqual(["Why does the hippocampus care?"]);
    /* And the newline is prevented, or the question is sent *and* a blank line
       is left in a box the reader thinks is empty. */
    expect(e.defaultPrevented).toBe(true);
  });

  /* Greg, from an iPad in Learn's tutorial, 2026-10-03 (spya-gmtt4b): *"I
     end up … pressing the carriage return button, and then sometimes I can
     actually press the sort of keyboard hide button because the keyboard
     doesn't disappear."* The message has gone and the answer is arriving under
     the keys. docs/project/touch.md § What the Enter key promises. */
  it("lets go of the soft keyboard once the message has gone", async () => {
    softKeyboard(336);
    const box = mount(false);
    box.focus();
    type(box, "Why does the hippocampus care?");
    press(box, "Enter");
    await act(async () => {});

    expect(sent).toEqual(["Why does the hippocampus care?"]);
    expect(document.activeElement).not.toBe(box);
  });

  function deferredLiveStop(): { live: LiveApi; finish: () => void } {
    let finish!: () => void;
    const stopping = new Promise<void>((resolve) => { finish = resolve; });
    /* No onStartLive is supplied, so the composer reads only phase and stop;
       no live transport or controls are involved in this handoff test. */
    const live = { phase: "live", stop: () => stopping } as LiveApi;
    return { live, finish };
  }

  it("lets go after an awaited live handoff when the reader has not begun another draft", async () => {
    softKeyboard(336);
    const { live, finish } = deferredLiveStop();
    const box = mount(false, live);
    box.focus();
    type(box, "Finish the spoken conversation with this question");
    press(box, "Enter");
    expect(sent).toEqual([]);
    expect(document.activeElement).toBe(box);

    await act(async () => { finish(); });

    expect(sent).toEqual(["Finish the spoken conversation with this question"]);
    expect(document.activeElement).not.toBe(box);
  });

  it("keeps the keyboard for a new draft typed while the live handoff was waiting", async () => {
    softKeyboard(336);
    const { live, finish } = deferredLiveStop();
    const box = mount(false, live);
    box.focus();
    type(box, "Finish the spoken conversation with this question");
    press(box, "Enter");
    expect(sent).toEqual([]);
    expect(box.value).toBe("");
    type(box, "And another question I am still typing");

    await act(async () => { finish(); });

    expect(sent).toEqual(["Finish the spoken conversation with this question"]);
    expect(box.value).toBe("And another question I am still typing");
    expect(document.activeElement).toBe(box);
  });

  it("keeps the caret in the box on a desk, where there is no keyboard to put away", async () => {
    softKeyboard(0);
    const box = mount(false);
    box.focus();
    type(box, "Why does the hippocampus care?");
    press(box, "Enter");
    await act(async () => {});

    expect(sent).toEqual(["Why does the hippocampus care?"]);
    expect(document.activeElement).toBe(box);
  });

  it("keeps the keyboard when the Enter sent nothing", async () => {
    softKeyboard(336);
    const box = mount(true);
    box.focus();
    type(box, "And why now?");
    press(box, "Enter");
    await act(async () => {});

    expect(sent).toEqual([]);
    expect(document.activeElement).toBe(box);
  });

  it("writes a newline on Shift+Enter, and sends nothing", () => {
    const box = mount(false);
    type(box, "Two paragraphs");
    const e = press(box, "Enter", { shiftKey: true });

    expect(sent).toEqual([]);
    expect(e.defaultPrevented).toBe(false);
  });

  it("sends nothing from an empty box", () => {
    const box = mount(false);
    press(box, "Enter");

    expect(sent).toEqual([]);
  });

  /**
   * **Busy is the answer still arriving.** Enter then would queue a second
   * question against a conversation that already has one in flight.
   */
  it("sends nothing while an answer is arriving", () => {
    const box = mount(true);
    type(box, "And another thing");
    press(box, "Enter");

    expect(sent).toEqual([]);
  });

  /**
   * **The two microphone states, which is the race Enter created.**
   *
   * `transcribing` is the two seconds after the reader presses stop — sending
   * then posts the recogniser's rough guess a moment before the good words land.
   * `armed` is the microphone still on, and it is the one the sweep's decision
   * table could never have found: pressing a key labelled Send mid-sentence
   * posted Chrome's live guesses and left the microphone running. GPT Sol,
   * 2026-09-04, finding 3. docs/project/dictation.md § Adding it to a box.
   */
  /* Since 2026-11-03 (spya-gjcyq3, plan 261103b) neither state refuses:
     Enter or Send asks the field to stop and send once the words land, and
     the rough words in the box are never what goes. */
  it("while the microphone is on, Enter sends nothing now and asks to send once the words land", () => {
    mic.armed = true;
    const box = mount(false);
    type(box, "half a sentence");
    press(box, "Enter");

    expect(sent, "never the rough live words").toEqual([]);
    expect(finishing).toEqual(["armed"]);
    expect(sendButton()?.getAttribute("aria-disabled"), "Send is live while recording").toBe(null);
  });

  it("while the transcript is on its way, Enter asks to send once it lands", () => {
    mic.transcribing = true;
    const box = mount(false);
    type(box, "half a sentence");
    press(box, "Enter");

    expect(sent).toEqual([]);
    expect(finishing).toEqual(["transcribing"]);
    expect(sendButton()?.getAttribute("aria-disabled")).toBe(null);
  });

  it("an empty box is live while dictating: on Safari the words are not in it yet", () => {
    mic.armed = true;
    mount(false);
    expect(sendButton()?.getAttribute("aria-disabled")).toBe(null);
    act(() => sendButton()?.click());
    expect(finishing).toEqual(["armed"]);
  });

  /**
   * **Enter that accepts an IME candidate is not Enter that sends.** A reader
   * typing Japanese or Chinese presses it to pick a word, and before 2026-09-29
   * the half-written question went. Both spellings of "composing": the modern
   * flag, and the `keyCode` 229 some engines still send instead.
   */
  it("sends nothing on the Enter that ends an IME composition", () => {
    const box = mount(false);
    type(box, "日本語の");
    const flagged = press(box, "Enter", { isComposing: true });
    const legacy = press(box, "Enter", { keyCode: 229 } as KeyboardEventInit);

    expect(sent).toEqual([]);
    /* And the key is left to the IME, which is what it was pressed for. */
    expect(flagged.defaultPrevented).toBe(false);
    expect(legacy.defaultPrevented).toBe(false);
  });

  it("still sends on ⌘/Ctrl-Enter, which the Metadata chord leaves to text boxes", () => {
    const box = mount(false);
    type(box, "One more");
    press(box, "Enter", { metaKey: true });

    expect(sent).toEqual(["One more"]);
  });

  /* ------------------------------------------------------- the send card -- */

  async function cardText(): Promise<string> {
    await act(async () => {
      vi.advanceTimersByTime(DELAY.open);
    });
    const cards = document.querySelectorAll('[role="tooltip"]');
    expect(cards, "no card opened, or more than one").toHaveLength(1);
    return (cards[0]?.textContent ?? "").replace(/\s+/g, " ");
  }

  async function closeCard(el: HTMLElement): Promise<void> {
    await act(async () => {
      el.dispatchEvent(new MouseEvent("mouseleave"));
      el.blur();
      vi.advanceTimersByTime(300);
    });
  }

  /**
   * **The card, not an OS `title`** — Greg, 2026-09-29: *"Add a tooltip to the
   * send-message button with keyboard shortcuts."* Asked of the EMPTY box,
   * because that is when a reader wonders how to send and the button is
   * unavailable; a natively disabled button would not have opened it.
   */
  it("says both keys on its card, by mouse and by keyboard, even with nothing to send", async () => {
    vi.useFakeTimers();
    mount(false);
    const button = sendButton();
    if (!button) throw new Error("no send button");
    expect(button.getAttribute("title"), "the OS tooltip would race the card").toBeNull();
    expect(button.getAttribute("aria-label")).toBe("Send");
    expect(button.disabled, "a disabled button is no tooltip trigger").toBe(false);

    button.dispatchEvent(new MouseEvent("mouseenter"));
    const hovered = await cardText();
    expect(hovered).toContain("Enter to send");
    expect(hovered).toContain("Shift+Enter for a new line");
    await closeCard(button);

    act(() => button.focus());
    const focused = await cardText();
    expect(focused).toContain("Enter to send");
    expect(focused).toContain("Shift+Enter for a new line");
    expect(button.getAttribute("aria-describedby")).toBeTruthy();
    await closeCard(button);
  });

  /* Unavailable is refused in the handler, since `aria-disabled` refuses nothing. */
  it("sends nothing when the unavailable button is clicked", () => {
    mount(false);
    expect(sendButton()?.getAttribute("aria-disabled")).toBe("true");
    act(() => sendButton()?.click());

    expect(sent).toEqual([]);
    expect(finishing).toEqual([]);
  });

  it("Send clicked while the microphone is on asks to send once the words land", () => {
    mic.armed = true;
    const box = mount(false);
    type(box, "half a sentence");
    act(() => sendButton()?.click());

    expect(sent).toEqual([]);
    expect(finishing).toEqual(["armed"]);
  });
});

/* ------------------------------------------ Referee's Candidates box -- */

/**
 * `cnd-box` — the third box that sends on Enter, and it takes the same helper,
 * so the IME case is asserted here too rather than trusted to the unit test.
 */
describe("the Candidates box", () => {
  const asked: string[] = [];

  function mount(): HTMLTextAreaElement {
    asked.length = 0;
    act(() => {
      root.render(
        createElement(CandidatesPanel, {
          slug: "a-paper",
          thread: {
            id: "spya-thr3bb",
            title: "Candidates",
            createdAt: "2026-09-29T00:00:00.000Z",
            updatedAt: "2026-09-29T00:00:00.000Z",
            kind: "candidates",
            messages: [],
          },
          loaded: true,
          loadFailed: false,
          onReload: () => {},
          blocks: [],
          error: null,
          onAsk: (q: string) => asked.push(q),
          onStop: () => {},
          onStart: () => {},
          onJump: () => {},
        }),
      );
    });
    const box = host.querySelector<HTMLTextAreaElement>("textarea.cnd-box");
    if (!box) throw new Error("no Candidates box");
    return box;
  }

  it("sends on Enter", () => {
    const box = mount();
    type(box, "Leave out the authors' own lab");
    press(box, "Enter");
    expect(asked).toEqual(["Leave out the authors' own lab"]);
  });

  it("lets go of the soft keyboard once the question has gone", () => {
    softKeyboard(336);
    const box = mount();
    box.focus();
    type(box, "Leave out the authors' own lab");
    press(box, "Enter");
    expect(asked).toEqual(["Leave out the authors' own lab"]);
    expect(document.activeElement).not.toBe(box);
  });

  it("writes a newline on Shift+Enter", () => {
    const box = mount();
    type(box, "Two lines");
    const e = press(box, "Enter", { shiftKey: true });
    expect(asked).toEqual([]);
    expect(e.defaultPrevented).toBe(false);
  });

  it("sends nothing on the Enter that ends an IME composition", () => {
    const box = mount();
    type(box, "日本語の");
    press(box, "Enter", { isComposing: true });
    press(box, "Enter", { keyCode: 229 } as KeyboardEventInit);
    expect(asked).toEqual([]);
  });
});

/* ------------------------------------------ the comment follow-up field -- */

function comment(): ClientComment {
  return {
    id: "c1",
    blockId: "spya-aaaaaa" as ClientComment["blockId"],
    quote: "some words",
    start: 0,
    createdAt: "2026-09-04T10:00:00.000Z",
    status: "done",
    answer: "Because it does.",
  };
}

/**
 * `Ask a follow-up question about this passage` — a single-line `<input>` in a
 * form, so the browser's implicit submission is what Enter reaches. What is ours
 * is the submit handler and what the button offers, and both are asserted.
 */
describe("the comment follow-up box", () => {
  const asked: string[] = [];

  function mount(): { box: HTMLInputElement; form: HTMLFormElement } {
    asked.length = 0;
    act(() => {
      root.render(
        createElement(CommentDialog, {
          comment: comment(),
          access: {
            kind: "owner",
            pending: 0,
            onDelete: () => {},
            onRetry: () => {},
            onDiscuss: (q: string) => asked.push(q),
            onEdit: () => {},
            placing: false,
            onPlace: () => {},
            onRecolour: () => {},
            error: null,
          },
          position: 1,
          total: 1,
          onPrev: () => {},
          onNext: () => {},
          hasPrev: false,
          hasNext: false,
          onClose: () => {},
        }),
      );
    });
    const box = host.querySelector<HTMLInputElement>("input[aria-label^='Ask a follow-up']");
    const form = host.querySelector<HTMLFormElement>("form.cmt-followup");
    if (!box || !form) throw new Error("no follow-up box");
    return { box, form };
  }

  const askButton = () =>
    [...host.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent?.trim() === "Ask in chat",
    );

  function submit(form: HTMLFormElement): void {
    act(() => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
  }

  it("puts the question into chat", () => {
    const { box, form } = mount();
    type(box, "What about the other study?");
    submit(form);

    expect(asked).toEqual(["What about the other study?"]);
  });

  /**
   * **The guard was right and the button was lit**, which is the worse half of
   * the two: pressing it did nothing and said nothing. GPT Sol, 2026-09-04.
   */
  it("while the microphone is on, asks nothing now and asks once the words land", () => {
    mic.armed = true;
    const { box, form } = mount();
    type(box, "half a sentence");
    submit(form);

    expect(asked).toEqual([]);
    expect(finishing).toEqual(["armed"]);
    expect(askButton()?.disabled, "Ask in chat is live while recording").toBe(false);
  });

  it("while the transcript is on its way, asks once it lands", () => {
    mic.transcribing = true;
    const { box, form } = mount();
    type(box, "half a sentence");
    submit(form);

    expect(asked).toEqual([]);
    expect(finishing).toEqual(["transcribing"]);
    expect(askButton()?.disabled).toBe(false);
  });
});

/* ---------------------------------------------------------- the sign-in -- */

/**
 * **"Next" has to mean next.**
 *
 * The email field wears `enterKeyHint="next"`, and until 2026-09-04 the handler
 * behind it moved the focus *only when the password was empty* — so with a
 * password manager's fill, which is the ordinary case, a key labelled Next
 * signed in. The label was a lie exactly where it was read. GPT Sol, finding 4.
 */
describe("the sign-in form", () => {
  function mount(): { email: HTMLInputElement; password: HTMLInputElement } {
    act(() => {
      root.render(createElement(SignInControls, { returnTo: "/" }));
    });
    /* The email form is on screen from the start since docs/plans/261001m; it
       was behind an "or use an email address" link. */
    const email = host.querySelector<HTMLInputElement>("#signin-email");
    const password = host.querySelector<HTMLInputElement>("#signin-password");
    if (!email || !password) throw new Error("no sign-in form");
    return { email, password };
  }

  it("moves to the password box when the password is empty", () => {
    const { email, password } = mount();
    type(email, "reader@example.com");
    const e = press(email, "Enter");

    expect(document.activeElement).toBe(password);
    expect(e.defaultPrevented, "the form was left to submit").toBe(true);
    expect(signIns).toEqual([]);
  });

  /**
   * **The case that was wrong**, and the only one a password manager produces.
   */
  it("still moves — and does not sign in — when the password is already filled", () => {
    const { email, password } = mount();
    type(password, "a-manager-filled-this");
    type(email, "reader@example.com");
    const e = press(email, "Enter");

    expect(document.activeElement).toBe(password);
    expect(e.defaultPrevented).toBe(true);
    expect(signIns, "Enter in a box labelled Next signed in").toEqual([]);
  });

  /**
   * And the second field really is where signing in happens — `enterKeyHint="go"`
   * over a form whose submit does it. jsdom does not do implicit submission, so
   * the submit itself is what is exercised; the key's label is the sweep's job.
   */
  it("signs in from the password field, which is where 'go' points", async () => {
    const { email, password } = mount();
    type(email, "reader@example.com");
    type(password, "a-good-long-password");
    /* No handler of ours on this box, so Enter is left entirely to the form. */
    expect(press(password, "Enter").defaultPrevented).toBe(false);

    const form = host.querySelector<HTMLFormElement>("form");
    await act(async () => {
      form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(signIns).toEqual([
      { email: "reader@example.com", password: "a-good-long-password" },
    ]);
  });
});

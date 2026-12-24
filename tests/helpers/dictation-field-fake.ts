/**
 * **A whole `UseDictationField` for a suite that is not about dictation.**
 *
 *     vi.mock("../src/web/useDictationField.js", async () => {
 *       const { fakeDictationField } = await import("./helpers/dictation-field-fake.js");
 *       return { useDictationField: fakeDictationField };
 *     });
 *
 * Typed by its return type and never cast, so a new member of the real hook is
 * a type error here, once, rather than a red in every suite that wrote the
 * object out by hand and has not heard of it (2026-12-23: `submit`).
 *
 * The import has to be inside the factory: `vi.mock` is hoisted above the
 * file's own imports. The imports here are types only, so nothing loads the
 * module being replaced.
 */
import type { UseDictation } from "../../src/web/useDictation.js";
import type { UseDictationField } from "../../src/web/useDictationField.js";

/** The parts of the hook's options that decide what the fake answers. */
interface Options {
  onDone?(): unknown;
  doubleStop?: boolean;
}

/**
 * Idle, on a browser with no microphone. `readOnly` and `busy` follow
 * `transcribing` and `armed`, and an idle `submit` runs the box's `onDone`, as
 * in the real hook. A busy `submit` or `finishThenDone` records the send intent
 * and stops an armed microphone. This does not deliver a transcript or send
 * after one: a suite about that lifecycle should use the real hook.
 */
export function fakeDictationField(options: Options = {}, dictation: Partial<UseDictation> = {}): UseDictationField {
  const armed = dictation.armed ?? false;
  const transcribing = dictation.transcribing ?? false;
  const busy = armed || transcribing;
  const field: UseDictationField = {
    dictation: {
      supported: false,
      phase: transcribing ? "transcribing" : armed ? "listening" : "idle",
      armed,
      transcribing,
      liveText: false,
      interim: "",
      level: { current: 0 },
      meter: "none",
      quiet: false,
      toggle: () => {},
      error: null,
      startedAt: null,
      endsAt: null,
      deviceLabel: null,
      deviceId: null,
      deviceUnavailable: false,
      chooseDevice: () => {},
      recording: null,
      keptOnDevice: false,
      clearRecording: () => {},
      canRetry: false,
      retry: () => {},
      artifact: () => 0,
      dismiss: () => {},
      ...dictation,
    },
    readOnly: transcribing,
    busy,
    toggle: () => {},
    finishThenDone: () => {
      const d = field.dictation;
      if (!options.onDone || (!d.armed && !d.transcribing)) return;
      field.sendingAfter = true;
      const capped = d.endsAt !== null && Date.now() >= d.endsAt;
      if (d.armed && !capped) d.toggle();
    },
    submit: () => {
      field.unsent = false;
      if (field.dictation.armed || field.dictation.transcribing) field.finishThenDone();
      else options.onDone?.();
    },
    sendingAfter: false,
    unsent: false,
    doubleStop: options.onDone !== undefined && options.doubleStop !== false,
  };
  return field;
}

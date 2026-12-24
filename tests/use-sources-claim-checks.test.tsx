// @vitest-environment jsdom
/**
 * The checks hook's recovery paths: another tab becomes visible to this one,
 * a broken SSE is reconciled before the same picks can be pressed again, and
 * overlapping reads land newest-wins. Plan 261008i stage 3.
 */
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SourcesClaimCheck } from "../src/types.js";

const wire = vi.hoisted(() => ({
  getBodies: [] as { checks: SourcesClaimCheck[] }[],
  apiFetch: vi.fn(),
  readAnswerStream: vi.fn(),
}));

vi.mock("../src/web/lib/api.js", () => ({
  apiFetch: wire.apiFetch,
  failure: async () => new Error("request refused"),
  /* A reply that carries its own body answers with it, so a case can settle
     overlapping reads out of order; otherwise the next queued body. */
  readJson: async (res: { jsonBody?: unknown } | undefined) => res?.jsonBody ?? wire.getBodies.shift(),
}));

vi.mock("../src/web/lib/sse.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/web/lib/sse.js")>()),
  readAnswerStream: wire.readAnswerStream,
}));

const { PENDING_POLL_MS, useSourcesClaimChecks } = await import("../src/web/useSourcesClaimChecks.js");
type ChecksHook = ReturnType<typeof useSourcesClaimChecks>;

const TARGET = {
  kind: "listed" as const,
  claimId: "spya-claima",
  blockId: "spya-k3m9qt" as const,
  quote: "the article's words",
  statement: "The claim in plain words.",
};

function stored(status: SourcesClaimCheck["status"]): SourcesClaimCheck {
  return {
    id: "spya-checka",
    status,
    listSourceHash: "hash",
    promptVersion: "debate-check/1",
    digFurther: false,
    targets: [TARGET],
    results: status === "done" ? [{ claimId: TARGET.claimId, outcome: "answered", rows: [] }] : [],
    createdAt: "2026-10-09T10:00:00.000Z",
  };
}

function storedAs(id: string, status: SourcesClaimCheck["status"]): SourcesClaimCheck {
  return { ...stored(status), id };
}

let host: HTMLDivElement;
let root: Root;
let unmountRoot: () => void;
let hook: ChecksHook;

function Harness({ slug = "a-piece" }: { slug?: string }) {
  hook = useSourcesClaimChecks(slug);
  return createElement("span", { "data-sending": hook.sending });
}

async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(async () => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  wire.getBodies.length = 0;
  wire.apiFetch.mockReset();
  wire.readAnswerStream.mockReset();
  wire.apiFetch.mockResolvedValue({ ok: true, body: {} });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const testRoot = root;
  let mounted = true;
  unmountRoot = () => {
    if (!mounted) return;
    mounted = false;
    act(() => testRoot.unmount());
  };
});

afterEach(() => {
  unmountRoot();
  host.remove();
});

describe("the article lifetime", () => {
  it("applies the initial read after StrictMode replays the mount effects", async () => {
    const done = stored("done");
    wire.apiFetch.mockResolvedValue({ ok: true, body: {}, jsonBody: { checks: [done] } });
    await act(async () => root.render(createElement(StrictMode, null, createElement(Harness))));
    await settle();

    expect(wire.apiFetch).toHaveBeenCalledTimes(2);
    expect(hook.status).toBe("ready");
    expect(hook.checks).toEqual([done]);
  });

  it("applies the new article's initial read and drops a late read for the old slug", async () => {
    wire.getBodies.push({ checks: [] });
    await act(async () => root.render(createElement(Harness)));
    await settle();

    let oldReply!: (value: unknown) => void;
    wire.apiFetch.mockImplementationOnce(() => new Promise((resolve) => (oldReply = resolve)));
    let oldRead!: Promise<void>;
    act(() => {
      oldRead = hook.refresh();
    });

    const newCheck = storedAs("spya-new", "done");
    wire.apiFetch.mockResolvedValue({ ok: true, body: {}, jsonBody: { checks: [newCheck] } });
    await act(async () => root.render(createElement(Harness, { slug: "another-piece" })));
    await settle();
    expect(wire.apiFetch).toHaveBeenLastCalledWith("/api/sources-claims/another-piece/checks");
    expect(hook.status).toBe("ready");
    expect(hook.checks).toEqual([newCheck]);

    await act(async () => {
      oldReply({ ok: true, body: {}, jsonBody: { checks: [stored("pending")] } });
      await oldRead;
    });
    expect(hook.checks).toEqual([newCheck]);
  });
});

describe("checks made outside this tab", () => {
  it("reads again when the tab is focused and discovers another tab's pending check", async () => {
    wire.getBodies.push({ checks: [] });
    await act(async () => root.render(createElement(Harness)));
    await settle();
    expect(hook.status).toBe("ready");
    expect(wire.apiFetch).toHaveBeenCalledTimes(1);

    wire.getBodies.push({ checks: [stored("pending")] });
    window.dispatchEvent(new Event("focus"));
    await settle();

    expect(wire.apiFetch).toHaveBeenCalledTimes(2);
    expect(hook.checks).toEqual([stored("pending")]);
  });
});

describe("a broken answer stream", () => {
  it("keeps the press held through recovery and recognises the matching stored check", async () => {
    wire.getBodies.push({ checks: [] });
    await act(async () => root.render(createElement(Harness)));
    await settle();

    let resolveRecovery!: (value: unknown) => void;
    const recovery = new Promise((resolve) => (resolveRecovery = resolve));
    wire.apiFetch.mockImplementationOnce(async () => ({ ok: true, body: {} }));
    wire.apiFetch.mockImplementationOnce(async () => recovery);
    wire.readAnswerStream.mockRejectedValueOnce(new Error("stream stopped"));

    let outcome!: Promise<boolean>;
    act(() => {
      outcome = hook.check({ claimIds: [TARGET.claimId] });
    });
    await settle();
    expect(hook.sending).toBe(true);

    wire.getBodies.push({ checks: [stored("done")] });
    resolveRecovery({ ok: true, body: {} });
    let recovered = false;
    await act(async () => {
      recovered = await outcome;
    });

    expect(recovered).toBe(true);
    expect(hook.sending).toBe(false);
    expect(hook.checks).toEqual([stored("done")]);
  });

  it("recovers the row named by begin, not another tab's identical check", async () => {
    vi.useFakeTimers();
    try {
      wire.getBodies.push({ checks: [] });
      await act(async () => root.render(createElement(Harness)));
      await settle();

      const other = storedAs("spya-other", "done");
      const ownPending = storedAs("spya-own", "pending");
      const ownDone = storedAs("spya-own", "done");
      wire.apiFetch.mockImplementationOnce(async () => ({ ok: true, body: {} }));
      wire.apiFetch.mockImplementationOnce(async () => ({
        ok: true,
        body: {},
        jsonBody: { checks: [other, ownPending] },
      }));
      wire.apiFetch.mockImplementationOnce(async () => ({
        ok: true,
        body: {},
        jsonBody: { checks: [other, ownDone] },
      }));
      wire.readAnswerStream.mockImplementationOnce(
        async (_body: unknown, handlers: { begin(data: unknown): void }) => {
          handlers.begin(ownPending);
          throw new Error("stream stopped after begin");
        },
      );

      let settled = false;
      let outcome!: Promise<boolean>;
      act(() => {
        outcome = hook.check({ claimIds: [TARGET.claimId] }).then((value) => {
          settled = true;
          return value;
        });
      });
      await settle();

      expect(settled).toBe(false);
      expect(hook.sending).toBe(true);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(PENDING_POLL_MS);
        expect(await outcome).toBe(true);
      });
      expect(hook.checks).toEqual([other, ownDone]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("one check at a time", () => {
  const posts = () => wire.apiFetch.mock.calls.filter(([, init]) => init?.method === "POST").length;

  it("sends one POST for two presses in one tick, and stays held through the first's recovery", async () => {
    vi.useFakeTimers();
    try {
      const pending = storedAs("spya-own", "pending");
      const done = storedAs("spya-own", "done");
      let row = pending;
      wire.apiFetch.mockImplementation(async () => ({ ok: true, body: {}, jsonBody: { checks: [] } }));
      await act(async () => root.render(createElement(Harness)));
      await settle();
      wire.apiFetch.mockImplementation(async (_url: string, init?: RequestInit) =>
        init?.method === "POST" && posts() > 1
          ? { ok: false }
          : { ok: true, body: {}, jsonBody: { checks: [row] } },
      );
      wire.readAnswerStream.mockImplementationOnce(
        async (_body: unknown, handlers: { begin(data: unknown): void }) => {
          handlers.begin(pending);
          throw new Error("stream stopped after begin");
        },
      );

      let first!: Promise<boolean>;
      let second!: Promise<boolean>;
      act(() => {
        first = hook.check({ claimIds: [TARGET.claimId] });
        second = hook.check({ claimIds: [TARGET.claimId] });
      });
      await settle();
      expect(await second).toBe(false);
      expect(posts()).toBe(1);
      expect(hook.sending).toBe(true);
      expect(hook.pressError).toBeNull();

      /* The stream is over, but its row is not: still held. */
      let third!: Promise<boolean>;
      act(() => {
        third = hook.check({ digFurther: TARGET.claimId });
      });
      expect(await third).toBe(false);
      expect(posts()).toBe(1);

      row = done;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(PENDING_POLL_MS);
        expect(await first).toBe(true);
      });
      expect(hook.sending).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("can be pressed again after a refusal", async () => {
    wire.apiFetch.mockResolvedValue({ ok: true, body: {}, jsonBody: { checks: [] } });
    await act(async () => root.render(createElement(Harness)));
    await settle();
    wire.apiFetch.mockResolvedValueOnce({ ok: false });
    await act(async () => expect(await hook.check({ claimIds: [TARGET.claimId] })).toBe(false));
    expect(hook.sending).toBe(false);
    wire.readAnswerStream.mockResolvedValueOnce(stored("done"));
    await act(async () => expect(await hook.check({ claimIds: [TARGET.claimId] })).toBe(true));
    expect(posts()).toBe(2);
  });

  it("does not let an old article's check release, or hold, the next article's", async () => {
    wire.apiFetch.mockResolvedValue({ ok: true, body: {}, jsonBody: { checks: [] } });
    await act(async () => root.render(createElement(Harness)));
    await settle();
    const answers: ((check: SourcesClaimCheck) => void)[] = [];
    const begins: ((check: SourcesClaimCheck) => void)[] = [];
    wire.readAnswerStream.mockImplementation((_body: unknown, handlers: { begin(check: SourcesClaimCheck): void }) =>
      new Promise((resolve) => { answers.push(resolve); begins.push(handlers.begin); }),
    );
    let old!: Promise<boolean>;
    act(() => {
      old = hook.check({ claimIds: [TARGET.claimId] });
    });
    await settle();

    /* Away and back, so the old check's slug is the current one again. */
    await act(async () => root.render(createElement(Harness, { slug: "another-piece" })));
    await act(async () => root.render(createElement(Harness)));
    await settle();
    expect(hook.sending).toBe(false);
    let next!: Promise<boolean>;
    act(() => {
      next = hook.check({ claimIds: [TARGET.claimId] });
    });
    await settle();
    expect(posts()).toBe(2);
    act(() => begins[0]?.(stored("pending")));
    expect(hook.checks).toEqual([]);
    await act(async () => {
      answers[0]?.(stored("done"));
      expect(await old).toBe(false);
    });
    expect(hook.checks).toEqual([]);
    expect(hook.sending).toBe(true);
    await act(async () => {
      answers[1]?.(storedAs("spya-next", "done"));
      await next;
    });
    expect(hook.sending).toBe(false);
  });

  it("drops an abandoned refusal after leaving and returning to the same slug", async () => {
    wire.apiFetch.mockResolvedValue({ ok: true, body: {}, jsonBody: { checks: [] } });
    await act(async () => root.render(createElement(StrictMode, null, createElement(Harness))));
    await settle();
    let refuse!: (err: Error) => void;
    wire.apiFetch.mockImplementationOnce(() => new Promise((_, reject) => { refuse = reject; }));
    let old!: Promise<boolean>;
    act(() => { old = hook.check({ claimIds: [TARGET.claimId] }); });
    await act(async () => root.render(createElement(StrictMode, null, createElement(Harness, { slug: "another-piece" }))));
    await act(async () => root.render(createElement(StrictMode, null, createElement(Harness))));
    let finish!: (value: SourcesClaimCheck) => void;
    wire.readAnswerStream.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    let next!: Promise<boolean>;
    act(() => { next = hook.check({ claimIds: [TARGET.claimId] }); });
    await settle();
    await act(async () => {
      refuse(new Error("old refusal"));
      expect(await old).toBe(false);
    });
    expect(hook.pressError).toBeNull();
    expect(hook.sending).toBe(true);
    await act(async () => { finish(stored("done")); await next; });
    expect(hook.sending).toBe(false);
  });

  it("does not resume abandoned recovery after leaving and returning to the same slug", async () => {
    vi.useFakeTimers();
    try {
      wire.apiFetch.mockResolvedValue({ ok: true, body: {}, jsonBody: { checks: [] } });
      await act(async () => root.render(createElement(Harness)));
      wire.readAnswerStream.mockRejectedValueOnce(new Error("stream lost"));
      let old!: Promise<boolean>;
      act(() => { old = hook.check({ claimIds: [TARGET.claimId] }); });
      await settle();
      await act(async () => root.render(createElement(Harness, { slug: "another-piece" })));
      await act(async () => root.render(createElement(Harness)));
      const calls = wire.apiFetch.mock.calls.length;
      await act(async () => { await vi.advanceTimersByTimeAsync(PENDING_POLL_MS); });
      expect(wire.apiFetch.mock.calls).toHaveLength(calls);
      expect(await old).toBe(false);
      expect(hook.sending).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(["answer", "failure"])("drops an abandoned recovery read's %s after returning to the same slug", async (ending) => {
    wire.apiFetch.mockResolvedValue({ ok: true, body: {}, jsonBody: { checks: [] } });
    await act(async () => root.render(createElement(Harness)));
    let answer!: (value: unknown) => void;
    let fail!: (err: Error) => void;
    wire.apiFetch.mockResolvedValueOnce({ ok: true, body: {} });
    wire.apiFetch.mockImplementationOnce(() => new Promise((resolve, reject) => { answer = resolve; fail = reject; }));
    wire.readAnswerStream.mockRejectedValueOnce(new Error("stream lost"));
    let old!: Promise<boolean>;
    act(() => { old = hook.check({ claimIds: [TARGET.claimId] }); });
    await settle();
    await act(async () => root.render(createElement(Harness, { slug: "another-piece" })));
    // Keep the new opening read outstanding: an obsolete failure must not fill that gap.
    wire.apiFetch.mockImplementationOnce(() => new Promise(() => {}));
    await act(async () => root.render(createElement(Harness)));
    await act(async () => {
      if (ending === "answer") answer({ ok: true, body: {}, jsonBody: { checks: [stored("done")] } });
      else fail(new Error("old read failed"));
      expect(await old).toBe(false);
    });
    expect(hook.checks).toEqual([]);
    expect(hook.error).toBeNull();
    expect(hook.status).toBe("loading");
    expect(hook.sending).toBe(false);
  });

  it("does not carry one article's failed read to the next", async () => {
    wire.apiFetch.mockRejectedValue(new Error("no network"));
    await act(async () => root.render(createElement(Harness)));
    await settle();
    expect(hook.error).not.toBeNull();
    wire.apiFetch.mockImplementation(() => new Promise(() => {}));
    await act(async () => root.render(createElement(Harness, { slug: "another-piece" })));
    expect(hook.status).toBe("loading");
    expect(hook.error).toBeNull();
  });

  it("keeps this article's read error through a rerender and clears it only when a read succeeds", async () => {
    wire.apiFetch.mockResolvedValue({ ok: true, body: {}, jsonBody: { checks: [stored("done")] } });
    await act(async () => root.render(createElement(Harness)));
    wire.apiFetch.mockRejectedValueOnce(new Error("read failed"));
    await act(async () => hook.refresh());
    const error = hook.error;
    expect(error).not.toBeNull();
    expect(hook.status).toBe("ready");
    expect(hook.checks).toEqual([stored("done")]);
    await act(async () => root.render(createElement(Harness)));
    expect(hook.error).toBe(error);
    await act(async () => hook.refresh());
    expect(hook.error).toBeNull();
  });

});

describe("unmounting during a broken-stream recovery", () => {
  it.each([false, true])("stops polling once the panel is gone (StrictMode: %s)", async (strict) => {
    vi.useFakeTimers();
    try {
      wire.apiFetch.mockResolvedValue({ ok: true, body: {}, jsonBody: { checks: [] } });
      await act(async () => {
        const probe = createElement(Harness);
        root.render(strict ? createElement(StrictMode, null, probe) : probe);
      });
      await settle();

      const pending = storedAs("spya-own", "pending");
      wire.apiFetch.mockImplementation(async () => ({ ok: true, body: {}, jsonBody: { checks: [pending] } }));
      wire.readAnswerStream.mockImplementationOnce(
        async (_body: unknown, handlers: { begin(data: unknown): void }) => {
          handlers.begin(pending);
          throw new Error("stream stopped after begin");
        },
      );

      let outcome!: Promise<boolean>;
      act(() => {
        outcome = hook.check({ claimIds: [TARGET.claimId] });
      });
      await settle();
      unmountRoot();
      const callsAtUnmount = wire.apiFetch.mock.calls.length;

      await act(async () => {
        await vi.advanceTimersByTimeAsync(PENDING_POLL_MS * 3);
      });
      expect(wire.apiFetch.mock.calls.length, "the poll outlived the unmount").toBe(callsAtUnmount);
      expect(await outcome).toBe(false);
    } finally {
      unmountRoot();
      vi.useRealTimers();
    }
  });
});

describe("overlapping reads (GPT Sol's E11)", () => {
  it("never lets an older read's reply overwrite a newer one's", async () => {
    wire.getBodies.push({ checks: [] });
    await act(async () => root.render(createElement(Harness)));
    await settle();

    let olderReply!: (value: unknown) => void;
    let newerReply!: (value: unknown) => void;
    wire.apiFetch.mockImplementationOnce(() => new Promise((resolve) => (olderReply = resolve)));
    wire.apiFetch.mockImplementationOnce(() => new Promise((resolve) => (newerReply = resolve)));

    let older!: Promise<void>;
    let newer!: Promise<void>;
    act(() => {
      older = hook.refresh();
      newer = hook.refresh();
    });
    await act(async () => {
      newerReply({ ok: true, body: {}, jsonBody: { checks: [stored("done")] } });
      await newer;
    });
    expect(hook.checks).toEqual([stored("done")]);

    await act(async () => {
      olderReply({ ok: true, body: {}, jsonBody: { checks: [stored("pending")] } });
      await older;
    });
    expect(hook.checks).toEqual([stored("done")]);
  });

  it("never lets a read sent before the answer frame overwrite the answer", async () => {
    wire.getBodies.push({ checks: [] });
    await act(async () => root.render(createElement(Harness)));
    await settle();

    let staleReply!: (value: unknown) => void;
    wire.apiFetch.mockImplementationOnce(() => new Promise((resolve) => (staleReply = resolve)));
    let stale!: Promise<void>;
    act(() => {
      stale = hook.refresh();
    });

    wire.apiFetch.mockImplementationOnce(async () => ({ ok: true, body: {} }));
    wire.readAnswerStream.mockImplementationOnce(async () => stored("done"));
    await act(async () => {
      await hook.check({ claimIds: [TARGET.claimId] });
    });
    expect(hook.checks).toEqual([stored("done")]);

    await act(async () => {
      staleReply({ ok: true, body: {}, jsonBody: { checks: [stored("pending")] } });
      await stale;
    });
    expect(hook.checks).toEqual([stored("done")]);
  });

  it("never lets a delayed begin frame regress a stored answer to pending", async () => {
    wire.getBodies.push({ checks: [] });
    await act(async () => root.render(createElement(Harness)));
    await settle();

    let begin!: (data: unknown) => void;
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    wire.apiFetch.mockImplementationOnce(async () => ({ ok: true, body: {} }));
    wire.readAnswerStream.mockImplementationOnce(
      async (_body: unknown, handlers: { begin(data: unknown): void }) => {
        begin = handlers.begin;
        await held;
        return stored("done");
      },
    );

    let outcome!: Promise<boolean>;
    act(() => {
      outcome = hook.check({ claimIds: [TARGET.claimId] });
    });
    await settle();

    wire.apiFetch.mockImplementationOnce(async () => ({
      ok: true,
      body: {},
      jsonBody: { checks: [stored("done")] },
    }));
    await act(async () => hook.refresh());
    expect(hook.checks).toEqual([stored("done")]);

    act(() => begin(stored("pending")));
    expect(hook.checks).toEqual([stored("done")]);

    await act(async () => {
      release();
      expect(await outcome).toBe(true);
    });
  });
});

import assert from "node:assert/strict";
import test from "node:test";
import type { TranscriptionStreamPart } from "ai";
import { commandsFrom } from "../src/transcription.js";
import { gatewaySession } from "../src/index.js";

enum Event {
  Partial = "transcript-partial",
  Final = "transcript-final",
  Error = "error",
}
test("sample the revision when speech finalizes, even if a consumer is busy", async () => {
  let revision: number | undefined;
  async function* parts(): AsyncGenerator<TranscriptionStreamPart> {
    yield { type: Event.Final, text: "no screen" };
    revision = 1;
    yield { type: Event.Partial, text: "click" };
    yield { type: Event.Final, text: "  " };
    yield { type: Event.Final, text: "click green" };
    revision = 2;
  }
  const partials: string[] = [];
  const commands = commandsFrom(
    parts(),
    () => revision,
    (text) => partials.push(text),
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(revision, 2);
  assert.deepEqual(partials, ["click"]);
  assert.deepEqual(
    await (async () => {
      const result = [];
      for await (const c of commands) result.push(c);
      return result;
    })(),
    [{ text: "click green", frameId: 1 }],
  );
});
test("speech errors fail closed", async () => {
  async function* parts(): AsyncGenerator<TranscriptionStreamPart> {
    yield { type: Event.Error, error: new Error("lost speech") };
  }
  await assert.rejects(
    commandsFrom(parts(), () => 1)
      .getReader()
      .read(),
    /lost speech/,
  );
});
test("do not silently use the machine's linked team", () => {
  assert.throws(() => gatewaySession({ apiKey: " " }), /credential/);
});

test("provider timestamps do not override the current revision", async () => {
  async function* parts(): AsyncGenerator<TranscriptionStreamPart> {
    yield { type: Event.Final, text: "click", endSecond: 1.25 };
  }
  const output = commandsFrom(parts(), (...args) => {
    assert.equal(args.length, 0);
    return 7;
  });
  assert.equal((await output.getReader().read()).value?.frameId, 7);
});

test("a burst of finals survives a delayed reader", async () => {
  async function* parts(): AsyncGenerator<TranscriptionStreamPart> {
    for (const text of ["first", "second", "third"])
      yield { type: Event.Final, text };
  }
  const commands = commandsFrom(parts(), () => 1);
  await new Promise((resolve) => setImmediate(resolve));
  const seen = [];
  for await (const command of commands) seen.push(command.text);
  assert.deepEqual(seen, ["first", "second", "third"]);
});

test("Gateway sends Smart Turn defaults, overrides and opt-out on the streaming socket", async () => {
  const original = globalThis.WebSocket;
  const sent: unknown[] = [];
  class Socket {
    onopen?: () => void;
    constructor() {
      queueMicrotask(() => this.onopen?.());
    }
    send(frame: string) {
      sent.push(JSON.parse(frame).providerOptions.xai.streaming);
    }
    close() {}
  }
  try {
    Object.defineProperty(globalThis, "WebSocket", {
      value: Socket,
      configurable: true,
    });
    for (const config of [
      {},
      { smartTurn: { threshold: 0, timeoutMs: 1500 } },
      { smartTurn: false as const },
    ]) {
      const { speech } = gatewaySession({ apiKey: "offline", ...config });
      const stream = await speech.open(new AbortController().signal, () => 1);
      await new Promise((resolve) => setImmediate(resolve));
      await stream.close();
    }
    assert.deepEqual(sent, [
      { interimResults: true, smartTurn: 0.5, smartTurnTimeout: 3000 },
      { interimResults: true, smartTurn: 0, smartTurnTimeout: 1500 },
      { interimResults: true },
    ]);
  } finally {
    Object.defineProperty(globalThis, "WebSocket", {
      value: original,
      configurable: true,
    });
  }
});
test("Smart Turn validates the provider's threshold and timeout ranges", () => {
  for (const smartTurn of [
    { threshold: 1.1 },
    { threshold: -1 },
    { timeoutMs: 0 },
    { timeoutMs: 5001 },
    { timeoutMs: 2.5 },
  ])
    assert.throws(() => gatewaySession({ apiKey: "offline", smartTurn }));
});

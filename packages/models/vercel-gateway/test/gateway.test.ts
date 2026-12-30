import assert from "node:assert/strict";
import test from "node:test";
import type { TranscriptionStreamPart } from "ai";
import { commandsFrom, gatewaySession } from "../src/index.js";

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

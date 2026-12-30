import test from "node:test";
import assert from "node:assert/strict";
import { InputKind, type Screen } from "remote-cua";
import { cerebras, Model, ReasoningEffort } from "../src/index.js";
const frame: Screen = {
  kind: InputKind.Screen,
  frameId: 1,
  at: 0,
  jpeg: new Uint8Array([255, 216, 255]),
};
const signal = new AbortController().signal;
function fake(content: string) {
  return cerebras({
    apiKey: "mock",
    maxCompletionTokens: 512,
    reasoningEffort: ReasoningEffort.Minimal,
    request: async (url, options) => {
      assert.equal(url, "https://api.cerebras.ai/v1/chat/completions");
      assert(typeof options?.body === "string");
      const body = JSON.parse(options.body);
      assert.equal(body.model, Model.Inkling2Small);
      assert.equal(body.reasoning_effort, ReasoningEffort.Minimal);
      assert.equal(body.max_completion_tokens, 512);
      assert.equal(
        body.messages[1].content[1].image_url.url,
        "data:image/jpeg;base64,/9j/",
      );
      assert.equal(body.response_format.json_schema.strict, true);
      assert(!options.body.includes("mock"));
      assert.equal(options?.signal, signal);
      return Response.json({ choices: [{ message: { content } }] });
    },
  });
}
test("Inkling proposal maps both axes to normalized viewer coordinates", async () => {
  assert.deepEqual(
    await fake('{"decision":"click","x":700,"y":25}').predict(
      "Click green",
      frame,
      signal,
    ),
    { x: 0.7, y: 0.025 },
  );
});
test("no-op and malformed points cannot produce clicks", async () => {
  assert.equal(
    await fake('{"decision":"abstain","x":0,"y":0}').predict(
      "Stop",
      frame,
      signal,
    ),
    null,
  );
  for (const body of [
    '{"decision":"click","x":1001,"y":0}',
    '{"decision":"click","x":1.2,"y":0}',
    "{}",
    "",
  ])
    await assert.rejects(fake(body).predict("Click green", frame, signal));
});

test("rejects non-text provider content before decoding a proposal", async () => {
  const model = cerebras({
    apiKey: "mock",
    request: async () =>
      Response.json({
        choices: [
          { message: { content: ['{"decision":"click","x":1,"y":1}'] } },
        ],
      }),
  });
  await assert.rejects(
    model.predict("Click", frame, signal),
    /Missing Cerebras message content/,
  );
});

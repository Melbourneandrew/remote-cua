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

test("retry once on HTTP 429 and respect Retry-After", async () => {
  let calls = 0;
  const delays: number[] = [];
  const model = cerebras({
    apiKey: "mock",
    retryRateLimit: true,
    onRetry: (ms) => delays.push(ms),
    request: async () =>
      ++calls === 1
        ? new Response(null, { status: 429, headers: { "Retry-After": "0" } })
        : Response.json({
            choices: [
              { message: { content: '{"decision":"click","x":500,"y":250}' } },
            ],
          }),
  });
  assert.deepEqual(await model.predict("Click", frame, signal), {
    x: 0.5,
    y: 0.25,
  });
  assert.equal(calls, 2);
  assert.deepEqual(delays, [0]);
});

test("interrupting a throttled session cancels the pending inference retry", async () => {
  let calls = 0;
  const job = new AbortController();
  const model = cerebras({
    apiKey: "mock",
    retryRateLimit: true,
    onRetry: (ms) => {
      assert.equal(ms, 60000);
      queueMicrotask(() => job.abort());
    },
    request: async () => {
      calls++;
      return new Response(null, { status: 429 });
    },
  });
  await assert.rejects(model.predict("Click", frame, job.signal), {
    name: "AbortError",
  });
  assert.equal(calls, 1);
});

test("never loop on throttling or retry before a long reset", async () => {
  for (const seconds of [0, 120]) {
    let calls = 0;
    const model = cerebras({
      apiKey: "mock",
      retryRateLimit: true,
      request: async () => {
        calls++;
        return new Response(null, {
          status: 429,
          headers: { "Retry-After": String(seconds) },
        });
      },
    });
    await assert.rejects(
      model.predict("Click", frame, signal),
      /Cerebras HTTP 429/,
    );
    assert.equal(calls, seconds ? 1 : 2);
  }
});

enum Wire {
  Assistant = "assistant",
  Function = "function",
  Act = "act",
  Click = "click",
  Required = "required",
  User = "user",
  Tool = "tool",
}
const click = { action: Wire.Click, x: 250, y: 500 };
const assistant = (id: number) => ({
  role: Wire.Assistant,
  reasoning: "mock-provider-data",
  tool_calls: [
    {
      id: "c" + id,
      type: Wire.Function,
      function: { name: Wire.Act, arguments: JSON.stringify(click) },
    },
  ],
});
test("act replays complete assistant messages and only the newest ten screenshots across commands", async () => {
  const conversation = Array.from({ length: 11 }, (_, i) => ({
    ...(i === 0 ? { command: "first" } : i === 2 ? { command: "second" } : {}),
    terminal: i === 1,
    screen: { ...frame, jpeg: Uint8Array.of(i) },
    assistant: assistant(i),
    result: "receipt-" + i,
  }));
  const next = assistant(11);
  let recorded: unknown;
  const model = cerebras({
    apiKey: "mock",
    request: async (_, init) => {
      assert(typeof init?.body === "string");
      const body = JSON.parse(init.body);
      assert.equal(body.tools.length, 1);
      assert.equal(body.tools[0].function.name, Wire.Act);
      assert.equal(body.tools[0].function.description, "gesture vocabulary");
      assert.equal(body.tool_choice, Wire.Required);
      assert.equal(body.parallel_tool_calls, false);
      assert.equal(body.response_format, undefined);
      assert.equal(init.body.match(/image\/jpeg;base64,/g)?.length, 10);
      const m = body.messages;
      assert.equal(m[1].content, "first");
      assert.deepEqual(m[2], assistant(0));
      assert.equal(m[3].tool_call_id, "c0");
      assert.equal(m[3].content, "receipt-0");
      assert.equal(m[5].content, "receipt-1");
      assert.equal(m[6].role, Wire.User);
      assert.equal(m[6].content[0].text, "second");
      assert.equal(
        m[6].content[1].image_url.url,
        "data:image/jpeg;base64,Ag==",
      );
      assert.equal(m.at(-1).role, Wire.Tool);
      assert.equal(m.at(-1).tool_call_id, "c10");
      assert.equal(
        m.at(-1).content[1].image_url.url,
        "data:image/jpeg;base64,/9j/",
      );
      return Response.json({ choices: [{ message: next }] });
    },
  });
  assert.deepEqual(
    await model.propose({
      command: "second",
      schema: {},
      system: "steady",
      screen: frame,
      signal,
      conversation,
      toolDescription: "gesture vocabulary",
      onAssistant: (m) => {
        recorded = m;
      },
    }),
    click,
  );
  assert.deepEqual(recorded, next);
  assert.equal(conversation[0]?.screen.jpeg.length, 1);
});
test("parallel act calls cannot cause partial execution", async () => {
  const message = {
    ...assistant(1),
    tool_calls: [...assistant(1).tool_calls, ...assistant(2).tool_calls],
  };
  const model = cerebras({
    apiKey: "mock",
    request: async () => Response.json({ choices: [{ message }] }),
  });
  await assert.rejects(
    model.propose({
      command: "go",
      system: "steady",
      screen: frame,
      signal,
      schema: {},
      conversation: [],
      onAssistant: () => assert.fail(),
    }),
    /Expected one/,
  );
});

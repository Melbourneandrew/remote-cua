import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "../../../../evals/grounding/fixture.js";
import { gatewaySession, VisionRoute } from "../src/index.js";
enum Provider {
  Cerebras = "cerebras",
}
test("Qwen sends a screenshot to Cerebras only and stops on capacity errors", async (t) => {
  const { screen } = fixture(800, 0.18, 0.75);
  const requests: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: unknown, init: RequestInit) => {
      assert(typeof init.body === "string");
      requests.push(init.body);
      return new Response("unavailable", { status: 503 });
    },
  );
  const { vision } = gatewaySession({
    apiKey: "offline",
    visionRoute: VisionRoute.CerebrasQwen,
  });
  await assert.rejects(
    vision.predict("Click green", screen, AbortSignal.timeout(3000)),
  );
  assert.equal(requests.length, 1);
  assert(requests[0]);
  const body = JSON.parse(requests[0]);
  assert.deepEqual(body.providerOptions.gateway.only, [Provider.Cerebras]);
  assert(requests[0].includes(Buffer.from(screen.jpeg).toString("base64")));
});
test("structured desktop proposals honor the same provider pin", async (t) => {
  const { screen } = fixture(800, 0.2, 0.5);
  const bodies: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: unknown, init: RequestInit) => {
      assert(typeof init.body === "string");
      bodies.push(init.body);
      return new Response("unavailable", { status: 503 });
    },
  );
  const { propose } = gatewaySession({
    apiKey: "offline",
    visionRoute: VisionRoute.CerebrasQwen,
  });
  await assert.rejects(
    propose({
      command: "Switch to last month",
      system: "Choose one action",
      screen,
      signal: AbortSignal.timeout(3000),
      schema: {},
    }),
  );
  assert.equal(bodies.length, 1);
  assert(bodies[0]);
  assert.deepEqual(JSON.parse(bodies[0]).providerOptions.gateway.only, [
    Provider.Cerebras,
  ]);
  assert.ok(bodies[0].includes("Switch to last month"));
  assert.equal(JSON.parse(bodies[0]).tools[0].name, Wire.Act);
  assert.ok(bodies[0].includes(Buffer.from(screen.jpeg).toString("base64")));
});

enum Wire {
  Act = "act",
  Assistant = "assistant",
  ToolCall = "tool-call",
  Tool = "tool",
  Required = "required",
}
test("Gateway act keeps the original call ID and tool result image", async (t) => {
  const { screen } = fixture(800, 0.2, 0.5);
  const bodies: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: unknown, init: RequestInit) => {
      assert(typeof init.body === "string");
      bodies.push(init.body);
      return new Response("unavailable", { status: 503 });
    },
  );
  const assistant = {
    role: Wire.Assistant,
    content: [
      {
        type: Wire.ToolCall,
        toolName: Wire.Act,
        toolCallId: "previous",
        input: {},
      },
    ],
  };
  const { propose } = gatewaySession({ apiKey: "offline" });
  await assert.rejects(
    propose({
      command: "Inspect",
      system: "stable",
      screen,
      signal: AbortSignal.timeout(3000),
      schema: {},
      toolDescription: "Use this tool",
      conversation: [
        { command: "Inspect", assistant, result: "Moved", screen },
      ],
    }),
  );
  assert.equal(bodies.length, 1);
  const body = JSON.parse(bodies[0]!);
  assert.equal(body.tools.length, 1);
  assert.equal(body.tools[0].name, Wire.Act);
  assert.equal(body.toolChoice.type, Wire.Required);
  const last = body.prompt.at(-1);
  assert.equal(last.role, Wire.Tool);
  assert.equal(last.content[0].toolCallId, "previous");
  assert.ok(
    JSON.stringify(last).includes(Buffer.from(screen.jpeg).toString("base64")),
  );
});

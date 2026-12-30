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
  assert.ok(bodies[0].includes(Buffer.from(screen.jpeg).toString("base64")));
});

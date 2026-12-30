import { defineSandbox, withSetup, createComputer } from "../src/index.js";
import assert from "node:assert/strict";
import test from "node:test";
function provider(log: string[]) {
  return defineSandbox<number>({
    accepts: (n): n is number => typeof n === "number",
    async create() {
      log.push("create");
      return 7;
    },
    async destroy() {
      log.push("destroy");
    },
  });
}
test("setup disposes in reverse order before destroying owned compute", async () => {
  const log: string[] = [];
  const boot = withSetup(provider(log)(), async (id, _, defer) => {
    defer(async () => {
      log.push("relay");
    });
    defer(async () => {
      log.push("viewer");
    });
    return { id };
  });
  const c = await createComputer({ sandbox: boot });
  assert.equal(c.desktop.id, 7);
  await Promise.all([c.close(), c.close()]);
  assert.deepEqual(log, ["create", "viewer", "relay", "destroy"]);
});
test("borrowed compute survives partial setup failure", async () => {
  const log: string[] = [];
  const sandbox = withSetup(provider(log)(9), async (_, _signal, defer) => {
    defer(async () => {
      log.push("release");
    });
    throw Error("failed");
  });
  await assert.rejects(createComputer({ sandbox }), /failed/);
  assert.deepEqual(log, ["release"]);
});
test("late cancellation and a failed cleanup still destroy the owned machine", async () => {
  const log: string[] = [];
  const abort = new AbortController();
  const sandbox = withSetup(provider(log)(), async (_, _signal, defer) => {
    defer(async () => {
      throw Error("cleanup");
    });
    abort.abort();
  });
  await assert.rejects(
    createComputer({ sandbox, signal: abort.signal }),
    AggregateError,
  );
  assert.deepEqual(log, ["create", "destroy"]);
});

import test from "node:test";
import assert from "node:assert/strict";
import { Sandbox } from "@vercel/sandbox";
import { createComputer } from "remote-cua";
import { vercel } from "../src/index.js";
test("only terminate owned machines, reject invalid handles", async (t) => {
  let count = 0;
  const handle = {
    runCommand() {},
    async stop() {
      count++;
    },
  } as unknown as Sandbox;
  const create = t.mock.method(Sandbox, "create", async () => handle);
  assert.throws(() => vercel(undefined as unknown as Sandbox));
  await (await createComputer({ sandbox: vercel(handle) })).close();
  assert.equal(count, 0);
  assert.equal(create.mock.callCount(), 0);
  const owned = await createComputer({ sandbox: vercel() });
  await Promise.all([owned.close(), owned.close()]);
  assert.equal(count, 1);
});

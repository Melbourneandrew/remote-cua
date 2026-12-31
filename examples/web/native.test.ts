import assert from "node:assert/strict";
import test from "node:test";
import { authenticationFrame } from "./native.js";

test("the Vercel relay expects a binary NSL1 authentication message with a raw 32-byte token", () => {
  const token = "01abcdef".repeat(8);
  const message = authenticationFrame(token);
  assert.equal(
    message.subarray(0, 20).toString("hex"),
    "4e534c31010c0000000000000000000000000020",
  );
  assert.equal(message.subarray(20).toString("hex"), token);
  assert.throws(() => authenticationFrame("z".repeat(64)));
});

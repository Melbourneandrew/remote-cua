import test from "node:test";
import assert from "node:assert/strict";
import { createComputerHandler } from "../src/server/index.js";
test("watch grants require authorization and cannot be cached", async () => {
  let issued = 0;
  const route = createComputerHandler({
    authorize: async (r) => (r.headers.has("Authorization") ? {} : null),
    async watch() {
      issued++;
      return new URL("https://example.org/#join=example");
    },
  });
  const url = "https://app.test/watch";
  assert.equal((await route(new Request(url))).status, 405);
  assert.equal((await route(new Request(url, { method: "POST" }))).status, 403);
  assert.equal(issued, 0);
  const res = await route(
    new Request(url, { method: "POST", headers: { Authorization: "test" } }),
  );
  assert.equal(res.status, 200);
  assert.match(res.headers.get("cache-control")!, /no-store/);
  assert.equal(issued, 1);
});

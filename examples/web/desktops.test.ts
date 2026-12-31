import assert from "node:assert/strict";
import test from "node:test";
import { Desktops } from "./desktops.js";

test("the directory exposes only desktop IDs and keeps leases until removal or shutdown", async () => {
  const closed: number[] = [];
  function lease(id: number) {
    return {
      desktop: { url: "http://localhost/" + id, token: "private" },
      async close() {
        closed.push(id);
      },
    };
  }
  let id = 1;
  const list = new Desktops(lease(id), async () => lease(++id));
  assert.equal(await list.remove(1), false);
  assert.equal(await list.add(), 2);
  assert.equal(await list.add(), 3);
  assert.equal(await list.add(), 4);
  assert.equal(await list.add(), undefined);
  assert.deepEqual(list.list(), { ids: [1, 2, 3, 4], canCreate: false });
  assert.equal(list.get(2)?.url, "http://localhost/2");
  assert.equal(await list.remove(2), true);
  assert.equal(list.get(2), undefined);
  assert.equal(await list.add(), 5);
  assert.equal(await list.remove(1), true);
  assert.deepEqual(list.list().ids, [3, 4, 5]);
  await list.close();
  assert.deepEqual(closed, [2, 1, 3, 4, 5]);
});

test("a single cloud lease cannot provision more desktops", async () => {
  const list = new Desktops({
    desktop: { url: "", token: "" },
    async close() {},
  });
  assert.equal(await list.add(), undefined);
  assert.deepEqual(list.list(), { ids: [1], canCreate: false });
  await list.close();
});

test("only one startup runs at once and shutdown releases a late desktop", async () => {
  let finish!: () => void;
  const ready = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const closed: number[] = [];
  const lease = (id: number) => ({
    desktop: { url: "", token: "" },
    async close() {
      closed.push(id);
    },
  });
  const list = new Desktops(lease(1), async () => {
    await ready;
    return lease(2);
  });
  const startup = list.add();
  assert.equal(await list.add(), undefined);
  await list.close();
  finish();
  assert.equal(await startup, undefined);
  assert.deepEqual(closed, [1, 2]);
});

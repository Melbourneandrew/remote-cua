import assert from "node:assert/strict";
import test from "node:test";
import { desktopSwitcher } from "./sidebar.js";

test("switching releases input immediately and ignores obsolete selections during socket shutdown", async () => {
  const events: string[] = [];
  let finish!: () => void;
  const closed = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const desktops = desktopSwitcher((id) => {
    events.push("open " + id);
    return {
      closed: false,
      async close() {
        events.push("close " + id);
        if (id === 1) await closed;
      },
    };
  });
  await desktops.select(1);
  await desktops.select(1);
  await desktops.select(2);
  const reconnect = desktops.select(1);
  await desktops.select(3);
  assert.deepEqual(events, [
    "open 1",
    "close 1",
    "open 2",
    "close 2",
    "open 3",
  ]);
  finish();
  await reconnect;
  assert.equal(events.length, 5);
  await desktops.select(1);
  assert.deepEqual(events.slice(-2), ["close 3", "open 1"]);
});
test("an inactive desktop can be deleted without disconnecting the active one, and a disconnected viewer can be reselected", async () => {
  const opened: number[] = [];
  const closed: number[] = [];
  let disconnected = false;
  const desktops = desktopSwitcher((id) => {
    opened.push(id);
    disconnected = false;
    return {
      get closed() {
        return disconnected;
      },
      async close() {
        closed.push(id);
      },
    };
  });
  await desktops.select(2);
  await desktops.close(1);
  assert.deepEqual(closed, []);
  disconnected = true;
  await desktops.select(2);
  assert.deepEqual(opened, [2, 2]);
  await desktops.close(2);
  await desktops.close(2);
  assert.deepEqual(closed, [2, 2]);
});

import test from "node:test";
import assert from "node:assert/strict";
import { Control, createComputer, project } from "../src/index.js";

test("old producer cannot regain control after resume", () => {
  const c = new Control();
  const old = c.resume();
  assert(c.allows(old));
  c.interrupt();
  assert(!c.allows(old));
  assert(c.allows(c.resume()));
  assert(!c.allows(old));
});
test("cursor respects letterbox and pillarbox", () => {
  assert.deepEqual(project(0, 0, 1600, 900, 800, 800), { left: 0, top: 175 });
  assert.deepEqual(project(1, 1, 900, 1600, 800, 800), { left: 625, top: 800 });
  assert.throws(() => project(NaN, 0, 900, 1600, 800, 800));
});
test("close shares one release across callers", async () => {
  let releases = 0;
  const computer = await createComputer({
    sandbox: {
      async acquire() {
        return {
          desktop: 42,
          async release() {
            releases++;
          },
        };
      },
    },
  });
  await Promise.all([computer.close(), computer.close()]);
  assert.equal(releases, 1);
});
test("cancel during acquisition releases late result", async () => {
  const abort = new AbortController();
  let released = false;
  await assert.rejects(
    createComputer({
      signal: abort.signal,
      sandbox: {
        async acquire() {
          abort.abort();
          return {
            desktop: 42,
            async release() {
              released = true;
            },
          };
        },
      },
    }),
  );
  assert(released);
});

test("borrowed and provisioned desktops use the same API and different release policies", async () => {
  let stops = 0,
    disconnects = 0,
    creates = 0;
  const existing = {
    stop() {
      stops++;
    },
  };
  function adapter(borrowed?: typeof existing) {
    return {
      async acquire() {
        const desktop =
          borrowed ??
          (() => {
            creates++;
            return { ...existing };
          })();
        return {
          desktop,
          async release() {
            disconnects++;
            if (!borrowed) desktop.stop();
          },
        };
      },
    };
  }
  const borrowed = await createComputer({ sandbox: adapter(existing) });
  assert.equal(borrowed.desktop, existing);
  await borrowed.close();
  assert.deepEqual([creates, disconnects, stops], [0, 1, 0]);
  const fresh = await createComputer({ sandbox: adapter() });
  await fresh.close();
  assert.deepEqual([creates, disconnects, stops], [1, 2, 1]);
});

test("a queued click rechecks permission at delivery", async () => {
  const control = new Control();
  const producer = control.resume();
  let delivered = 0;
  const queued = Promise.resolve().then(() => {
    if (control.allows(producer)) delivered++;
  });
  control.interrupt();
  control.resume();
  await queued;
  assert.equal(delivered, 0);
});

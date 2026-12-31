import test from "node:test";
import assert from "node:assert/strict";
import { createComputer } from "../src/index.js";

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

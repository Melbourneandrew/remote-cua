import { level } from "./meter.js";
import assert from "node:assert/strict";
import test from "node:test";
test("waveform distinguishes silence, quiet speech, loud speech and clipping", () => {
  const amp = (n: number) => level(new Int16Array(800).fill(n));
  assert.equal(amp(0), 0);
  assert.equal(amp(250), 0);
  assert(amp(400) > 0 && amp(400) < amp(1800));
  assert.equal(amp(-32768), 1);
});

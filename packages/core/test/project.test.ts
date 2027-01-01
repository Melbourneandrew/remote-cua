import test from "node:test";
import assert from "node:assert/strict";
import { project } from "../src/browser/project.js";
test("cursor respects letterbox and pillarbox", () => {
  assert.deepEqual(project(0, 0, 1600, 900, 800, 800), { left: 0, top: 175 });
  assert.deepEqual(project(1, 1, 900, 1600, 800, 800), { left: 625, top: 800 });
  assert.throws(() => project(NaN, 0, 900, 1600, 800, 800));
});

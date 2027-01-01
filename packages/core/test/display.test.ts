import test from "node:test";
import assert from "node:assert/strict";
import { DisplayScale, displayStyle } from "../src/browser/index.js";

test("Fit fills the viewer with normal interpolation by default", () => {
  assert.deepEqual(displayStyle(1600, 1200), {
    width: "100%",
    height: "100%",
    imageRendering: "auto",
  });
  assert.equal(
    displayStyle(1600, 1200, { sharpPixels: true }).imageRendering,
    "pixelated",
  );
});
test("Actual size uses physical pixels and accepts independent sharpening", () => {
  for (const pixelRatio of [1, 1.25, 2]) {
    assert.deepEqual(
      displayStyle(1600, 1200, {
        scale: DisplayScale.Actual,
        pixelRatio,
        sharpPixels: true,
      }),
      {
        width: 1600 / pixelRatio + "px",
        height: 1200 / pixelRatio + "px",
        imageRendering: "pixelated",
      },
    );
  }
  assert.throws(() => displayStyle(1600, 1200, { pixelRatio: 0 }), RangeError);
});

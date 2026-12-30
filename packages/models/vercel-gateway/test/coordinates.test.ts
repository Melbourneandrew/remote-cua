import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fixture } from "../../../../evals/grounding/fixture.js";
test("replay grid against the green pixels of each decoded JPEG", () => {
  const rows = readFileSync(
    new URL("../../../../evals/grounding/grid.jsonl", import.meta.url),
    "utf8",
  )
    .trim()
    .split("\n");
  assert.equal(rows.length, 16);
  for (const row of rows) {
    const { size, x, y, point, passed } = JSON.parse(row);
    const { screen, hit } = fixture(size, x, y);
    const data = execFileSync(
      "ffmpeg",
      [
        "-loglevel",
        "error",
        "-i",
        "pipe:0",
        "-pix_fmt",
        "rgb24",
        "-f",
        "rawvideo",
        "pipe:1",
      ],
      { input: screen.jpeg, maxBuffer: 4000000 },
    );
    assert.equal(data.length, 3 * size * size);
    function green(u: number, v: number) {
      const i = 3 * (Math.floor(v * size) * size + Math.floor(u * size));
      return (
        data.readUInt8(i + 1) > 160 &&
        data.readUInt8(i) < 70 &&
        data.readUInt8(i + 2) < 130
      );
    }
    assert(green(x, y));
    assert.equal(green(point.x, point.y), passed);
    assert.equal(hit(point), passed);
  }
});

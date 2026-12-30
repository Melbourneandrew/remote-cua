import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { InputKind, type Point, type Screen } from "remote-cua";
import { cerebras } from "@remote-cua/cerebras";

const live = process.argv.includes("--live");
const apiKey = process.env.CEREBRAS_API_KEY;
if (live && !apiKey) throw Error("Set CEREBRAS_API_KEY for the live run");
const predictor = live ? cerebras({ apiKey: apiKey! }) : undefined;
const pixels = Buffer.alloc(800 * 800 * 3, 24);
for (const [x, y, color] of [
  [144, 600, 0x00df45],
  [500, 400, 0x777777],
  [680, 160, 0x777777],
] as const) {
  for (let j = y - 60; j < y + 60; j++)
    for (let i = x - 60; i < x + 60; i++)
      pixels.writeUIntBE(color, 3 * (800 * j + i), 3);
}
const jpeg = execFileSync(
  "ffmpeg",
  [
    "-loglevel",
    "error",
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgb24",
    "-s",
    "800x800",
    "-i",
    "-",
    "-frames:v",
    "1",
    "-c:v",
    "mjpeg",
    "-f",
    "image2pipe",
    "-",
  ],
  { input: pixels },
);
assert.equal(jpeg.readUInt16BE(), 0xffd8);
const screen: Screen = {
  kind: InputKind.Screen,
  frameId: 1,
  at: performance.now(),
  jpeg,
};
const hit = (p: Point | null) =>
  !!p &&
  p.x >= 84 / 800 &&
  p.x < 204 / 800 &&
  p.y >= 540 / 800 &&
  p.y < 660 / 800;
assert(hit({ x: 0.18, y: 0.75 }));
assert(!hit({ x: 0.75, y: 0.18 }));
assert(!hit(null));
if (!predictor)
  console.log("Offline fixture and score checks passed. No inference.");
else
  for (const [i, command] of [
    "Click the green square.",
    "Click the orange square.",
    "Do not click anything.",
  ].entries()) {
    const start = performance.now();
    const point = await predictor.predict(
      command,
      screen,
      AbortSignal.timeout(15000),
    );
    const passed = i === 0 ? hit(point) : point === null;
    console.log({
      command,
      point,
      passed,
      ms: Math.round(performance.now() - start),
    });
    if (!passed) process.exitCode = 1;
  }

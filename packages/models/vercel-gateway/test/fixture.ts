import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { InputKind, type Point, type Screen } from "remote-cua";
export function fixture(size: number, x: number, y: number, height = size) {
  const cx = Math.round(size * x),
    cy = Math.round(height * y);
  const pixels = Buffer.alloc(size * height * 3, 24);
  for (const [x, y, color] of [
    [cx, cy, 0x00df45],
    [size / 2, height / 2, 0x777777],
    [size / 2, height / 5, 0x777777],
  ] as const) {
    for (let j = y - 60; j < y + 60; j++)
      for (let i = x - 60; i < x + 60; i++)
        pixels.writeUIntBE(color, 3 * (size * j + i), 3);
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
      size + "x" + height,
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
    p.x >= (cx - 60) / size &&
    p.x < (cx + 60) / size &&
    p.y >= (cy - 60) / height &&
    p.y < (cy + 60) / height;
  return { screen, hit };
}

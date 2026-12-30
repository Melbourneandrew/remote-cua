import sharp from "sharp";
import type { Point, Predictor, Screen } from "remote-cua";

// Re-locate a small text field within the original image, before any click.
// A square crop preserves the aspect ratio of labels and field outlines.
export function fieldCrop(width: number, height: number, at: Point) {
  const size = Math.min(width, height, 448);
  const start = (n: number, t: number) =>
    Math.max(0, Math.min(n - size, Math.round(t * n - size / 2)));
  const left = start(width, at.x),
    top = start(height, at.y);
  return {
    region: { left, top, width: size, height: size },
    project(p: Point) {
      return { x: (left + p.x * size) / width, y: (top + p.y * size) / height };
    },
  };
}

export async function refineField(
  predictor: Predictor,
  command: string,
  screen: Screen,
  at: Point,
  signal: AbortSignal,
) {
  const image = sharp(screen.jpeg);
  const { width, height } = await image.metadata();
  const crop = fieldCrop(width, height, at);
  const jpeg = await image
    .extract(crop.region)
    .resize(1000, 1000)
    .jpeg({ quality: 92 })
    .toBuffer();
  signal.throwIfAborted();
  const point = await predictor.predict(
    "Click the center of the editable input field for this request in this cropped screenshot. Aim at the middle of its text line. Abstain if unsure. Request: " +
      command,
    { ...screen, jpeg },
    signal,
  );
  return point ? crop.project(point) : null;
}

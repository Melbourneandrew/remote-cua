/** Convert normalized desktop coordinates to CSS pixel offsets inside a centered, aspect-preserving viewer. Supply the original desktop dimensions and the viewer box dimensions. Invalid coordinates or dimensions throw a RangeError. */
export function project(
  x: number,
  y: number,
  w: number,
  h: number,
  boxW: number,
  boxH: number,
) {
  if (
    ![w, h, boxW, boxH].every((v) => Number.isFinite(v) && v > 0) ||
    ![x, y].every((v) => v >= 0 && v <= 1)
  )
    throw new RangeError();
  const s = Math.min(boxW / w, boxH / h);
  return {
    left: (boxW - w * s) / 2 + x * w * s,
    top: (boxH - h * s) / 2 + y * h * s,
  };
}

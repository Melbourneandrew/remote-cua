import type { Point } from "../index.js";
import { project } from "./project.js";

/** Distinguish manual pointer takeover from an explicit stop so the host can keep listening during manual interaction. */
export enum InterruptCause {
  Manual,
  Stop,
}
/** A normalized position tagged with its control epoch and a strictly increasing sequence number. */
export type CursorSample = Point & { epoch: number; sequence: number };
/** Mount the pointer as an absolutely positioned sibling of a centered `object-fit: contain` surface. Supply the original desktop width and height. Forward interruptions to the server. Call `resume(epoch)` to accept updates, `update(sample)` for each position and `dispose()` on unmount. Stale samples are ignored. */
export function bindCursor(
  surface: HTMLElement,
  pointer: HTMLElement,
  width: number,
  height: number,
  interrupt: (cause: InterruptCause) => void,
) {
  let epoch = -1;
  let latest: CursorSample | undefined;
  let active = false;
  pointer.style.pointerEvents = "none";
  function clear() {
    pointer.hidden = true;
    active = false;
    latest = undefined;
  }
  clear();
  function paint(previous?: CursorSample) {
    if (!latest || !surface.clientWidth || !surface.clientHeight) return;
    const { left, top } = project(
      latest.x,
      latest.y,
      width,
      height,
      surface.clientWidth,
      surface.clientHeight,
    );
    // Tight samples (e.g. drag paths) need much less smoothing than a jump.
    const dx = latest.x - (previous?.x ?? 0.5);
    const dy = latest.y - (previous?.y ?? 0.5);
    const scale = Math.min(
      surface.clientWidth / width,
      surface.clientHeight / height,
    );
    const distance = Math.hypot(dx * width, dy * height) * scale;
    const duration = Math.min(260, Math.round(10 * Math.sqrt(distance)));
    pointer.style.setProperty("--cursor-duration", duration + "ms");
    pointer.style.transform = `translate(${left}px,${top}px)`;
    pointer.hidden = false;
  }
  const observer = new ResizeObserver(() => paint(latest));
  observer.observe(surface);
  function stop(cause = InterruptCause.Stop) {
    if (!active) return;
    clear();
    interrupt(cause);
  }
  const manual = () => stop(InterruptCause.Manual);
  function escape(e: KeyboardEvent) {
    if (e.key === Key.Escape) stop();
  }
  surface.addEventListener("pointerdown", manual);
  window.addEventListener("keydown", escape);
  return {
    stop,
    resume(next: number) {
      if (!Number.isSafeInteger(next) || next <= epoch) return;
      clear();
      epoch = next;
      active = true;
    },
    update(sample: CursorSample) {
      if (
        !active ||
        epoch !== sample.epoch ||
        !Number.isSafeInteger(sample.sequence) ||
        sample.sequence <= (latest?.sequence ?? -1)
      )
        return;
      project(sample.x, sample.y, width, height, 1, 1);
      const previous = latest;
      latest = { ...sample };
      paint(previous);
    },
    dispose() {
      clear();
      observer.disconnect();
      surface.removeEventListener("pointerdown", manual);
      window.removeEventListener("keydown", escape);
    },
  };
}
enum Key {
  Escape = "Escape",
}

/** Fit the entire desktop into the viewer or map one remote pixel to one physical display pixel. */
export enum DisplayScale {
  Fit = "fit",
  Actual = "actual",
}

/** CSS for a centered desktop surface containing a full-size image or canvas with object-fit: contain. Defaults to Fit with normal smoothing. For Actual, allow the parent to scroll and reapply when devicePixelRatio changes. Pass the same surface to bindCursor. */
export function displayStyle(
  width: number,
  height: number,
  {
    scale = DisplayScale.Fit,
    sharpPixels = false,
    pixelRatio = globalThis.devicePixelRatio || 1,
  } = {},
) {
  if (![width, height, pixelRatio].every((n) => Number.isFinite(n) && n > 0))
    throw new RangeError(
      "Expected positive desktop dimensions and pixel ratio",
    );
  const actual = scale === DisplayScale.Actual;
  return {
    width: actual ? width / pixelRatio + "px" : "100%",
    height: actual ? height / pixelRatio + "px" : "100%",
    imageRendering: sharpPixels ? "pixelated" : "auto",
  };
}

import { project, type Point } from "remote-cua";

export type CursorSample = Point & { epoch: number; sequence: number };
// Mount on an absolutely positioned sibling of an object-fit:contain surface.
// The host also invalidates the control epoch on the server on interruption.
export function bindCursor(
  surface: HTMLElement,
  pointer: HTMLElement,
  width: number,
  height: number,
  interrupt: () => void,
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
  function paint() {
    if (!latest || !surface.clientWidth || !surface.clientHeight) return;
    const { left, top } = project(
      latest.x,
      latest.y,
      width,
      height,
      surface.clientWidth,
      surface.clientHeight,
    );
    pointer.style.transform = `translate(${left}px,${top}px)`;
    pointer.hidden = false;
  }
  const observer = new ResizeObserver(paint);
  observer.observe(surface);
  function stop() {
    if (!active) return;
    clear();
    interrupt();
  }
  function escape(e: KeyboardEvent) {
    if (e.key === Key.Escape) stop();
  }
  surface.addEventListener("pointerdown", stop);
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
      latest = { ...sample };
      paint();
    },
    dispose() {
      clear();
      observer.disconnect();
      surface.removeEventListener("pointerdown", stop);
      window.removeEventListener("keydown", escape);
    },
  };
}
enum Key {
  Escape = "Escape",
}

import { project, type Point } from "remote-cua";

export enum InterruptCause {
  Manual,
  Stop,
}
export type CursorSample = Point & { epoch: number; sequence: number };
// Mount on an absolutely positioned sibling of an object-fit:contain surface.
// The host also invalidates the control epoch on the server on interruption.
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

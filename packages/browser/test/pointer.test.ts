import test from "node:test";
import assert from "node:assert/strict";
import { bindCursor, InterruptCause } from "../src/index.js";
test("resizes, ignores old samples and yields to the user", () => {
  const surface = Object.assign(new EventTarget(), {
    clientWidth: 800,
    clientHeight: 800,
  });
  const pointer = { style: { transform: "" }, hidden: false };
  let resize!: () => void;
  Object.assign(globalThis, {
    window: new EventTarget(),
    ResizeObserver: class {
      constructor(cb: () => void) {
        resize = cb;
      }
      observe() {}
      disconnect() {}
    },
  });
  const interruptions: InterruptCause[] = [];
  const cursor = bindCursor(
    surface as unknown as HTMLElement,
    pointer as unknown as HTMLElement,
    1280,
    720,
    (cause) => interruptions.push(cause),
  );
  cursor.resume(1);
  const sample = { epoch: 1, sequence: 2, x: 0.5, y: 0 };
  cursor.update(sample);
  cursor.update({ ...sample, sequence: 1, y: 1 });
  assert.equal(pointer.style.transform, "translate(400px,175px)");
  surface.clientHeight = 450;
  resize();
  assert.equal(pointer.style.transform, "translate(400px,0px)");
  surface.dispatchEvent(new Event("pointerdown"));
  cursor.resume(1);
  cursor.update({ ...sample, sequence: 3 });
  assert(pointer.hidden);
  cursor.resume(2);
  cursor.update({ ...sample, epoch: 2 });
  assert(!pointer.hidden);
  window.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape" }));
  assert(pointer.hidden);
  assert.deepEqual(interruptions, [InterruptCause.Manual, InterruptCause.Stop]);
  cursor.dispose();
});

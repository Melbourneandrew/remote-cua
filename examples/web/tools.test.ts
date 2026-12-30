import { fieldCrop } from "./grounding.js";
import assert from "node:assert/strict";
import test from "node:test";
import {
  openDesktopSession,
  Delivery,
  FrameSource,
  Key,
} from "@remote-cua/server";
import type { InputEvent } from "screen-relay/protocol";
import { deliver } from "./input.js";

// Explicit fixture names keep this test independent of the prompt and decoder.
const base = { x: 250, y: 750, text: "", endX: 900, endY: 100, more: false };
async function execute(action: string, text = "", focus = true) {
  const events: InputEvent[] = [];
  const session = {
    async input(e: InputEvent) {
      events.push(e);
    },
    close() {},
  };
  const host = openDesktopSession({
    frames: new FrameSource(async () => Uint8Array.of(events.length)),
    onError: assert.fail,
    dispatch: (a, signal) => deliver(session, a, signal, () => {}),
    model: {
      async propose({ schema }) {
        if ("focused" in (schema.properties as object))
          return { focused: focus };
        return { ...base, action, text };
      },
    },
  });
  const outcome = await host.command("Natural request");
  await host.close();
  return { outcome, events };
}
test("structured gestures produce the expected screen-relay wire events", async () => {
  const click = ["pointerMove", "buttonDown", "buttonUp"];
  for (const [action, types] of Object.entries({
    click,
    double_click: [...click, ...click.slice(1)],
    move: ["pointerMove"],
    scroll_up: ["pointerMove", "wheel"],
    scroll_down: ["pointerMove", "wheel"],
    drag: [
      "pointerMove",
      "buttonDown",
      ...Array(16).fill("pointerMove"),
      "buttonUp",
    ],
    type: ["text"],
    fill: [...click, "keyDown", "keyDown", "keyUp", "keyUp", "text"],
    fill_and_enter: [
      ...click,
      "keyDown",
      "keyDown",
      "keyUp",
      "keyUp",
      "text",
      "keyDown",
      "keyUp",
    ],
  })) {
    const { events, outcome } = await execute(action, "a");
    assert.equal(outcome, Delivery.Applied, action);
    assert.deepEqual(
      events.map((e) => e.type),
      types,
      action,
    );
    if (action.startsWith("scroll"))
      assert.deepEqual(events[1], {
        type: "wheel",
        axis: "vertical",
        x: 0.25,
        y: 0.75,
        delta: action === "scroll_up" ? -360 : 360,
      });
    if (action === "drag")
      assert.deepEqual(events.at(-1), {
        type: "buttonUp",
        button: 1,
        x: 0.9,
        y: 0.1,
      });
  }
});
test("every supported key encodes and forbidden chords never reach the relay", async () => {
  for (const key of Object.values(Key)) {
    const { events, outcome } = await execute("press", key);
    assert.equal(outcome, Delivery.Applied);
    assert.deepEqual(
      events.map((e) => e.type),
      key === Key.SelectAll
        ? ["keyDown", "keyDown", "keyUp", "keyUp"]
        : ["keyDown", "keyUp"],
    );
  }
  for (const action of ["shell", "abstain", "press", "navigate", "upload"]) {
    const { events, outcome } = await execute(action, "ctrl+q");
    assert.equal(events.length, 0);
    assert.equal(
      outcome,
      action === "abstain" ? Delivery.NoTarget : Delivery.Rejected,
    );
  }
});
test("unconfirmed focus prevents selecting, typing and submitting", async () => {
  const { events, outcome } = await execute("fill_and_enter", "secret", false);
  assert.equal(outcome, Delivery.FocusUnconfirmed);
  assert.deepEqual(
    events.map((e) => e.type),
    ["pointerMove", "buttonDown", "buttonUp"],
  );
});

test("field zoom maps local centers and edge points to the original frame", () => {
  const center = fieldCrop(1280, 720, { x: 0.5, y: 0.5 });
  assert.deepEqual(center.project({ x: 0.5, y: 0.5 }), { x: 0.5, y: 0.5 });
  assert.deepEqual(
    fieldCrop(1280, 720, { x: 1, y: 1 }).project({ x: 1, y: 1 }),
    { x: 1, y: 1 },
  );
  assert.deepEqual(fieldCrop(160, 90, { x: 0, y: 0 }).region, {
    left: 0,
    top: 0,
    width: 90,
    height: 90,
  });
});

test("visible completion finishes without another gesture", async () => {
  const { outcome, events } = await execute("done");
  assert.equal(outcome, Delivery.Completed);
  assert.deepEqual(events, []);
});

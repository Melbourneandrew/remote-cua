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
const base = { x: 250, y: 750, text: "", endX: 900, endY: 100 };
async function execute(action: string, text = "") {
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
      async propose({ newCommand }) {
        if (!newCommand) return { action: "done" };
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
    assert.equal(outcome, Delivery.Completed, action);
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
    assert.equal(outcome, Delivery.Completed);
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
test("visible completion finishes without another gesture", async () => {
  const { outcome, events } = await execute("done");
  assert.equal(outcome, Delivery.Completed);
  assert.deepEqual(events, []);
});

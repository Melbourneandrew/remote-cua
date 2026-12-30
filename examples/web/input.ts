import { ActionKind, type Action } from "@remote-cua/server";
import type { Session } from "screen-relay";
import {
  type InputEvent,
  comboEvents,
  textEvents,
} from "screen-relay/protocol";
import type { Point } from "remote-cua";
import { setTimeout as wait } from "node:timers/promises";
enum Event {
  Move = "pointerMove",
  Down = "buttonDown",
  Up = "buttonUp",
  Wheel = "wheel",
  Release = "releaseAll",
  Vertical = "vertical",
}
export async function deliver(
  session: Pick<Session, "input" | "close">,
  a: Action,
  signal: AbortSignal,
  show: (point: Point) => void,
) {
  async function send(e: InputEvent) {
    signal.throwIfAborted();
    await session.input(e);
  }
  try {
    if (a.kind === ActionKind.Key || a.kind === ActionKind.Type) {
      for (const event of a.kind === ActionKind.Type
        ? textEvents(a.text)
        : comboEvents(a.key))
        await send(event);
      return;
    }
    const { x, y } = a.at;
    show(a.at);
    await send({ type: Event.Move, x, y });
    if (a.kind === ActionKind.Move) return;
    if (a.kind === ActionKind.Scroll) {
      await send({
        type: Event.Wheel,
        x,
        y,
        axis: Event.Vertical,
        delta: a.steps * 120,
      });
      return;
    }
    for (let n = 0; n < (a.kind === ActionKind.DoubleClick ? 2 : 1); n++) {
      await send({ type: Event.Down, x, y, button: 1 });
      if (a.kind === ActionKind.Drag) {
        for (let i = 1; i <= 16; i++) {
          const p = {
            x: x + ((a.to.x - x) * i) / 16,
            y: y + ((a.to.y - y) * i) / 16,
          };
          await wait(12, undefined, { signal });
          await send({ type: Event.Move, ...p, buttons: 1 });
          show(p);
        }
      }
      await send({
        type: Event.Up,
        ...(a.kind === ActionKind.Drag ? a.to : a.at),
        button: 1,
      });
    }
  } catch (e) {
    await session.input({ type: Event.Release }).catch(() => session.close());
    throw e;
  }
}

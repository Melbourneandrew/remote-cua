import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import {
  openDesktopSession,
  FrameSource,
  Delivery,
  ActionKind,
} from "../src/index.js";

enum Tool {
  Scroll = "scroll_down",
}
const scroll = {
  action: Tool.Scroll,
  x: 500,
  y: 500,
  text: "",
  endX: 0,
  endY: 0,
  more: false,
};

test("streamed audio, interruption, fresh frames and typed commands share one SDK session", async () => {
  let pixels = 1;
  const frames = new FrameSource(async () => Uint8Array.of(pixels));
  await frames.read();
  const packets: number[] = [],
    actions: ActionKind[] = [],
    requests: string[] = [];
  let final!: (text: string) => void;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => (release = resolve));
  let closes = 0;
  const session = openDesktopSession({
    frames,
    onError: assert.fail,
    dispatch: async (a) => {
      actions.push(a.kind);
    },
    speech: {
      async open(signal, revision, partial) {
        const commands = new ReadableStream<{ text: string; frameId: number }>({
          start(out) {
            final = (text) => out.enqueue({ text, frameId: revision()! });
            signal.addEventListener("abort", () => out.close());
          },
        });
        return {
          commands,
          send(input) {
            assert(input.pcm16mono16k[0] !== undefined);
            packets.push(input.pcm16mono16k[0]);
            partial?.("incomplete");
          },
          async close() {
            closes++;
          },
        };
      },
    },
    model: {
      async propose({ command, screen }) {
        requests.push(command);
        assert.equal(screen.jpeg[0], pixels);
        if (requests.length === 1) await pending;
        return scroll;
      },
    },
  });
  const done = session.listen();
  session.audio(Uint8Array.of(1, 0));
  await tick();
  assert.deepEqual(requests, []);
  final("Show more");
  await tick();
  session.audio(Uint8Array.of(2, 0));
  session.interrupt();
  release();
  await tick();
  assert.deepEqual(actions, []);
  assert.equal(closes, 0);
  pixels++;
  await frames.read();
  session.audio(Uint8Array.of(3, 0));
  final("Further down please");
  await tick();
  assert.equal(await session.command("Keep going"), Delivery.Applied);
  assert.deepEqual(requests, [
    "Show more",
    "Further down please",
    "Keep going",
  ]);
  assert.deepEqual(actions, [ActionKind.Scroll, ActionKind.Scroll]);
  assert.deepEqual(packets, [1, 2, 3]);
  await session.close();
  await done;
  assert.equal(closes, 1);
  assert.equal(await session.command("again"), Delivery.Stopped);
});

test("a slow frame consumer does not build a backlog", async () => {
  let captures = 0;
  const frames = new FrameSource(async () => Uint8Array.of(++captures));
  const session = openDesktopSession({
    frames,
    dispatch: async () => assert.fail(),
    onError: assert.fail,
  });
  await session.streamFrames(
    () => 1,
    async (jpeg) => {
      await tick();
      assert.equal(jpeg[0], captures);
      if (captures === 2) await session.close();
    },
  );
  assert.equal(captures, 2);
});

test("use the screen at finalization and block changes during inference", async () => {
  let value = 1;
  const frames = new FrameSource(async () => Uint8Array.of(value));
  await frames.read();
  let finish!: () => void;
  const results: Delivery[] = [];
  const session = openDesktopSession({
    frames,
    onError: assert.fail,
    dispatch: async () => assert.fail(),
    onDelivery(result) {
      results.push(result);
    },
    model: {
      async propose({ screen }) {
        assert.equal(screen.jpeg[0], 2);
        value++;
        return scroll;
      },
    },
    speech: {
      async open(signal, frame) {
        return {
          send() {},
          async close() {},
          commands: new ReadableStream<{ text: string; frameId: number }>({
            start(out) {
              finish = () => out.enqueue({ text: "click", frameId: frame()! });
              signal.addEventListener("abort", () => out.close());
            },
          }),
        };
      },
    },
  });
  const task = session.listen();
  session.audio(new Uint8Array(1600));
  await tick();
  value++;
  await frames.read();
  finish();
  await tick();
  assert.deepEqual(results, [Delivery.Changed]);
  await session.close();
  await task;
});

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
  Done = "done",
  Scroll = "scroll_down",
}
const scroll = {
  action: Tool.Scroll,
  x: 500,
  y: 500,
  text: "",
  endX: 0,
  endY: 0,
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
  const completed = gate();
  const session = openDesktopSession({
    onDelivery() {
      completed.resolve();
    },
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
      async propose({ command, screen, newCommand, conversation }) {
        if (!newCommand) return { action: Tool.Done };
        if (requests.length === 2) assert.equal(conversation?.length, 2);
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
  await completed.promise;
  await tick();
  assert.equal(await session.command("Keep going"), Delivery.Completed);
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

test("speech uses current pixels and tolerates animation during inference", async () => {
  const delivered = gate();
  let inputs = 0;
  let value = 1;
  const frames = new FrameSource(async () => Uint8Array.of(value));
  await frames.read();
  let finish!: () => void;
  const results: Delivery[] = [];
  const session = openDesktopSession({
    frames,
    onError: assert.fail,
    dispatch: async () => {
      inputs++;
    },
    onDelivery(result) {
      results.push(result);
      delivered.resolve();
    },
    model: {
      async propose({ screen }) {
        if (value === 3) {
          assert.equal(screen.jpeg[0], 3);
          return { action: Tool.Done };
        }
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
  finish();
  await delivered.promise;
  assert.equal(inputs, 1);
  assert.deepEqual(results, [Delivery.Completed]);
  await session.close();
  await task;
});

function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test("manual bursts interrupt inference without dropping gestures or reporting a busy agent", async () => {
  const events: boolean[] = [],
    inputs: number[] = [],
    deliveries: Delivery[] = [];
  const pending = gate();
  const session = openDesktopSession({
    frames: new FrameSource(async () => Uint8Array.of(1)),
    onError: assert.fail,
    onRunningChange(value) {
      events.push(value);
    },
    onDelivery(value) {
      deliveries.push(value);
    },
    dispatch: async () => assert.fail("cancelled model dispatched"),
    manualDispatch: async (action) => {
      assert.equal(action.kind, ActionKind.Scroll);
      await tick();
      inputs.push(action.steps);
    },
    model: {
      async propose() {
        await pending.promise;
        return scroll;
      },
    },
  });
  const first = session.command("scroll");
  await tick();
  assert.equal(await session.command("second"), Delivery.Busy);
  const gestures = [1, 2, 3].map((steps) =>
    session.manual({ kind: ActionKind.Scroll, at: { x: 0.5, y: 0.5 }, steps }),
  );
  assert.deepEqual(
    await Promise.all(gestures),
    Array(3).fill(Delivery.Applied),
  );
  assert.deepEqual(inputs, [1, 2, 3]);
  assert.deepEqual(events, [true, false]);
  pending.resolve();
  assert.equal(await first, Delivery.Stopped);
  assert.deepEqual(deliveries, []);
  await session.close();
});

test("late completion cannot clear a replacement command, including during delivery", async () => {
  const events: boolean[] = [];
  enum Command {
    Old = "old",
    Error = "error",
  }
  const old = gate(),
    checking = gate();
  const session = openDesktopSession({
    frames: new FrameSource(async () => Uint8Array.of(1)),
    onError: assert.fail,
    onRunningChange(value) {
      events.push(value);
    },
    dispatch: async () => {},
    model: {
      async propose({ command, newCommand }) {
        if (!newCommand) return { action: Tool.Done };
        if (command === Command.Old) await old.promise;
        if (command === Command.Error) throw Error("provider failure");
        return scroll;
      },
    },
    async onDelivery() {
      await checking.promise;
    },
  });
  const first = session.command(Command.Old);
  await tick();
  session.interrupt();
  const next = session.command("next");
  await tick();
  old.resolve();
  assert.equal(await first, Delivery.Stopped);
  assert.equal(await session.command("duplicate"), Delivery.Busy);
  assert.deepEqual(events, [true, false, true]);
  checking.resolve();
  assert.equal(await next, Delivery.Completed);
  await assert.rejects(session.command(Command.Error), /provider failure/);
  assert.deepEqual(events, [true, false, true, false, true, false]);
  await session.close();
});

test("stop cancels queued manual gestures", async () => {
  const session = openDesktopSession({
    frames: new FrameSource(async () => Uint8Array.of(1)),
    onError: assert.fail,
    dispatch: async () => assert.fail("dispatched after stop"),
  });
  const action = session.manual({
    kind: ActionKind.Click,
    at: { x: 0.5, y: 0.5 },
  });
  session.stop();
  assert.equal(await action, Delivery.Stopped);
  await session.close();
});

test("pausing microphone capture lets an accepted voice task finish", async () => {
  const started = gate(),
    release = gate();
  const actions: ActionKind[] = [];
  const session = openDesktopSession({
    frames: new FrameSource(async () => Uint8Array.of(1)),
    onError: assert.fail,
    dispatch: async (action) => {
      actions.push(action.kind);
    },
    model: {
      async propose() {
        started.resolve();
        await release.promise;
        return scroll;
      },
    },
    speech: {
      async open(signal) {
        return {
          send() {},
          async close() {},
          commands: new ReadableStream<{ text: string; frameId: number }>({
            start(out) {
              out.enqueue({ text: "Show more", frameId: 1 });
              signal.addEventListener("abort", () => out.close());
            },
          }),
        };
      },
    },
  });
  const listening = session.listen();
  await started.promise;
  session.pauseMicrophone();
  await listening;
  release.resolve();
  await tick();
  assert.deepEqual(actions, [ActionKind.Scroll]);
  await session.close();
});

test("optional step limit resets per command and respects model completion at the boundary", async () => {
  const results: Delivery[] = [];
  let calls = 0;
  const session = openDesktopSession({
    frames: new FrameSource(async () => Uint8Array.of(1)),
    maxSteps: 2,
    onError: assert.fail,
    onDelivery(result) {
      results.push(result);
    },
    dispatch: async () => {},
    model: {
      async propose() {
        calls++;
        assert.ok(calls <= 4);
        return calls === 4 ? { action: Tool.Done } : scroll;
      },
    },
  });
  assert.equal(await session.command("keep scrolling"), Delivery.StepLimit);
  assert.equal(calls, 2);
  assert.equal(await session.command("scroll once"), Delivery.Completed);
  assert.equal(calls, 4);
  assert.deepEqual(results, [Delivery.StepLimit, Delivery.Completed]);
  await session.close();
});

test("reject invalid step limits at session creation", () => {
  for (const maxSteps of [0, -1, 1.5, Infinity, NaN]) {
    assert.throws(
      () =>
        openDesktopSession({
          maxSteps,
          frames: new FrameSource(async () => Uint8Array.of(1)),
          dispatch: async () => {},
          onError: assert.fail,
        }),
      RangeError,
    );
  }
});

test("planner policies stay local to the application, with or without a step cap", async () => {
  const instructions = "Browse archived reports only.";
  for (const options of [
    {},
    { policy: { instructions } },
    { policy: { instructions }, maxSteps: 1 },
  ]) {
    const session = openDesktopSession({
      ...options,
      frames: new FrameSource(async () => Uint8Array.of(1)),
      dispatch: async () => {},
      onError: assert.fail,
      model: {
        async propose({ system, schema, toolDescription }) {
          assert.equal(system.includes(instructions), !!options.policy);
          assert.doesNotMatch(system, /job application|demo desktop|listings/i);
          assert.doesNotMatch(system, /scroll_down/);
          assert.match(toolDescription!, /scroll_down: Scroll down/);
          assert.match(JSON.stringify(schema), /Horizontal position/);
          return { action: Tool.Done };
        },
      },
    });
    assert.equal(await session.command("Scroll"), Delivery.Completed);
    await session.close();
  }
});

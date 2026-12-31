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
  Abstain = "abstain",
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
  const second = session.command("second");
  const gestures = [1, 2, 3].map((steps) =>
    session.manual({ kind: ActionKind.Scroll, at: { x: 0.5, y: 0.5 }, steps }),
  );
  assert.deepEqual(
    await Promise.all(gestures),
    Array(3).fill(Delivery.Applied),
  );
  assert.equal(await second, Delivery.Stopped);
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
  const queued = session.command("queued");
  assert.deepEqual(events, [true, false, true]);
  checking.resolve();
  assert.equal(await next, Delivery.Completed);
  assert.equal(await queued, Delivery.Completed);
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

test("voice and typed commands share FIFO order and see the current screen at execution", async () => {
  const pending = gate();
  const starts: string[] = [];
  const running: boolean[] = [];
  let pixels = 1;
  const session = openDesktopSession({
    frames: new FrameSource(async () => Uint8Array.of(pixels)),
    dispatch: async () => assert.fail(),
    onError: assert.fail,
    onRunningChange(value) {
      running.push(value);
    },
    speech: {
      async open() {
        return {
          send() {},
          async close() {},
          commands: new ReadableStream({
            start(out) {
              out.enqueue({ text: "voice one", frameId: 1 });
              out.enqueue({ text: "voice two", frameId: 1 });
              out.close();
            },
          }),
        };
      },
    },
    model: {
      async propose({ command, screen }) {
        starts.push(command);
        assert.equal(screen.jpeg[0], starts.length);
        await pending.promise;
        pixels++;
        return { action: Tool.Done };
      },
    },
  });
  const first = session.command("typed");
  await session.listen();
  const last = session.command("last");
  await tick();
  assert.deepEqual(starts, ["typed"]);
  pending.resolve();
  assert.equal(await first, Delivery.Completed);
  assert.equal(await last, Delivery.Completed);
  assert.deepEqual(starts, ["typed", "voice one", "voice two", "last"]);
  assert.deepEqual(running, [true, false]);
  await session.close();
});

test("stop bypasses the queue and cancels waiting commands immediately", async () => {
  const pending = gate();
  const session = openDesktopSession({
    frames: new FrameSource(async () => Uint8Array.of(1)),
    dispatch: async () => assert.fail(),
    onError: assert.fail,
    model: {
      async propose() {
        await pending.promise;
        return scroll;
      },
    },
  });
  const first = session.command("first");
  await tick();
  const waiting = session.command("second");
  assert.equal(await session.command("stop"), Delivery.Stopped);
  assert.equal(await waiting, Delivery.Stopped);
  pending.resolve();
  assert.equal(await first, Delivery.Stopped);
  await session.close();
});

test("invalid manual input leaves the running command in control", async () => {
  const started = gate();
  const pending = gate();
  const session = openDesktopSession({
    frames: new FrameSource(async () => Uint8Array.of(1)),
    dispatch: async () => assert.fail("invalid gesture reached dispatch"),
    onError: assert.fail,
    model: {
      async propose() {
        started.resolve();
        await pending.promise;
        return { action: Tool.Done };
      },
    },
  });
  const command = session.command("Check the screen");
  await started.promise;
  for (const text of ["", "a\nb", "\u007f"]) {
    assert.equal(
      await session.manual({ kind: ActionKind.Type, text }),
      Delivery.Rejected,
    );
  }
  assert.equal(
    await session.manual({
      kind: ActionKind.Drag,
      at: { x: 0, y: 0 },
      to: { x: 0.1, y: 1.1 },
    }),
    Delivery.Rejected,
  );
  pending.resolve();
  assert.equal(await command, Delivery.Completed);
  await session.close();
});

test("demo redirects immediately and ignores late inference from the interrupted goal", async () => {
  const initial = "Copy the meeting details";
  const started = gate(),
    late = gate();
  const gestures: ActionKind[] = [];
  const session = openDesktopSession({
    redirectOnCommand: true,
    frames: new FrameSource(async () => Uint8Array.of(1)),
    dispatch: async (a) => {
      gestures.push(a.kind);
    },
    onError: assert.fail,
    model: {
      async propose({ command, signal }) {
        if (command === initial) {
          started.resolve();
          await late.promise;
          assert.ok(signal.aborted);
          return scroll;
        }
        assert.match(command, /Copy the meeting details.*Just the room/s);
        return { action: Tool.Done };
      },
    },
  });
  const first = session.command(initial);
  await started.promise;
  assert.equal(await session.command("Just the room"), Delivery.Completed);
  late.resolve();
  assert.equal(await first, Delivery.Stopped);
  assert.deepEqual(gestures, []);
  await session.close();
});

test("a clarification is shown without desktop input and the reply retains the question", async () => {
  const question = "Which role would you like?";
  const questions: string[] = [];
  const session = openDesktopSession({
    frames: new FrameSource(async () => Uint8Array.of(1)),
    dispatch: async () => assert.fail("clarification must not send input"),
    onQuestion: (text) => questions.push(text),
    onError: (error) => {
      throw error;
    },
    model: {
      async propose({ command, conversation }) {
        if (!conversation?.length)
          return { action: Tool.Abstain, text: question };
        assert.equal(command, "Engineering");
        assert.equal(conversation?.[0]?.command, "Apply for a job");
        assert.deepEqual(conversation?.[0]?.assistant, {
          action: Tool.Abstain,
          text: question,
        });
        return { action: Tool.Done };
      },
    },
  });
  assert.equal(await session.command("Apply for a job"), Delivery.NoTarget);
  assert.deepEqual(questions, [question]);
  assert.equal(await session.command("Engineering"), Delivery.Completed);
  assert.deepEqual(questions, [question]);
  await session.close();
});

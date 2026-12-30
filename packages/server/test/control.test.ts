import assert from "node:assert/strict";
import test from "node:test";
import {
  controller,
  ActionKind,
  Delivery,
  FrameSource,
  Key,
  resolveCommand,
} from "../src/index.js";
import type { Action } from "../src/index.js";
const at = { x: 0.25, y: 0.75 };
const source = () => new FrameSource(async () => Uint8Array.of(1));
test("coalesces captures, preserves stable revisions and refuses obsolete targets", async () => {
  let n = 1,
    reads = 0;
  const frames = new FrameSource(async () => {
    reads++;
    return Uint8Array.of(n);
  });
  await Promise.all([frames.read(), frames.read()]);
  assert.equal(reads, 1);
  const host = controller(frames, async () => assert.fail(), {
    async predict() {
      n++;
      return at;
    },
  });
  assert.equal(await host.run("Click Date filter", 1), Delivery.Changed);
  assert.equal(await host.run("Press enter", 1), Delivery.Changed);
});
test("stop invalidates late predictions and blocks concurrent actions", async () => {
  let finish!: (p: typeof at) => void;
  const predicted = new Promise<typeof at>((resolve) => (finish = resolve));
  const host = controller(source(), async () => assert.fail(), {
    predict: () => predicted,
  });
  const run = host.run("Click Date filter");
  await new Promise((r) => setImmediate(r));
  assert.equal(await host.run("Press Enter"), Delivery.Busy);
  host.stop();
  finish(at);
  assert.equal(await run, Delivery.Stopped);
});
test("only explicit commands can request an action", async () => {
  const actions: Action[] = [];
  const host = controller(
    source(),
    async (a) => {
      actions.push(a);
    },
    {
      async predict() {
        return at;
      },
    },
  );
  for (const s of [
    "Move to region",
    "Double click region",
    "Scroll down",
    "Press Enter",
    "Type Acme",
    "Drag handle to end",
    "Click filter",
  ])
    assert.equal(await host.run(s), Delivery.Applied);
  assert.deepEqual(
    actions.map((a) => a.kind),
    [
      ActionKind.Move,
      ActionKind.DoubleClick,
      ActionKind.Scroll,
      ActionKind.Key,
      ActionKind.Type,
      ActionKind.Drag,
      ActionKind.Click,
    ],
  );
  assert.deepEqual(actions[3], { kind: ActionKind.Key, key: Key.Enter });
  for (const s of ["Do not click", "Press ctrl+q", "Type x\ny", "Run a shell"])
    assert.equal(await host.run(s), Delivery.Rejected);
});
test("drag requires two valid predictions on the same frame", async () => {
  const screen = await source().read();
  let i = 0;
  const result = await resolveCommand(
    "Drag handle to end",
    screen,
    new AbortController().signal,
    {
      async predict(_, s) {
        assert.equal(s, screen);
        return ++i === 1 ? at : { x: 2, y: 1 };
      },
    },
  );
  assert.equal(i, 2);
  assert.equal(result, null);
});
test("voice phrasing resolves to the same action and reports distinct failures", async () => {
  const frames = source();
  const screen = await frames.read();
  const seen: string[] = [];
  const p = {
    async predict(s: string) {
      seen.push(s);
      return at;
    },
  };
  for (const text of [
    "Can you please click on the date filter?",
    "Open the date filter, please.",
    "Okay, select the date filter!",
  ]) {
    assert.deepEqual(
      await resolveCommand(text, screen, new AbortController().signal, p),
      { kind: ActionKind.Click, at },
    );
  }
  assert.deepEqual(seen, Array(3).fill("Click the date filter."));
  const noVision = controller(frames, async () => assert.fail());
  assert.equal(await noVision.run("Click date filter"), Delivery.NoVision);
  const missing = controller(frames, async () => assert.fail(), {
    async predict() {
      return null;
    },
  });
  assert.equal(await missing.run("Click absent"), Delivery.NoTarget);
  assert.equal(
    await missing.run("Could you not click that?"),
    Delivery.Rejected,
  );
  assert.equal(
    await missing.run("Click date filter then click last week"),
    Delivery.Rejected,
  );
});

enum Tool {
  Submit = "fill_and_enter",
  Click = "click",
  Press = "press",
  Shell = "shell",
}
const fill = {
  action: Tool.Submit,
  text: "field.work",
  x: 830,
  y: 590,
  endX: 0,
  endY: 0,
  more: false,
};
test("full unmodified request and pixels go to the model before action validation", async () => {
  const sent: Action[] = [];
  const request = "Search accounts for field.work.";
  const host = controller(
    source(),
    async (a) => {
      sent.push(a);
    },
    {
      async propose({ command, screen }) {
        assert.equal(command, request);
        assert.deepEqual(screen.jpeg, Uint8Array.of(1));
        return { ...fill, more: true };
      },
    },
  );
  assert.equal(await host.run(request), Delivery.Applied);
  assert.deepEqual(sent, [
    { kind: ActionKind.Click, at: { x: 0.83, y: 0.59 } },
    { kind: ActionKind.Key, key: Key.SelectAll },
    { kind: ActionKind.Type, text: "field.work" },
    { kind: ActionKind.Key, key: Key.Enter },
  ]);
});
test("untrusted model actions are checked before any input", async () => {
  for (const invalid of [
    { ...fill, x: 1001 },
    { ...fill, action: Tool.Shell },
    { ...fill, action: Tool.Press, text: "ctrl+q" },
    { ...fill, text: "a\nb" },
  ]) {
    const host = controller(source(), async () => assert.fail(), {
      propose: async () => invalid,
    });
    assert.equal(await host.run("Click the button"), Delivery.Rejected);
  }
});
test("interruption cancels remaining input in a composite gesture", async () => {
  let n = 0;
  const host = controller(
    source(),
    async () => {
      n++;
      host.stop();
    },
    { propose: async () => fill },
  );
  assert.equal(await host.run("Find Acme"), Delivery.Stopped);
  assert.equal(n, 1);
});
test("a follow-up uses the changed screen and original goal", async () => {
  let frame = 1;
  const seen: number[] = [];
  const host = controller(
    new FrameSource(async () => Uint8Array.of(frame)),
    async () => {
      frame++;
    },
    {
      propose: async ({ screen, command }) => {
        assert.equal(command, "Show Europe");
        seen.push(screen.jpeg[0]);
        return {
          ...fill,
          action: Tool.Click,
          text: "",
          y: frame * 100,
          more: frame === 1,
        };
      },
    },
  );
  assert.equal(await host.run("Show Europe"), Delivery.Applied);
  assert.deepEqual(seen, [1, 2]);
});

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
  Done = "done",
  Fill = "fill",
  Clear = "clear",
  Submit = "fill_and_enter",
  Click = "click",
  Press = "press",
  Scroll = "scroll_down",
  Shell = "shell",
}
const fill = {
  action: Tool.Submit,
  text: "field.work",
  x: 830,
  y: 590,
  endX: 0,
  endY: 0,
};
test("full unmodified request and pixels go to the model before action validation", async () => {
  const sent: Action[] = [];
  const request = "Search accounts for field.work.";
  const host = controller(
    new FrameSource(async () => Uint8Array.of(sent.length + 1)),
    async (a) => {
      sent.push(a);
    },
    {
      async propose({ command, screen }) {
        assert.equal(command, request);
        if (sent.length) return { action: Tool.Done };
        assert.deepEqual(screen.jpeg, Uint8Array.of(1));
        return fill;
      },
    },
  );
  assert.equal(await host.run(request), Delivery.Completed);
  assert.deepEqual(sent, [
    { kind: ActionKind.Click, at: { x: 0.83, y: 0.59 } },
    { kind: ActionKind.Key, key: Key.SelectAll },
    { kind: ActionKind.Type, text: "field.work" },
    { kind: ActionKind.Key, key: Key.Enter },
  ]);
});
test("untrusted model actions are checked before any input", async () => {
  for (const invalid of [
    { ...fill, action: Tool.Clear },
    { ...fill, action: Tool.Fill, text: "" },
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
      propose: async ({ screen, command, system, conversation }) => {
        assert.equal(command, "Show Europe");
        assert.doesNotMatch(system, /Regions/);
        if (frame === 2)
          assert.deepEqual(conversation?.[0]?.assistant, {
            ...fill,
            action: Tool.Click,
            text: "Regions",
            y: 100,
          });
        if (frame === 3) return { action: Tool.Done };
        assert(screen.jpeg[0] !== undefined);
        seen.push(screen.jpeg[0]);
        return {
          ...fill,
          action: Tool.Click,
          text: frame === 1 ? "Regions" : "Europe",
          y: frame * 100,
        };
      },
    },
  );
  assert.equal(await host.run("Show Europe"), Delivery.Completed);
  assert.deepEqual(seen, [1, 2]);
});
test("Enter and repeated scrolls can continue until the model finishes", async () => {
  const sent: Action[] = [];
  const host = controller(
    source(),
    async (a) => {
      sent.push(a);
    },
    {
      propose: async () => {
        if (sent.length === 8) return { action: Tool.Done };
        if (!sent.length)
          return { ...fill, action: Tool.Press, text: Key.Enter };
        return {
          ...fill,
          action: Tool.Scroll,
          text: "",
        };
      },
    },
  );
  assert.equal(
    await host.run("Submit the search then scroll down seven times"),
    Delivery.Completed,
  );
  assert.equal(sent.length, 8);
  assert.deepEqual(sent[0], { kind: ActionKind.Key, key: Key.Enter });
  assert.ok(sent.slice(1).every((a) => a.kind === ActionKind.Scroll));
});
test("animation during planning does not veto input and the next decision sees new pixels", async () => {
  let revision = 0;
  const sent: Action[] = [];
  const host = controller(
    new FrameSource(async () => Uint8Array.of(revision++)),
    async (a) => {
      sent.push(a);
    },
    {
      propose: async ({ screen }) => {
        if (screen.jpeg[0] === 0) return { action: Tool.Click, x: 250, y: 750 };
        assert.equal(screen.jpeg[0], 1);
        assert.deepEqual(sent, [{ kind: ActionKind.Click, at }]);
        return { action: Tool.Done };
      },
    },
  );
  assert.equal(await host.run("Find Acme"), Delivery.Completed);
  assert.equal(revision, 2);
});
test("field replacement executes directly with one decision and an automatic result", async () => {
  const sent: Action[] = [];
  let calls = 0;
  const host = controller(
    source(),
    async (a) => {
      sent.push(a);
    },
    {
      propose: async ({ conversation }) => {
        calls++;
        if (calls === 1)
          return { action: Tool.Fill, x: 100, y: 200, text: "new value" };
        assert.equal(calls, 2);
        assert.equal(conversation?.[0]?.result, "Input sent.");
        assert.equal(sent.length, 3);
        return { action: Tool.Done };
      },
    },
  );
  assert.equal(await host.run("Replace the name"), Delivery.Completed);
  assert.equal(calls, 2);
});
test("missing pointer coordinates and obsolete more flags never dispatch", async () => {
  for (const invalid of [
    { action: Tool.Click },
    { action: Tool.Click, x: 1 },
    { ...fill, more: false },
  ]) {
    const host = controller(source(), async () => assert.fail(), {
      propose: async () => invalid,
    });
    assert.equal(await host.run("Interact"), Delivery.Rejected);
  }
});
test("host permissions cover a whole edit before even the focus click", async () => {
  const host = controller(
    source(),
    async () => assert.fail(),
    {
      propose: async () => fill,
    },
    {
      policy: {
        allow: (actions) =>
          !actions.some(
            (a) => a.kind === ActionKind.Key && a.key === Key.Enter,
          ),
      },
    },
  );
  assert.equal(await host.run("Find Acme"), Delivery.Denied);
});

test("a blinking caret cannot invalidate a terminal decision", async () => {
  let calls = 0;
  const host = controller(
    new FrameSource(async () => Uint8Array.of(++calls)),
    async () => assert.fail(),
    {
      propose: async () => ({ action: Tool.Done }),
    },
    { maxSteps: 1 },
  );
  assert.equal(await host.run("Finish"), Delivery.Completed);
  assert.equal(calls, 1);
});

test("native tool errors go back to the model without dispatching invalid input", async () => {
  const sent: Action[] = [];
  const host = controller(
    source(),
    async (a) => {
      sent.push(a);
    },
    {
      propose: async ({ conversation, onAssistant }) => {
        if (!conversation?.length) {
          onAssistant?.({ id: "bad-coordinate" });
          return { action: Tool.Click, x: 1202, y: 300 };
        }
        if (sent.length) return { action: Tool.Done };
        assert.match(conversation[0]!.result, /x.*1000/);
        return { action: Tool.Click, x: 250, y: 750 };
      },
    },
    { maxSteps: 3 },
  );
  assert.equal(await host.run("Select"), Delivery.Completed);
  assert.deepEqual(sent, [{ kind: ActionKind.Click, at }]);
});

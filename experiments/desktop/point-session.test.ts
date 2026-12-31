import test from "node:test";
import assert from "node:assert/strict";
import {
  SessionBackend,
  Control,
  ReceiptKind,
  Outcome,
  OutputKind,
  openPointSession,
  type Input,
  type Output,
} from "./point-session.js";
import {
  InputKind,
  type Screen,
  type Transcriber,
  type Predictor,
} from "remote-cua";

const frame: Screen = {
  kind: InputKind.Screen,
  at: 10,
  frameId: 1,
  jpeg: new Uint8Array([5]),
};
const audio: Input = {
  kind: InputKind.Audio,
  at: 12,
  pcm16mono16k: new Uint8Array([1, 2]),
};
test("native model can propose after a frame alone, discards speech and receives receipts", async () => {
  const received: Input[] = [];
  let closed = 0;
  const click: Output = {
    kind: OutputKind.Click,
    x: 0.2,
    y: 0.3,
    callId: "id",
    frameId: 1,
  };
  const session = await openPointSession(
    {
      backend: SessionBackend.Continuous,
      model: {
        fps: 5,
        async open() {
          return {
            send(item) {
              received.push(item);
            },
            events: (async function* (): AsyncGenerator<Output> {
              yield { kind: OutputKind.Audio, pcm16mono24k: new Uint8Array() };
              yield { ...click, callId: "old", frameId: 0 };
              yield { kind: OutputKind.Click, x: 0, y: 0, callId: "unknown" };
              yield { ...click, callId: "invalid", x: 2 };
              yield click;
              yield click;
            })(),
            async close() {
              closed++;
            },
          };
        },
      },
    },
    new AbortController().signal,
  );
  session.send(audio);
  session.send(frame);
  const events = [];
  for await (const e of session.proposals) {
    events.push(e);
    session.send({
      kind: ReceiptKind.Result,
      callId: e.callId,
      outcome: Outcome.Applied,
    });
  }
  assert.deepEqual(events, [click]);
  assert.deepEqual(received.slice(0, 2), [audio, frame]);
  assert.deepEqual(
    received.flatMap((i) => (i.kind === ReceiptKind.Result ? [i.outcome] : [])),
    [Outcome.Stale, Outcome.Stale, Outcome.Denied, Outcome.Applied],
  );
  await session.close();
  assert.equal(closed, 1);
});
function pipeline(vision: Predictor, signal = new AbortController().signal) {
  const speech: Transcriber = {
    async open() {
      return {
        send(a) {
          assert.equal(a, audio);
        },
        commands: (async function* () {
          yield { text: "old", frameId: 0 };
          yield { text: "Click green", frameId: 1 };
        })(),
        async close() {},
      };
    },
  };
  return openPointSession({ speech, vision }, signal);
}
test("only finalized input tied to the latest frame reaches the predictor", async () => {
  const session = await pipeline({
    async predict(text, input) {
      assert.equal(text, "Click green");
      assert.equal(input, frame);
      return { x: 0.1, y: 0.5 };
    },
  });
  session.send(frame);
  session.send(audio);
  const points = [];
  for await (const e of session.proposals) points.push([e.x, e.y, e.frameId]);
  assert.deepEqual(points, [[0.1, 0.5, 1]]);
});
test("changed frame suppresses a late prediction", async () => {
  const session = await pipeline({
    async predict() {
      session.send({ ...frame, frameId: 2 });
      return { x: 0.4, y: 0.1 };
    },
  });
  session.send(frame);
  for await (const _ of session.proposals) assert.fail();
});
test("takeover suppresses results even if provider ignores cancellation", async () => {
  const stop = new AbortController();
  const session = await pipeline(
    {
      async predict() {
        stop.abort();
        return { x: 0.1, y: 0.3 };
      },
    },
    stop.signal,
  );
  session.send(frame);
  for await (const _ of session.proposals) assert.fail();
  await session.close();
});

test("old producer cannot regain control after resume", () => {
  const c = new Control();
  const old = c.resume();
  assert(c.allows(old));
  c.interrupt();
  assert(!c.allows(old));
  assert(c.allows(c.resume()));
  assert(!c.allows(old));
});
test("a queued click rechecks permission at delivery", async () => {
  const control = new Control();
  const producer = control.resume();
  let delivered = 0;
  const queued = Promise.resolve().then(() => {
    if (control.allows(producer)) delivered++;
  });
  control.interrupt();
  control.resume();
  await queued;
  assert.equal(delivered, 0);
});

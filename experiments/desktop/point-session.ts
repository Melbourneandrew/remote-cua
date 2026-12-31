import {
  InputKind,
  type Screen,
  type Audio,
  type Transcriber,
  type Predictor,
  type Point,
} from "remote-cua";
export enum ReceiptKind {
  Result = "result",
}
/** Distinguishes generated audio from proposed clicks in a continuous session. */
export enum OutputKind {
  Audio,
  Click,
}
/** Reports whether a proposed click was applied, stale, denied or failed. */
export enum Outcome {
  Applied,
  Stale,
  Denied,
  Failed,
}
/** A single event sent to a continuous model. Timestamp audio and screen data with the same monotonic clock. */
export type Input =
  | Audio
  | Screen
  | { kind: ReceiptKind.Result; callId: string; outcome: Outcome };
/** An event from a continuous model. A click is a proposal that the host must dispatch. */
export type Output =
  | { kind: OutputKind.Audio; pcm16mono24k: Uint8Array }
  | {
      kind: OutputKind.Click;
      callId: string;
      x: number;
      y: number;
      frameId?: number;
    };
/** Connect a continuous provider. Send observations as they arrive and consume output events independently until the session closes. */
export interface Duplex {
  readonly fps: number;
  open(signal: AbortSignal): Promise<{
    send(input: Input): void;
    events: AsyncIterable<Output>;
    close(): Promise<void>;
  }>;
}
// Capture the epoch when opening a producer. Never stamp a late call on receipt.
/** Track which producer may send input. Save the epoch returned by `resume()` and check it with `allows()` before dispatch. Interrupting invalidates all earlier epochs. */
export class Control {
  #epoch = 0;
  #active = false;
  resume() {
    this.#active = true;
    return ++this.#epoch;
  }
  interrupt() {
    this.#active = false;
    ++this.#epoch;
  }
  allows(epoch: number) {
    return this.#active && this.#epoch === epoch;
  }
}

/** Connect a dispatch outcome to the original model call by its ID. */
export type Receipt = Extract<Input, { kind: ReceiptKind.Result }>;
/** A proposed click in normalized coordinates. The frame ID identifies the screen the model used. */
export type Click = Extract<Output, { kind: OutputKind.Click }>;
/** Select continuous input or a transcription and prediction pipeline for a point session. */
export enum SessionBackend {
  Continuous,
  Transcribed,
}
/** Configure a point session. Omit the backend to pair a transcriber with a coordinate predictor. */
export type Strategy =
  | { backend: SessionBackend.Continuous; model: Duplex }
  | {
      backend?: SessionBackend.Transcribed;
      speech: Transcriber;
      vision: Predictor;
    };

/** Feed observations into a point session and read proposed clicks. Generated audio is discarded. */
export interface SilentSession {
  send(input: Input): void;
  proposals: AsyncIterable<Click>;
  close(): Promise<void>;
}

function validPoint(p: Point) {
  return [p.x, p.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1);
}

// One producer per control epoch. The host still validates intent, epoch and
// desktop revision immediately before dispatch. A proposal never executes input.
/** Open a coordinate experiment that emits proposals without dispatching them. Use `openDesktopSession` from the server package for full desktop control. */
export async function openPointSession(
  strategy: Strategy,
  parent: AbortSignal,
): Promise<SilentSession> {
  parent.throwIfAborted();
  const local = new AbortController();
  const signal = AbortSignal.any([parent, local.signal]);
  let latest: Screen | undefined;
  let closePromise: Promise<void> | undefined;
  const continuous =
    strategy.backend === SessionBackend.Continuous
      ? await strategy.model.open(signal)
      : undefined;
  const speech =
    strategy.backend !== SessionBackend.Continuous
      ? await strategy.speech.open(signal, () => latest?.frameId)
      : undefined;
  function close() {
    if (!closePromise) {
      closePromise = Promise.resolve().then(async () => {
        await continuous?.close();
        await speech?.close();
      });
      local.abort();
    }
    return closePromise;
  }
  if (signal.aborted) {
    await close();
    signal.throwIfAborted();
  }
  signal.addEventListener(
    "abort",
    () => {
      void close().catch(() => {});
    },
    { once: true },
  );
  function send(input: Input) {
    if (signal.aborted) return;
    if (input.kind === InputKind.Screen) latest = input;
    if (continuous) continuous.send(input);
    else if (input.kind === InputKind.Audio) speech?.send(input);
  }
  async function* proposals(): AsyncGenerator<Click> {
    try {
      if (continuous) {
        const seen = new Set<string>();
        for await (const e of continuous.events) {
          if (signal.aborted) return;
          if (e.kind !== OutputKind.Click || seen.has(e.callId)) continue;
          seen.add(e.callId);
          const outcome = !validPoint(e)
            ? Outcome.Denied
            : !latest || e.frameId !== latest.frameId
              ? Outcome.Stale
              : undefined;
          if (outcome !== undefined)
            send({ kind: ReceiptKind.Result, callId: e.callId, outcome });
          else yield e;
        }
      } else if (speech && strategy.backend !== SessionBackend.Continuous) {
        for await (const { text: command, frameId } of speech.commands) {
          if (signal.aborted) return;
          const screen = latest;
          if (!screen || screen.frameId !== frameId || !command.trim())
            continue;
          const point = await strategy.vision.predict(command, screen, signal);
          if (signal.aborted) return;
          if (point && validPoint(point) && screen.frameId === latest?.frameId)
            yield {
              kind: OutputKind.Click,
              callId: crypto.randomUUID(),
              frameId: screen.frameId,
              x: point.x,
              y: point.y,
            };
        }
      }
    } finally {
      await close();
    }
  }
  return { send, proposals: proposals(), close };
}

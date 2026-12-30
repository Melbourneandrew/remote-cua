// The first experiment only needs a click. All timestamps use the broker's monotonic clock.
export enum InputKind {
  Audio,
  Screen,
  Result,
}
export enum OutputKind {
  Audio,
  Click,
}
export enum Outcome {
  Applied,
  Stale,
  Denied,
  Failed,
}
export type Input =
  | { kind: InputKind.Audio; at: number; pcm16mono16k: Uint8Array }
  | { kind: InputKind.Screen; at: number; jpeg: Uint8Array; frameId: number }
  | { kind: InputKind.Result; callId: string; outcome: Outcome };
export type Output =
  | { kind: OutputKind.Audio; pcm16mono24k: Uint8Array }
  | {
      kind: OutputKind.Click;
      callId: string;
      x: number;
      y: number;
      frameId?: number;
    };
export interface Duplex {
  readonly fps: number;
  open(signal: AbortSignal): Promise<{
    send(input: Input): void;
    events: AsyncIterable<Output>;
    close(): Promise<void>;
  }>;
}
export interface Sandbox<T> {
  acquire(
    signal: AbortSignal,
  ): Promise<{ desktop: T; release(): Promise<void> }>;
}
export async function createComputer<T>({
  sandbox,
  signal = new AbortController().signal,
}: {
  sandbox: Sandbox<T>;
  signal?: AbortSignal;
}) {
  signal.throwIfAborted();
  const lease = await sandbox.acquire(signal);
  let closing: Promise<void> | undefined;
  const close = () =>
    (closing ??= Promise.resolve().then(() => lease.release()));
  if (signal.aborted) {
    await close();
    signal.throwIfAborted();
  }
  return { desktop: lease.desktop, close };
}

// Capture the epoch when opening a producer. Never stamp a late call on receipt.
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

// Map a normalized desktop point to a centered object-fit: contain surface.
export function project(
  x: number,
  y: number,
  w: number,
  h: number,
  boxW: number,
  boxH: number,
) {
  if (
    ![w, h, boxW, boxH].every((v) => Number.isFinite(v) && v > 0) ||
    ![x, y].every((v) => v >= 0 && v <= 1)
  )
    throw new RangeError();
  const s = Math.min(boxW / w, boxH / h);
  return {
    left: (boxW - w * s) / 2 + x * w * s,
    top: (boxH - h * s) / 2 + y * h * s,
  };
}

export type Screen = Extract<Input, { kind: InputKind.Screen }>;
export type Audio = Extract<Input, { kind: InputKind.Audio }>;
export type Receipt = Extract<Input, { kind: InputKind.Result }>;
export type Click = Extract<Output, { kind: OutputKind.Click }>;
// Normalized top-left coordinates. Absence of a proposal means abstain.
export type Point = { x: number; y: number };
export interface Predictor {
  predict(
    command: string,
    screen: Screen,
    signal: AbortSignal,
  ): Promise<Point | null>;
}
export interface SpeechStream {
  send(audio: Audio): void;
  commands: AsyncIterable<{ text: string; frameId: number }>;
  close(): Promise<void>;
}
export interface Transcriber {
  open(
    signal: AbortSignal,
    currentFrameId: () => number | undefined,
    onPartial?: (text: string) => void,
  ): Promise<SpeechStream>;
}

export enum SessionBackend {
  Continuous,
  Transcribed,
}
export type Strategy =
  | { backend: SessionBackend.Continuous; model: Duplex }
  | {
      backend?: SessionBackend.Transcribed;
      speech: Transcriber;
      vision: Predictor;
    };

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
            send({ kind: InputKind.Result, callId: e.callId, outcome });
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
/** @deprecated For coordinate experiments use openPointSession. For live control use openDesktopSession from @remote-cua/server. */
export const openSession = openPointSession;
export * from "./provider.js";

// Model output stays untrusted until the controller validates the proposal.
export interface DesktopTurn {
  command?: string;
  screen: Screen;
  assistant: unknown;
  result: string;
  terminal?: boolean;
}

export type DesktopModel = (request: {
  conversation?: readonly DesktopTurn[];
  newCommand?: boolean;
  toolDescription?: string;
  onAssistant?: (message: unknown) => void;
  command: string;
  screen: Screen;
  signal: AbortSignal;
  system: string;
  schema: Record<string, unknown>;
}) => Promise<unknown>;
export { desktopMessages } from "./messages.js";

/** Identify the media carried by a timestamped packet. */
export enum InputKind {
  Audio,
  Screen,
}
/** Acquire a desktop lease. The returned release function owns cleanup for that lease. */
export interface Sandbox<T> {
  acquire(
    signal: AbortSignal,
  ): Promise<{ desktop: T; release(): Promise<void> }>;
}
/** Acquire a desktop lease. The signal cancels acquisition only. After startup, await `close()` in a finally block. Repeated calls share cleanup and borrowed machines stay running. */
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

/** A JPEG captured at monotonic time `at` in milliseconds. Use `frameId` to identify the screen revision behind a decision. */
export type Screen = {
  kind: InputKind.Screen;
  at: number;
  jpeg: Uint8Array;
  frameId: number;
};
/** Mono 16-bit PCM sampled at 16 kHz. Use the same monotonic clock in milliseconds for audio and screen timestamps. */
export type Audio = {
  kind: InputKind.Audio;
  at: number;
  pcm16mono16k: Uint8Array;
};
/** Desktop coordinates normalized independently of resolution. Both axes run from 0 to 1. The origin is top left, with x increasing rightward and y downward. */
export type Point = { x: number; y: number };
/** Locate one target in a screenshot for coordinate evaluations. Return null to abstain. Live sessions use `DesktopModel`. */
export interface Predictor {
  predict(
    command: string,
    screen: Screen,
    signal: AbortSignal,
  ): Promise<Point | null>;
}
/** Send audio while reading finalized commands from the asynchronous iterator. Close the stream to release the transcription connection. */
export interface SpeechStream {
  send(audio: Audio): void;
  commands: AsyncIterable<{ text: string; frameId: number }>;
  close(): Promise<void>;
}
/** Open a streaming speech recognizer. The frame callback supplies the current revision. Use the partial callback for live captions. */
export interface Transcriber {
  open(
    signal: AbortSignal,
    currentFrameId: () => number | undefined,
    onPartial?: (text: string) => void,
  ): Promise<SpeechStream>;
}

export * from "./provider.js";

// Model output stays untrusted until the controller validates the proposal.
/** One recorded decision with its screen, provider response and tool receipt. The first decision for a new goal also stores the command. */
export interface DesktopTurn {
  command?: string;
  screen: Screen;
  assistant: unknown;
  result: string;
  terminal?: boolean;
}

/** Implement a desktop planner. Return the arguments of one act call and pass the original assistant message to `onAssistant` for subsequent tool results. */
export type DesktopModel = (request: {
  conversation?: readonly DesktopTurn[];
  newCommand?: boolean;
  toolDescription?: string;
  onAssistant?: (message: unknown) => void;
  onResponse?: (details: {
    model: string;
    status?: number;
    requestId?: string | null;
    inputTokens?: number | undefined;
    outputTokens?: number | undefined;
    cachedTokens?: number | undefined;
    rateLimit?: string;
    remainingTokens?: string | null;
    remainingRequests?: string | null;
  }) => void;
  command: string;
  screen: Screen;
  signal: AbortSignal;
  system: string;
  schema: Record<string, unknown>;
}) => Promise<unknown>;
export { desktopMessages } from "./messages.js";

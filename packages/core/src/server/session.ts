import { ActionKind, hasControlCharacters, type Action } from "./actions.js";
import {
  InputKind,
  type Point,
  type SpeechStream,
  type Transcriber,
} from "../index.js";
import {
  controller,
  Delivery,
  FrameSource,
  type DesktopPlanner,
  type Dispatch,
  type ExecutionOptions,
} from "./control.js";

function isValidPoint(p: Point) {
  return p && [p.x, p.y].every((v) => Number.isFinite(v) && v >= 0 && v <= 1);
}

/** Provide capture and dispatch for manual control. Add a model for typed commands and a transcriber for voice. Pass the adapter directly as `model`. */
export interface DesktopSessionOptions extends ExecutionOptions {
  /** Interrupt the active goal when a new typed or final spoken instruction arrives. Defaults to queuing instructions in order. */
  redirectOnCommand?: boolean;
  frames: FrameSource;
  dispatch: Dispatch;
  model?: DesktopPlanner | undefined;
  speech?: Transcriber | undefined;
  onPartial?(text: string): void;
  /** The speech stream can now accept microphone audio. */
  onReady?(): void;
  /** Override dispatch for human gestures, for example to skip the agent cursor. */
  manualDispatch?: Dispatch;
  onRunningChange?(running: boolean): void;
  onCommand?(text: string): void;
  onDelivery?(
    result: Delivery,
    revision: number | undefined,
    signal: AbortSignal,
  ): void | Promise<void>;
  /** Handles failures of spoken commands. Handle command() and listen() rejections at the call site. */
  onError(error: unknown): void;
  onStop?(): void;
}

/** Open one session per authorized desktop. Typed commands and final transcripts share a queue.
 *
 * Call `listen()` to start voice input. Its promise settles when listening ends. Feed `audio()` mono 16-bit PCM at 16 kHz. Use `pauseMicrophone()` to end listening without cancelling commands.
 *
 * Use `streamFrames()` for a JPEG viewer. Return a delay in milliseconds from `interval` or undefined to pause. Each capture waits for the previous frame to reach the sink.
 *
 * Manual input or `interrupt()` cancels active and queued commands while keeping the microphone open. Use `stop()` to cancel work and stop listening. Await `close()` on disconnect to discard history and finish cleanup.
 */
export function openDesktopSession(options: DesktopSessionOptions) {
  const { frames, dispatch, model, speech } = options;
  if (speech && !model) throw Error("Voice requires a desktop model");
  // Only physical input is serialized. Slow or cancelled inference must never
  // hold the mouse, and a gesture's key/button cleanup must finish before the next.
  let tail = Promise.resolve();
  let manualStop = new AbortController();
  function enqueue(send: Dispatch, action: Action, signal: AbortSignal) {
    const pending = tail.then(() => {
      signal.throwIfAborted();
      return send(action, signal);
    });
    tail = pending.catch(() => {});
    return pending;
  }
  const control = controller(
    frames,
    (action, signal) => enqueue(dispatch, action, signal),
    model,
    options,
  );
  const waiting: Array<{ start(): void; cancel(): void }> = [];
  let active: AbortController | undefined;
  let currentGoal = "";
  let closed = false;
  let listening: AbortController | undefined;
  let stream: SpeechStream | undefined;
  let buffered: Uint8Array[] = [];
  let bytes = 0;
  let task: Promise<void> | undefined;

  function clearAudio() {
    buffered = [];
    bytes = 0;
  }
  function audio(pcm16mono16k: Uint8Array) {
    if (!listening) return;
    if (!stream) {
      // Hold at most one second while the speech connection opens.
      if (bytes + pcm16mono16k.length > 32000) {
        stop();
        options.onStop?.();
        throw Error("Audio startup backlog");
      }
      buffered.push(Uint8Array.from(pcm16mono16k));
      bytes += pcm16mono16k.length;
      return;
    }
    stream.send({ kind: InputKind.Audio, at: performance.now(), pcm16mono16k });
  }
  function interrupt() {
    if (!active) return;
    const job = active;
    active = undefined;
    for (const item of waiting.splice(0)) item.cancel();
    job.abort();
    options.onRunningChange?.(false);
  }
  function stop() {
    interrupt();
    manualStop.abort();
    manualStop = new AbortController();
    pauseMicrophone();
  }
  function pauseMicrophone() {
    clearAudio();
    listening?.abort();
    stream = undefined;
    listening = undefined;
  }
  async function command(text: string): Promise<Delivery> {
    if (closed) return Delivery.Stopped;
    if (/^stop[.!]?$/i.test(text.trim())) {
      stop();
      options.onStop?.();
      return Delivery.Stopped;
    }
    if (active && options.redirectOnCommand) {
      const previous = currentGoal;
      interrupt();
      return run(text, true, previous);
    }
    if (!active) return run(text, true);
    return new Promise<Delivery>((resolve) => {
      waiting.push({
        start: () => resolve(run(text, false)),
        cancel: () => resolve(Delivery.Stopped),
      });
    });
  }
  async function run(text: string, first: boolean, previous?: string) {
    currentGoal = text;
    const job = (active = new AbortController());
    const cancel = () => control.stop();
    job.signal.addEventListener("abort", cancel, { once: true });
    try {
      if (first) options.onRunningChange?.(true);
      options.onCommand?.(text);
      await tail;
      if (job.signal.aborted) return Delivery.Stopped;
      const result = await control.run(
        previous
          ? "Interrupted request: " +
              previous +
              "\nUpdated instruction: " +
              text
          : text,
      );
      if (job.signal.aborted) return Delivery.Stopped;
      await options.onDelivery?.(result, control.initialRevision, job.signal);
      return job.signal.aborted ? Delivery.Stopped : result;
    } catch (error) {
      if (job.signal.aborted) return Delivery.Stopped;
      throw error;
    } finally {
      job.signal.removeEventListener("abort", cancel);
      if (active === job) {
        active = undefined;
        const next = waiting.shift();
        if (next) next.start();
        else options.onRunningChange?.(false);
      }
    }
  }
  async function manual(action: Action) {
    if (closed) return Delivery.Stopped;
    if (
      (action.kind === ActionKind.Type &&
        (!action.text || hasControlCharacters(action.text))) ||
      ("at" in action && !isValidPoint(action.at)) ||
      ("to" in action && !isValidPoint(action.to))
    )
      return Delivery.Rejected;
    interrupt();
    const { signal } = manualStop;
    try {
      await enqueue(options.manualDispatch ?? dispatch, action, signal);
      return signal.aborted ? Delivery.Stopped : Delivery.Applied;
    } catch (error) {
      if (signal.aborted) return Delivery.Stopped;
      throw error;
    }
  }
  async function consume(connection: AbortController, provider: Transcriber) {
    const { signal } = connection;
    let source: SpeechStream | undefined;
    try {
      source = await provider.open(
        signal,
        () => frames.revision,
        (text) => {
          if (!signal.aborted) options.onPartial?.(text);
        },
      );
      if (signal.aborted) return;
      stream = source;
      for (const packet of buffered) audio(packet);
      clearAudio();
      options.onReady?.();
      for await (const item of source.commands) {
        if (signal.aborted) break;
        void command(item.text).catch((error) => {
          if (!closed) options.onError(error);
        });
      }
    } catch (error) {
      if (!signal.aborted) throw error;
    } finally {
      if (listening === connection) {
        clearAudio();
        stream = undefined;
        listening = undefined;
      }
      await source?.close();
    }
  }
  return {
    command,
    interrupt,
    pauseMicrophone,
    stop,
    manual,
    listen() {
      if (closed || !speech) throw Error("Speech unavailable");
      if (!listening) {
        listening = new AbortController();
        task = consume(listening, speech);
      }
      return task!;
    },
    audio,
    // Await the sink so a slow viewer cannot accumulate a frame queue.
    async streamFrames(
      interval: () => number | undefined,
      sink: (jpeg: Uint8Array) => void | Promise<void>,
    ) {
      while (!closed) {
        const delay = interval();
        if (delay !== undefined) {
          const frame = await frames.read();
          if (closed) return;
          await sink(frame.jpeg);
        }
        await new Promise((resolve) => setTimeout(resolve, delay ?? 250));
      }
    },
    async close() {
      closed = true;
      stop();
      control.clearHistory();
      await Promise.all([task, tail]);
    },
  };
}

import { validateExecution } from "./execution.js";
import { InputKind, type SpeechStream, type Transcriber } from "remote-cua";
import {
  controller,
  valid,
  Delivery,
  FrameSource,
  type Action,
  type DesktopPlanner,
  type Dispatch,
  type ExecutionOptions,
} from "./control.js";

export interface DesktopSessionOptions extends ExecutionOptions {
  frames: FrameSource;
  dispatch: Dispatch;
  model?: DesktopPlanner | undefined;
  speech?: Transcriber | undefined;
  onPartial?(text: string): void;
  onReady?(): void;
  manualDispatch?: Dispatch;
  onRunningChange?(running: boolean): void;
  onCommand?(text: string): void;
  onDelivery?(
    result: Delivery,
    revision: number | undefined,
    signal: AbortSignal,
  ): void | Promise<void>;
  onError(error: unknown): void;
  onStop?(): void;
}

// One session per authorized desktop. Frames continue independently of speech.
// Never serialize microphone ingestion behind inference or replay queued goals.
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
  const execution = validateExecution(options);
  let active: AbortController | undefined;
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
  async function command(text: string, revision?: number) {
    if (closed) return Delivery.Stopped;
    if (/^stop[.!]?$/i.test(text.trim())) {
      stop();
      options.onStop?.();
      return Delivery.Stopped;
    }
    if (active) return Delivery.Busy;
    const job = (active = new AbortController());
    const control = controller(
      frames,
      (action, signal) => enqueue(dispatch, action, signal),
      model,
      execution,
    );
    const cancel = () => control.stop();
    job.signal.addEventListener("abort", cancel, { once: true });
    try {
      options.onRunningChange?.(true);
      options.onCommand?.(text);
      await tail;
      if (job.signal.aborted) return Delivery.Stopped;
      const result = await control.run(text, revision);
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
        options.onRunningChange?.(false);
      }
    }
  }
  async function manual(action: Action) {
    if (closed) return Delivery.Stopped;
    if (
      ("at" in action && !valid(action.at)) ||
      ("to" in action && !valid(action.to))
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
        void command(item.text, item.frameId).catch((error) => {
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
      await Promise.all([task, tail]);
    },
  };
}

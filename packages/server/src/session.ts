import { InputKind, type SpeechStream, type Transcriber } from "remote-cua";
import {
  controller,
  Delivery,
  FrameSource,
  type Action,
  type DesktopPlanner,
  type Dispatch,
} from "./control.js";

export interface DesktopSessionOptions {
  frames: FrameSource;
  dispatch: Dispatch;
  model?: DesktopPlanner | undefined;
  speech?: Transcriber | undefined;
  onPartial?(text: string): void;
  onReady?(): void;
  onCommand?(text: string): void;
  onDelivery?(
    result: Delivery,
    revision: number | undefined,
  ): void | Promise<void>;
  onError(error: unknown): void;
  onStop?(): void;
}

// One session per authorized desktop. Frames continue independently of speech.
// Never serialize microphone ingestion behind inference or replay queued goals.
export function openDesktopSession(options: DesktopSessionOptions) {
  const { frames, dispatch, model, speech } = options;
  if (speech && !model) throw Error("Voice requires a desktop model");
  const control = controller(frames, dispatch, model);
  let generation = 0;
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
    generation++;
    control.stop();
  }
  function stop() {
    interrupt();
    clearAudio();
    listening?.abort();
    stream = undefined;
    listening = undefined;
  }
  async function command(text: string, revision = frames.revision) {
    if (closed) return Delivery.Stopped;
    if (/^stop[.!]?$/i.test(text.trim())) {
      stop();
      options.onStop?.();
      return Delivery.Stopped;
    }
    const owner = generation;
    options.onCommand?.(text);
    const result = await control.run(text, revision);
    if (owner !== generation) return Delivery.Stopped;
    await options.onDelivery?.(result, revision);
    return result;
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
          if (!signal.aborted) options.onError(error);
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
    stop,
    manual(action: Action) {
      return closed ? Promise.resolve(Delivery.Stopped) : control.run(action);
    },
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
      await task;
    },
  };
}

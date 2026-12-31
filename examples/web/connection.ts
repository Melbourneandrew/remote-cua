import type { Endpoint } from "./provider.js";
import { inklingDesktop } from "./inkling.js";
import { desktopLogging } from "./logging.js";
import { watchDesktop } from "./native.js";
import { WebSocket } from "ws";
import sharp from "sharp";
import { openDesktop } from "./transport.js";
import {
  openDesktopSession,
  FrameSource,
  ActionKind,
  Key,
  Delivery,
  type Action,
} from "@remote-cua/server";
import { gatewaySession } from "@remote-cua/vercel-gateway";
import { cerebras, ReasoningEffort } from "@remote-cua/cerebras";

import { Message } from "./shared.js";
export async function start(
  ws: WebSocket,
  endpoint: Endpoint,
  id: number,
  cloud: boolean,
  keys: { gateway: string | undefined; cerebras: string | undefined },
) {
  const gateway = keys.gateway
    ? gatewaySession({ apiKey: keys.gateway })
    : process.env.VERCEL === "1" || process.env.VERCEL_OIDC_TOKEN
      ? gatewaySession({})
      : undefined;
  const desktop = await openDesktop(endpoint, cloud);
  if (ws.readyState !== WebSocket.OPEN) {
    desktop.close();
    return;
  }
  const { width, height } = desktop.surface;
  const send = (type: Message, data?: unknown) => {
    if (ws.readyState === WebSocket.OPEN)
      ws.send(JSON.stringify({ type, data }));
  };
  const status = (s: string) => send(Message.Status, s);
  const vision = keys.cerebras
    ? inklingDesktop(
        cerebras({
          apiKey: keys.cerebras,
          reasoningEffort: ReasoningEffort.Minimal,
          maxCompletionTokens: 512,
        }),
      )
    : gateway;
  let epoch = 0,
    sequence = 0;
  let native: ReturnType<typeof watchDesktop> | undefined;
  let tried = false;
  let refresh: ReturnType<typeof setTimeout> | undefined;
  function changed() {
    if (!mic || refresh) return;
    refresh = setTimeout(async () => {
      refresh = undefined;
      if (!native || !mic) return;
      try {
        await frames.fresh();
      } catch {
        ws.close(1011);
      }
    }, 60);
  }
  function fallback() {
    native?.close();
    native = undefined;
    send(Message.Fallback);
  }

  let mic: AbortController | undefined;
  let micTimeout: ReturnType<typeof setTimeout> | undefined;
  const frames = new FrameSource(async () => {
    const png = await desktop.screenshot();
    return sharp(png).jpeg({ quality: 88 }).toBuffer();
  });

  let running = false;
  let question: string | undefined;
  const session = openDesktopSession({
    ...desktopLogging(id, width, height),
    redirectOnCommand: true,
    policy: {
      instructions:
        "The latest instruction takes priority. When switching tabs, keep facts needed for the task in the click tool’s optional text field. Follow relevant links and open forms when needed. Leave final submissions and personal decisions to the user. Do not send messages, make payments, change accounts, destroy data or use a shell.",
    },
    frames,
    speech: gateway?.speech,
    onQuestion(text) {
      question = text;
    },
    onRunningChange(value) {
      running = value;
      send(Message.Running, value);
    },
    onPartial(text) {
      if (running) return;
      send(Message.Heard, text);
      status("Listening…");
    },
    onReady() {
      if (!running) status("Listening");
    },
    onCommand(text) {
      question = undefined;
      send(Message.Heard, text);
      status("Working…");
    },
    onError: reportError,
    onStop() {
      stop();
      send(Message.Reset, epoch);
    },
    onDelivery: (result, previous, signal) => report(result, previous, signal),
    manualDispatch: (action, signal) =>
      desktop.dispatch(action, signal, () => {}),
    dispatch: (action, signal) =>
      desktop.dispatch(action, signal, (p) => {
        if (!signal.aborted)
          send(Message.Point, { ...p, epoch, sequence: sequence++ });
      }),
    model: vision,
  });
  function mute() {
    clearTimeout(micTimeout);
    mic?.abort();
    mic = undefined;

    send(Message.MicOff);
  }
  function stop() {
    epoch++;
    inputVersion++;
    session.stop();
    mute();
    status("Stopped");
  }
  ws.on("close", () => {
    clearTimeout(refresh);
    native?.close();
    stop();
    void session.close().catch(() => {});
    desktop.close();
  });
  await frames.read();
  send(Message.Ready, {
    width,
    height,
    native: true,
    voice: !!gateway,
    vision: !!vision,
  });
  void session
    .streamFrames(
      () => (native ? undefined : 110),
      (jpeg) => {
        if (
          !native &&
          ws.readyState === WebSocket.OPEN &&
          ws.bufferedAmount < 128000
        )
          ws.send(jpeg);
      },
    )
    .catch(() => ws.close(1011));

  async function report(
    outcome: Delivery,
    previous?: number,
    signal?: AbortSignal,
  ) {
    const automated = !!signal;
    if (automated)
      console.log("Desktop request", Delivery[outcome], "frame", previous);
    const messages: Record<Delivery, string> = {
      [Delivery.Denied]: "This action is disabled by the application.",
      [Delivery.Completed]: "Agent marked the task complete",
      [Delivery.Applied]: "",
      [Delivery.StepLimit]: "Stopped at the configured step limit.",
      [Delivery.Rejected]: automated
        ? "The model proposed an invalid action. I skipped that step."
        : "Invalid desktop input.",
      [Delivery.Stopped]: "Stopped",
      [Delivery.Busy]: "Command skipped because another command was active.",
      [Delivery.NoVision]:
        "Agent commands need a model key. You can still use the mouse and keyboard.",
      [Delivery.NoTarget]: question ?? "How would you like me to continue?",
    };
    if (!signal?.aborted)
      send(
        outcome === Delivery.NoTarget ? Message.Question : Message.Status,
        messages[outcome],
      );
  }
  function reportError(error: unknown) {
    console.warn(
      "Command error",
      error instanceof Error
        ? error.message.startsWith("Gateway returned no act") ||
          error.message === "Missing Gateway act message"
          ? error.message
          : error.name
        : "unknown",
    );
    const code =
      error instanceof Error
        ? /^Cerebras HTTP (\d{3})$/.exec(error.message)?.[1]
        : undefined;
    status(
      code === "429"
        ? "Cerebras rate limit reached."
        : code
          ? "Vision provider returned HTTP " + code + ". Try again."
          : "Action failed. Check the connection or provider.",
    );
  }
  async function listen() {
    if (!gateway || mic) return;
    const now = (mic = new AbortController());
    if (native) changed();
    micTimeout = setTimeout(() => {
      if (mic !== now) return;
      session.pauseMicrophone();
      mute();
      if (!running)
        status(
          "Microphone paused after 10 minutes. Click the waveform to resume.",
        );
    }, 600000);
    try {
      await session.listen();
    } catch (error) {
      if (!now.signal.aborted) throw error;
    } finally {
      if (mic === now) mute();
    }
  }

  let inputVersion = 0;
  function interruptAgent() {
    inputVersion++;
    if (running) status("Interrupted");
    session.interrupt();
  }
  async function manual(action: Action) {
    const version = ++inputVersion;
    const result = await session.manual(action);
    if (version === inputVersion && !running) await report(result);
  }
  ws.on("message", (raw, binary) => {
    void (async () => {
      if (binary) {
        if (Buffer.isBuffer(raw) && raw.length <= 6400 && raw.length % 2 === 0)
          session.audio(raw);
        return;
      }
      if (!Buffer.isBuffer(raw)) throw Error("Expected a text frame");
      const { type, data } = JSON.parse(raw.toString());
      if (type === Message.Keyboard) {
        const key = Object.values(Key).find((k) => k === data?.key);
        const text: unknown = data?.text;
        const action: Action | undefined = key
          ? { kind: ActionKind.Key, key }
          : typeof text === "string"
            ? { kind: ActionKind.Type, text }
            : undefined;
        if (!action) return;
        await manual(action);
        return;
      }
      if (type === Message.Stop) return stop();
      if (type === Message.Interrupt) {
        epoch++;
        interruptAgent();
        return;
      }
      if (type === Message.Fallback) return fallback();
      if (type === Message.Native && !tried) {
        tried = true;
        native = watchDesktop(endpoint, ws, width, height, changed, fallback);
        return;
      }
      if (type === Message.Drawn) {
        if (data === 1 && native) console.log("H.264 first frame drawn");
        native?.acknowledge(data);
        return;
      }
      if (type === Message.Latency && Number.isSafeInteger(data))
        console.log(
          "Pointer up to next draw (ms)",
          native ? "H264" : "JPEG",
          data,
        );
      if (type === Message.Listen) return listen();
      if (type === Message.Manual && data) {
        const p = { x: data.x, y: data.y };
        const kind = data.steps
          ? ActionKind.Scroll
          : data.to
            ? ActionKind.Drag
            : ActionKind.Click;
        const a: Action =
          kind === ActionKind.Scroll
            ? { kind, at: p, steps: data.steps > 0 ? 3 : -3 }
            : kind === ActionKind.Drag
              ? { kind, at: p, to: { x: data.to.x, y: data.to.y } }
              : { kind, at: p };
        send(Message.Heard, "");
        await manual(a);
        return;
      }
      if (type === Message.Command && typeof data === "string") {
        inputVersion++;
        return session.command(data);
      }
    })().catch(reportError);
  });
}

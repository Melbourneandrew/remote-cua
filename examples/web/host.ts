import { watchDesktop } from "./native.js";
import { createServer } from "node:http";
import { Desktops, launchDesktop, newDesktop } from "./desktops.js";
import { dockerDesktop, cloudDesktop, type Endpoint } from "./provider.js";
import { createComputer } from "remote-cua";
import { readFileSync } from "node:fs";
import { WebSocketServer, WebSocket } from "ws";
import { buildSync } from "esbuild";
import sharp from "sharp";
import { openDesktop } from "./transport.js";
import {
  openDesktopSession,
  FrameSource,
  ActionKind,
  Key,
  hasControlCharacters,
  Delivery,
  valid,
  type Action,
} from "@remote-cua/server";
import { gatewaySession } from "@remote-cua/vercel-gateway";
import { cerebras, ReasoningEffort } from "@remote-cua/cerebras";

import { refineField } from "./grounding.js";
import { Message } from "./shared.js";
const port = Number(process.env.LIVE_PORT ?? 8741);
const host = "127.0.0.1:" + port;
const cloud = process.argv.includes("--vercel");
const lease = await createComputer({
  sandbox: cloud
    ? cloudDesktop()
    : process.argv.includes("--local")
      ? newDesktop(process.env.LIVE_IMAGE ?? "remote-cua-web")
      : dockerDesktop(
          process.env.LIVE_CONTAINER,
          Number(process.env.LIVE_RELAY_PORT ?? 8743),
        ),
});
const desktops = new Desktops(lease, cloud ? undefined : launchDesktop);
async function shutdown() {
  for (const ws of wss.clients) ws.terminate();
  server.close();
  await desktops.close();
}
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => void shutdown());
if (cloud) setTimeout(() => void shutdown(), 570000).unref();
const gatewayKey =
  process.env.AI_GATEWAY_API_KEY ?? process.env.REMOTE_CUA_FREE_GATEWAY_KEY;
const gateway = gatewayKey ? gatewaySession({ apiKey: gatewayKey }) : undefined;
const [viewerBundle] = buildSync({
  entryPoints: ["viewer.ts"],
  bundle: true,
  write: false,
  format: "esm",
}).outputFiles;
if (!viewerBundle) throw Error("Viewer build produced no output");
const bundle = viewerBundle.contents;
const server = createServer((req, res) => {
  const path = req.url ?? "";
  if (req.headers.host !== host) {
    res.writeHead(403).end();
    return;
  }
  if (path === "/desktops" && req.method === "GET") {
    res
      .writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      })
      .end(JSON.stringify(desktops.list()));
    return;
  }
  if (
    req.method === "POST" &&
    req.headers.origin === "http://" + host &&
    req.headers["x-desktop"] === "1"
  ) {
    const remove = /^\/desktops\/(\d+)\/close$/.exec(path);
    if (remove || path === "/desktops") {
      const id = Number(remove?.[1]);
      const task = remove
        ? occupied.has(id)
          ? Promise.resolve(false)
          : desktops.remove(id)
        : desktops.add();
      void task
        .then((result) =>
          res.writeHead(result ? 200 : 409).end(JSON.stringify(result)),
        )
        .catch(() => res.writeHead(503).end());
      return;
    }
  }
  if (
    req.method !== "GET" ||
    !["/", "/viewer.js", "/pcm.js", "/desktop.svg"].includes(path)
  ) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, {
    "Content-Type":
      req.url === "/"
        ? "text/html; charset=utf-8"
        : path === "/desktop.svg"
          ? "image/svg+xml"
          : "text/javascript",
    "Cache-Control": "no-store",
    "Content-Security-Policy":
      "default-src 'self'; connect-src 'self' ws://" +
      host +
      "; style-src 'unsafe-inline'; img-src 'self' blob:; frame-ancestors 'none'",
  });
  res.end(
    req.url === "/viewer.js"
      ? bundle
      : readFileSync(
          req.url === "/"
            ? "index.html"
            : path === "/desktop.svg"
              ? "public/desktop.svg"
              : "pcm.js",
        ),
  );
});
const wss = new WebSocketServer({ noServer: true, maxPayload: 65536 });
const occupied = new Set<number>();
server.on("upgrade", (req, socket, head) => {
  const id =
    req.url === "/session"
      ? 1
      : Number(/^\/session\/(\d+)$/.exec(req.url ?? "")?.[1]);
  const endpoint = desktops.get(id);
  if (
    !endpoint ||
    occupied.has(id) ||
    req.headers.host !== host ||
    req.headers.origin !== "http://" + host
  ) {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    occupied.add(id);
    ws.on("error", () => ws.terminate());
    ws.once("close", () => {
      occupied.delete(id);
    });
    start(ws, endpoint).catch(() => ws.close(1011));
  });
});
async function start(ws: WebSocket, endpoint: Endpoint) {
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
  const vision = process.env.CEREBRAS_API_KEY
    ? cerebras({
        apiKey: process.env.CEREBRAS_API_KEY,

        retryRateLimit: true,
        onRetry: (ms) => send(Message.Retry, Math.ceil(ms / 1000)),
        reasoningEffort: ReasoningEffort.Minimal,
        maxCompletionTokens: 512,
      })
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
  const session = openDesktopSession({
    policy: {
      instructions:
        "Explore relevant listings and open forms when useful. Leave submissions and personal decisions to the user. Do not send messages, make payments, change accounts, destroy data or use a shell.",
    },
    frames,
    speech: gateway?.speech,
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
    model: vision && {
      refineField: (command, screen, at, signal) =>
        refineField(
          "vision" in vision ? vision.vision : vision,
          command,
          screen,
          at,
          signal,
        ),
      async propose(request) {
        // Match the model's 0–1000 coordinate space to pixel positions.
        // The planning image always shows the full screen.
        const jpeg = await sharp(request.screen.jpeg)
          .resize(1000, 1000, { fit: "fill" })
          .jpeg({ quality: 92 })
          .toBuffer();
        return vision.propose({
          ...request,
          screen: { ...request.screen, jpeg },
        });
      },
    },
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
      [Delivery.Completed]: "Done",
      [Delivery.Applied]: "Input sent",
      [Delivery.StepLimit]: "Stopped at the configured step limit.",
      [Delivery.Changed]: "The screen changed. Please try again.",
      [Delivery.FocusUnconfirmed]:
        "Couldn’t confirm the field had focus. No text entered.",
      [Delivery.Rejected]: automated
        ? "The model proposed an invalid action. I skipped that step."
        : "Invalid pointer position.",
      [Delivery.Stopped]: "Stopped",
      [Delivery.Busy]: "Command skipped because another command was active.",
      [Delivery.NoVision]:
        "Visual commands need a model key. You can still click directly.",
      [Delivery.FieldNotFound]: "Couldn’t locate the field. No text entered.",
      [Delivery.NoTarget]: "The model chose to stop. What should it try next?",
    };
    if (automated && outcome === Delivery.Applied && vision) {
      for (let attempt = 0; attempt < 4; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 85));
        if (signal?.aborted) return;
        if ((await frames.fresh()).frameId !== previous) break;
        if (signal?.aborted) return;
        if (attempt === 3) {
          status("Input sent, but no visible change. Check the selection.");
          return;
        }
      }
    }
    if (!signal?.aborted) status(messages[outcome]);
  }
  function reportError(error: unknown) {
    console.warn(
      "Command error",
      error instanceof Error ? error.name : "unknown",
    );
    const code =
      error instanceof Error
        ? /^Cerebras HTTP (\d{3})$/.exec(error.message)?.[1]
        : undefined;
    status(
      code === "429"
        ? "Cerebras rate limit reached. Try later or check your account limits."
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
          : typeof text === "string" &&
              text.length > 0 &&
              !hasControlCharacters(text)
            ? { kind: ActionKind.Type, text }
            : undefined;
        if (!action) return;
        interruptAgent();
        await session.manual(action);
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
      if (type === Message.Manual && valid(data)) {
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
        interruptAgent();
        const version = inputVersion;
        const result = await session.manual(a);
        if (version === inputVersion && !running) await report(result);
        return;
      }
      if (type === Message.Command && typeof data === "string") {
        inputVersion++;
        return session.command(data);
      }
    })().catch(reportError);
  });
}
server.listen(port, "127.0.0.1", () => console.log("http://" + host));

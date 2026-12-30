import { createServer } from "node:http";
import { dockerDesktop, cloudDesktop } from "./provider.js";
import { createComputer } from "remote-cua";
import { readFileSync } from "node:fs";
import { WebSocketServer, WebSocket } from "ws";
import { buildSync } from "esbuild";
import sharp from "sharp";
import { openDesktop } from "./transport.js";
import {
  controller,
  FrameSource,
  ActionKind,
  Delivery,
  valid,
  type Action,
} from "@remote-cua/server";
import { gatewaySession } from "@remote-cua/vercel-gateway";
import { cerebras, ReasoningEffort } from "@remote-cua/cerebras";
import { InputKind, type Transcriber } from "remote-cua";

import { refineField } from "./grounding.js";
import { Message } from "./shared.js";
const port = Number(process.env.LIVE_PORT ?? 8744);
const host = "127.0.0.1:" + port;
const cloud = process.argv.includes("--vercel");
const lease = await createComputer({
  sandbox: cloud
    ? cloudDesktop()
    : dockerDesktop(
        process.env.LIVE_CONTAINER,
        Number(process.env.LIVE_RELAY_PORT ?? 8743),
      ),
});
const { url: relay, token } = lease.desktop;
async function shutdown() {
  for (const ws of wss.clients) ws.terminate();
  server.close();
  await lease.close();
}
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => void shutdown());
if (cloud) setTimeout(() => void shutdown(), 570000).unref();
const gatewayKey =
  process.env.AI_GATEWAY_API_KEY ?? process.env.REMOTE_CUA_FREE_GATEWAY_KEY;
const gateway = gatewayKey ? gatewaySession({ apiKey: gatewayKey }) : undefined;
const vision = process.env.CEREBRAS_API_KEY
  ? cerebras({
      apiKey: process.env.CEREBRAS_API_KEY,

      reasoningEffort: ReasoningEffort.Minimal,
      maxCompletionTokens: 512,
    })
  : gateway;
const bundle = buildSync({
  entryPoints: ["viewer.ts"],
  bundle: true,
  write: false,
  format: "esm",
}).outputFiles[0].contents;
const server = createServer((req, res) => {
  if (
    req.headers.host !== host ||
    req.method !== "GET" ||
    !["/", "/viewer.js", "/pcm.js"].includes(req.url!)
  ) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, {
    "Content-Type":
      req.url === "/" ? "text/html; charset=utf-8" : "text/javascript",
    "Cache-Control": "no-store",
    "Content-Security-Policy":
      "default-src 'self'; connect-src 'self' ws://" +
      host +
      "; style-src 'unsafe-inline'; img-src blob:; frame-ancestors 'none'",
  });
  res.end(
    req.url === "/viewer.js"
      ? bundle
      : readFileSync(req.url === "/" ? "index.html" : "pcm.js"),
  );
});
const wss = new WebSocketServer({ noServer: true, maxPayload: 65536 });
let occupied = false;
server.on("upgrade", (req, socket, head) => {
  if (
    occupied ||
    req.headers.host !== host ||
    req.headers.origin !== "http://" + host ||
    req.url !== "/session"
  ) {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    occupied = true;
    ws.on("error", () => ws.terminate());
    ws.once("close", () => {
      occupied = false;
    });
    start(ws).catch(() => ws.close(1011));
  });
});
async function start(ws: WebSocket) {
  const desktop = await openDesktop({ url: relay, token }, cloud);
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
  let running = true,
    video = true,
    epoch = 0,
    sequence = 0,
    offered = false,
    rtcSession: string | undefined;
  let speech: Awaited<ReturnType<Transcriber["open"]>> | undefined;
  let mic: AbortController | undefined;
  let micTimeout: ReturnType<typeof setTimeout> | undefined;
  let latest: Buffer | undefined;
  const frames = new FrameSource(async () => {
    const png = await desktop.screenshot();
    const jpeg = await sharp(png).jpeg({ quality: 88 }).toBuffer();
    latest = jpeg;
    return jpeg;
  });

  let manual = false;
  const control = controller(
    frames,
    (action, signal) =>
      desktop.dispatch(action, signal, (p) => {
        if (!manual) send(Message.Point, { ...p, epoch, sequence: sequence++ });
      }),
    vision && {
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
  );
  function mute() {
    clearTimeout(micTimeout);
    mic?.abort();
    mic = undefined;
    void speech?.close().catch(() => {});
    speech = undefined;
    send(Message.MicOff);
  }
  function stop() {
    epoch++;
    control.stop();
    mute();
    status("Stopped");
  }
  const headers = {
    Authorization: "Bearer " + token,
    "Content-Type": "application/sdp",
  };
  function endRtc() {
    if (rtcSession)
      void fetch(relay + rtcSession, { method: "DELETE", headers }).catch(
        () => {},
      );
    rtcSession = undefined;
  }

  ws.on("close", () => {
    running = false;
    stop();
    desktop.close();
    endRtc();
  });
  const rtc = !!(await desktop.capabilities()).rtc;
  console.log("Viewer RTC capability", rtc);
  await frames.read();
  send(Message.Ready, {
    width,
    height,
    rtc,
    voice: !!gateway,
    vision: !!vision,
  });
  async function tick() {
    if (!running) return;
    try {
      if (video || mic) await frames.read();
      if (
        video &&
        latest &&
        ws.readyState === WebSocket.OPEN &&
        ws.bufferedAmount < 128000
      )
        ws.send(latest);
    } catch {
      ws.close(1011);
      return;
    }
    if (running) setTimeout(tick, video ? 110 : 250);
  }
  void tick();

  async function run(command: string | Action, revision?: number) {
    const owner = epoch;
    const previous = frames.revision;

    const started = performance.now();
    const outcome = await control.run(command, revision);
    if (typeof command === "string")
      console.log(
        "Desktop request",
        Delivery[outcome],
        "frame",
        previous,
        "ms",
        Math.round(performance.now() - started),
      );
    if (owner !== epoch) return;
    const messages: Record<Delivery, string> = {
      [Delivery.Applied]: "Input sent",
      [Delivery.Changed]: "The screen changed. Please try again.",
      [Delivery.Limit]:
        "Stopped at the step or repetition limit. Check the screen.",
      [Delivery.FocusUnconfirmed]:
        "Couldn’t confirm the field had focus. No text entered.",
      [Delivery.Rejected]:
        typeof command === "string"
          ? "No valid action returned. Check the screen."
          : "Invalid pointer position.",
      [Delivery.Stopped]: "Stopped",
      [Delivery.Busy]:
        "Still working on the previous command. Try again in a moment.",
      [Delivery.NoVision]:
        "Visual commands need a model key. You can still click directly.",
      [Delivery.NoTarget]:
        "The model couldn’t identify a next action on this screen.",
    };
    if (typeof command === "string" && outcome === Delivery.Applied && vision) {
      for (let attempt = 0; attempt < 4; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 85));
        if (owner !== epoch) return;
        if ((await frames.fresh()).frameId !== previous) break;
        if (attempt === 3) {
          status("Input sent, but no visible change. Check the selection.");
          return;
        }
      }
    }
    if (owner === epoch) status(messages[outcome]);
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
        ? "Vision rate limit reached. Try again in a minute."
        : code
          ? "Vision provider returned HTTP " + code + ". Try again."
          : "Action failed. Check the connection or provider.",
    );
  }
  async function listen() {
    if (!gateway || mic) return;
    const now = (mic = new AbortController());
    micTimeout = setTimeout(() => {
      if (mic !== now) return;
      stop();
      send(Message.Reset, epoch);
      status(
        "Microphone paused after 10 minutes. Click the waveform to resume.",
      );
    }, 600000);
    try {
      const stream = await gateway.speech.open(
        now.signal,
        () => frames.revision,
        (text) => {
          if (mic !== now) return;
          send(Message.Heard, text);
          status("Listening…");
        },
      );
      if (now.signal.aborted) {
        await stream.close();
        return;
      }
      speech = stream;
      status("Listening");
      for await (const result of stream.commands) {
        if (now.signal.aborted) break;
        if (/^stop[.!]?$/i.test(result.text.trim())) {
          stop();
          send(Message.Reset, epoch);
          break;
        }
        send(Message.Heard, result.text);
        status("Working…");
        void run(result.text, result.frameId).catch((error) => {
          if (mic === now) reportError(error);
        });
      }
    } catch (error) {
      if (!now.signal.aborted) throw error;
    } finally {
      if (mic === now) mute();
    }
  }

  ws.on("message", (raw, binary) => {
    void (async () => {
      if (binary) {
        if (Buffer.isBuffer(raw) && raw.length <= 6400 && raw.length % 2 === 0)
          speech?.send({
            kind: InputKind.Audio,
            at: performance.now(),
            pcm16mono16k: raw,
          });
        return;
      }
      const { type, data } = JSON.parse(raw.toString());
      if (type === Message.Stop) return stop();
      if (type === Message.Interrupt) {
        epoch++;
        control.stop();
        return;
      }
      if (type === Message.Fallback) {
        video = true;
        endRtc();
        return;
      }
      if (type === Message.Playing && rtcSession) {
        console.log("WebRTC playback confirmed");
        video = false;
        return;
      }
      if (
        type === Message.Offer &&
        rtc &&
        !offered &&
        typeof data === "string"
      ) {
        offered = true;
        const res = await fetch(relay + "/rtc?view=1", {
          method: "POST",
          headers,
          body: data,
          redirect: "error",
          signal: AbortSignal.timeout(10000),
        }).catch(() => undefined);
        if (!res) {
          console.log("RTC negotiation unavailable. Continuing JPEG delivery.");
          return;
        }
        if (!res.ok) {
          console.log("RTC offer rejected", res.status);
          return;
        }
        const location = res.headers.get("location");
        rtcSession =
          location && /^\/rtc\/sessions\/\d+$/.test(location)
            ? location
            : "/rtc/session";
        if (!running) {
          endRtc();
          return;
        }
        send(Message.Answer, await res.text());
        return;
      }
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
        manual = true;
        try {
          await run(a);
        } finally {
          manual = false;
        }
        return;
      }
      if (type === Message.Command && typeof data === "string") {
        if (data.length > 200)
          return status("Command too long. Use up to 200 characters.");
        if (/^stop$/i.test(data.trim())) return stop();
        send(Message.Heard, data);

        status("Working…");
        return run(data, frames.revision);
      }
    })().catch(reportError);
  });
}
server.listen(port, "127.0.0.1", () => console.log("http://" + host));

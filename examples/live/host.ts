import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { WebSocketServer, WebSocket } from "ws";
import { buildSync } from "esbuild";
import sharp from "sharp";
import { connect } from "screen-relay";
import {
  controller,
  FrameSource,
  ActionKind,
  Delivery,
  valid,
  type Action,
} from "@remote-cua/server";
import { gatewaySession, integerPointPrompt } from "@remote-cua/vercel-gateway";
import { cerebras, ReasoningEffort } from "@remote-cua/cerebras";
import { InputKind, type Transcriber } from "remote-cua";
import { deliver } from "./input.js";
import { Message } from "./shared.js";
const host = "127.0.0.1:8744";
const relay = "http://127.0.0.1:8743";
const token = execFileSync(
  "docker",
  ["exec", "rcua-live", "screen-relay", "status", "--show-token"],
  { encoding: "utf8" },
).match(/^Token\s+(\S+)/m)?.[1];
if (!token) throw Error("Start the rcua-live fixture first");
const gatewayKey =
  process.env.AI_GATEWAY_API_KEY ?? process.env.REMOTE_CUA_FREE_GATEWAY_KEY;
const gateway = gatewayKey ? gatewaySession({ apiKey: gatewayKey }) : undefined;
const vision = process.env.CEREBRAS_API_KEY
  ? cerebras({
      apiKey: process.env.CEREBRAS_API_KEY,
      system: integerPointPrompt,
      reasoningEffort: ReasoningEffort.Minimal,
      maxCompletionTokens: 512,
    })
  : gateway?.vision;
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
  const desktop = await connect({ url: relay, token });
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
  let latest: Buffer | undefined;
  const frames = new FrameSource(async () => {
    const png = await desktop.screenshot();
    const jpeg = await sharp(png).jpeg({ quality: 88 }).toBuffer();
    latest = jpeg;
    return jpeg;
  });

  const control = controller(
    frames,
    (action, signal) =>
      deliver(desktop, action, signal, (p) => {
        send(Message.Point, { ...p, epoch, sequence: sequence++ });
      }),
    vision,
  );
  function mute() {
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
  const timeout = setTimeout(() => ws.close(1000), 600000);
  ws.on("close", () => {
    running = false;
    clearTimeout(timeout);
    stop();
    desktop.close();
    endRtc();
  });
  const rtc = !!(await desktop.capabilities()).rtc;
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

    const outcome = await control.run(command, revision);
    if (owner === epoch)
      status(
        [
          "Applied",
          "Screen changed. Try again.",
          "No matching action",
          "Stopped",
          "Busy. Try again.",
        ][outcome] ?? Delivery[outcome],
      );
  }
  async function listen() {
    if (!gateway || mic) return;
    const now = (mic = new AbortController());
    try {
      const stream = await gateway.speech.open(
        now.signal,
        () => frames.revision,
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
        status(result.text);
        void run(result.text, result.frameId).catch(() => {
          if (mic === now) status("Command failed");
        });
      }
    } catch (error) {
      if (!now.signal.aborted) throw error;
    } finally {
      if (mic === now) mute();
    }
  }
  let last = 0;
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
      if (type === Message.Fallback) {
        video = true;
        endRtc();
        return;
      }
      if (type === Message.Playing && rtcSession) {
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
        });
        if (!res.ok) return;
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
        return run(a);
      }
      if (
        type === Message.Command &&
        typeof data === "string" &&
        data.length <= 200
      ) {
        if (/^stop$/i.test(data.trim())) return stop();
        if (Date.now() - last < 250) return;
        last = Date.now();
        status("Working…");
        return run(data, frames.revision);
      }
    })().catch(() => {
      mute();
      status("Action failed. Check the connection or provider.");
    });
  });
}
server.listen(8744, "127.0.0.1", () => console.log("http://" + host));

import { createComputer, withSetup } from "remote-cua";
import { Key } from "@remote-cua/server";
import { parseMessage } from "screen-relay/protocol";
import WebSocket, { WebSocketServer } from "ws";
import { setTimeout as delay } from "node:timers/promises";
import { execFileSync as exec } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { Message } from "../examples/web/shared.js";
import assert from "node:assert/strict";
import { once } from "node:events";
import { parseArgs } from "node:util";

import { start } from "../examples/web/connection.js";
import { dockerDesktop } from "../examples/web/desktops.js";
import { localKeys } from "../examples/web/local-env.js";
import { instrumentedFixture } from "./cloud.js";
import { replayReport } from "./replay.js";

const {
  values: { gestures, voice, live, vercel: cloud, native },
} = parseArgs({
  options: {
    gestures: { type: "boolean", default: false },
    voice: { type: "boolean", default: false },
    live: { type: "boolean", default: false },
    vercel: { type: "boolean", default: false },
    native: { type: "boolean", default: false },
  },
});
if (voice && !live) throw Error("Voice requires --live");
const keys = live ? localKeys() : { cerebras: "offline", gateway: undefined };
if (live && !keys.cerebras && !keys.gateway)
  throw Error("Set a model key for --live");
if (voice && !keys.gateway) throw Error("Set AI_GATEWAY_API_KEY for --voice");
function localFixture() {
  exec(
    "docker",
    [
      "build",
      "-q",
      "-f",
      "../examples/web/desktop/Dockerfile.relay",
      "-t",
      "remote-cua-relay",
      "../examples/web/desktop",
    ],
    { stdio: "inherit" },
  );
  return withSetup(
    dockerDesktop("remote-cua-relay"),
    async ({ id, endpoint, launch }) => {
      exec("docker", [
        "cp",
        gestures ? "gestures.py" : "report.py",
        id + ":/tmp/desktop.py",
      ]);
      await launch("python3", "/tmp/desktop.py");
      exec("docker", [
        "exec",
        id,
        "sh",
        "-ec",
        "for i in $(seq 1 50); do test -s /tmp/rc-state && exit 0; sleep 0.1; done; exit 1",
      ]);
      return {
        ...endpoint,
        readFixture: async () =>
          JSON.parse(
            exec("docker", ["exec", id, "cat", "/tmp/rc-state"]).toString(),
          ),
      };
    },
  );
}
const relay = await createComputer({
  sandbox: cloud ? instrumentedFixture(gestures) : localFixture(),
});
const verify = !live && !gestures ? replayReport() : undefined;
const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
await once(server, "listening");
const address = server.address();
assert(address && typeof address !== "string");
server.once("connection", (ws) => {
  start(ws, relay.desktop, 1, cloud, keys).catch((error) => {
    console.error(error);
    ws.terminate();
  });
});
const socket = new WebSocket("ws://127.0.0.1:" + address.port + "/session");
const state = relay.desktop.readFixture;
const send = (type: Message, data?: unknown) =>
  socket.send(JSON.stringify({ type, data }));
let finished = false;
let ready = false,
  status = "",
  off = false;
let sequence = 0,
  utteranceEnd = 0;
socket.on("message", (raw, binary) => {
  if (binary) {
    if (Buffer.isBuffer(raw) && raw[0] === 0x4e) {
      const frame = parseMessage(raw);
      assert.equal(frame.type, "frame");
      assert.equal(frame.sequence, ++sequence);
      send(Message.Drawn, sequence); // Headless receiver drops after parsing.
      if (utteranceEnd && status === "Working…") {
        console.log(
          "Last voiced packet to next H264 packet during action (ms)",
          Math.round(performance.now() - utteranceEnd),
        );
        utteranceEnd = 0;
      }
    }
    return;
  }
  if (!Buffer.isBuffer(raw)) throw Error("Expected a text frame");
  const msg = JSON.parse(raw.toString());
  if (msg.type === Message.Running) finished = !msg.data;
  if (msg.type === Message.Ready) ready = true;
  if (msg.type === Message.MicOff) off = true;
  if (msg.type === Message.Status) status = msg.data;
});
async function until(fn: () => boolean | Promise<boolean>) {
  for (let i = 0; i < 450; i++) {
    if (socket.readyState === WebSocket.CLOSED)
      throw Error("Disconnected: " + status);
    if (await fn()) return;
    await delay(100);
  }
  throw Error("Timed out: " + status);
}
async function next(type: Message, data: unknown) {
  finished = false;
  send(type, data);
  if (type === Message.Command) await until(() => finished);
  await delay(300);
}
async function speak(phrase: string) {
  const dir = mkdtempSync(tmpdir() + "/rc-");
  try {
    const path = dir + "/voice.wav";
    exec("say", [
      "-o",
      path,
      "--file-format=WAVE",
      "--data-format=LEI16@16000",
      phrase,
    ]);
    const audio = Buffer.concat([
      exec("ffmpeg", [
        "-loglevel",
        "error",
        "-i",
        path,
        "-ar",
        "16000",
        "-ac",
        "1",
        "-f",
        "s16le",
        "pipe:1",
      ]),
      Buffer.alloc(192000),
    ]);
    let last = audio.length - 2;
    while (last > 0 && Math.abs(audio.readInt16LE(last)) < 300) last -= 2;
    utteranceEnd = 0;
    finished = false;
    for (let i = 0; i < audio.length && !finished; i += 1600) {
      if (i <= last && i + 1600 > last) utteranceEnd = performance.now();
      socket.send(audio.subarray(i, i + 1600));
      await delay(50);
    }
    await until(() => finished);
  } finally {
    utteranceEnd = 0;
    rmSync(dir, { recursive: true });
  }
}
try {
  await until(() => ready);
  if (native) {
    send(Message.Native);
    await until(() => sequence > 0);
  }
  const command = async (text: string) => {
    if (voice) await speak(text);
    else await next(Message.Command, text);
    assert.equal(status, "Agent marked the task complete");
  };
  if (voice) {
    send(Message.Listen);
    await until(() => status === "Listening");
  }
  if (gestures) {
    if (live) await command("Click the date filter.");
    else await next(Message.Manual, { x: 0.86, y: 0.16 });
    await next(Message.Manual, { x: 0.86, y: 0.32 });
    assert.equal((await state()).range, "Last month");
    if (live) {
      await command("Move to Account 02");
      assert((await state()).hover);
      await command("Double click Account 03");
      assert((await state()).double > 0);
      await command("Scroll down in the account list");
      await command(
        "Drag the white circular handle to the right endpoint of the horizontal goal line",
      );
    } else {
      await next(Message.Manual, { x: 0.3, y: 0.62, steps: 3 });
      await next(Message.Manual, {
        x: 0.625,
        y: 0.77,
        to: { x: 0.875, y: 0.77 },
      });
    }
    assert((await state()).scroll > 0);
    assert((await state()).drag > 280);
  } else {
    assert.equal((await state()).range, "Last week");
    assert.equal((await state()).region, "All regions");
    await command("Show last month's revenue for Europe.");
    verify?.();
    const result = await state();
    assert.equal(result.range, "Last month");
    assert.equal(result.region, "Europe");
    await next(Message.Manual, { x: 0.3, y: 0.8, steps: 3 });
    assert((await state()).scroll > 0);
    await next(Message.Manual, { x: 0.82, y: 0.59 });
    send(Message.Keyboard, { text: "Acme" });
    send(Message.Keyboard, { key: Key.Enter });
    await until(async () => (await state()).submitted === "Acme");
  }

  if (voice) {
    send(Message.Stop);
    await until(() => off);
  }
  console.log(
    "Verified",
    live ? "live" : gestures ? "manual" : "replay",
    await state(),
  );
} finally {
  socket.close();
  server.close();
  await relay.close();
}

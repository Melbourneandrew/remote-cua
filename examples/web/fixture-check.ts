import { Key } from "@remote-cua/server";
import WebSocket from "ws";
import { setTimeout as delay } from "node:timers/promises";
import { execFileSync as exec } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { Message } from "./shared.js";
import assert from "node:assert/strict";
const socket = new WebSocket(
  "ws://127.0.0.1:" + (process.env.LIVE_PORT ?? 8741) + "/session",
  {
    origin: "http://127.0.0.1:" + (process.env.LIVE_PORT ?? 8741),
  },
);
const state = () =>
  JSON.parse(
    exec("docker", [
      "exec",
      process.env.LIVE_CONTAINER ?? "rcua-live",
      "cat",
      "/tmp/rc-state",
    ]).toString(),
  );
const send = (type: Message, data?: unknown) =>
  socket.send(JSON.stringify({ type, data }));
let finished = false;
let ready = false,
  status = "",
  frames = 0;
socket.on("message", (raw, binary) => {
  if (binary) {
    frames++;
    return;
  }
  if (!Buffer.isBuffer(raw)) throw Error("Expected a text frame");
  const msg = JSON.parse(raw.toString());
  if (msg.type === Message.Point) console.log(msg.data.x, msg.data.y);
  if (msg.type === Message.Running) finished = !msg.data;
  if (msg.type === Message.Ready) {
    ready = true;
    console.log(msg.data);
  }
  if (msg.type === Message.Status) {
    status = msg.data;
    console.log(status);
  }
});
async function until(fn: () => boolean) {
  for (let i = 0; i < 160; i++) {
    if (fn()) return;
    await delay(100);
  }
  throw Error("Timed out waiting for host");
}
async function next(data: unknown, manual = true) {
  finished = false;
  send(manual ? Message.Manual : Message.Command, data);
  if (!manual) await until(() => finished);
  await delay(300);
}
try {
  await until(() => ready && frames > 0);
  if (process.argv.includes("--voice")) {
    const dir = mkdtempSync(tmpdir() + "/rc-");
    const path = dir + "/voice.wav";
    exec("say", [
      "-o",
      path,
      "--file-format=WAVE",
      "--data-format=LEI16@16000",
      "Click the date filter.",
    ]);
    const pcm = exec("ffmpeg", [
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
    ]);
    rmSync(dir, { recursive: true });
    send(Message.Listen);
    await until(() => status === "Listening");
    const audio = Buffer.concat([pcm, Buffer.alloc(112000)]);
    for (let i = 0; i < audio.length && !finished; i += 1600) {
      socket.send(audio.subarray(i, i + 1600));
      await delay(50);
    }
    await until(() => finished);
    send(Message.Stop);
    await delay(400);
  } else await next({ x: 0.86, y: 0.16 });
  await next({ x: 0.86, y: 0.32 });
  assert.equal(state().range, "Last month");
  await next({ x: 0.22, y: 0.35 });
  send(Message.Keyboard, { key: Key.SelectAll });
  send(Message.Keyboard, { text: "Acme" });
  send(Message.Keyboard, { key: Key.Enter });
  await until(() => state().submitted === "Acme");
  assert.equal(state().submitted, "Acme");
  if (process.argv.includes("--vision")) {
    await next("Move to Account 02", false);
    assert(state().hover);
    await next("Double click Account 03", false);
    assert(state().double > 0);
    await next("Scroll down in the account list", false);
  } else await next({ x: 0.3, y: 0.62, steps: 3 });
  assert(state().scroll > 0);
  if (process.argv.includes("--vision"))
    await next(
      "Drag the white circular handle to the right endpoint of the horizontal goal line",
      false,
    );
  else await next({ x: 0.625, y: 0.77, to: { x: 0.875, y: 0.77 } });
  assert(state().drag > 280);
  console.log("Verified", frames, "frames", state());
} finally {
  socket.close();
}

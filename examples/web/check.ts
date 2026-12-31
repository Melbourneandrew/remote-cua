import { Key } from "@remote-cua/server";
import { parseMessage } from "screen-relay/protocol";
import WebSocket from "ws";
import { setTimeout as delay } from "node:timers/promises";
import { execFileSync as exec } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { Message } from "./shared.js";
import assert from "node:assert/strict";
const url = "http://127.0.0.1:" + (process.env.LIVE_PORT ?? 8741);
const socket = new WebSocket(url.replace("http", "ws") + "/session", {
  origin: url,
});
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
  console.log(Message[msg.type], msg.data);
});
async function until(fn: () => boolean) {
  for (let i = 0; i < 160; i++) {
    if (fn()) return;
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
  if (process.argv.includes("--native")) {
    send(Message.Native);
    await until(() => sequence > 0);
  }
  if (process.argv.includes("--search")) {
    if (process.argv.includes("--voice")) {
      send(Message.Listen);
      await until(() => status === "Listening");
      await speak("Search accounts for Fieldwork.");
      send(Message.Stop);
      await until(() => off);
    } else await next(Message.Command, "Search accounts for field.work.");
    await delay(300);
    assert.deepEqual(state().matches, ["Fieldwork"]);
    console.log("Verified Fieldwork as the only result");
  } else {
    if (process.argv.includes("--voice")) {
      send(Message.Listen);
      await until(() => status === "Listening");
      await speak("Select last month.");
      assert.equal(state().range, "Last month");
      send(Message.Interrupt);
      await next(Message.Manual, { x: 0.68, y: 0.065 });
      assert.equal(state().range, "Last week");
      assert(!off);
      await speak("Select last month.");
      assert.equal(state().range, "Last month");
      await speak("Select last month.");
      assert.equal(state().range, "Last month");
      assert(!off);
      send(Message.Stop);
      await until(() => off);
    } else await next(Message.Manual, { x: 0.79, y: 0.065 });
    assert.equal(state().range, "Last month");
    const vision = process.argv.includes("--vision");
    if (vision) {
      await next(Message.Command, "Click All regions");
      await next(Message.Command, "Select Europe");
      assert.equal(state().region, "Europe");
    }
    await next(Message.Manual, { x: 0.3, y: 0.8, steps: 3 });
    assert(state().scroll > 0);
    await next(Message.Manual, { x: 0.82, y: 0.59 });
    send(Message.Keyboard, { text: "Acme" });
    send(Message.Keyboard, { key: Key.Enter });
    await until(() => state().submitted === "Acme");
    assert.equal(state().submitted, "Acme");
    console.log("Verified", state());
  }
} finally {
  socket.close();
}

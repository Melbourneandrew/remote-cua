import { integerPointPrompt } from "../../packages/models/vercel-gateway/src/point-prompt.js";
import { execFileSync as exec } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { createClient } from "screen-relay";
import { InputKind } from "remote-cua";
import { cerebras, ReasoningEffort } from "@remote-cua/cerebras";
import { gatewaySession } from "@remote-cua/vercel-gateway";
import { writeFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const guest = (...args: string[]) =>
  exec("docker", ["exec", "rcua-experiment", ...args]).toString();
const token = guest("screen-relay", "status", "--show-token").match(
  /^Token\s+(\S+)/m,
)?.[1];
assert(token);
const desktop = createClient({ url: "http://127.0.0.1:8743", token });
const step = () => Number(guest("cat", "/tmp/report-step"));
const commands = [
  "Click the date filter.",
  "Click last month.",
  "Click Europe.",
  "Click by revenue.",
];
const replay = process.argv.includes("--replay");
const vision = replay
  ? undefined
  : cerebras({
      apiKey: process.env.CEREBRAS_API_KEY!,
      system: integerPointPrompt,
      reasoningEffort: ReasoningEffort.Minimal,
      maxCompletionTokens: 512,
    });
async function listen(text: string, frame: number) {
  const { speech } = gatewaySession({
    apiKey: process.env.REMOTE_CUA_FREE_GATEWAY_KEY!,
  });
  const dir = mkdtempSync(tmpdir() + "/speech-");
  const path = dir + "/audio.wav";
  exec("say", [
    "-o",
    path,
    "--file-format=WAVE",
    "--data-format=LEI16@16000",
    text,
  ]);
  const wav = readFileSync(path);
  rmSync(dir, { recursive: true });
  const pcm = Buffer.concat([
    exec(
      "ffmpeg",
      [
        "-loglevel",
        "error",
        "-i",
        "pipe:0",
        "-f",
        "s16le",
        "-ar",
        "16000",
        "-ac",
        "1",
        "pipe:1",
      ],
      { input: wav },
    ),
    Buffer.alloc(96000),
  ]);
  const stt = await speech.open(AbortSignal.timeout(10000), () => frame);
  try {
    let done = false;
    const final = stt.commands[Symbol.asyncIterator]()
      .next()
      .finally(() => {
        done = true;
      });
    final.catch(() => {});
    for (let i = 0; !done && i < pcm.length; i += 1600) {
      stt.send({
        kind: InputKind.Audio,
        at: performance.now(),
        pcm16mono16k: pcm.subarray(i, i + 1600),
      });
      await wait(50);
    }
    const result = await final;
    assert(!result.done);
    return result.value.text;
  } finally {
    await stt.close();
  }
}
const record = process.argv.includes("--record");
const frames = [];
const output = "experiments/cursor/fixture/";
assert(!(replay && record));
const recorded = replay
  ? JSON.parse(readFileSync(output + "frames.json", "utf8"))
  : undefined;
if (record || replay) assert.equal(step(), 0);
for (let i = step(); i < commands.length; i++) {
  const png = await desktop.screenshot();
  if (record) writeFileSync(output + i + ".png", png);
  if (replay) {
    const { x, y } = recorded[i];
    await desktop.click(x, y);
    await wait(350);
    assert.equal(step(), i + 1);
    console.log("Replayed state", i + 1);
    continue;
  }
  assert(vision);
  const jpeg = exec(
    "ffmpeg",
    ["-loglevel", "error", "-i", "pipe:0", "-f", "mjpeg", "pipe:1"],
    { input: png },
  );
  const instruction = commands[i];
  assert(instruction);
  const command = process.argv.includes("--text")
    ? instruction
    : await listen(instruction, i);
  console.log("Command", command);
  const at = performance.now();
  const point = await vision.predict(
    command,
    { kind: InputKind.Screen, at, frameId: i, jpeg },
    AbortSignal.timeout(10000),
  );
  console.log("Prediction", point, Math.round(performance.now() - at), "ms");
  assert(point);
  frames.push({ command, ...point });
  assert(Buffer.from(png).equals(await desktop.screenshot()), "Changed screen");
  await desktop.click(point.x, point.y);
  await wait(350);
  assert.equal(step(), i + 1);
  console.log("Verified state", i + 1);
  if (i + 1 < commands.length) await wait(4200);
}
if (record) {
  writeFileSync(output + "4.png", await desktop.screenshot());
  writeFileSync(output + "frames.json", JSON.stringify(frames, null, 2));
}

import { integerPointPrompt } from "../../packages/models/vercel-gateway/src/point-prompt.js";
import { cerebras, ReasoningEffort, Model } from "@remote-cua/cerebras";
import { fixture } from "./fixture.js";
import { VisionRoute } from "@remote-cua/vercel-gateway";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import type { Screen } from "remote-cua";
let retryAfter = 0;
let nextStart = 0;
const live = process.argv.includes("--live");
const key = process.env.CEREBRAS_API_KEY;
if (live && !key) throw Error("Requires verified trial credentials");
const predictor = live
  ? cerebras({
      apiKey: key!,
      async request(url, init) {
        const response = await fetch(url, init);
        if (response.status === 429) {
          const header = response.headers.get("retry-after");
          const ms =
            header && Number.isFinite(Number(header))
              ? Number(header) * 1000
              : Date.parse(header ?? "") - Date.now();
          retryAfter = Math.max(5000, ms || 61000);
        }
        return response;
      },
      model: Model.Inkling2Small,
      system: integerPointPrompt,
      reasoningEffort: ReasoningEffort.Minimal,
      maxCompletionTokens: 512,
    })
  : undefined;
const rows = readFileSync(new URL("./grid.jsonl", import.meta.url), "utf8")
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line))
  .filter((row) => row.visionRoute === VisionRoute.Inkling);
assert.equal(rows.length, 8);
// Only retry the synthetic experiment. Never replay input on a live desktop.
async function measure(command: string, screen: Screen) {
  if (!predictor) throw Error("Missing trial credentials");
  const queued = performance.now();
  for (let attempt = 1; ; attempt++) {
    await wait(Math.max(0, nextStart - performance.now()));
    const start = performance.now();
    nextStart = start + 5100;
    retryAfter = 0;
    try {
      const point = await predictor.predict(
        command,
        screen,
        AbortSignal.timeout(15000),
      );
      return {
        point,
        ms: Math.round(performance.now() - start),
        attempt,
        waitAndRetryMs: Math.round(start - queued),
      };
    } catch (error) {
      if (!retryAfter || attempt >= 3 || retryAfter > 120000) throw error;
      console.error("Rate limited. Waiting", retryAfter, "ms");
      nextStart = performance.now() + retryAfter;
    }
  }
}
const offset = Number(
  process.argv.find((a) => a.startsWith("--offset="))?.split("=")[1] ?? 0,
);
assert(Number.isInteger(offset) && offset >= 0 && offset <= rows.length);
for (const [
  i,
  { command, x, y, size, ms: gatewayMs, point: reference, passed },
] of rows.entries()) {
  const { screen, hit } = fixture(size, x, y);
  assert.equal(hit(reference), passed);
  if (!live || i < offset) continue;
  const result = await measure(command, screen);
  console.log(
    JSON.stringify({
      command,
      x,
      y,
      size,
      ...result,
      passed: hit(result.point),
      gatewayMs,
    }),
  );
}
if (!live) console.log("Verified eight matched fixtures offline.");
else {
  const { screen } = fixture(800, 0.18, 0.75);
  for (const command of [
    "Click the orange square.",
    "Do not click anything.",
  ]) {
    const result = await measure(command, screen);
    console.log(
      JSON.stringify({ command, ...result, passed: result.point === null }),
    );
  }
}

import { fixture } from "./fixture.js";
import assert from "node:assert/strict";
import { gatewaySession, VisionRoute } from "@remote-cua/vercel-gateway";
const { hit } = fixture(800, 0.18, 0.75);
assert(hit({ x: 0.18, y: 0.75 }));
assert(!hit({ x: 0.75, y: 0.18 }));
assert(!hit(null));

const cerebras = process.argv.includes("--cerebras");
const routes = cerebras
  ? [VisionRoute.CerebrasQwen]
  : process.argv.includes("--mini")
    ? [VisionRoute.InklingMini]
    : [VisionRoute.InklingMini, VisionRoute.Inkling];
const commands = [
  "Click the green square.",
  "Click the orange square.",
  "Do not click anything.",
] as const;
if (process.argv.includes("--live")) {
  const apiKey = cerebras
    ? process.env.REMOTE_CUA_PAID_GATEWAY_KEY
    : process.env.REMOTE_CUA_FREE_GATEWAY_KEY;
  if (!apiKey)
    throw Error(
      "Supply a verified Gateway credential for the selected billing tier",
    );
  const cases = process.argv.includes("--grid")
    ? [800, 1000].flatMap((size) =>
        (
          [
            [0.18, 0.75],
            [0.82, 0.23],
            [0.16, 0.2],
            [0.78, 0.84],
          ] as const
        ).map(([x, y]) => ({ size, x, y, command: commands[0] })),
      )
    : commands.map((command) => ({ size: 800, x: 0.18, y: 0.75, command }));
  const startAt = Number(
    process.argv.find((arg) => arg.startsWith("--offset="))?.split("=")[1] ?? 0,
  );
  assert(Number.isInteger(startAt) && startAt >= 0 && startAt < cases.length);
  for (const [i, { size, x, y, command }] of cases.entries()) {
    if (i < startAt) continue;
    const { screen, hit } = fixture(size, x, y);
    for (const visionRoute of i % 2 ? [...routes].reverse() : routes) {
      let provider: string | undefined;
      const { vision } = gatewaySession({
        apiKey,
        visionRoute,
        onProvider: (name) => {
          provider = name;
        },
      });
      const start = performance.now();
      try {
        const point = await vision.predict(
          command,
          screen,
          AbortSignal.timeout(15000),
        );
        const ms = Math.round(performance.now() - start);
        const passed = command === commands[0] ? hit(point) : point === null;
        console.log(
          JSON.stringify({
            visionRoute,
            provider,
            command,
            size,
            x,
            y,
            ms,
            point,
            passed,
          }),
        );
        if (!passed) process.exitCode = 1;
      } catch (error) {
        console.log(
          JSON.stringify({
            visionRoute,
            size,
            x,
            y,
            command,
            ms: Math.round(performance.now() - start),
            error: error instanceof Error ? error.name : String(error),
            passed: false,
          }),
        );
        if (cerebras) process.exit(1);
        if (error instanceof Error && /RateLimit/.test(error.name))
          process.exit(1);
        process.exitCode = 1;
      }
    }
  }
} else console.log("Offline JPEG and hit checks passed. No requests sent.");

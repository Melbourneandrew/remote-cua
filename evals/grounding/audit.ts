import { fixture } from "./fixture.js";
import assert from "node:assert/strict";
import { gatewaySession, VisionRoute } from "@remote-cua/vercel-gateway";
const apiKey = process.env.REMOTE_CUA_FREE_GATEWAY_KEY;
if (!apiKey || !process.argv.includes("--live"))
  throw Error("Requires verified free credentials and --live");
const original = globalThis.fetch;
for (const [width, height] of [
  [800, 800],
  [1280, 720],
] as const)
  for (const [x, y] of [
    [0.18, 0.75],
    [0.82, 0.23],
    [0.16, 0.2],
    [0.78, 0.84],
  ] as const) {
    const { screen, hit } = fixture(width, x, y, height);
    let raw: { x: number; y: number } | undefined;
    globalThis.fetch = async (url, init) => {
      const body = init?.body;
      assert(typeof body === "string");
      if (!body.includes(Buffer.from(screen.jpeg).toString("base64")))
        throw Error("JPEG did not match serialized request");
      const res = await original(url, init);
      if (res.ok) {
        const data = await res.clone().json();
        raw = JSON.parse(
          data.content.find((p: { text?: string }) =>
            p.text?.trim().startsWith("{"),
          ).text,
        );
      }
      return res;
    };
    try {
      const { vision } = gatewaySession({
        apiKey,
        visionRoute: VisionRoute.InklingMini,
      });
      const point = await vision.predict(
        "Click the green square.",
        screen,
        AbortSignal.timeout(15000),
      );
      assert(raw);
      assert.deepEqual(point, { x: raw.x, y: raw.y });
      console.log(
        JSON.stringify({ width, height, x, y, raw, point, hit: hit(point) }),
      );
    } finally {
      globalThis.fetch = original;
    }
  }

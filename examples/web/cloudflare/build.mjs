import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
const read = (p) => JSON.parse(readFileSync(p, "utf8")).dependencies;
const app = read("package.json");
const model = read("../../packages/models/vercel-gateway/package.json");
const dependencies = {
  ai: model.ai,
  zod: model.zod,
  ...Object.fromEntries(
    ["ws", "sharp", "screen-relay", "pino"].map((k) => [k, app[k]]),
  ),
};
const dir = ".output/controller";
mkdirSync(dir, { recursive: true });
copyFileSync("cloudflare/Controller.Dockerfile", dir + "/Dockerfile");
writeFileSync(
  dir + "/package.json",
  JSON.stringify({ private: true, type: "module", dependencies }),
);
await build({
  entryPoints: ["cloudflare/controller.mjs"],
  outfile: dir + "/index.js",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  external: Object.keys(dependencies),
});

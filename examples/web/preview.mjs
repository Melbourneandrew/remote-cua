import { execFileSync } from "node:child_process";
import { build } from "esbuild";
import { mkdirSync, readFileSync, copyFileSync, writeFileSync } from "node:fs";

const output = ".output/preview";
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const write = (path, data) =>
  writeFileSync(output + "/" + path, JSON.stringify(data, null, 2));
mkdirSync(output + "/public", { recursive: true });
for (const path of [
  "public/index.html",
  "public/viewer.js",
  "public/pcm.js",
  "public/desktop.svg",
])
  copyFileSync(path, output + "/" + path);
const files = [
  "desktop/launch.sh",
  "desktop/install.sh",
  "desktop/notes.html",
  "desktop/inbox.html",
  "desktop/report.html",
  "desktop/panel.xml",
];
const deps = read("package.json").dependencies;
const gateway = read(
  "../../packages/models/vercel-gateway/package.json",
).dependencies;
const dependencies = {
  ...Object.fromEntries(
    ["sharp", "ws", "screen-relay", "@vercel/sandbox", "pino"].map((name) => [
      name,
      deps[name],
    ]),
  ),
  ai: gateway.ai,
  zod: gateway.zod,
};
let snapshot = null;
if (process.env.DESKTOP_SNAPSHOT) {
  const { Snapshot } = await import("@vercel/sandbox");
  const id = process.env.DESKTOP_SNAPSHOT;
  const image = await Snapshot.get({ snapshotId: id });
  snapshot = {
    id,
    refreshAfter: image.expiresAt?.getTime() ?? Number.MAX_SAFE_INTEGER,
  };
} else if (
  process.env.VERCEL_ENV === "production" &&
  (process.env.DEMO_PASSWORD || process.env.REMOTE_CUA_VERCEL_AUTH === "1")
) {
  console.log("Preparing the shared Chrome image");
  const id = execFileSync(process.execPath, ["prepare-snapshot.mjs"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 260000,
  }).trim();
  if (!/^snap_[a-zA-Z0-9_-]+$/.test(id)) throw Error("Snapshot ID missing");
  snapshot = { id, refreshAfter: Date.now() + 6 * 86400000 };
  console.log("Chrome image ready");
}
await build({
  entryPoints: ["api/session.ts"],
  outfile: output + "/api/session.js",
  platform: "node",
  target: "node24",
  format: "esm",
  bundle: true,
  define: {
    DESKTOP_IMAGE: JSON.stringify(snapshot),
    GUEST_FILES: JSON.stringify(
      Object.fromEntries(
        files.map((path) => [path.split("/")[1], readFileSync(path, "base64")]),
      ),
    ),
  },
  external: Object.keys(dependencies),
});
const config = read("vercel.json");
config.buildCommand = "node --check api/session.js";
config.functions = { "api/session.js": { maxDuration: 300 } };
write("vercel.json", config);
write("package.json", { type: "module", private: true, dependencies });

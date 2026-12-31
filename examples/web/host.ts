import { localKeys } from "./local-env.js";
import { start } from "./connection.js";
import { createServer } from "node:http";
import { Desktops, launchDesktop, newDesktop } from "./desktops.js";
import { dockerDesktop } from "./provider.js";
import { connectCloud, removeCloud } from "./cloud.js";
import { createComputer } from "remote-cua";
import { readFileSync } from "node:fs";
import { WebSocketServer } from "ws";
import { buildSync } from "esbuild";
const port = Number(process.env.LIVE_PORT ?? 8741);
const host = "127.0.0.1:" + port;
const cloud = process.argv.includes("--vercel");
async function launchCloud() {
  const name = "rc-" + crypto.randomUUID();
  try {
    return {
      desktop: await connectCloud(name),
      close: () => removeCloud(name),
    };
  } catch (err) {
    await removeCloud(name).catch(() => {});
    throw err;
  }
}
const lease = cloud
  ? await launchCloud()
  : await createComputer({
      sandbox: process.argv.includes("--local")
        ? newDesktop(process.env.LIVE_IMAGE ?? "remote-cua-web")
        : dockerDesktop(
            process.env.LIVE_CONTAINER,
            Number(process.env.LIVE_RELAY_PORT ?? 8743),
          ),
    });
const desktops = new Desktops(lease, cloud ? launchCloud : launchDesktop);
async function shutdown() {
  for (const ws of wss.clients) ws.terminate();
  server.close();
  await desktops.close();
}
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => void shutdown());
if (cloud) setTimeout(() => void shutdown(), 570000).unref();
const [viewerBundle] = buildSync({
  entryPoints: ["viewer.ts"],
  bundle: true,
  write: false,
  format: "esm",
}).outputFiles;
if (!viewerBundle) throw Error("Viewer build produced no output");
const bundle = viewerBundle.contents;
const server = createServer((req, res) => {
  const path = req.url ?? "";
  if (req.headers.host !== host) {
    res.writeHead(403).end();
    return;
  }
  if (path === "/desktops" && req.method === "GET") {
    res
      .writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      })
      .end(JSON.stringify(desktops.list()));
    return;
  }
  if (
    req.method === "POST" &&
    req.headers.origin === "http://" + host &&
    req.headers["x-desktop"] === "1"
  ) {
    const remove = /^\/desktops\/(\d+)\/close$/.exec(path);
    if (remove || path === "/desktops") {
      const id = Number(remove?.[1]);
      const task = remove
        ? occupied.has(id)
          ? Promise.resolve(false)
          : desktops.remove(id)
        : desktops.add();
      void task
        .then((result) =>
          res.writeHead(result ? 200 : 409).end(JSON.stringify(result)),
        )
        .catch(() => res.writeHead(503).end());
      return;
    }
  }
  if (
    req.method !== "GET" ||
    !["/", "/viewer.js", "/pcm.js", "/desktop.svg"].includes(path)
  ) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, {
    "Content-Type":
      req.url === "/"
        ? "text/html; charset=utf-8"
        : path === "/desktop.svg"
          ? "image/svg+xml"
          : "text/javascript",
    "Cache-Control": "no-store",
    "Content-Security-Policy":
      "default-src 'self'; connect-src 'self' ws://" +
      host +
      "; style-src 'unsafe-inline'; img-src 'self' blob:; frame-ancestors 'none'",
  });
  res.end(
    req.url === "/viewer.js"
      ? bundle
      : readFileSync(
          req.url === "/"
            ? "index.html"
            : path === "/desktop.svg"
              ? "public/desktop.svg"
              : "pcm.js",
        ),
  );
});
const wss = new WebSocketServer({ noServer: true, maxPayload: 65536 });
const occupied = new Set<number>();
server.on("upgrade", (req, socket, head) => {
  const id =
    req.url === "/session"
      ? 1
      : Number(/^\/session\/(\d+)$/.exec(req.url ?? "")?.[1]);
  const endpoint = desktops.get(id);
  if (
    !endpoint ||
    occupied.has(id) ||
    req.headers.host !== host ||
    req.headers.origin !== "http://" + host
  ) {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    occupied.add(id);
    ws.on("error", () => ws.terminate());
    ws.once("close", () => {
      occupied.delete(id);
    });
    Promise.resolve()
      .then(() => start(ws, endpoint, id, cloud, localKeys()))
      .catch(() => ws.close(1011));
  });
});
server.listen(port, "127.0.0.1", () => console.log("http://" + host));

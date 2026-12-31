import { createServer, type IncomingMessage } from "node:http";
import { randomUUID } from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";
import { start } from "../connection.js";
import { connectCloud, desktopName, removeCloud } from "../cloud.js";
import { Message } from "../shared.js";

import { authorized, login } from "../access.js";
function directory(req: IncomingMessage) {
  const match = req.headers.cookie?.match(
    /(?:^|; )__Host-rc=([0-9a-f]{32})\.([1-4]{1,4})(?:;|$)/,
  );
  return {
    session: match?.[1] ?? randomUUID().replaceAll("-", ""),
    ids: Array.from(new Set((match?.[2] ?? "1").split("").map(Number))),
  };
}
function route(req: IncomingMessage) {
  const u = new URL(req.url ?? "/", "https://localhost");
  return u.searchParams.get("route") ?? u.pathname.slice(1);
}
const server = createServer((req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (route(req) === "login") {
    void login(req, res).catch(() => res.writeHead(400).end());
    return;
  }
  if (!authorized(req)) {
    res.writeHead(401).end();
    return;
  }
  const path = route(req);
  const { session, ids } = directory(req);

  function reply(value: unknown) {
    res.setHeader(
      "Set-Cookie",
      "__Host-rc=" +
        session +
        "." +
        ids.join("") +
        "; Secure; HttpOnly; Path=/; SameSite=Strict",
    );
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(value));
  }
  if (req.method === "GET" && path === "desktops")
    return reply({ ids, canCreate: ids.length < 4 });
  if (req.method === "POST" && req.headers["x-desktop"] === "1") {
    const free = [1, 2, 3, 4].find((id) => !ids.includes(id));
    if (path === "desktops" && free) {
      ids.push(free);
      return reply(free);
    }
    const id = Number(/^desktops\/([1-4])\/close$/.exec(path)?.[1]);
    if (ids.includes(id) && ids.length > 1) {
      void removeCloud(desktopName(session, id))
        .then(() => {
          ids.splice(ids.indexOf(id), 1);
          reply(true);
        })
        .catch(() => res.writeHead(503).end());
      return;
    }
  }
  res.writeHead(409).end();
});
const sockets = new WebSocketServer({ noServer: true, maxPayload: 65536 });
server.on("upgrade", (req, socket, head) => {
  const { session, ids } = directory(req);
  const id = Number(/^session\/([1-4])$/.exec(route(req))?.[1]);
  if (
    !authorized(req) ||
    !ids.includes(id) ||
    !req.headers.cookie?.includes("__Host-rc=" + session + ".")
  ) {
    socket.destroy();
    return;
  }
  sockets.handleUpgrade(req, socket, head, (ws) => {
    ws.on("error", () => ws.terminate());
    ws.send(
      JSON.stringify({ type: Message.Status, data: "Starting desktop…" }),
    );
    void connectCloud(desktopName(session, id))
      .then((endpoint) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        return start(ws, endpoint, id, true, {
          gateway: process.env.AI_GATEWAY_API_KEY,
          cerebras: process.env.CEREBRAS_API_KEY,
        });
      })
      .catch((error: unknown) => {
        console.error(
          "Desktop session failed",
          error instanceof Error
            ? [
                error.name,
                error.message
                  .replace(/[A-Za-z0-9_=-]{18,}/g, "[redacted]")
                  .slice(0, 150),
              ]
            : "unknown",
        );
        ws.close(1011);
      });
  });
});
export default server;

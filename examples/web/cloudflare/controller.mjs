import { createServer, request } from "node:http";
import { WebSocketServer } from "ws";
import { start } from "../connection.js";
import { Message } from "../shared.js";

// The relay SDK permits HTTP only on loopback. This private host is bound
// to the paired guest by the controller's Durable Object outbound intercept.
const relay = createServer((req, res) => {
  const upstream = request(
    "http://relay.internal" + req.url,
    { method: req.method, headers: { ...req.headers, host: "relay.internal" } },
    (result) => {
      res.writeHead(result.statusCode, {
        "content-type":
          result.headers["content-type"] ?? "application/octet-stream",
      });
      result.pipe(res);
    },
  );
  upstream.on("error", () => res.destroy());
  req.pipe(upstream);
});
relay.on("upgrade", (req, socket, head) => {
  const upstream = request("http://relay.internal" + req.url, {
    headers: { ...req.headers, host: "relay.internal" },
  });
  upstream.on("error", () => socket.destroy());
  upstream.on("response", (res) => {
    res.resume();
    socket.destroy();
  });
  upstream.on("upgrade", (res, remote, pending) => {
    remote.on("error", () => socket.destroy());
    socket.on("error", () => remote.destroy());
    const headers = Object.entries(res.headers).map(
      ([key, value]) => key + ": " + value,
    );
    socket.write(
      ["HTTP/1.1 101 Switching Protocols", ...headers, "", ""].join("\r\n"),
    );
    socket.write(pending);
    remote.write(head);
    socket.pipe(remote).pipe(socket);
  });
  upstream.end();
});
relay.listen(9090, "127.0.0.1");

const app = createServer((req, res) => res.end("ok"));
const sockets = new WebSocketServer({ server: app, maxPayload: 65536 });
sockets.on("connection", (ws, req) => {
  ws.on("error", () => ws.terminate());
  ws.send(JSON.stringify({ type: Message.Status, data: "Starting desktop…" }));
  void (async () => {
    const res = await fetch("http://relay.internal/token");
    if (!res.ok) throw Error("Guest startup failed");
    const token = (await res.text()).trim();
    if (!/^[a-f0-9]{64}$/.test(token)) throw Error("Relay unavailable");
    await start(
      ws,
      { url: "http://127.0.0.1:9090", token },
      Number(req.url.split("/").pop()),
      true,
      { gateway: process.env.AI_GATEWAY_API_KEY },
    );
  })().catch((e) => {
    console.error("Connection failed", e.name);
    ws.close(
      1011,
      String(e.name) + " " + (e.code ?? "") + " " + (e.status ?? ""),
    );
  });
});
app.listen(8080, "0.0.0.0");

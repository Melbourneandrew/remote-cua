import assert from "node:assert/strict";
import WebSocket from "ws";
import { Message } from "../shared.ts";

// Run against your own deployment. A successful check boots a billable
// desktop and sends the synthetic starting screen to the configured model.
const origin = new URL(process.argv[2]).origin;
assert(origin.startsWith("https://") && process.env.DEMO_PASSWORD);
let cookie = "";
async function call(path, body, expected = 200, source = origin) {
  const response = await fetch(origin + path, {
    method: body === undefined ? "GET" : "POST",
    redirect: "error",
    headers: { Origin: source, "X-Desktop": "1", Cookie: cookie },
    body,
  });
  assert.equal(
    response.status,
    expected,
    path + " returned " + response.status,
  );
  cookie = response.headers.get("set-cookie")?.split(";")[0] ?? cookie;
  if (expected === 200) return response.json();
}
await call("/desktops", undefined, 401);
await call("/login", "invalid", 401);
await call("/login", process.env.DEMO_PASSWORD, 204);
assert.deepEqual(await call("/desktops"), { ids: [1], canCreate: true });
await call("/desktops", "", 401, "https://untrusted.example");
assert.equal(await call("/desktops", ""), 2);
assert.deepEqual((await call("/desktops")).ids, [1, 2]);
console.log("Login, cross-origin checks and desktop creation passed");
try {
  await new Promise((resolve, reject) => {
    const socket = new WebSocket(
      origin.replace("https://", "wss://") + "/session/2",
      { origin, headers: { Cookie: cookie } },
    );
    const timer = setTimeout(() => socket.terminate(), 90000);
    socket.on("close", (code, reason) => {
      clearTimeout(timer);
      reject(
        Error("Desktop socket closed " + code + " " + reason.toString("utf8")),
      );
    });
    socket.on("error", reject);
    let sent = false,
      done = false;
    socket.on("message", (data, binary) => {
      if (binary) {
        if (!sent) {
          console.log("Received desktop image", data.length);
          sent = true;
          socket.send(
            JSON.stringify({
              type: Message.Command,
              data: "Click the Review notes tab",
            }),
          );
        }
        if (done) {
          resolve();
          socket.close();
        }
        return;
      }
      if (!Buffer.isBuffer(data)) return;
      const message = JSON.parse(data.toString("utf8"));
      if (message.type === Message.Ready) {
        console.log("Desktop ready", message.data);
        if (!message.data.voice || !message.data.vision) socket.close();
      }
      if (message.type === Message.Status) {
        console.log("Agent status", message.data);
        done = message.data === "Agent marked the task complete";
      }
    });
  });
} finally {
  await call("/desktops/2/close", "");
  assert.deepEqual((await call("/desktops")).ids, [1]);
  console.log("Released the test desktop");
}

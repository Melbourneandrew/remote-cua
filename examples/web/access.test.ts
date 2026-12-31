import { createServer } from "node:http";
import { once } from "node:events";
import assert from "node:assert/strict";
import test from "node:test";
import { authorized, login } from "./access.js";

test("hosted login requires same origin, a password and a signed cookie", async (t) => {
  const previous = process.env.DEMO_PASSWORD;
  process.env.DEMO_PASSWORD = crypto.randomUUID();
  const server = createServer((req, res) => {
    if (req.url === "/login") {
      void login(req, res);
      return;
    }
    res.writeHead(authorized(req) ? 200 : 401).end();
  });
  t.after(() => {
    server.close();
    if (previous === undefined) delete process.env.DEMO_PASSWORD;
    else process.env.DEMO_PASSWORD = previous;
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  const url = "http://127.0.0.1:" + address.port;
  const origin = url.replace("http:", "https:");
  const signIn = (password: string, source = origin) =>
    fetch(url + "/login", {
      method: "POST",
      headers: { origin: source, "X-Desktop": "1" },
      body: password,
    });
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await signIn("wrong")).status, 401);
  assert.equal(
    (await signIn(process.env.DEMO_PASSWORD, "https://other.example")).status,
    403,
  );
  const r = await signIn(process.env.DEMO_PASSWORD);
  assert.equal(r.status, 204);
  const cookie = r.headers.get("set-cookie")!.split(";")[0]!;
  assert.equal((await fetch(url, { headers: { cookie } })).status, 200);
  assert.equal(
    (await fetch(url, { headers: { cookie: cookie + "0" } })).status,
    401,
  );
});

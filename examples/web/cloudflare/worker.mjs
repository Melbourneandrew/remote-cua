import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";

const timeout = 600000;
const deny = () => new Response(null, { status: 401 });
const success = () => new Response(null, { status: 204 });

// Private outbound intercept. The guest has no route on the public Worker.
export class Relay extends WorkerEntrypoint {
  fetch(request) {
    return this.env.DESKTOP.getByName(this.ctx.props.id).fetch(request);
  }
}
export class Desktop extends DurableObject {
  async stop() {
    if (this.ctx.container.running) await this.ctx.container.destroy();
  }
  async fetch(request) {
    const guest = this.ctx.container;
    const path = new URL(request.url);
    if (path.pathname === "/token") {
      if (!guest.running) {
        guest.start({
          image: guest.images.base,
          instance: "standard-1",
          enableInternet: true,
          env: { DESKTOP_ORIGIN: "https://desktop.internal" },
        });
      }
      await guest.setInactivityTimeout(timeout);
      const cmd = await guest.exec([
        "sh",
        "-ec",
        "export DISPLAY=:0 XAUTHORITY=/home/node/.local/state/screen-relay/default/Xauthority; for i in $(seq 1 60); do if xwininfo -root -tree 2>/dev/null | grep -qi ' - Chromium' && test -s /home/node/.local/state/screen-relay/default/token; then cat /home/node/.local/state/screen-relay/default/token; exit 0; fi; sleep 1; done; exit 1",
      ]);
      const out = await cmd.output();
      if (out.exitCode) throw Error("Chromium did not start");
      return new Response(out.stdout);
    }
    if (!guest.running) return deny();
    path.protocol = "http:";
    path.host = "desktop.internal";
    const forwarded = new Request(path, request);
    forwarded.headers.set("Host", "desktop.internal");
    const result = await guest.getTcpPort(8080).fetch(forwarded);
    if (result.status >= 400)
      console.warn("Relay HTTP " + result.status + " " + path.pathname);
    return result;
  }
}

export class Controller extends DurableObject {
  async stop() {
    if (this.ctx.container.running) await this.ctx.container.destroy();
    await this.env.DESKTOP.getByName(this.ctx.id.toString()).stop();
  }
  async fetch(request) {
    const controller = this.ctx.container;
    if (!controller.running) {
      await controller.interceptOutboundHttp(
        "relay.internal",
        this.ctx.exports.Relay({ props: { id: this.ctx.id.toString() } }),
      );
      controller.start({
        image: controller.images.base,
        instance: "lite",
        enableInternet: true,
        env: { AI_GATEWAY_API_KEY: this.env.AI_GATEWAY_API_KEY },
      });
    }
    await controller.setInactivityTimeout(timeout);
    const port = controller.getTcpPort(8080);
    for (let i = 0; i < 80; i++) {
      try {
        const response = await port.fetch("http://container/health", {
          signal: AbortSignal.timeout(1000),
        });
        await response.body?.cancel();
        if (response.ok) break;
      } catch {}
      await scheduler.wait(250);
    }
    const req = new Request(
      "http://container" + new URL(request.url).pathname,
      request,
    );
    for (const key of ["cookie", "host", "authorization"])
      req.headers.delete(key);
    return port.fetch(req);
  }
}
const encode = (t) => new TextEncoder().encode(t);
async function equal(a, b) {
  const hash = (s) => crypto.subtle.digest("SHA-256", encode(s));
  return crypto.subtle.timingSafeEqual(await hash(a), await hash(b));
}
export default {
  async fetch(request, env) {
    if (!env.DEMO_PASSWORD || !env.AI_GATEWAY_API_KEY)
      return new Response("Missing demo credentials", { status: 503 });
    const { origin, pathname } = new URL(request.url);
    const post = request.method === "POST";
    const upgrade = request.headers.get("upgrade") === "websocket";
    if ((post || upgrade) && request.headers.get("Origin") !== origin)
      return deny();
    if (post && request.headers.get("X-Desktop") !== "1") return deny();
    const key = await crypto.subtle.importKey(
      "raw",
      encode(env.DEMO_PASSWORD),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const sign = async (s) =>
      btoa(
        String.fromCharCode(
          ...new Uint8Array(await crypto.subtle.sign("HMAC", key, encode(s))),
        ),
      );
    async function reply(session, ids, value) {
      const data = session + "." + ids.join("") + "." + (Date.now() + 86400000);
      const cookie =
        "__Host-demo=" +
        data +
        "." +
        (await sign(data)) +
        "; HttpOnly; Secure; Path=/; SameSite=Strict; Max-Age=86400";
      const response = value === undefined ? success() : Response.json(value);
      response.headers.set("Set-Cookie", cookie);
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
    if (post && pathname === "/login") {
      if (
        Number(request.headers.get("Content-Length")) > 1024 ||
        !(await equal(await request.text(), env.DEMO_PASSWORD))
      )
        return deny();
      return reply(crypto.randomUUID(), [1]);
    }
    const cookie = request.headers
      .get("Cookie")
      ?.match(
        /(?:^|; )__Host-demo=([\da-f-]{36})\.([1-4]{1,4})\.(\d+)\.([^;]+)/,
      );
    if (
      !cookie ||
      Number(cookie[3]) <= Date.now() ||
      !(await equal(await sign(cookie.slice(1, 4).join(".")), cookie[4]))
    )
      return deny();
    const ids = cookie[2].split("").map(Number);
    const session = cookie[1];
    const get = (id) => env.CONTROLLER.getByName(session + "-" + id);
    if (pathname === "/desktops") {
      const free = [1, 2, 3, 4].find((id) => !ids.includes(id));
      if (!post)
        return Response.json(
          { ids, canCreate: !!free },
          { headers: { "Cache-Control": "no-store" } },
        );
      if (free) return reply(session, [...ids, free], free);
    }
    const close = Number(/^\/desktops\/([1-4])\/close$/.exec(pathname)?.[1]);
    if (post && ids.includes(close) && ids.length > 1) {
      await get(close).stop();
      return reply(
        session,
        ids.filter((i) => i !== close),
        true,
      );
    }
    const id = Number(/^\/session\/([1-4])$/.exec(pathname)?.[1]);
    if (upgrade && ids.includes(id)) return get(id).fetch(request);
    return new Response(null, { status: 404 });
  },
};

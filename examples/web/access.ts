import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
function signature(password: string, value: string) {
  return createHmac("sha256", password).update(value).digest("hex");
}
export function authorized(req: IncomingMessage) {
  const host = req.headers.host;
  if (
    !host ||
    ((req.method !== "GET" || req.headers.upgrade || req.headers.origin) &&
      req.headers.origin !== "https://" + host)
  )
    return false;
  // Requires project-wide Vercel Authentication, including production domains.
  if (
    process.env.VERCEL === "1" &&
    process.env.VERCEL_ENV === "production" &&
    process.env.REMOTE_CUA_VERCEL_AUTH === "1"
  )
    return true;
  const password = process.env.DEMO_PASSWORD;
  if (!password)
    return (
      process.env.VERCEL_ENV === "preview" &&
      process.env.REMOTE_CUA_PREVIEW === "1" &&
      host === process.env.VERCEL_URL
    );
  const match = req.headers.cookie?.match(
    /(?:^|; )__Host-access=([a-f0-9-]{36})\.(\d+)\.([a-f0-9]{64})(?:;|$)/,
  );
  return (
    !!match &&
    Number(match[2]) > Date.now() &&
    timingSafeEqual(
      Buffer.from(match[3]!),
      Buffer.from(signature(password, match[1] + "." + match[2])),
    )
  );
}
export async function login(req: IncomingMessage, res: ServerResponse) {
  const password = process.env.DEMO_PASSWORD;
  if (
    !password ||
    req.method !== "POST" ||
    req.headers.origin !== "https://" + req.headers.host ||
    req.headers["x-desktop"] !== "1"
  )
    return res.writeHead(403).end();
  let input = "";
  req.setEncoding("utf8");
  for await (const chunk of req) {
    input += chunk;
    if (input.length > 1024) return res.writeHead(413).end();
  }
  if (
    !timingSafeEqual(
      Buffer.from(signature(password, input)),
      Buffer.from(signature(password, password)),
    )
  )
    return res.writeHead(401).end();
  const value = randomUUID() + "." + (Date.now() + 86400000);
  res.setHeader(
    "Set-Cookie",
    "__Host-access=" +
      value +
      "." +
      signature(password, value) +
      "; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=86400",
  );
  return res.writeHead(204).end();
}

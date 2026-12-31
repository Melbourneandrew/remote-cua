import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

// Read on each viewer connection so saving a key only needs a page refresh.
export function localKeys(
  local = new URL("./.env.local", import.meta.url),
  root = new URL("../../.env.local", import.meta.url),
) {
  const file = existsSync(local) ? local : root;
  const env = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
  return {
    gateway:
      process.env.AI_GATEWAY_API_KEY?.trim() ||
      env.AI_GATEWAY_API_KEY?.trim() ||
      process.env.REMOTE_CUA_FREE_GATEWAY_KEY?.trim(),
    cerebras:
      process.env.CEREBRAS_API_KEY?.trim() || env.CEREBRAS_API_KEY?.trim(),
  };
}

import { Sandbox } from "@vercel/sandbox";
import type { Sandbox as Lease } from "remote-cua";

// A compute lease only. The caller configures the image and relay separately.
export function vercel(...args: [] | [Sandbox]): Lease<Sandbox> {
  if (args.length && typeof args[0]?.runCommand !== "function")
    throw new TypeError("Expected an existing Vercel Sandbox");
  return {
    async acquire(signal) {
      signal.throwIfAborted();
      const desktop = args.length
        ? args[0]
        : await Sandbox.create({ timeout: 300_000, signal });
      return {
        desktop,
        async release() {
          if (!args.length) await desktop.stop();
        },
      };
    },
  };
}

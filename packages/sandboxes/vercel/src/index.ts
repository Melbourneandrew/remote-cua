import { Sandbox } from "@vercel/sandbox";
import { defineSandbox } from "remote-cua";

export function vercelProvider(
  options: Parameters<typeof Sandbox.create>[0] = {},
) {
  return defineSandbox<Sandbox>({
    accepts: (v): v is Sandbox =>
      typeof (v as Sandbox)?.runCommand === "function",
    create: (signal) =>
      Sandbox.create({ timeout: 300_000, ...options, signal }),
    async destroy(machine) {
      await machine.stop();
    },
  });
}
export const vercel = vercelProvider();

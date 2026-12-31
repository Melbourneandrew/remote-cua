import { Sandbox } from "@vercel/sandbox";
import { defineSandbox } from "remote-cua";

/** Build a Vercel adapter with custom creation options. New machines default to a five-minute timeout. Options apply only when creating a machine. */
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
/** Call `vercel()` to provision a billable sandbox or `vercel(existing)` to borrow one. Closing the lease stops only a machine created by the adapter. */
export const vercel = vercelProvider();

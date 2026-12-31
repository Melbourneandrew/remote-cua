import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as wait } from "node:timers/promises";
import { createComputer, defineSandbox, withSetup } from "remote-cua";
import { parseToken, type Endpoint } from "./provider.js";

const run = promisify(execFile);
async function docker(...args: string[]) {
  const { stdout } = await run("docker", args, { timeout: 20000 });
  return stdout.trim();
}

// Only launch the local demo image. The browser cannot supply image names,
// launch flags, filesystem mounts, ports or relay credentials.
export function dockerDesktop(image: string) {
  const provider = defineSandbox<string>({
    accepts: (id): id is string =>
      typeof id === "string" && /^[0-9a-f]{64}$/.test(id),
    create: () =>
      docker(
        "run",
        "--pull=never",
        "--rm",
        "-d",
        "--shm-size=512m",
        "--security-opt",
        "seccomp=" +
          fileURLToPath(
            new URL(
              "./desktop/playwright/seccomp_profile.json",
              import.meta.url,
            ),
          ),
        "-p",
        "127.0.0.1::8080",
        image,
      ),
    async destroy(id) {
      await docker("rm", "-f", id);
    },
  });
  return withSetup(provider(), async (id, signal) => {
    const address = await docker("port", id, "8080/tcp");
    const port = Number(/^127\.0\.0\.1:(\d+)$/.exec(address)?.[1]);
    if (!port) throw Error("Missing local desktop port");

    for (let attempt = 0; attempt < 40; attempt++) {
      signal.throwIfAborted();
      const status = await docker(
        "exec",
        id,
        "screen-relay",
        "status",
        "--show-token",
      ).catch(() => "");
      if (status.includes("ready")) {
        const endpoint = {
          url: "http://127.0.0.1:" + port,
          token: parseToken(status),
        };
        const launch = (...cmd: string[]) =>
          docker(
            "exec",
            "-d",
            "-e",
            "DISPLAY=:0",
            "-e",
            "XAUTHORITY=/home/node/.local/state/screen-relay/default/Xauthority",
            id,
            ...cmd,
          );
        return { id, endpoint, launch };
      }
      await wait(200, undefined, { signal });
    }
    throw Error("Desktop did not start");
  });
}

type Lease = { desktop: Endpoint; close(): Promise<void> };
export class Desktops {
  private readonly leases: Map<number, Lease>;
  private serial = 1;
  private pending = false;
  private readonly lifetime = new AbortController();
  constructor(
    primary: Lease,
    private readonly launch?: (signal: AbortSignal) => Promise<Lease>,
  ) {
    this.leases = new Map([[1, primary]]);
  }
  get(id: number) {
    return this.leases.get(id)?.desktop;
  }
  list() {
    return {
      ids: [...this.leases.keys()],
      canCreate: !!this.launch && this.leases.size < 4 && !this.pending,
    };
  }
  async add() {
    if (!this.launch || !this.list().canCreate || this.lifetime.signal.aborted)
      return;
    this.pending = true;
    try {
      const lease = await this.launch(this.lifetime.signal);
      if (this.lifetime.signal.aborted) {
        await lease.close();
        return;
      }
      const id = ++this.serial;
      this.leases.set(id, lease);
      return id;
    } finally {
      this.pending = false;
    }
  }
  async remove(id: number) {
    const lease = this.leases.get(id);
    if (!lease || this.leases.size === 1) return false;
    this.leases.delete(id);
    try {
      await lease.close();
    } catch (error) {
      this.leases.set(id, lease);
      throw error;
    }
    return true;
  }
  async close() {
    this.lifetime.abort();
    await Promise.all([...this.leases.values()].map((lease) => lease.close()));
  }
}
export function launchDesktop(signal = new AbortController().signal) {
  const sandbox = withSetup(
    dockerDesktop(process.env.LIVE_IMAGE ?? "remote-cua-web"),
    async ({ endpoint, launch }) => {
      await launch("sh", "/opt/web/launch.sh");
      return endpoint;
    },
  );
  return createComputer({ sandbox, signal });
}

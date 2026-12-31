import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { defineSandbox, withSetup } from "remote-cua";
import { vercelProvider } from "@remote-cua/vercel-sandbox";

export type Endpoint = { url: string; token: string; binaryAuth?: boolean };
export function parseToken(status: string) {
  const token = status.match(/^Token\s+([a-z0-9_-]{64})/im)?.[1];
  if (!token) throw Error("Missing screen-relay host token");
  return token;
}
export function dockerDesktop(name = "rcua-live", port = 8743) {
  const docker = defineSandbox<string>({
    accepts: (v): v is string => typeof v === "string" && /^\w[-\w]*$/.test(v),
    async create() {
      throw Error("Run examples/web/start.sh first");
    },
    async destroy() {},
  });
  return withSetup(docker(name), async (name) => ({
    url: "http://127.0.0.1:" + port,
    token: parseToken(
      execFileSync(
        "docker",
        ["exec", name, "screen-relay", "status", "--show-token"],
        { encoding: "utf8" },
      ),
    ),
  }));
}
export function instrumentedFixture() {
  const {
    VERCEL_TOKEN: token,
    VERCEL_TEAM_ID: teamId,
    VERCEL_PROJECT_ID: projectId,
  } = process.env;
  if (process.env.VERCEL !== "1" && (!token || !teamId || !projectId))
    throw Error("Set explicit Vercel project, team and token");
  const vm = vercelProvider({
    ...(process.env.VERCEL === "1"
      ? {}
      : { token: token!, teamId: teamId!, projectId: projectId! }),
    ports: [8080],
    image: "vercel-labs/screen-relay/sandbox-desktop:latest",
    timeout: 600000,
  });
  return withSetup(vm(), async (machine, signal) => {
    const url = machine.domain(8080);
    async function run(cmd: string, args: string[]) {
      signal.throwIfAborted();
      const result = await machine.runCommand({ cmd, args });
      if (result.exitCode !== 0)
        throw Error(
          "Guest setup failed at " + cmd + " (" + result.exitCode + ")",
        );
      return result.stdout();
    }
    console.log("Starting remote screen-relay");
    await run("screen-relay", [
      "up",
      "-d",
      "--bind",
      "0.0.0.0",
      "--public",
      url,
    ]);
    const status = await run("screen-relay", ["status", "--show-token"]);
    const display = status.match(/^Display\s+(:\d+)/m)?.[1];
    if (!display) throw Error("No X display");
    const relayToken = parseToken(status);
    await run("sh", [
      "-ec",
      "python3 -c 'import tkinter' || (sudo apt-get update -qq && sudo apt-get install -y python3-tk)",
    ]);
    await machine.writeFiles([
      {
        path: "/tmp/desktop.py",
        content: readFileSync(new URL("./desktop.py", import.meta.url)),
      },
    ]);
    await machine.runCommand({
      cmd: "sh",
      args: [
        "-c",
        'export XAUTHORITY="$HOME/.local/state/screen-relay/default/Xauthority"; exec python3 /tmp/desktop.py',
      ],
      env: { DISPLAY: display },
      detached: true,
    });
    await run("sh", [
      "-ec",
      "for i in 1 2 3 4 5; do test -f /tmp/rc-state && exit 0; sleep 1; done; exit 1",
    ]);
    return {
      url,
      token: relayToken,
      readFixture: async () =>
        JSON.parse(await run("cat", ["/tmp/rc-state"])) as { range: string },
    };
  });
}

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Sandbox } from "@vercel/sandbox";
import type { Endpoint } from "./provider.js";
import { parseToken } from "./provider.js";

// Embed guest assets in the deployed function. tsx reads them directly for local development.
declare const DESKTOP_IMAGE: { id: string; refreshAfter: number } | null;
declare const GUEST_FILES: Record<string, string> | undefined;
function guestFile(file: string) {
  return typeof GUEST_FILES === "undefined"
    ? readFileSync(join(process.cwd(), "desktop", file))
    : Buffer.from(GUEST_FILES[file]!, "base64");
}
export function desktopName(session: string, id: number) {
  return "rc-" + session + "-" + id;
}

export async function connectCloud(name: string): Promise<Endpoint> {
  const snapshotId =
    process.env.DESKTOP_SNAPSHOT ||
    (typeof DESKTOP_IMAGE !== "undefined" &&
    DESKTOP_IMAGE &&
    Date.now() < DESKTOP_IMAGE.refreshAfter
      ? DESKTOP_IMAGE.id
      : undefined);

  const acquire = () =>
    Sandbox.getOrCreate({
      resume: false,
      name,
      ...(snapshotId
        ? { source: { type: "snapshot" as const, snapshotId } }
        : { image: "vercel-labs/screen-relay/sandbox-desktop:latest" }),
      ports: [8080],
      persistent: false,
      timeout: 600000,
    });
  let machine = await acquire();
  // An expired ephemeral VM leaves its name behind without a resumable disk.
  if (!machine.persistent && machine.status === "stopped") {
    await machine.delete();
    machine = await acquire();
  }
  const url = machine.domain(8080);
  const run = async (cmd: string, args: string[], stage = cmd) => {
    const result = await machine.runCommand({ cmd, args });
    if (result.exitCode)
      throw Error(
        "Desktop setup failed at " + stage + " (exit " + result.exitCode + ")",
      );
    return result.stdout();
  };
  if (
    (await machine.runCommand({ cmd: "test", args: ["-f", "/tmp/rc-ready"] }))
      .exitCode !== 0
  ) {
    await machine.writeFiles(
      ["launch.sh", "report.html", "notes.html", "inbox.html", "panel.xml"].map(
        (file) => ({
          path: "/tmp/web/" + file,
          content: guestFile(file),
        }),
      ),
    );
    // A refresh can arrive while the previous function is still installing
    // Chrome. Serialize setup in the VM and reuse an already running relay.
    await run(
      "flock",
      [
        "-o",
        "/tmp/rc-setup.lock",
        "sh",
        "-ec",
        `command -v google-chrome >/dev/null || (
${guestFile("install.sh").toString("utf8")}
)
if ! screen-relay status 2>/dev/null | grep -q '^State *ready'; then
  sudo cp /tmp/web/panel.xml /etc/xdg/xfce4/panel/default.xml
  SCREEN_RELAY_RESOLUTION=1600x1200 GTK_THEME=Adwaita:dark screen-relay up -d --bind 0.0.0.0 --public "$1"
fi`,
        "setup",
        url,
      ],
      "browser and relay setup",
    );
    const display = (await run("screen-relay", ["status"])).match(
      /^Display\s+(:\d+)/m,
    )?.[1];
    if (!display) throw Error("No X display");
    await machine.runCommand({
      cmd: "flock",
      args: [
        "-n",
        "-o",
        "/tmp/rc-browser.lock",
        "sh",
        "-ec",
        'if test -f /tmp/rc-ready; then exit 0; fi; export XAUTHORITY="$HOME/.local/state/screen-relay/default/Xauthority"; exec sh /tmp/web/launch.sh',
      ],
      env: {
        DISPLAY: display,
        BROWSER_BIN: "google-chrome",
        BROWSER_SCALE: "1.5",
        GTK_THEME: "Adwaita:dark",
      },
      detached: true,
    });
    await run(
      "sh",
      [
        "-ec",
        "for i in 1 2 3 4 5 6 7 8; do if pgrep -x chrome >/dev/null && curl -fsS http://127.0.0.1:8081/report.html >/dev/null; then touch /tmp/rc-ready; exit 0; fi; sleep 1; done; exit 1",
      ],
      "browser readiness",
    );
  }
  return {
    url,
    binaryAuth: true,
    token: parseToken(await run("screen-relay", ["status", "--show-token"])),
  };
}
export async function removeCloud(name: string) {
  const vm = await Sandbox.get({ name });
  await vm.delete();
}

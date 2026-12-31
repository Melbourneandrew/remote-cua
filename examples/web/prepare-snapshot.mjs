import { readFileSync } from "node:fs";
import { Sandbox } from "@vercel/sandbox";

// Bake only the browser into the image. Start a fresh relay and profile per VM.
const machine = await Sandbox.create({
  image: "vercel-labs/screen-relay/sandbox-desktop:latest",
  persistent: false,
  timeout: 300000,
});
try {
  const install = await machine.runCommand({
    cmd: "sh",
    args: [
      "-ec",
      readFileSync(new URL("./desktop/install.sh", import.meta.url), "utf8"),
    ],
  });
  if (install.exitCode !== 0) throw Error(await install.stderr());
  const snapshot = await machine.snapshot({ expiration: 7 * 24 * 3600000 });
  console.log(snapshot.snapshotId);
} catch (error) {
  await machine.stop().catch(() => {});
  throw error;
}

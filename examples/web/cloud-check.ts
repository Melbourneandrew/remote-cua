import { createComputer } from "remote-cua";
import { instrumentedFixture } from "./provider.js";
import { openDesktop } from "./transport.js";
import { ActionKind } from "@remote-cua/server";
import { setTimeout as wait } from "node:timers/promises";
async function check() {
  const vm = await createComputer({ sandbox: instrumentedFixture() });
  try {
    const desktop = await openDesktop(vm.desktop, true);
    const caps = await desktop.capabilities();
    console.log("Remote capture", desktop.surface, "RTC", caps.rtc);
    let before = await desktop.screenshot();
    for (const x of [0.905, 0.79]) {
      await desktop.dispatch(
        { kind: ActionKind.Click, at: { x, y: 0.065 } },
        AbortSignal.timeout(5000),
        () => {},
      );
      await wait(400);
      const next = await desktop.screenshot();
      if (Buffer.from(before).equals(next)) throw Error("No screen change");
      console.log("Screen changed after click");
      before = next;
    }
    if ((await vm.desktop.readFixture()).range !== "Last month")
      throw Error("Unexpected date range after remote clicks");
    console.log("Verified Last month in guest state");
    desktop.close();
  } finally {
    await vm.close();
    console.log("Released remote sandbox");
  }
}
check().catch((e) => {
  console.error(
    String(e.message)
      .replace(/[A-Za-z0-9_=-]{22,}/g, "[redacted]")
      .slice(0, 190),
  );
  process.exitCode = 1;
});

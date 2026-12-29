import { execFileSync } from "node:child_process";
import { createClient } from "screen-relay";
import { setTimeout as delay } from "node:timers/promises";
const guest = (...args) =>
  execFileSync("docker", ["exec", "rcua-live", ...args]).toString();
const token = guest("screen-relay", "status", "--show-token").match(
  /^Token\s+(\S+)/m,
)[1];
const client = createClient({ url: "http://127.0.0.1:8743", token });
console.log("RTC:", (await client.capabilities()).rtc);
for (let i = 0; i < 5; i++) {
  const start = performance.now();
  await client.screenshot();
  console.log(Math.round(performance.now() - start));
}
await client.click(0.86, 0.16);
await delay(140);
await client.click(0.86, 0.32);
await client.click(0.22, 0.35);
await client.type("Acme");
await client.key("Enter");
await client.move(0.3, 0.62);
await client.scroll(0.3, 0.62, { dy: 3 });
await delay(200);
await client.click(0.3, 0.62);
await client.click(0.3, 0.62);
const start = { x: 0.625, y: 0.77, button: 1 };
await client.input([
  { ...start, type: "buttonDown" },
  ...Array.from({ length: 10 }, (_, i) => ({
    type: "pointerMove",
    x: start.x + 0.025 * (i + 1),
    y: start.y,
    buttons: 1,
  })),
  { ...start, type: "buttonUp", x: 0.875 },
]);
await delay(150);
console.log(guest("cat", "/tmp/rc-state"));

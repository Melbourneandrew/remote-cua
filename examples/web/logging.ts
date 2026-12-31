import { randomUUID } from "node:crypto";
import { appendFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pino from "pino";
import type { Screen } from "remote-cua";
import type { LoggingOptions } from "@remote-cua/server";

export function desktopLogging(
  desktopId: number,
  width: number,
  height: number,
  capture = process.env.REMOTE_CUA_TRACE === "1",
): LoggingOptions {
  const sessionId = randomUUID();
  const context = { desktopId, sessionId, width, height };
  if (!capture) return { logger: pino().child(context) };
  const dir = mkdtempSync(
    join(tmpdir(), "remote-cua-desktop-" + desktopId + "-"),
  );
  const path = join(dir, "conversation.jsonl");
  console.info("Private desktop trace", path);
  const logger = pino(
    {
      serializers: {
        screen({ frameId, jpeg }: Screen) {
          const name = frameId + ".jpg";
          writeFileSync(join(dir, name), jpeg, { mode: 0o600 });
          return name;
        },
      },
    },
    {
      write(line: string) {
        appendFileSync(path, line, { mode: 0o600 });
      },
    },
  ).child(context);
  return { logger, logContent: true };
}

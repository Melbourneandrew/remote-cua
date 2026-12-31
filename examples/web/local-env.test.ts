import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { localKeys } from "./local-env.js";

test("reload local Gateway credentials without overwriting shell values", () => {
  const dir = mkdtempSync(join(tmpdir(), "remote-cua-env-"));
  const file = pathToFileURL(join(dir, ".env.local"));
  const root = pathToFileURL(join(dir, "root.env.local"));
  const key = process.env.AI_GATEWAY_API_KEY;
  try {
    delete process.env.AI_GATEWAY_API_KEY;
    assert.doesNotThrow(() => localKeys(file, root));
    writeFileSync(root, "AI_GATEWAY_API_KEY=legacy");
    assert.equal(localKeys(file, root).gateway, "legacy");
    writeFileSync(file, "AI_GATEWAY_API_KEY=first");
    assert.equal(localKeys(file, root).gateway, "first");
    writeFileSync(file, "AI_GATEWAY_API_KEY=second");
    assert.equal(localKeys(file, root).gateway, "second");
    process.env.AI_GATEWAY_API_KEY = "shell";
    assert.equal(localKeys(file, root).gateway, "shell");
  } finally {
    if (key === undefined) delete process.env.AI_GATEWAY_API_KEY;
    else process.env.AI_GATEWAY_API_KEY = key;
    rmSync(dir, { recursive: true });
  }
});

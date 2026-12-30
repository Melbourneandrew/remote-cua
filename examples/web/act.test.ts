import assert from "node:assert/strict";
import test from "node:test";
import { cerebras } from "@remote-cua/cerebras";
import {
  ActionKind,
  Delivery,
  FrameSource,
  openDesktopSession,
} from "@remote-cua/server";

test("one native act per decision, automatic observation and an append-only session", async () => {
  const requests: string[] = [];
  const inputs: ActionKind[] = [];
  const model = cerebras({
    apiKey: "mock",
    request: async (_, init) => {
      assert(typeof init?.body === "string");
      requests.push(init.body);
      const step = requests.length;
      assert.ok(step <= 3);
      const args =
        step === 1
          ? { action: "fill", x: 100, y: 400, text: "Acme" }
          : { action: "done" };
      return Response.json({
        choices: [
          {
            message: {
              role: "assistant",
              tool_calls: [
                {
                  id: "c" + step,
                  type: "function",
                  function: { name: "act", arguments: JSON.stringify(args) },
                },
              ],
            },
          },
        ],
      });
    },
  });
  const session = openDesktopSession({
    frames: new FrameSource(async () => Uint8Array.of(inputs.length)),
    model,
    dispatch: async (action) => {
      inputs.push(action.kind);
    },
    onError: assert.fail,
  });
  try {
    assert.equal(
      await session.command("Fill the search field with Acme"),
      Delivery.Completed,
    );
    assert.deepEqual(inputs, [
      ActionKind.Click,
      ActionKind.Key,
      ActionKind.Type,
    ]);
    assert.equal(requests.length, 2);
    assert.equal(
      await session.command("Is it already filled?"),
      Delivery.Completed,
    );
    const [first, second, third] = requests.map((s) => JSON.parse(s));
    assert.equal(first.tools.length, 1);
    assert.equal(first.tools[0].function.name, "act");
    assert.deepEqual(first.tools[0].function.parameters.required, ["action"]);
    assert.equal(first.tools[0].function.parameters.properties.more, undefined);
    assert.deepEqual(second.messages.slice(0, 2), first.messages);
    assert.deepEqual(third.messages.slice(0, 4), second.messages);
    assert.deepEqual(second.tools, first.tools);
    assert.equal(second.messages[3].tool_call_id, "c1");
    assert.equal(
      second.messages[3].content[1].image_url.url,
      "data:image/jpeg;base64,Aw==",
    );
    assert.equal(third.messages[5].tool_call_id, "c2");
    assert.equal(third.messages[6].content[0].text, "Is it already filled?");
  } finally {
    await session.close();
  }
});

import sharp from "sharp";
import { inklingDesktop } from "./inkling.js";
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
    for (const body of requests) {
      assert.equal(body.match(/image\/jpeg;base64,/g)?.length, 1);
    }
    assert.deepEqual(second.messages[0], first.messages[0]);
    assert.equal(second.messages[1].content, first.messages[1].content[0].text);
    assert.deepEqual(third.messages.slice(0, 3), second.messages.slice(0, 3));
    assert.deepEqual(third.messages[3], {
      ...second.messages[3],
      content: second.messages[3].content[0].text,
    });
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

test("Inkling sees the full desktop on the tool grid without changing the viewer frame", async () => {
  const source = await sharp({
    create: { width: 1280, height: 960, channels: 3, background: "black" },
  })
    .composite([
      {
        input: Buffer.from(
          '<svg width="1280" height="960"><rect x="1152" y="192" width="128" height="96" fill="white"/></svg>',
        ),
      },
    ])
    .jpeg()
    .toBuffer();
  const frames = new FrameSource(async () => source);
  const original = await frames.read();
  const model = inklingDesktop({
    async propose({ screen }) {
      const { data, info } = await sharp(screen.jpeg)
        .greyscale()
        .raw()
        .toBuffer({ resolveWithObject: true });
      assert.equal(info.width, 1000);
      assert.equal(info.height, 1000);
      assert.ok(data[250 * 1000 + 950]! > 240);
      assert.ok(data[180 * 1000 + 950]! < 10);
      assert.ok(data[250 * 1000 + 880]! < 10);
      return { action: "done" };
    },
  });
  const session = openDesktopSession({
    frames,
    model,
    dispatch: async () => assert.fail(),
    onError: assert.fail,
  });
  try {
    assert.equal(await session.command("Inspect"), Delivery.Completed);
    assert.equal(original.jpeg, source);
    assert.equal((await frames.read()).jpeg, source);
  } finally {
    await session.close();
  }
});

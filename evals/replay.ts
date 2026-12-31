import assert from "node:assert/strict";
import { mock } from "node:test";

// Only replace the provider response. The demo still captures and sends each screen.
export function replayReport() {
  const actions = [
    { action: "click", x: 793, y: 64 },
    { action: "click", x: 520, y: 64 },
    { action: "click", x: 520, y: 211 },
    { action: "done" },
  ];
  let step = 0;
  const fetch = globalThis.fetch;
  mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url !== "https://api.cerebras.ai/v1/chat/completions")
      return fetch(url, init);
    assert(typeof init.body === "string");
    const { messages, tools } = JSON.parse(init.body);
    assert.equal(tools[0].function.name, "act");
    assert.equal(init.body.match(/data:image\/jpeg;base64,/g)?.length, 1);
    assert.match(JSON.stringify(messages.at(-1)), /data:image\/jpeg;base64,/);
    if (step) assert.equal(messages.at(-1).tool_call_id, "step" + step);
    const args = actions[step++];
    assert(args);
    return Response.json({
      choices: [
        {
          message: {
            role: "assistant",
            tool_calls: [
              {
                id: "step" + step,
                type: "function",
                function: { name: "act", arguments: JSON.stringify(args) },
              },
            ],
          },
        },
      ],
    });
  });
  return () => assert.equal(step, actions.length);
}

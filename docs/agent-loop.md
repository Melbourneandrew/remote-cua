# One desktop tool and a conversation

Keep the existing controller. It already owns input ordering, interruption and frame capture. A second agent runtime would duplicate that work. Keep a stable system prompt, describe gestures in one `act` tool and append each assistant call and matching tool result to the conversation. The controller supplies the next screenshot automatically. The model never needs to click just to see the screen.

## Precedents

- [Freefall Live](https://github.com/walidboulanouar/freefall/blob/fa158a33c32015ba89e0bc81e23e38678ca09824/src/freefall/live/agent.py#L54-L64) groups gestures under `act`. Its [resolver](https://github.com/walidboulanouar/freefall/blob/fa158a33c32015ba89e0bc81e23e38678ca09824/src/freefall/live/resolve.py#L1-L11) locates named targets. Here the model supplies coordinates directly.
- Pi [appends tool results](https://github.com/badlogic/pi-mono/blob/6549fef836a13f6e9e8a073761c809616e5dd19a/packages/agent/src/agent-loop.ts#L267-L296) and [prepares the model input separately](https://github.com/badlogic/pi-mono/blob/6549fef836a13f6e9e8a073761c809616e5dd19a/packages/agent/src/agent-loop.ts#L399-L404). This lets an adapter omit old images from a request while preserving the sequence of actions and receipts.
- Effect v4 separates [Chat history](https://github.com/Effect-TS/effect-smol/blob/3a1128c7684e04d34d9f541f77adaac38a513056/packages/effect/src/unstable/ai/Chat.ts#L1-L9) from [Toolkit validation and execution](https://github.com/Effect-TS/effect-smol/blob/3a1128c7684e04d34d9f541f77adaac38a513056/packages/effect/src/unstable/ai/Toolkit.ts#L1-L11). An Effect host can use that pattern without requiring every consumer to install Effect.

## What counts as an image

[Cerebras counts images per request](https://inference-docs.cerebras.ai/capabilities/image-inputs). Inkling accepts images in user and tool messages. On shared inference, the published limits are two images on trial and ten on pay as you go. The entire request also has a 10 MiB payload limit. Check the organization's limits for overrides.

The initial screenshot and nine tool screenshots fill a ten-image request. On the next step, omit the oldest image from the outgoing copy and keep the corresponding message text. A run can continue beyond ten steps. Keep each assistant response intact and pair its call ID with the matching tool result.

[Prompt caching](https://inference-docs.cerebras.ai/capabilities/prompt-caching) depends on an exact shared prefix. Stable instructions and tool definitions help. Dropping an old image changes the prefix at that point, so cache reuse beyond it is uncertain.

## How close is this to Skydive?

[OpenAI describes continuous observation](https://openai.com/index/meet-skydive/) during desktop actions. [Independent client analysis](https://github.com/ramitbuilds/OpenSkydive/blob/1be394819f53693a6f982275ba86314ddcdc4bcd/docs/REVERSE_ENGINEERING.md#L184-L227) describes a desktop command channel. Neither establishes the model’s private tool schema. The public [OpenAI computer tool](https://developers.openai.com/api/docs/guides/tools-computer-use) provides a closer documented example of a call followed by a screenshot result. Our model receives snapshots at decision time. The human viewer receives the continuous stream.

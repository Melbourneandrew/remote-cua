> Design notes and historical experiments. See [current architecture](architecture.md) for implementation status.

# A silent session on Vercel

Start with one trusted session per desktop. The standalone demo creates the sandbox. Factory supplies a lease for an existing one. Both hosts authenticate the user, subscribe to proposals, validate and dispatch input, and release their own leases. The browser watches screen-relay directly. Keep keys, the microphone and desktop video out of the sandbox's agent process. The sandbox still hosts the display being captured.

## What to borrow

| Reference | Implementation decision |
| --- | --- |
| [screen-relay](https://github.com/vercel-labs/screen-relay) | Send video straight to the viewer. Keep control separate and bind each proposed click to the observed desktop revision. |
| [Vercel Labs Next.js WebSocket chat](https://github.com/vercel-labs/nextjs-websocket-chat-app/blob/main/app/api/ws/route.ts) | Authenticate before upgrade and clean up on close or error. A local socket registry handles one instance only. |
| [Vercel Labs Hono presence](https://github.com/vercel-labs/hono-websockets-presence) | Use socket lifetime for ephemeral presence. Keep exclusive desktop ownership in an external store with an atomic generation check at the input dispatcher. |
| [Vercel Labs AI SDK WebSocket demo](https://github.com/vercel-labs/ai-sdk-openai-websocket/blob/main/apps/demo/app/api/chat-ws/route.ts) | Scope an outbound provider connection to the request and close it on completion. A browser POST can coexist with an upstream WebSocket. |
| [LiveKit Skydive demo](https://github.com/livekit/skydive-demo) | Separate speech detection and visual grounding. Benchmark the direct coordinate path before adding a second inference step. |

## Transport choice

For the first server adapter, use one authenticated [Function WebSocket](https://vercel.com/docs/functions/websockets) for PCM, interruption and cursor updates. The host sees the latest frame revision at transcript finalization. Close upstream streams on disconnect. The function has a finite lifetime. On disconnect, invalidate control immediately, reconnect with jittered backoff, authenticate again, claim a fresh generation and acquire fresh pixels before accepting a command. Never retry an old click. The SDK provides session logic only. The route, durable lease and input dispatcher are host responsibilities.

If the extra audio hop dominates, compare [direct Gateway streaming STT](https://vercel.com/docs/ai-gateway/modalities/speech-to-text) with a short-lived browser token minted on the server. Treat returned text as untrusted user input. Bind the command to a host-issued revision and reject stale requests. Keep native interaction providers on their own audio and video streams.

## First benchmark

Check [free tier eligibility](https://vercel.com/docs/ai-gateway/pricing) and balance on the selected team first. Use a synthetic spoken command, an 800 × 800 screen, a missing target and a negative instruction. Record speech end, final transcript, prediction, validation and relay acknowledgement separately. Compare [Inkling 2 Small](https://ai-gateway.vercel.sh/v1/models/thinkingmachines/inkling-2-small/endpoints) against [Qwen on Cerebras](https://ai-gateway.vercel.sh/v1/models/alibaba/qwen3.8-27b/endpoints) only if eligible. Log the serving provider. Changing model and provider together measures the combination. A successful point prediction establishes neither a latency guarantee nor spontaneous action after a silent visual change.

## Historical benchmarks

The [original coordinate benchmarks](https://github.com/Melbourneandrew/remote-cua/blob/6a2dd16bfcfc777b1fa3dd05b2cd4e4d1e7e5ee2/docs/vercel-precedents.md#free-credit-comparison) compared models using a separate click predictor. Their timings exclude the desktop session. Use the [desktop evals](content/docs/experiments.mdx) to test the current agent.

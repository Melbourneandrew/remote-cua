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

## Free-credit comparison

The [Gateway free-credit filter](https://vercel.com/ai-gateway/models?freeTier=true) showed both Inkling 2 Mini and Small eligible. Qwen 3.8 27B was excluded. The remaining Cerebras option, GPT-OSS 120B, accepts text only. Recheck eligibility before running. Run `pnpm exec tsx evals/grounding/compare.ts` to verify the fixture offline. With an already verified free-only workspace and a scoped REMOTE_CUA_FREE_GATEWAY_KEY, --live issues six synthetic predictions. The script cannot enforce account billing. It measures complete visual predictions, excluding transcription and relay. One positive and two negative controls per route are a smoke test only.

### Live comparison

Run the comparison with `--live --grid` for 16 predictions. The [raw results](../evals/grounding/grid.jsonl) record both models on four positions per size. The target is always 120 pixels wide. The harness interleaves models and times the entire call through validated coordinates. The two sizes ran sequentially. Route choice, load and warming could affect latency.

| Side length | Mini hits | Mini median | Small hits | Small median |
| --- | --- | --- | --- | --- |
| 800 px | 2/4 | 567 ms | 4/4 | 963 ms |
| 1000 px | 4/4 | 790 ms | 4/4 | 977 ms |

Medians include misses. In a separate 800 px smoke test both abstained on an absent orange target and an explicit instruction to do nothing. Neither test includes audio or real input dispatch.

The first baseline run stopped when Small returned an unexpected object. One Gateway route subsequently warned about unsupported schema enforcement. Keep local output validation. The measured run specified the JSON fields in the prompt and requested no reasoning for Mini and minimal reasoning for Small. Mini's misses resembled pixel coordinates on the 800 px image. At 1000 px, normalized units and pixels coincide, so those hits cannot distinguish the conventions. Test rectangular screens and smaller controls before enabling input.

### Coordinate audit and Mini fix

The offline test replays all 16 logged decisions against actual green pixels after decoding the JPEG. All scores agreed. The live probe checked the base64 JPEG in the outgoing request and compared the raw response to the SDK output. On a target centered at pixel (656, 184) of an 800 px square, Mini returned (655, 177). Applying the requested 0–1000 convention placed it at pixel (524, 142). See the [two reproduced misses](../evals/grounding/integers.jsonl).

Mini now uses decimal fractions in [0, 1] with a strict range check. The [live audit](../evals/grounding/fractions.jsonl) covered four positions each on 800 × 800 and 1280 × 720 screens. All eight points landed on the 120 px targets. This still leaves small UI controls untested. Run experiments/audit.ts from the gateway package with --live and a verified free key to repeat. The initial grid remains a record of the old contract.

[Cerebras supports images](https://inference-docs.cerebras.ai/capabilities/image-inputs) on its shared Inkling 2 Small and Qwen 3.8 27B endpoints. Gateway currently lists Cerebras for Qwen but excludes Qwen from free credit. No paid requests were made.

The [timed Mini retest](../evals/grounding/mini-retest.jsonl) hit 8/8 grid targets at a median 742.5 ms. The final two grid cases and three smoke checks were rerun after rate limiting. Timings exclude that wait. Both negative controls abstained.

### Paid Qwen 3.8 27B experiment

[44 predictions](../evals/grounding/cerebras.jsonl) through Gateway with only Cerebras enabled. The first batch lacked provider labels because the logger looked in the wrong field. After switching to routing.finalProvider, every subsequent row confirmed Cerebras. An additional metadata probe was excluded from scores.

| Grid configuration | Hits | Median prediction |
| --- | --- | --- |
| Default reasoning, integer coordinates | 5/8 | 600.5 ms |
| Same settings, repeat | 2/8 | 440 ms |
| Reasoning disabled, integer coordinates | 2/8 | 335 ms |
| Default reasoning, decimal fractions | 2/8 | 869.5 ms |

Each batch included three separate controls. Qwen abstained on all eight negative examples and missed all four repeated positive controls. The pooled default grid median was 544 ms across all 16 requests, including misses. Keep Mini as the demo candidate. Runs occurred at different times. These numbers exclude speech and desktop dispatch.

To repeat the default grid, use a budgeted REMOTE_CUA_PAID_GATEWAY_KEY with `pnpm exec tsx evals/grounding/compare.ts --cerebras --live --grid`. Omit --grid to run controls. The two experimental variants changed the reasoning option or used Mini's fractional schema and prompt temporarily.

### Direct Cerebras versus Gateway, Inkling 2 Small

The [direct run](../evals/grounding/direct-capped.jsonl) hit 8/8 targets and abstained on both controls. Median prediction time was 565 ms versus 977 ms for the earlier Gateway run. Six of eight pairs favored direct Cerebras. The common inputs were the eight synthetic screen fixtures, command, integer-coordinate system prompt and minimal reasoning. These runs used different service paths at different times. Only the direct run specified a 512-token completion cap. The measurements include inference and transport, excluding pacing, transcription and input dispatch.

The [uncapped pilot](../evals/grounding/direct-results.jsonl) was stopped after repeated 429 responses. [Cerebras reserves output tokens](https://inference-docs.cerebras.ai/support/rate-limits) when admitting requests. All ten capped requests succeeded on the first attempt with 5.1 seconds between starts. This does not establish burst performance. Keep retries confined to synthetic experiments.

Run `node --env-file=.env.cerebras.local --import tsx evals/grounding/direct.ts --live` from the repository root with active trial credits. Omit --live for offline validation.

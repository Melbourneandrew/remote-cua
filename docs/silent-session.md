> Design notes and historical experiments. See [current architecture](architecture.md) for implementation status.

# One silent desktop session, two provider paths

Both the standalone web example and Factory can use the same server controller. The browser receives screen-relay video directly and sends microphone packets to the host. The guest sees desktop input only. Keep provider credentials on the server.

## First experiment

Use the optional [Gateway adapter](../packages/models/vercel-gateway/src/index.ts) from trusted server code. It streams 16 kHz mono PCM to Grok STT. Only final segments with a known frame can initiate a prediction. Inkling 2 Small receives the command and a JPEG. It can propose a normalized click or abstain. This is an experimental command path. See [Vercel precedents](vercel-precedents.md) for transport and billing constraints.

```ts
import { openPointSession, SessionBackend } from "../experiments/desktop/point-session.js"
import { gatewaySession } from "@remote-cua/vercel-gateway"

const session = await openPointSession(gatewaySession({ apiKey }), signal)
```

The default is `SessionBackend.Transcribed`. Any pair of speech and vision adapters can use `openPointSession({ speech, vision }, signal)`. For a provider-specific comparison pass `visionRoute: VisionRoute.CerebrasQwen` to gatewaySession. This restricts Qwen to Cerebras. No direct provider key is required. The [direct adapter](../packages/models/cerebras/src/index.ts) remains independent.

## Native interaction path

```ts
const session = await openPointSession({
  backend: SessionBackend.Continuous,
  model: interactionProvider,
}, signal)
```

A future [Inkling Interaction](https://thinkingmachines.ai/news/inkling-interaction/) adapter owns the live connection, encoding, cadence and call translation. It can propose actions on visual changes alone. The host sends PCM, screens and receipts immediately without requiring any transcript. The actual wire contract remains unverified. If the provider cannot bind a call to an observed screen revision, reject the proposal until independent target validation exists. Never stamp it with the latest frame on arrival.

## Shared lifecycle

Call session.send with timestamped inputs and consume session.proposals concurrently. Use a new frame ID on relevant content or geometry changes. Keep it stable for identical repeated frames. The application must validate user intent, display revision, age and control epoch immediately before dispatch. Report results by call ID. Abort on interruption, timeout or disconnect. Vercel function duration limits require reconnects. Reauthenticate and acquire exclusive input ownership with a fresh generation, never replay old input. Keep coordination outside the function if more than one instance can claim a desktop. No speech playback or LiveKit dependency is required.

## Testing

Run pnpm test and pnpm exec tsx evals/grounding/points.ts. The second command checks synthetic JPEG generation and scoring locally with ffmpeg. With an authorized free-credit account, a server-side CEREBRAS_API_KEY and a verified free quota, appending --live sends at most three synthetic requests. The harness cannot check the billing tier. It never controls a desktop. See [live results](vercel-precedents.md) and the separate [desktop test](../experiments/desktop).

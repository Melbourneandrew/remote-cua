# Desktop session architecture

The [live example](../examples/live) runs a browser, a trusted Node host and a synthetic Linux desktop. The host owns model credentials and input. The static web prototype and Eve handoff are separate integration examples. This document takes precedence over the earlier research notes.

## Package boundaries

| Workspace package | Current role |
| --- | --- |
| `remote-cua` | Provider contracts, silent sessions, coordinates and compute leases |
| `@remote-cua/browser` | DOM cursor projection, interruption and stale sample rejection |
| `@remote-cua/server` | Watch-route factory, frame revisions, action grammar and dispatch controller |
| `@remote-cua/vercel-sandbox` | Owned and borrowed Vercel compute |
| `@remote-cua/vercel-gateway` | Streaming transcription and visual prediction via Vercel AI Gateway |
| `@remote-cua/cerebras` | Direct visual prediction |

The directories `packages/sandboxes/` and `packages/models/` organize source. [npm scopes](https://docs.npmjs.com/cli/v11/using-npm/scope/) give a package a scope and a name. [Node subpath exports](https://nodejs.org/api/packages.html#subpath-exports) would make `@remote-cua/sandboxes/vercel` a member of one shared package. Following [AI SDK providers](https://ai-sdk.dev/providers/community-providers/custom-providers), independent manifests let consumers select dependencies. Keep these workspace packages private until release. See [plugin research](plugins.md).

## Ownership and trust

- **Compute.** [Archil](https://docs.archil.com/integrations/ai-sdk#sandbox-session) wraps an existing sandbox and [Playwright](https://playwright.dev/docs/api/class-browser#browser-close) distinguishes launched and connected resources. Our [adapter](../packages/sandboxes/vercel/src/index.ts) stops a machine created by `vercel()` on close. It leaves `vercel(existing)` running. The [core provider contract](../packages/core/src/provider.ts) separates compute acquisition from desktop startup. Use `defineSandbox` for ownership and `withSetup` for staged initialization and reverse-order cleanup. The [live example](../examples/live/provider.ts) borrows a Docker container by default or creates a Vercel Sandbox with `--vercel`.
- **Identity.** [Vercel OIDC](https://vercel.com/docs/oidc) authenticates a deployment. Session membership and guest identity require separate checks. Keep credentials and input authorization outside the guest. Prefer a controller-initiated private route or authenticated HTTPS/WSS. For outbound-only guests, use single-use, expiring bootstrap credentials bound to audience, session, role and generation. Follow [Vercel network policies](https://vercel.com/docs/vercel-sandbox/concepts/networking) or [Cloudflare isolation guidance](https://developers.cloudflare.com/sandbox/concepts/security/). These are production requirements. The demo limits access to one loopback origin and one socket for ten minutes. It has no production login, per-user limits or consequential-action approval.
- **Host API.** [Workers Fetch](https://developers.cloudflare.com/workers/runtime-apis/handlers/fetch/) motivates a standard Request / Response function. Like [Better Auth's Next adapter](https://www.better-auth.com/docs/integrations/next), the host maps supported methods to framework exports. Mount [createComputerHandler](../packages/server/src/index.ts) as POST for watch grants. Supply authorization, CSRF checks and grant issuance. The local demo instead uses one same-origin WebSocket and proxies view-only signaling. It never hands the relay host token to browser code.
- **Factory.** The [Eve Factory template](https://github.com/vercel/eve/blob/main/apps/templates/eve-board-factory-template/agent/sandbox.ts) owns its thread environment. Preserve its egress rules. The [Eve example](../examples/eve) returns a configured workspace URL. The receiving app must authenticate the user and resolve their sandbox. The [web deploy buttons](../examples/web) publish a simulated UI. Neither deploys the Node host.

## Visual pipeline

1. [screen-relay](https://github.com/vercel-labs/screen-relay/blob/main/PROTOCOL.md) separates viewing and input. The [browser](../examples/live/viewer.ts) requests receive-only video through the host when RTC is available. The tested Docker build reported RTC disabled. It uses JPEG over the same local socket, skips frames under backpressure and sends no guest audio. The stock Vercel desktop image also reported RTC disabled. An [RTC-enabled experimental build](../experiments/desktop/#optional-webrtc-diagnostic) closed the signaling connection before returning an answer. Playback remains unverified.
2. The [host](../examples/live/host.ts) reads screenshots directly from the guest. A five-sample local probe measured 17–23 ms for PNG capture alone. While displaying fallback video it waits 110 ms between captures. While listening with RTC active it waits 250 ms. These are initial settings. No viewer decoding is required. An adapter for [damage events](https://github.com/vercel-labs/screen-relay/blob/main/docs/content/docs/sdk.mdx) is a future optimization.
3. [LiveKit preemptive generation](https://docs.livekit.io/reference/agents/turn-handling-options/) motivates doing reversible work during speech. We prepare frames before the final transcript. A single capture can serve concurrent requests. A changed JPEG increments the revision. A prediction must match the final transcript's revision and pass a fresh capture check before dispatch. This catches some stale work but cannot make input atomic with the screen. A blinking caret caused a rejection during testing. The fixture disables blinking. Real applications may need a more selective revision policy.
4. [Skydive](https://openai.com/index/meet-skydive/) and [Freefall](implementation-precedents.md) informed independent audio and visual streams. Today's live host pairs Grok STT with Inkling 2 Small. The core Duplex interface also accepts native asynchronous events without speech boundaries. Native Interaction is pending. [Gemini trials](../experiments/gemini/LATENCY.md) did not establish reliable silent initiative.

## Input and interruption

The [OpenAI computer-use actions](https://developers.openai.com/api/docs/guides/tools-computer-use-integration) and relay input events informed the [command grammar](../packages/server/src/control.ts). The model only supplies coordinates. Click, move, double-click, targeted scroll and drag use predictions. Drag resolves two points against one frame. Type and a limited set of keys use explicit arguments. The server allows one action in flight. The [relay driver](../examples/live/input.ts) sends ordered events and releases held input after failures. Applied means the relay accepted input. Check the application separately.

The [relay viewer](https://github.com/vercel-labs/screen-relay/blob/f2c87b96226d5393bf6a0cde3396f23679c4185c/viewer/main.ts#L155-L172) derives its cursor from local pointer events. Our [overlay](../packages/browser/src/index.ts) shows commanded positions, independent of the human cursor. It maps through the letterboxed surface, rejects old generations and hides on Escape or pointer-down. The host cancels inference and stops microphone capture. Delivered input cannot be undone. The overlay is outside the guest image.

## Evidence and open work

[Original voice tests](../experiments/desktop) verified eight large-target clicks with separate synthetic utterances. The [live socket check](../examples/live/check.ts) also exercised speech, manual input and text entry. A separate visual run verified hover, double-click, scrolling and a 365-pixel drag. An earlier double-click missed. This is a feasibility result on a controlled scene. Measure speech-end to visible effect, negative controls, moving targets, cancellation during ongoing input and RTC performance before claiming comparable responsiveness to Skydive.

The [Vercel smoke test](../examples/live/cloud-check.ts) confirmed Last month in the guest after two fixed-coordinate clicks at 1280 × 720. The persistent control socket closed in an earlier run, so the cloud path uses a single HTTPS input batch per gesture. This check isolates capture and input from voice recognition and coordinate prediction.

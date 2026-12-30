# Desktop session architecture

The [live example](../examples/web) runs a browser, a trusted Node host and a Linux desktop running Chromium on XFCE. The host owns model credentials and input. Each local Docker desktop owns its browser tabs. The Eve example hands off to a workspace URL. This document takes precedence over the earlier research notes.

## Package boundaries

| Workspace package | Current role |
| --- | --- |
| `remote-cua` | Provider contracts, silent sessions, coordinates and compute leases |
| `@remote-cua/browser` | DOM cursor projection, interruption and stale sample rejection |
| `@remote-cua/server` | Live desktop sessions, audio ingestion, frame sampling, model action validation, dispatch and watch grants |
| `@remote-cua/vercel-sandbox` | Owned and borrowed Vercel compute |
| `@remote-cua/vercel-gateway` | Streaming transcription and visual prediction via Vercel AI Gateway |
| `@remote-cua/cerebras` | Direct visual prediction |

The directories `packages/sandboxes/` and `packages/models/` organize source. [npm scopes](https://docs.npmjs.com/cli/v11/using-npm/scope/) give a package a scope and a name. [Node subpath exports](https://nodejs.org/api/packages.html#subpath-exports) would make `@remote-cua/sandboxes/vercel` a member of one shared package. Following [AI SDK providers](https://ai-sdk.dev/providers/community-providers/custom-providers), independent manifests let consumers select dependencies. Keep these workspace packages private until release. See [plugin research](plugins.md).

## Ownership and trust

- **Compute.** [Archil](https://docs.archil.com/integrations/ai-sdk#sandbox-session) wraps an existing sandbox and [Playwright](https://playwright.dev/docs/api/class-browser#browser-close) distinguishes launched and connected resources. Our [adapter](../packages/sandboxes/vercel/src/index.ts) stops a machine created by `vercel()` on close. It leaves `vercel(existing)` running. The [core provider contract](../packages/core/src/provider.ts) separates compute acquisition from desktop startup. Use `defineSandbox` for ownership and `withSetup` for staged initialization and reverse-order cleanup. The [live example](../examples/web/provider.ts) borrows a Docker container by default or creates a Vercel Sandbox with `--vercel`.
- **Identity.** [Vercel OIDC](https://vercel.com/docs/oidc) authenticates a deployment. Session membership and guest identity require separate checks. Keep credentials and input authorization outside the guest. Prefer a controller-initiated private route or authenticated HTTPS/WSS. For outbound-only guests, use single-use, expiring bootstrap credentials bound to audience, session, role and generation. Follow [Vercel network policies](https://vercel.com/docs/vercel-sandbox/concepts/networking) or [Cloudflare isolation guidance](https://developers.cloudflare.com/sandbox/concepts/security/). These are production requirements. The demo limits access to one loopback origin and one socket. The microphone pauses after ten minutes and the local desktop stays connected. It has no production login, per-user limits or consequential-action approval.
- **Host API.** [Workers Fetch](https://developers.cloudflare.com/workers/runtime-apis/handlers/fetch/) motivates a standard Request / Response function. Like [Better Auth's Next adapter](https://www.better-auth.com/docs/integrations/next), the host maps supported methods to framework exports. Mount [createComputerHandler](../packages/server/src/index.ts) as POST for watch grants. Supply authorization, CSRF checks and grant issuance. The local demo instead uses one same-origin WebSocket and proxies view-only signaling. It never hands the relay host token to browser code.
- **Factory.** The [Eve Factory template](https://github.com/vercel/eve/blob/main/apps/templates/eve-board-factory-template/agent/sandbox.ts) owns its thread environment. Preserve its egress rules. The [Eve example](../examples/eve) returns a configured workspace URL. The receiving app must authenticate the user and resolve their sandbox. The [web deploy buttons](../examples/web) publish browser assets only. Neither deploys the Node host.

## Visual pipeline

1. [screen-relay](https://github.com/vercel-labs/screen-relay/blob/main/PROTOCOL.md) separates viewing and input. The [host](../examples/web/native.ts) opens a view-only H.264 stream using the pinned SDK. The [viewer](../examples/web/playback.ts) uses WebCodecs and acknowledges drawn frames. No WebRTC is required. JPEG polling is the fallback.
2. The controller receives voice directly. Relay microphone injection would send the user's speech into guest applications and compete for input ownership. The controller takes separate model screenshots on demand and on video activity during speech.
3. The transcription adapter tags a final utterance with the latest sampled screen revision. The controller rejects a mismatch before inference and checks a fresh capture before dispatch. See [timing precedents and limits](content/docs/perception.mdx).
4. [Skydive](https://openai.com/index/meet-skydive/) and [Freefall](implementation-precedents.md) informed independent audio and visual streams. Today's live host pairs Grok STT with Inkling 2 Small. The core Duplex interface also accepts native asynchronous events without speech boundaries. Native Interaction is pending. [Gemini trials](../experiments/gemini/LATENCY.md) did not establish reliable silent initiative.

## Sequence for a spoken click

The browser connects to one trusted server. Its WebSocket host forwards video and runs the SDK controller. The two streams stay open through inference. The diagram shows one frame and one utterance. A mismatch at either screen check stops the click.

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server SDK
    participant D as Sandbox
    participant T as Grok STT
    participant M as Inkling
    par View desktop
        D->>S: H.264 video
        S->>B: Forward video
        B-->>S: Frame drawn
        S-->>D: Acknowledge frame
    and Listen
        B->>S: Microphone audio
        S->>T: Stream PCM
        T-->>S: Partial transcript
        S-->>B: Show partial text
    end
    T->>S: Final transcript
    S->>S: Pin latest screen revision
    S->>D: Check current screen
    D-->>S: Screenshot
    opt Revision still matches
        S->>M: Full request + screenshot
        M-->>S: Proposed click
        S->>D: Recheck screen
        D-->>S: Fresh screenshot
        alt Unchanged and no interruption
            S->>D: Click
            D-->>S: Updated video
            S-->>B: Display result
        else Screen changed or user interrupted
            S->>S: Discard click
        end
    end
```

## Input and interruption

The live host sends the full final utterance or typed request and a screenshot to the configured model. Stop and manual interruption stay local. The old coordinate-only predictor and command grammar remain for benchmarks and keyless keyboard controls. They do not gate requests to the live model.

[LiveKit’s executor](https://github.com/livekit/skydive-demo/blob/66604b9368815777d742672fb73d488871bf5f52/sky/fast.py#L49-L75) chooses gestures from a goal and the screen, including clicks, field entry and keys. Its [speech handler](https://github.com/livekit/skydive-demo/blob/66604b9368815777d742672fb73d488871bf5f52/sky/agent.py#L690-L725) also handles instant commands. [Freefall’s planner](https://github.com/walidboulanouar/freefall/blob/07f946267b24154658c5506bef07ae13e83a074e/src/freefall/brain/loop.py#L8866) separates model context from execution. We adapt those patterns to a pixel-only guest.

The [planner](../packages/server/src/plan.ts) combines general instructions, optional host policy and the [gesture definitions](../packages/server/src/gestures.ts). The host may veto an entire gesture through `policy.allow` before any input is sent.

The [model interface](../packages/server/src/plan.ts) returns a structured gesture. The server checks coordinates, control characters and supported keys before dispatch. The [tool reference](content/docs/control.mdx) describes the live controller. The live demo uses the server SDK. The deprecated core `openSession()` alias points to `openPointSession()` for coordinate experiments. Before replacing a field the live controller refines the click on a cropped screenshot when a refinement provider is configured, clicks, and requires a changed screen and visual confirmation of focus. It then selects all, types and optionally presses Enter. Standalone type and key commands use existing focus. A valid tool response does not prove intent or the actual effect of input. A follow-up uses a new frame and prior gestures. The model decides whether to continue with `more`, including after repeated gestures, clearing a field or pressing Enter. The optional `maxSteps` setting counts planning attempts per command, including stale-screen retries. It defaults to unlimited. Escape or manual input interrupts the task. If the screen changes before dispatch, the controller drops the stale proposal and replans. Provider limits, validation failures and lost focus during text entry can still end a request. The controller cannot infer every submission triggered by a click. The [relay driver](../examples/web/input.ts) sends ordered events. “Input sent” confirms delivery only. A wrong target can still receive input. Use synthetic data and an isolated desktop.

The [live host](../examples/web/host.ts) scales model frames independently along each axis to 1000 × 1000, matching the coordinate range. Viewer frames keep the original aspect ratio. This trades some text distortion for less ambiguity between pixels and normalized units. A missed input at y=421 on a 720-pixel-high display motivated the experiment. It does not establish the cause of every miss.

The [relay viewer](https://github.com/vercel-labs/screen-relay/blob/f2c87b96226d5393bf6a0cde3396f23679c4185c/viewer/main.ts#L155-L172) derives its cursor from local pointer events. Our [overlay](../packages/browser/src/index.ts) shows commanded positions, independent of the human cursor. It maps through the letterboxed surface, rejects old generations and hides on Escape or pointer-down. Pointer input interrupts the pending action while speech capture continues. Escape, the stop button or a spoken stop end listening. Delivered input cannot be undone. The overlay is outside the guest image.

## Evidence and open work

[Original voice tests](../experiments/desktop) verified eight large-target clicks with separate synthetic utterances. The [live socket check](../examples/web/check.ts) also exercised speech, manual input and text entry. A separate visual run verified hover, double-click, scrolling and a 365-pixel drag. An earlier double-click missed. This is a feasibility result on a controlled scene. Measure speech-end to visible effect, negative controls, moving targets, cancellation during ongoing input and cloud streaming performance before claiming comparable responsiveness to Skydive.

The [Vercel smoke test](../examples/web/cloud-check.ts) confirmed Last month in the guest after two fixed-coordinate clicks at 1280 × 720 on the original fixture. The updated check targets the new report and needs a fresh cloud run. The persistent control socket closed in an earlier run, so the cloud path uses a single HTTPS input batch per gesture. This check isolates capture and input from voice recognition and coordinate prediction.

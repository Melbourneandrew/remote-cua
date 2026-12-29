# remote-cua

[Documentation](https://melbourneandrew.github.io/remote-cua/) · [Recorded desktop](https://melbourneandrew.github.io/remote-cua/replay/) · [Web example](examples/web) · [Eve example](examples/eve)

A TypeScript workspace for silent voice control of a remote computer. The [desktop experiment](experiments/desktop) drove a Linux app through screen-relay using Grok STT and Inkling 2 Small. Two runs completed four clicks each, with one spoken instruction per click.

Use Node 24, pnpm 9.15 and FFmpeg. Run `pnpm install --frozen-lockfile`, `pnpm test`, then `pnpm dev`. The [local demo](http://127.0.0.1:8741/) simulates interaction. The [replay](http://127.0.0.1:8741/replay/) uses actual frames and predictions. The packages are private workspace modules.

Read [architecture and evidence](docs/architecture.md) for implementation status and boundaries.

## First architecture decision

The application owns identity, consent and session creation. One long-lived trusted session service outside the guest opens the model connection, limits cost and duration, and serializes human and model input. Keep provider credentials in that service's secret store. If worker code later runs untrusted plugins, split out a credentialed gateway before loading them. Neither the web app's client code nor anything running on the remote desktop gets a model key. Restrict guest egress via [Vercel network policy](https://vercel.com/blog/a-sandbox-without-a-network-boundary-is-only-half-a-sandbox). Treat guest pixels and model actions as untrusted. Use synthetic data until the host can authorize consequential actions independently.

    Browser ←──── scoped, view-only video ──────── screen-relay in VM
       ↕ mic, input, cursor events           ↕ frames, /control
    Trusted session service ───────────────────────────┘
       ↕ continuous audio, sampled video, calls, receipts
    Transcription + vision, or a continuous interaction provider

Issue a short-lived watch ticket scoped to the authenticated session. Keep control credentials on the service. Route human input through the same controller to avoid competing owners. Validate origin and session membership, reject replayed calls and close the session on disconnect. A new session must never inherit the previous speaker's microphone. Exclude guest speaker audio initially to avoid echo and unintended disclosure.

## Cursor and interruption

In the pinned [screen-relay protocol](https://github.com/vercel-labs/screen-relay/blob/f2c87b96226d5393bf6a0cde3396f23679c4185c/PROTOCOL.md#L155-L168) the cursor message describes a bitmap and hotspot. The [viewer](https://github.com/vercel-labs/screen-relay/blob/f2c87b96226d5393bf6a0cde3396f23679c4185c/viewer/main.ts#L155-L172) places it from local pointer events. Guest pointer warps are invisible to that path. Use a separate overlay driven by accepted motion commands with session generation, sequence, normalized position and display geometry revision. Emit a click pulse on relay acknowledgement. This reports commanded position. OS-verified position would require separate guest telemetry. Map the hotspot through the actual video content rectangle, excluding letterboxing. Drop superseded motion events and invalidate coordinates on resize. Do not feed the overlay back to the model.

On deliberate human input hide the agent overlay immediately, invalidate the producer at the controller, flush queued commands and release held keys and buttons. Already delivered input cannot be undone. A spoken resume can start a new producer with fresh pixels. No takeover button. Measure the browser-to-controller race under latency. If interactive human input is too slow, test native relay takeover separately.

## What to ship first

Keep [core](packages/core/src/index.ts) private while proving the [provider contract](docs/models.md). [Silent sessions](docs/silent-session.md) support both a streaming transcriber paired with a frame predictor and a native interaction session that receives continuous audio, frames and asynchronous action receipts. Prefer a newest-frame buffer, bounded audio queues and one outstanding mutation. Screen damage can invalidate a pending target even between model frames. Require fresh target validation before delivery. A missing model frame ID means uncertain grounding.

Use a pnpm workspace with separate manifests for independently consumed modules. The optional Cerebras adapter is server-only. Browser cursor and Vercel compute adapters are separate packages. Keep the session service deployable separately. See [SDK precedents and ownership](docs/plugins.md). Publish after a second host can consume packed artifacts.

The standalone host provisions the desktop. The [Eve Factory template](https://github.com/vercel/eve/blob/main/apps/templates/eve-board-factory-template/agent/sandbox.ts) builds a snapshot and defaults to deny-all. Check for a desktop, working relay and an approved network route before reusing a thread sandbox. If unavailable, have Factory provision a separate preview desktop with access to the preview URL only. Preserve the build sandbox policy. Both hosts embed the same viewer and use the same service. Closing a borrowed session must leave the build alive.

## Go or no-go

First prove silent visual initiative and spoken redirection with the [probe](experiments/gemini/README.md). Next randomize reveal phase across 30 independent trials plus blank controls. Proposed demo threshold is at least 27 correct first clicks, zero blank or post-stop deliveries and p95 below 2 seconds from reveal to delivery. Record misses separately. Measure reveal to sample, sample to call, call to relay and visible effect separately. At 1 FPS a uniform random reveal alone adds 500 ms on average and 950 ms at p95. The probe starts its clock at submission and omits that delay. Use these criteria to evaluate continuous control.

## Local experiment record

`node experiments/sampling.mjs` simulates 1,000 reveal offsets at 1 FPS. A 250 ms cue appears in 25% of samples. A persistent change takes 499.5 ms on average and 949 ms at p95 to enter the next frame. This is a sampling calculation only. Use a report that remains visible, then test whether the model can act on a new row without a second instruction.

Core tests run with fake resources. The probe's local media and simulated transport checks pass. In the initial Gemini experiment, zero of four delayed reveals produced a click. A direct coordinate control produced one real call. See the [seven live runs](experiments/gemini/README.md#live-runs-with-a-funded-project). Hold off on wiring this model to a real desktop.

The [Freefall comparison](experiments/gemini/README.md#freefall-comparison) adds a successful coordinate-first session with a visually grounded second call. Silent initiation remains unproven.

[Randomized point tests](experiments/gemini/README.md#randomized-coordinate-tests) demonstrated direct coordinates on synthetic targets. Latency and missed actions on silent screen changes remain open.

See [the latency experiments](experiments/gemini/LATENCY.md) for the latest decision. The demo listens and shows actions without playing speech. The current desktop test uses transcribed commands.

See [silent sessions](docs/silent-session.md) for the default Gateway adapter and [Vercel precedents](docs/vercel-precedents.md) for the hosting plan.

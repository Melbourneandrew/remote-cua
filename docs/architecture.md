# Decisions for a silent desktop session

The host application owns login, user consent, spending limits and authorization. There is no remote-cua hosted service. The current end-to-end implementation is a controlled [desktop experiment](../experiments/desktop). The production flow below separates tested code from proposed integration.

## Boundaries

| Workspace | Responsibility today |
| --- | --- |
| remote-cua | Vendor-free control epochs, compute leases, typed audiovisual events, silent sessions |
| @remote-cua/browser | DOM pointer, geometry, interruption callback |
| @remote-cua/server | Web Request → Response endpoint for authorized watch grants |
| packages/sandboxes | Directory only. Install @remote-cua/vercel-sandbox to acquire or borrow compute |
| packages/models | @remote-cua/vercel-gateway for Vercel AI Gateway, @remote-cua/cerebras for direct inference |

Use private pnpm workspace packages until the two consumers need independent releases. Sandbox and inference dependencies stay separate. A future @remote-cua/inkling adapter would implement Duplex when the native Interaction wire contract is available. Inkling 2 Small image requests already work through two model adapters. They do not exercise that native API. Keep [repeatable evals](../evals/grounding) separate from exploratory [experiments](../experiments).

## Trust and transport

The server controls one relay session. Prefer opening the connection from the trusted host over a private route or authenticated HTTPS/WSS. Issue the browser a single-use watch grant. The host keeps model credentials and the relay control token. Treat guest pixels, links, input receipts and any guest-readable token as untrusted. A compromised guest can change its own screen. Authorize consequential effects independently outside it.

[Vercel OIDC](https://vercel.com/docs/oidc) identifies the deployment to services that trust that issuer. It does not establish the identity of a particular guest by itself. Do not copy deployment credentials into a VM. For outbound-only guests, bootstrap with a one-use short-lived credential for one audience, session, role and epoch, consume its nonce atomically, and revoke on disconnect. Prefer a platform binding where available. See [Vercel networking](https://vercel.com/docs/vercel-sandbox/concepts/networking) and [Cloudflare Sandbox security](https://developers.cloudflare.com/sandbox/concepts/security/).

Use [createComputerHandler](../packages/server/src/index.ts) only for the watch route. Its caller must authenticate, check origin and CSRF, enforce membership, and resolve the approved relay server-side. Mount as a named POST export in Next or call from a [Worker fetch handler](https://developers.cloudflare.com/workers/runtime-apis/handlers/fetch/). [Better Auth](https://www.better-auth.com/docs/integrations/next) illustrates the multi-method Next adapter pattern. No GET route is needed to create a grant.

The Node screen-relay client stays in a trusted Node process. On Workers, forward authenticated control requests to that process or implement a WebSocket adapter for the relay protocol. The static web deploys require neither. Neither platform button provisions a production session backend.

## Perception and timing

Use [screen-relay](https://github.com/vercel-labs/screen-relay) WebRTC for human viewing. Obtain model frames at the guest through the controller. The pinned 0.2.0 experiment reads PNGs and converts to JPEG. Newer SDKs supporting damage events can trigger a refresh, with a periodic fallback. Keep only the newest pending frame. Apply the provider's cadence and dimensions before transport where possible. Preserve the revision and geometry used by each prediction. Avoid decoding the viewer stream in a serverless function.

[LiveKit turn handling](https://docs.livekit.io/reference/agents/turn-handling-options/) demonstrates speculative work before speech ends. Preload the screen during speech. The default transcribed strategy requires a final command, rejects changed revisions and should never execute speculative clicks. The native path streams audio and frames independently, accepts proposals without waiting for speech boundaries and drops output audio. See [Skydive](https://openai.com/index/meet-skydive/) and the [Freefall implementation review](implementation-precedents.md). Only the transcribed path has been exercised through this desktop.

## Action vocabulary

Follow the [OpenAI computer-use guide](https://developers.openai.com/api/docs/guides/tools-computer-use-integration) and the [relay SDK](https://github.com/vercel-labs/screen-relay/tree/main/docs/content/docs). Expose only normalized single clicks to the model today. Next add pointer movement, scroll, focused typing and key chords. Gate double-click and drag on backend support. Handle wait, refresh and stop at session level. Avoid shell execution and clipboard access as implicit model tools.

A controller must serialize input, drop duplicates and check epoch, revision, intent and permissions immediately before dispatch. Invalidate on human input or Escape and release held input. Acknowledge delivery separately from verifying the visible effect. The [cursor replay](../experiments/cursor) visualizes predicted points. It cannot establish the OS pointer position or live WebRTC synchronization.

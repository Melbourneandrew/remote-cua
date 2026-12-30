# Web example

Run from the repository root with Docker, Node 24 and pnpm 9.15.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open http://127.0.0.1:8741 in one tab. Chromium opens a sample report and review notes in two tabs on XFCE. Click inside the desktop to type directly. Open a new tab with **+**, paste a public URL into the address bar and press Enter. Stop with Escape. Microphone capture pauses after ten minutes without cancelling a task already in progress. Click the waveform to resume. Ctrl+C stops the launcher and removes its guest.

**New desktop** starts another local Docker container. The sidebar supports four desktops including the pinned desktop. Switching reconnects the viewer and stops microphone capture and pending commands in this tab. Each desktop keeps its own app state. To discard an extra desktop, switch away and use its × button. Stopping the host releases the containers it started. Vercel mode uses one lease and disables creation.

To run without the launcher after building the image, use `pnpm --filter @remote-cua/web exec tsx host.ts --local`. The image defaults to `remote-cua-web` and can be set with `LIVE_IMAGE`.

Optionally export AI_GATEWAY_API_KEY in the host shell for Grok STT and Inkling 2 Small. With CEREBRAS_API_KEY, vision uses Cerebras directly. These services may charge for requests. Only enable voice for synthetic tasks. The microphone streams until stopped or disconnected. Visual commands send the current screen to the vision provider. Do not forward the ports or attach this development host to a real account.

## Regression checks

Use `LIVE_FIXTURE=report pnpm dev` for the instrumented Python report. These checks read its state files and do not run against Chromium. With the browser disconnected, run `cd examples/web && pnpm exec tsx check.ts` on a fresh fixture. The optional --voice flag uses macOS say and FFmpeg with real provider calls. The host checks browser origins and allows one local session. It lacks production login, policy enforcement and multi-user isolation.

Add `--vision` to the check to open the region menu and choose Europe with real model coordinates. Run on a fresh fixture. Visual predictions can miss. A relay acknowledgement alone is insufficient, so the check also reads guest state. The sample uses a steady text caret to avoid unrelated frame changes. The [low-level probe](../../experiments/desktop/probe.mjs) and fixture-check.ts still use the original gesture fixture. Launch it with `LIVE_FIXTURE=1 pnpm dev` from the repository root.

Run `pnpm exec tsx check.ts --search` from examples/web with the viewer disconnected and a fresh report to check the exact transcript “Search accounts for field.work.” Add `--voice` for a synthetic spoken search. Both require a model key.

## Try voice

Click the waveform. While the microphone is open the bars respond to the incoming audio. Say “Select last month”. Click All regions while listening, then say “Select Europe”. Check the transcript above the controls. Try “Search accounts for Fieldwork”. With a model key the host sends the complete request and screenshot to the model. It checks each proposed gesture before sending input. The report ignores punctuation and spaces when matching names. Click the square or press Escape to stop.

## Use a Vercel guest

The cloud check uses the instrumented report. Set `VERCEL_TOKEN`, `VERCEL_TEAM_ID` and `VERCEL_PROJECT_ID` on the host. Each command below creates a separate sandbox and may incur charges. Run from the repository root.

```sh
# Check two clicks against the selected range in the guest, then release it.
pnpm exec tsx examples/web/cloud-check.ts

# Start the browser demo with a remote guest instead of Docker.
pnpm --filter @remote-cua/web exec tsx host.ts --vercel
```

Stop the local demo first or choose another port with `LIVE_PORT`. The Vercel guest has a ten-minute limit. The host uses the [desktop image](https://vercel.com/changelog/stream-a-vercel-sandbox-desktop-to-your-browser-or-chat-client) and sends each gesture in a single HTTPS batch. The tested image reported WebRTC disabled. The viewer attempts H.264 over WebSocket with WebCodecs and falls back to JPEG. Native playback was verified locally on Docker. Cloud playback still needs verification.


## Measure the native stream

Run `pnpm exec tsx check.ts --voice --native` from examples/web on a fresh local guest with the browser disconnected. The headless receiver parses and acknowledges packets without rendering. The browser separately logs pointer release to next canvas draw in the host terminal. Neither metric proves that an arbitrary frame contains the intended result.

## Viewer assets

Build from the full pnpm workspace with `pnpm --filter @remote-cua/web build`. These buttons are for static assets only. Keep the monorepo dependencies available during build. A working deployment also requires an authenticated host for `/desktops` and `/session`. Never expose the development host.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FMelbourneandrew%2Fremote-cua&root-directory=examples/web)
[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Melbourneandrew/remote-cua/tree/main/examples/web)

## Local desktop image

Chromium runs as the non-root node user with its browser sandbox enabled. Docker uses the [Playwright v1.56.1 seccomp profile](https://github.com/microsoft/playwright/blob/v1.56.1/utils/docker/seccomp_profile.json) from [desktop/playwright](desktop/playwright) for these containers. It permits the namespace operations Chromium needs. See [Playwright’s Docker guidance](https://playwright.dev/docs/docker). Avoid sensitive accounts and untrusted workloads in this local demo.

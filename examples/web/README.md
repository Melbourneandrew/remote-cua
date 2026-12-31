# Web example

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FMelbourneandrew%2Fremote-cua&env=DEMO_PASSWORD&envDescription=Set%20a%20long%20random%20password%20to%20protect%20your%20billable%20desktop%20sessions)
[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Melbourneandrew/remote-cua)

Both buttons use the full workspace. Enter a long, unique `DEMO_PASSWORD` during setup. Open the resulting site and use that password to start the desktop. Use synthetic data. Anyone with the password can launch billable desktops and use your model credits. This demo is intended for a trusted presenter.

- **Vercel** uses project OIDC for AI Gateway and Sandbox. Ensure both services have available quota. Production builds prepare a Chrome snapshot automatically. A failed snapshot build stops the deployment so the previous production version stays live. When the image ages out after six days, the first connection installs Chrome in the VM and can take over a minute. You can supply your own `DESKTOP_SNAPSHOT`.
- **Cloudflare** needs a Workers Paid account with Containers, Docker build support and a server-side `AI_GATEWAY_API_KEY`. The first image build may take several minutes. See [Cloudflare deployment](cloudflare/README.md).

## Run locally

Run from the repository root with Docker, Node 24 and pnpm 9.15.

```sh
pnpm install --frozen-lockfile
cp -n .env.example .env.local
# Set AI_GATEWAY_API_KEY in .env.local for voice
pnpm dev
```

Open http://127.0.0.1:8741 in one tab. Chromium opens Revenue report, Review notes and a sample Inbox on XFCE. Click inside the desktop to type directly. Open a new tab with **+**, paste a public URL into the address bar and press Enter. Stop with Escape. Microphone capture pauses after ten minutes without cancelling a task already in progress. Click the waveform to resume. Ctrl+C stops the launcher and removes its guest.

**New desktop** starts another local Docker container. The sidebar supports four desktops including the pinned desktop. Switching reconnects the viewer and stops microphone capture and pending commands in this tab. Each desktop keeps its own app state. To discard an extra desktop, switch away and use its × button. Stopping the host releases the containers it started. Vercel mode uses the same sidebar and starts a separate VM per desktop.

To run without the launcher after building the image, use `pnpm --filter @remote-cua/web exec tsx host.ts --local`. The image defaults to `remote-cua-web` and can be set with `LIVE_IMAGE`.

The local host reads the repository root’s ignored `.env.local` on every connection. Save your key and reload the viewer to enable Grok STT and Inkling 2 Small. Shell variables take precedence. With CEREBRAS_API_KEY, vision uses Cerebras directly. These services may charge for requests. Only enable voice for synthetic tasks. The microphone streams until stopped or disconnected. Visual commands send the current screen to the vision provider. Do not forward the ports or attach this development host to a real account.

## Try a correction

Open the microphone and say “Open Maya’s email and put the meeting details in Review notes.” As the inbox opens, say “Actually, put only the room number in Review notes.” Check that the note contains only 204. No real mail account is involved.

The speech provider handles turn detection. The viewer streams audio during actions. The SDK queues finalized instructions by default. The demo sets `redirectOnCommand: true` so a new final instruction cancels pending work and starts from the current screen. Gestures already delivered stay in effect. Changing desktops ends the current input session without reloading the page. See [turn detection](../../docs/content/docs/perception.mdx).

## Inspect a session

The example passes a Pino child logger to `openDesktopSession({ logger, ...options })`. The SDK accepts any logger with `info(fields, message)` and defaults to silence. Each connection gets a session ID. Group by session ID, command ID and step to follow a gesture from observation through model output, normalized relay input and result. Coordinates in `act` use 0–1000. Dispatch uses fractions of the desktop width and height. A dispatch records an attempt. The next screenshot shows what changed.

Run `REMOTE_CUA_TRACE=1 pnpm dev` for a sensitive local trace. The server prints the private temporary path on connection. Each session has one `conversation.jsonl` and numbered JPEGs. Use `jq -c 'del(.schema,.toolDescription,.system)' conversation.jsonl` for a compact timeline. This captures the system prompt, final user commands, tool definitions, model arguments, results and model-visible screens. It excludes raw audio, HTTP credentials and private reasoning. Screens and typed text can contain secrets. Use test accounts and delete the directory after debugging. Reconnecting starts a new trace.

## Regression checks

Use `LIVE_FIXTURE=report pnpm dev` for the instrumented Python report. These checks read its state files and do not run against Chromium. With the browser disconnected, run `cd examples/web && pnpm exec tsx check.ts` on a fresh fixture. The optional --voice flag uses macOS say and FFmpeg with real provider calls. The host checks browser origins and allows one local session. It lacks production login, policy enforcement and multi-user isolation.

Add `--vision` to the check to open the region menu and choose Europe with real model coordinates. Run on a fresh fixture. Visual predictions can miss. A relay acknowledgement alone is insufficient, so the check also reads guest state. The sample uses a steady text caret to avoid unrelated frame changes. The [low-level probe](../../experiments/desktop/probe.mjs) and fixture-check.ts still use the original gesture fixture. Launch it with `LIVE_FIXTURE=1 pnpm dev` from the repository root.

Run `pnpm exec tsx check.ts --search` from examples/web with the viewer disconnected and a fresh report to check the exact transcript “Search accounts for field.work.” Add `--voice` for a synthetic spoken search. Both require a model key.

## Try voice

Click the waveform. While the microphone is open the bars respond to the incoming audio. Say “Select last month”. Click All regions while listening, then say “Select Europe”. Check the transcript above the controls. Try “Search accounts for Fieldwork”. With a model key the host sends the complete request and screenshot to the model. It checks each proposed gesture before sending input. The report ignores punctuation and spaces when matching names. Click the square or press Escape to stop.

## Use a Vercel guest

For optional prewarming, run these commands in `examples/web` with Vercel credentials for your demo project. The snapshot builder installs Chrome in the XFCE image before any user session starts. Save its ID as `DESKTOP_SNAPSHOT` in the same project’s Preview environment. Rebuild it within seven days and redeploy before expiration. Building the snapshot and starting desktops can incur charges.

```sh
export DESKTOP_SNAPSHOT=$(node prepare-snapshot.mjs)
pnpm exec tsx host.ts --vercel
```

This runs the controller locally and launches remote desktops. The separate `cloud-check.ts` smoke test uses an instrumented Python fixture for assertions only.

## Measure the native stream

Run `pnpm exec tsx check.ts --voice --native` from examples/web on a fresh local guest with the browser disconnected. The headless receiver parses and acknowledges packets without rendering. The browser separately logs pointer release to next canvas draw in the host terminal. Neither metric proves that an arbitrary frame contains the intended result.

## Hosted sessions

The root Vercel configuration builds `examples/web` and bundles the private SDK packages and guest assets. Each session has four desktop slots. Switching disconnects the previous controller and microphone. On Vercel, a VM can run for ten minutes from creation and a WebSocket lasts up to five minutes. Select the disconnected desktop to reconnect. An active VM keeps its tabs. After the ten-minute VM timeout, selecting the desktop starts a fresh browser without previous tabs, sign-ins or unsaved work. Delete a desktop to release it early. A new connection starts a fresh model conversation. Cloudflare uses an inactivity timer.

For a private Vercel demo, enable **Vercel Authentication → All Deployments** in Deployment Protection. Verify that signed-out requests to the production domain and `/desktops` require Vercel login. Then set `REMOTE_CUA_VERCEL_AUTH=1` for production, remove `DEMO_PASSWORD` on Vercel and redeploy. This mode trusts the platform access check. Keep every domain protected. Before relaxing protection, restore password mode and redeploy. Cloudflare still requires its own password.

For a protected Vercel preview only, the project owner can omit the password and use `REMOTE_CUA_PREVIEW=1` with Vercel Authentication enabled on the unique deployment URL. Never enable this flag on an unprotected deployment.

## Local desktop image

Chromium runs as the non-root node user with its browser sandbox enabled. Docker uses the [Playwright v1.56.1 seccomp profile](https://github.com/microsoft/playwright/blob/v1.56.1/utils/docker/seccomp_profile.json) from [desktop/playwright](desktop/playwright) for these containers. It permits the namespace operations Chromium needs. See [Playwright’s Docker guidance](https://playwright.dev/docs/docker). Avoid sensitive accounts and untrusted workloads in this local demo.

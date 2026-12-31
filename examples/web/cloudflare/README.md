# Cloudflare deployment

Deploy the [entire workspace](https://deploy.workers.cloudflare.com/?url=https://github.com/Melbourneandrew/remote-cua). The Worker builds the shared web viewer and needs the SDK packages at the workspace root. Choose a Workers Paid account with Containers enabled. Supply a long random `DEMO_PASSWORD` and a server-side Vercel `AI_GATEWAY_API_KEY` at setup. Never put these values in source files. Docker image preparation may take several minutes on the first deploy.

The Worker checks the password and binds up to four slots to a signed session cookie. Each slot addresses a controller and a desktop. The controller runs the shared Node agent loop. An outbound HTTP intercept maps its private relay hostname to the paired desktop. The desktop runs the shared Chromium tabs in XFCE. Only the controller gets the Gateway key. Switching away leaves the guest running. Delete a desktop to release its pair early. A ten-minute inactivity timer releases idle instances. Hosting, browser sessions and Gateway requests can incur charges.

For a CLI check from the repository root, use a local, untracked secrets JSON file containing only `DEMO_PASSWORD` and `AI_GATEWAY_API_KEY`. Point `CLOUDFLARE_DEMO_SECRETS` at that file. Authenticate Wrangler to the intended account first.

```sh
pnpm install --frozen-lockfile
pnpm dlx wrangler@4.177.0 deploy --dry-run
pnpm dlx wrangler@4.177.0 deploy --secrets-file "$CLOUDFLARE_DEMO_SECRETS"
```

Set `DEMO_PASSWORD` in your shell. Run the check against a URL you control. It sends the password only to that origin, tests rejection of unauthorized requests and opens a temporary second desktop. It checks frame delivery and asks the model to switch tabs. The final status is the model’s own assessment. Verify the active tab visually for a recording.

```sh
pnpm exec tsx examples/web/cloudflare/check.mjs https://your-worker.example.workers.dev
```

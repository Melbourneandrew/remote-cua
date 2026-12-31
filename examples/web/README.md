# Web example

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FMelbourneandrew%2Fremote-cua&root-directory=examples%2Fweb&env=DEMO_PASSWORD&envDescription=Set%20a%20long%20random%20password%20to%20protect%20your%20billable%20desktop%20sessions)
[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Melbourneandrew/remote-cua)

## Deployment and sign-in

- **Vercel** uses Sandbox for desktops and project OIDC for AI Gateway. The deploy button asks for a long, unique `DEMO_PASSWORD`. To use Vercel login instead, first enable [Vercel Authentication](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/vercel-authentication) for **all deployments**, including production domains. Then set `REMOTE_CUA_VERCEL_AUTH=1` in production and redeploy. This skips the app password check.
- **Cloudflare** requires Workers Paid, Containers, a Docker build and two secrets, `AI_GATEWAY_API_KEY` and `DEMO_PASSWORD`. You can protect the site with [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/). The Worker still requires the demo password to sign in and sign session cookies.

Limit access to trusted users. Anyone who can launch a desktop can spend compute and model credits.

## Model defaults

Both platforms use Vercel AI Gateway by default.

| Task | Provider and model |
| --- | --- |
| Speech and turn detection | Grok STT with Smart Turn streams transcripts. Each final transcript becomes a command. |
| Desktop control | Inkling 2 Small receives the command and a screenshot, then chooses the next action. |

On Vercel, set `CEREBRAS_API_KEY` to run Inkling 2 Small directly on Cerebras. Speech still uses Gateway.

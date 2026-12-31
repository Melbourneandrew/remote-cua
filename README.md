# remote-cua

[Documentation](https://melbourneandrew.github.io/remote-cua/) · [Architecture](docs/architecture.md) · [Web](examples/web) · [Eve](examples/eve)

Control a Linux desktop by voice, text or pointer. The local host connects to screen-relay, streams the display and runs inference outside the guest. The assistant stays silent. Press Escape to interrupt.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FMelbourneandrew%2Fremote-cua&env=DEMO_PASSWORD&envDescription=Set%20a%20long%20random%20password%20to%20protect%20your%20billable%20desktop%20sessions)
[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Melbourneandrew/remote-cua)

Use a long random `DEMO_PASSWORD`. Cloudflare also needs Workers Paid with Containers and an `AI_GATEWAY_API_KEY`. See [the web example](examples/web) for costs, access and a sample session.

## Run locally

Use Docker, Node 24 and pnpm 9.15. FFmpeg is also required for the grounding tests.

```sh
pnpm install --frozen-lockfile
cp -n .env.example .env.local
# Set AI_GATEWAY_API_KEY in .env.local for voice
pnpm dev
```

Open [the live desktop](http://127.0.0.1:8741). Direct mouse and keyboard input work without keys. All agent commands require a model. Set AI_GATEWAY_API_KEY before launching for voice and visual commands. Optionally set CEREBRAS_API_KEY for direct vision. Provider use can incur charges. Use only synthetic data and keep the ports local.

Each local desktop runs Chromium on XFCE in its own Docker container. Open tabs with **+**, click the address bar to type or paste a URL, or choose **New desktop** for another browser profile. Visual commands share the screen with your model provider. The [Eve tool](examples/eve) returns a configured workspace link.

## Verify

Run `pnpm check` before pushing. It checks Prettier formatting, type-aware Oxlint with zero warnings, SDK import boundaries and enum usage, strict TypeScript and unit tests. Use `pnpm format` to apply formatting or `pnpm test` for type, convention and unit checks. CI also builds the docs and the standalone Gemini probe without credentials. See the [live check](examples/web), [coordinate evals](evals/grounding) and [Gemini experiments](experiments/gemini). Workspace packages are private pending release.

## SDK reference

Run `pnpm --filter @remote-cua/docs dev` and open `/api/`. The docs build also generates the reference on every GitHub Pages deployment. Edit JSDoc beside the public declaration and the description in each package manifest. Run `pnpm --filter @remote-cua/docs api` to regenerate during development. The build fails on undocumented exports. Files in `docs/content/docs/api/` are generated and ignored by Git.

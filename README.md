# remote-cua

[Documentation](https://melbourneandrew.github.io/remote-cua/) · [Architecture](docs/architecture.md) · [Live example](examples/live) · [Web](examples/web) · [Eve](examples/eve)

Control a Linux desktop by voice, text or pointer. The local host connects to screen-relay, streams the display and runs inference outside the guest. The assistant stays silent. Press Escape to interrupt.

## Run locally

Use Docker, Node 24 and pnpm 9.15. FFmpeg is also required for the grounding tests.

```sh
pnpm install --frozen-lockfile
./examples/live/start.sh
```

Open [the live desktop](http://127.0.0.1:8744). No keys are needed for direct input or explicit typing and key commands. Set AI_GATEWAY_API_KEY before launching for voice and visual commands. Optionally set CEREBRAS_API_KEY for direct vision. Provider use can incur charges. Use only synthetic data and keep the ports local.

The [static web prototype](examples/web) runs separately with `pnpm dev`. It simulates the interaction. The [Eve tool](examples/eve) returns a configured workspace link.

## Verify

Run `pnpm check` before pushing. It checks Prettier formatting, type-aware Oxlint with zero warnings, SDK import boundaries and enum usage, strict TypeScript and unit tests. Use `pnpm format` to apply formatting or `pnpm test` for type, convention and unit checks. CI also builds the docs and the standalone Gemini probe without credentials. See the [live check](examples/live), [coordinate evals](evals/grounding) and [Gemini experiments](experiments/gemini). Workspace packages are private pending release.

# remote-cua

[Documentation](https://melbourneandrew.github.io/remote-cua/) · [Architecture](docs/architecture.md) · [Web](examples/web) · [Eve](examples/eve)

Control a remote Linux desktop by voice, text or pointer. Inspired by [OpenAI Skydive](https://openai.com/index/meet-skydive/), remote-cua uses [Screen Relay](https://github.com/vercel-labs/screen-relay) to stream the desktop to your browser. Your server runs the agent outside the sandbox and keeps model credentials out of the guest.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FMelbourneandrew%2Fremote-cua&root-directory=examples%2Fweb&env=DEMO_PASSWORD&envDescription=Set%20a%20long%20random%20password%20to%20protect%20your%20billable%20desktop%20sessions)
[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Melbourneandrew/remote-cua)

See the [web example](examples/web) for sign-in options, hosting requirements and model defaults. Desktop sessions and model calls can incur charges.

## Architecture

```mermaid
flowchart TB
    B["Browser"]
    D["Agent sandbox<br/>Linux + Screen Relay"]
    S["Your server<br/>@remote-cua/server"]
    T["Speech to text"]
    M["Vision model"]

    B -->|Voice, text, pointer| S
    S -->|Desktop video| B
    D -->|Video and screenshots| S
    S -->|Mouse and keyboard| D
    S -->|Audio| T
    T -->|Transcript| S
    S -->|Goal and screenshot| M
    M -->|Action| S
```

# Desktop viewer

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FMelbourneandrew%2Fremote-cua%2Ftree%2Fmain%2Fexamples%2Fweb)
[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Melbourneandrew/remote-cua/tree/main/examples/web)

Run `pnpm dev` in this folder and open http://127.0.0.1:8741/. Try `/?view=factory` for the embedded layout and `/replay/` for a captured screen-relay run. Both deploy targets serve the same static files. The interactive mock simulates voice and desktop actions. It never opens a microphone or provisions a VM.

For live input run [the isolated desktop experiment](../../experiments/desktop). Keep keys on your own server and serve the viewer separately.

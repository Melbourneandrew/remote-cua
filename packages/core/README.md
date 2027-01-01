# remote-cua

Control remote desktops by voice, text or pointer with an interruptible computer-use agent.

```sh
npm install remote-cua
```

Import the parts you need.

```ts
import { createComputer } from "remote-cua"
import { bindCursor } from "remote-cua/browser"
import { openDesktopSession } from "remote-cua/server"
```

Use the browser entry point in the viewer. Run the agent on your server and keep provider credentials there. Install only the adapters you use.

- [Cerebras](https://www.npmjs.com/package/@remote-cua/cerebras) for vision
- [Vercel AI Gateway](https://www.npmjs.com/package/@remote-cua/vercel-gateway) for speech and vision
- [Vercel Sandbox](https://www.npmjs.com/package/@remote-cua/vercel-sandbox) for compute

[SDK reference](https://melbourneandrew.github.io/remote-cua/api/) · [Web example](https://github.com/Melbourneandrew/remote-cua/tree/main/examples/web)

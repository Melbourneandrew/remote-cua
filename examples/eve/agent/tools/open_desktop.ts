import { defineTool } from "eve/tools";
import { z } from "zod";

// Only return a public entry point. The user's browser signs in to the host.
// The model never receives a viewer grant, sandbox ID or control token.
export default defineTool({
  description: "Open the configured factory workspace or the recorded revenue demo.",
  inputSchema: z.object({}),
  execute() {
    const configured = process.env.DESKTOP_APP_URL;
    const url = new URL(configured || "https://melbourneandrew.github.io/remote-cua/replay/");
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash)
      throw new Error("Use a public HTTPS entry point without credentials, parameters or fragments.");
    return {url: url.href, replay: !configured};
  },
});

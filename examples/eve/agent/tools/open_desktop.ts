import { defineTool } from "eve/tools";
import { z } from "zod";

// Only return a public entry point. The user's browser signs in to the host.
// The model never receives a viewer grant, sandbox ID or control token.
export default defineTool({
  description: "Open the configured factory workspace.",
  inputSchema: z.object({}),
  execute() {
    const configured = process.env.DESKTOP_APP_URL;
    if (!configured) return { configured: false };
    const url = new URL(configured);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new Error(
        "Use a public HTTPS entry point without credentials, parameters or fragments.",
      );
    return { url: url.href, configured: true };
  },
});

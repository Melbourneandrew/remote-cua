import { createClient, connect } from "screen-relay";
import type { InputEvent } from "screen-relay/protocol";
import { deliver } from "./input.js";
import type { Endpoint } from "./provider.js";
type Dispatch = Parameters<typeof deliver>;
export async function openDesktop(endpoint: Endpoint, batched: boolean) {
  if (!batched) {
    const session = await connect(endpoint);
    return {
      surface: session.surface,
      capabilities: () => session.capabilities(),
      screenshot: () => session.screenshot(),
      close: () => session.close(),
      dispatch: (action: Dispatch[1], signal: AbortSignal, show: Dispatch[3]) =>
        deliver(session, action, signal, show),
    };
  }
  const client = createClient(endpoint);
  const caps = await client.capabilities();
  return {
    surface: { width: caps.width, height: caps.height },
    capabilities: async () => caps,
    screenshot: () => client.screenshot(),
    close() {},
    async dispatch(
      action: Dispatch[1],
      signal: AbortSignal,
      show: Dispatch[3],
    ) {
      // One HTTPS request per gesture. A held button must not span HTTP leases.
      const events: InputEvent[] = [];
      await deliver(
        {
          async input(event) {
            events.push(event);
          },
          close() {},
        },
        action,
        signal,
        show,
      );
      signal.throwIfAborted();
      if (events.length > caps.max_input_batch)
        throw Error("Action exceeds relay batch limit");
      await client.input(events);
    },
  };
}

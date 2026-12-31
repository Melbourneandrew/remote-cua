// Mount at a single application route. The host authenticates the requester,
// checks CSRF, binds to an authorized desktop and issues a fresh watch URL.
enum Method {
  Post = "POST",
}
/** Create a POST handler that issues a watch URL for an authorized viewer. Check identity, origin and desktop access in `authorize`. Return null to deny access. The watch URL must use HTTPS. */
export function createComputerHandler<T extends object>(options: {
  authorize(request: Request): Promise<T | null>;
  watch(identity: T, signal: AbortSignal): Promise<URL>;
}) {
  return async function handle(request: Request): Promise<Response> {
    const headers = { "Cache-Control": "private, no-store" };
    if (request.method !== Method.Post)
      return new Response(null, {
        status: 405,
        headers: { ...headers, Allow: Method.Post },
      });
    const identity = await options.authorize(request);
    if (!identity) return new Response(null, { status: 403, headers });
    request.signal.throwIfAborted();
    const url = await options.watch(identity, request.signal);
    if (url.protocol !== Protocol.Secure || url.username || url.password)
      throw new Error("Expected a secure viewer URL");
    return Response.json({ url: url.href }, { headers });
  };
}
enum Protocol {
  Secure = "https:",
}
export type { DesktopLogger, LoggingOptions } from "./logging.js";
export {
  FrameSource,
  Delivery,
  type DesktopPlanner,
  type Dispatch,
  type ApplicationPolicy,
  type ExecutionOptions,
} from "./control.js";
export * from "./session.js";
export { ActionKind, Key, type Action } from "./actions.js";

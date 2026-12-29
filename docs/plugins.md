> Design notes and historical experiments. See [current architecture](architecture.md) for implementation status.

# Optional providers for remote-cua

**Recommendation** — Let applications import only the providers they use. A sandbox factory describes how to reach a desktop. The origin of the sandbox determines who may stop it. Keep that decision independent of which realtime model is listening.

## Application API

Server-side TypeScript. The current adapter acquires compute only. The table below describes the planned relay readiness checks. Each example shows the sandbox portion of the configuration.

```ts
import { createComputer } from "remote-cua"
import { vercel } from "@remote-cua/vercel-sandbox"
import type { Sandbox } from "@vercel/sandbox"

async function reuse(existing: Sandbox) {
  return createComputer({ sandbox: vercel(existing) })
}

async function provision() {
  return createComputer({ sandbox: vercel() })
}
```

Both factories are lazy. The application can configure its native sandbox with its own credentials, network policy and image before passing it in. The adapter accepts a live native handle directly. Keep options for provisioning separate from this overload so an invalid handle cannot silently trigger a new billable sandbox.

| Call | On first connection | On computer close or failed startup |
| --- | --- | --- |
| `vercel(existing)` | Verify the running desktop and relay are compatible. Fail with setup guidance if unavailable. | Release only connections and grants created by this computer. Leave the sandbox, existing relay and caller's handles running. |
| `vercel()` | Create a fresh desktop with explicit ephemeral storage and a bounded lifetime. Wait for relay readiness. | Release connections and grants, then stop the created sandbox even if relay setup failed. |

Keep a single cleanup promise per computer. Register cleanup as soon as each resource is acquired. On cancellation, clean up even if provisioning finishes late. Report cleanup failures alongside the original error and include the sandbox ID for recovery. Never infer ownership from the sandbox name, a successful connection or an ID lookup. A reconnect must preserve the original ownership decision.

## Package boundaries

- **Core** exports versioned provider interfaces and shared TypeScript enums through a public subpath. It coordinates the realtime session, observation, takeover and ordered input. It has no imports or re-exports of concrete plugins, including in public declaration files.
- **Sandbox plugin** takes a native handle or provisions a new one. Its acquisition method takes an abort signal and returns a desktop connection and an idempotent release function. Keep the native handle, host credentials and shutdown logic private to that closure. Use a compatible core peer dependency and declare the native SDK as a peer when applications pass native instances.
- **Realtime model plugin** owns one bidirectional model session, media conversion and provider event translation. It advertises supported media and interruption capabilities before the computer acquires a paid sandbox. Reject incompatible combinations early. Keep model credentials server-side. Replacing or disconnecting the model must never stop a borrowed desktop.
- **Application** installs and imports trusted packages explicitly. No scanning installed modules or resolving arbitrary package names from requests. A third party can implement the same public interfaces without a core registry change. Keep provider identifiers open to extension and use enums for closed sets such as lifecycle states.

Use separate npm packages for opt-in installation. [npm's optionalDependencies](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/#optionaldependencies) still install by default and allow install failures. A root package listing every vendor there would pull unrelated SDKs into ordinary installs.

## Evidence behind the design

| Precedent | Documented behavior | Implication for remote-cua |
| --- | --- | --- |
| [Docling plugins](https://github.com/docling-project/docling/blob/1576517131461757620d1acec062f25e3cf16d82/docs/concepts/plugins.md) | Third parties register Python entry points with pluggy. Users explicitly enable external plugins. | Keep the opt-in. In TypeScript, passing an imported factory makes the choice visible in application code. |
| [AI SDK custom providers](https://ai-sdk.dev/providers/community-providers/custom-providers) | Independent npm packages implement a shared specification and expose provider factories. | Publish a small contract that others can implement. Define realtime media and interruption semantics specifically for computer use. |
| [Archil AI SDK integration](https://docs.archil.com/integrations/ai-sdk#sandbox-session) | `createArchilSandboxSession(sandbox)` wraps an existing instance. The caller retains responsibility for creation, stopping and deletion. | Closest precedent for `vercel(existing)`. Archil's shell and file operations alone do not establish desktop streaming support. |
| [Playwright Browser.close](https://playwright.dev/docs/api/class-browser#browser-close) | Closing a launched browser terminates it. Closing a connected browser removes that client's contexts and disconnects. | One public close operation can respect ownership if the adapter records it at acquisition. |
| [Vercel Sandbox persistence](https://vercel.com/kb/guide/vercel-sandbox-duration-and-persistence) | Persistent sandboxes can snapshot on stop and resume on subsequent operations. | Set persistence explicitly when provisioning. Avoid probing borrowed sandboxes with commands that could resume a stopped session. |

## Contract tests before release

1. Install packed core alone in a clean project. Type-check and import it with no vendor SDK present. Install a third-party test adapter without modifying core.
2. Pass an existing sandbox. Verify identity and zero create, stop or delete calls across normal close, failed handshake, takeover and reconnect.
3. Provision a sandbox. Inject failures after creation, during relay setup and during model connection. Race cancellation with a late create response and call close twice. Verify one stop attempt per created sandbox and surface any failure.
4. Trigger human takeover during a pending input. Discard stale actions, keep the desktop alive and require explicit resume with a fresh observation. Verify that a new model connection cannot regain control on its own.

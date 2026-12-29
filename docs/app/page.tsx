import {
  DocsPage,
  DocsBody,
  DocsTitle,
  DocsDescription,
} from "fumadocs-ui/page";
const repo = "https://github.com/Melbourneandrew/remote-cua";
export default function Guide() {
  return (
    <DocsPage tableOfContent={{ enabled: false }}>
      <DocsTitle>Voice control for a remote desktop</DocsTitle>
      <DocsDescription>
        Run a silent computer-use session inside your own application. Keep the
        model keys on your server.
      </DocsDescription>
      <DocsBody>
        <p>
          <a href={(process.env.NEXT_PUBLIC_BASE_PATH || "") + "/replay/"}>
            Watch the four-click replay →
          </a>
        </p>
        <p>
          In a Linux desktop running screen-relay, a synthetic voice opened a
          date filter, selected last month, chose Europe and sorted by revenue.
          Both runs reached all four expected states. Each step used its own
          spoken instruction. The replay uses captured frames and illustrative
          motion timing.
        </p>
        <h2>Run locally</h2>
        <pre>
          <code>{`git clone ${repo}.git
cd remote-cua
pnpm install --frozen-lockfile
pnpm test
pnpm dev`}</code>
        </pre>
        <p>
          Use Node 24, pnpm 9.15 and FFmpeg. The{" "}
          <a href={repo + "/tree/main/examples/web"}>web demo</a> simulates
          control. For real clicks follow the{" "}
          <a href={repo + "/tree/main/experiments/desktop"}>
            Docker experiment
          </a>
          . The <a href={repo + "/tree/main/examples/eve"}>Eve example</a>{" "}
          provides an authenticated agent entry point for handing off to a
          workspace.
        </p>
        <h2>Own the session</h2>
        <p>
          The packages are local workspaces. Supply an existing Vercel Sandbox
          to borrow it. Calling vercel() provisions a new machine that may incur
          charges. The lease handles compute only. Install the desktop and relay
          separately.
        </p>
        <pre>
          <code>{`import { createComputer } from "remote-cua"
import { vercel } from "@remote-cua/vercel-sandbox"

const computer = await createComputer({ sandbox: vercel(existing) })
try {
  // Use computer.desktop on the trusted server.
} finally {
  await computer.close()
}`}</code>
        </pre>
        <h2>Route pixels and input</h2>
        <p>
          Give the browser a watch grant. Let one trusted process own input and
          read frames from the guest. Refresh the latest image on screen
          changes, drop obsolete frames and validate the desktop revision before
          each click. On interruption, cancel pending work and invalidate the
          previous control epoch.
        </p>
        <p>
          For transcribed commands use a final transcript plus the current
          frame. A native audiovisual provider can consume audio, frames and
          receipts independently. Neither path needs voice playback.
        </p>
        <p>
          Read the{" "}
          <a href={repo + "/blob/main/docs/architecture.md"}>
            design decisions and sources
          </a>{" "}
          or inspect the{" "}
          <a href={repo + "/tree/main/evals/grounding"}>
            coordinate evaluations
          </a>
          .
        </p>
      </DocsBody>
    </DocsPage>
  );
}

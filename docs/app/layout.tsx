import "./style.css";
import { RootProvider } from "fumadocs-ui/provider/next";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import type { ReactNode } from "react";
export const metadata = { title: "remote-cua · Desktop control" };
const repo = "https://github.com/Melbourneandrew/remote-cua";
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <RootProvider search={{ enabled: false }}>
          <DocsLayout
            nav={{ title: "remote-cua" }}
            githubUrl={repo}
            tree={{
              name: "Guide",
              children: [
                { type: "page", name: "Start here", url: "/" },
                {
                  type: "page",
                  name: "Desktop replay ↗",
                  url: (process.env.NEXT_PUBLIC_BASE_PATH || "") + "/replay/",
                  external: true,
                },
                {
                  type: "page",
                  name: "Provider experiments ↗",
                  url: repo + "/blob/main/docs/vercel-precedents.md",
                  external: true,
                },
                {
                  type: "page",
                  name: "Examples ↗",
                  url: repo + "/tree/main/examples",
                  external: true,
                },
              ],
            }}
          >
            {children}
          </DocsLayout>
        </RootProvider>
      </body>
    </html>
  );
}

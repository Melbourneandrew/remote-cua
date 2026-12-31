import { SessionMap, ClickSequence } from "../diagrams";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, ArrowLeft, Menu, ChevronDown } from "lucide-react";
import { source } from "../source";
import { CodeBlock } from "../code-block";
import { Outline } from "../outline";

type Props = { params: Promise<{ slug?: string[] }> };
const sections = [
  { title: "Getting started", pages: ["", "setup"] },
  { title: "Architecture", pages: ["session", "perception", "control"] },
  {
    title: "Reference",
    pages: [
      "packages",
      "api",
      ...source
        .getPages()
        .filter((p) => p.slugs[0] === "api" && p.slugs.length > 1)
        .map((p) => p.slugs.join("/"))
        .sort(),
      "deployment",
      "experiments",
    ],
  },
];

export function generateStaticParams() {
  return source.generateParams();
}
const site = "https://melbourneandrew.github.io/remote-cua/";
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = source.getPage((await params).slug);
  if (!page) notFound();
  const title = page.data.title + " · remote-cua";
  const preview = {
    title: page.slugs.length ? title : "remote-cua",
    description: page.data.description,
  };
  return {
    title,
    description: page.data.description,
    openGraph: {
      ...preview,
      type: "website",
      siteName: "remote-cua",
      url: site + page.slugs.map((slug) => slug + "/").join(""),
    },
    twitter: { ...preview, card: "summary_large_image" },
  };
}

export default async function Page({ params }: Props) {
  const page = source.getPage((await params).slug);
  if (!page) notFound();
  const groups = sections.map((group) => ({
    title: group.title,
    pages: group.pages.map((slug) =>
      source.getPage(slug ? slug.split("/") : [])!,
    ),
  }));
  const pages = groups.flatMap((group) => group.pages);
  const index = pages.findIndex((entry) => entry.url === page.url);
  const previous = pages[index - 1];
  const next = pages[index + 1];
  const { title, description, body: Body, toc } = page.data;
  const links = groups.map((group) => (
    <div className="group" key={group.title}>
      <strong>{group.title}</strong>
      {group.pages
        .filter((p) => p.slugs.length < 2 || page.slugs[0] === "api")
        .map((p) => (
          <Link
            key={p.url}
            className={p.slugs.length > 1 ? "subpage" : undefined}
            href={p.url}
            aria-current={p.url === page.url ? "page" : undefined}
          >
            {p.data.title.replace("@remote-cua/", "")}
          </Link>
        ))}
    </div>
  ));
  return (
    <main>
      <nav aria-label="Docs">
        <div>{links}</div>
        <details>
          <summary>
            <Menu size={17} />
            {title}
            <ChevronDown size={16} />
          </summary>
          {links}
        </details>
      </nav>
      <article
        id="content"
        className={page.slugs[0] === "api" ? "api" : undefined}
      >
        <h1>{title}</h1>
        <p className="lead">{description} </p>
        <Body
          components={{
            pre: CodeBlock,
            SessionMap,
            ClickSequence,
            a: ({ href, children }: React.ComponentProps<"a">) =>
              href?.startsWith("/") ? (
                <Link href={href}>{children}</Link>
              ) : (
                <a href={href}>{children}</a>
              ),
          }}
        />
        <footer>
          {previous && (
            <Link href={previous.url}>
              <ArrowLeft size={16} />
              {previous.data.title}
            </Link>
          )}
          {next && (
            <Link rel="next" href={next.url}>
              {next.data.title}
              <ArrowRight size={16} />
            </Link>
          )}
        </footer>
      </article>
      <Outline items={toc} />
    </main>
  );
}

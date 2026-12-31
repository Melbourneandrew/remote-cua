import { GeistSans as sans } from "geist/font/sans";
import { GeistMono as mono } from "geist/font/mono";
import "./style.css";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import Search from "./search";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>
        <a className="skip" href="#content">
          Skip to content
        </a>
        <header>
          <div>
            <Link href="/" className="brand">
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                width="1em"
                height="1em"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.45"
                strokeLinecap="round"
              >
                <rect x="1.5" y="3" width="17" height="11.5" rx="2" />
                <path d="M10 15v2.5m-4 0h8" />
              </svg>
              remote-cua
            </Link>
            <Search />
            <a
              className="repo"
              href="https://github.com/Melbourneandrew/remote-cua"
              aria-label="GitHub repository"
            >
              GitHub <ArrowUpRight size={15} />
            </a>
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/listen", label: "Listening", testId: "tab-listening" },
  { href: "/loops", label: "Loops", testId: "tab-loops" },
  { href: "/stats", label: "Stats", testId: "tab-stats" },
];

export function TabBar() {
  const pathname = usePathname();
  return (
    <nav
      data-testid="tab-bar"
      className="fixed inset-x-0 bottom-0 z-40 flex h-14 border-t border-line bg-player pb-[env(safe-area-inset-bottom)]"
    >
      {TABS.map((tab) => {
        const active = pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            data-testid={tab.testId}
            aria-current={active ? "page" : undefined}
            className={`flex flex-1 items-center justify-center text-sm ${active ? "font-semibold text-ink" : "text-muted"}`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

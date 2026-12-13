"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AccountMenu } from "./account-menu";

const TABS = [
  { href: "/listen", label: "Listening", testId: "tab-listening" },
  { href: "/loops", label: "Loops", testId: "tab-loops" },
  { href: "/stats", label: "Stats", testId: "tab-stats" },
];

export function TabBar() {
  const pathname = usePathname();
  const accountActive = pathname.startsWith("/auth") || pathname.startsWith("/account");
  return (
    <nav
      data-testid="tab-bar"
      className="dock bg-player px-2 pb-[calc(env(safe-area-inset-bottom)+var(--badge-clearance))]"
    >
      <div className="flex h-16 items-center">
        {TABS.map((tab) => {
          const active = pathname === tab.href;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              data-testid={tab.testId}
              aria-current={active ? "page" : undefined}
              className={`flex h-11 flex-1 items-center justify-center text-sm ${active ? "chip-on font-semibold" : "text-muted"}`}
            >
              {tab.label}
            </Link>
          );
        })}
        <AccountMenu active={accountActive} />
      </div>
    </nav>
  );
}

"use client";

import { Suspense, useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Pickers } from "./pickers";
import { PlaybackProvider } from "./playback-provider";
import { PlayerBar } from "./player-bar";
import { SelectionBar } from "./selection-bar";
import { SharePrompt } from "./loop-dialogs";
import { TabBar } from "./tab-bar";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <PlaybackProvider>
      <div className="min-h-dvh bg-paper text-ink">
        {children}
        <Suspense fallback={<ListeningChrome />}>
          <PathBottomStack />
        </Suspense>
        <SharePrompt />
        <Pickers />
        <ServiceWorker />
      </div>
    </PlaybackProvider>
  );
}

function PathBottomStack() {
  const pathname = usePathname();
  const quiet = pathname.startsWith("/auth") || pathname.startsWith("/account");
  return <BottomStack quiet={quiet} />;
}

function ListeningChrome() {
  return (
    <div data-testid="bottom-stack" className="fixed inset-x-0 bottom-0 z-30 flex flex-col gap-2 px-2">
      <SelectionBar />
      <PlayerBar />
      <div className="dock -mx-2 bg-player pb-[var(--badge-clearance)]">
        <div className="h-16" />
      </div>
    </div>
  );
}

function BottomStack({ quiet }: { quiet: boolean }) {
  return (
    <div data-testid="bottom-stack" className="fixed inset-x-0 bottom-0 z-30 flex flex-col gap-2 px-2">
      {quiet ? null : (
        <>
          <SelectionBar />
          <PlayerBar />
        </>
      )}
      <div className="-mx-2">
        <TabBar />
      </div>
    </div>
  );
}

function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.register("/sw.js");
  }, []);
  return null;
}

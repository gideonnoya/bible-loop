"use client";

import { Suspense, useEffect, type ReactNode } from "react";
import { Pickers } from "./pickers";
import { PlaybackProvider } from "./playback-provider";
import { PlayerBar } from "./player-bar";
import { SelectionBar } from "./selection-bar";
import { SharePrompt } from "./loop-dialogs";
import { TabBar } from "./tab-bar";

export function AppShell({ children }: { children: ReactNode }) {
  useEffect(() => {
    const root = document.documentElement;
    const update = () => {
      const viewport = window.visualViewport;
      const gap = viewport ? Math.max(0, window.innerHeight - viewport.offsetTop - viewport.height) : 0;
      root.style.setProperty("--browser-bottom", `${gap}px`);
    };
    update();
    window.visualViewport?.addEventListener("resize", update);
    window.visualViewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      window.visualViewport?.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return (
    <PlaybackProvider>
      <div className="min-h-dvh bg-paper text-ink">
        {children}
        <div
          data-testid="bottom-stack"
          className="fixed inset-x-0 z-30 flex flex-col gap-2 px-2 pb-[env(safe-area-inset-bottom)]"
          style={{ bottom: "var(--browser-bottom, 0px)" }}
        >
          <SelectionBar />
          <PlayerBar />
          <div className="-mx-2">
            <Suspense fallback={null}>
              <TabBar />
            </Suspense>
          </div>
        </div>
        <SharePrompt />
        <Pickers />
        <ServiceWorker />
      </div>
    </PlaybackProvider>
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

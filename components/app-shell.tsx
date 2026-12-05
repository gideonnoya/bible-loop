"use client";

import { Suspense, useEffect, type ReactNode } from "react";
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
        <SelectionBar />
        <PlayerBar />
        <Suspense fallback={null}>
          <TabBar />
        </Suspense>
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

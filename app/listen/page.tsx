"use client";

import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { ScriptureView } from "@/components/scripture-view";
import { usePlayback } from "@/components/playback-provider";

export default function ListenPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-paper" />}>
      <ListenRoute />
    </Suspense>
  );
}

function ListenRoute() {
  const params = useSearchParams();
  const { ready, openShared } = usePlayback();
  const loop = params.get("loop");
  useEffect(() => {
    if (!ready) return;
    openShared(loop);
  }, [ready, openShared, loop]);
  if (!ready) return <div className="min-h-dvh bg-paper" />;
  return <ScriptureView />;
}

"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { LoopConfiguration } from "@/lib/configuration";
import { formatListeningTime } from "@/lib/format";
import { usePlayback } from "./playback-provider";

type Suggestion = {
  key: string;
  name: string;
  seconds: number;
  configuration: LoopConfiguration;
};

export function DiscoveryView() {
  const router = useRouter();
  const [loops, setLoops] = useState<Suggestion[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/discover")
      .then((response) => response.json())
      .then((payload: { loops: Suggestion[] }) => {
        if (!cancelled) setLoops(payload.loops);
      })
      .catch(() => {
        if (!cancelled) setLoops([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main data-testid="discovery-page" className="px-4 pb-80 pt-8">
      <h1 className="font-serif text-4xl">Bible Loop</h1>
      <p className="mt-2 max-w-sm text-sm text-muted">Five loops with the most listening time. The first is the loop of the day.</p>
      {loops === null ? <p className="mt-8 text-sm text-muted">Loading loops.</p> : null}
      {loops?.length === 0 ? (
        <div className="mt-8">
          <p className="text-sm text-muted">No listening time yet.</p>
          <a href="/listen" className="mt-3 inline-flex min-h-11 items-center text-accent">Open the Bible</a>
        </div>
      ) : null}
      <ol className="mt-6 space-y-3">
        {loops?.map((loop, index) => (
          <li key={loop.key}>
            <SuggestionCard loop={loop} day={index === 0} onOpen={() => router.push("/listen")} />
          </li>
        ))}
      </ol>
    </main>
  );
}

function SuggestionCard({
  loop,
  day,
  onOpen,
}: {
  loop: Suggestion;
  day: boolean;
  onOpen: () => void;
}) {
  const playback = usePlayback();
  return (
    <button
      type="button"
      data-testid="suggestion"
      data-day={day ? "true" : "false"}
      className="w-full rounded-xl border border-line px-4 py-4 text-left"
      onClick={() => {
        playback.playConfiguration(loop.configuration);
        onOpen();
      }}
    >
      {day ? <span className="text-xs uppercase tracking-wide text-accent">Loop of the day</span> : null}
      <span className="mt-1 block text-lg">{loop.name}</span>
      <span className="text-sm text-muted">{formatListeningTime(loop.seconds)}</span>
    </button>
  );
}

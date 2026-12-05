"use client";

import * as Slider from "@radix-ui/react-slider";
import { formatListeningTime } from "@/lib/format";
import type { ColorScale, ColorStop } from "@/lib/color";
import { usePlayback } from "./playback-provider";

export function StatsView() {
  const playback = usePlayback();
  const stats = playback.stats;
  return (
    <main data-testid="stats-page" className="px-4 pb-80 pt-6">
      <h1 className="text-2xl">Stats</h1>
      <dl className="mt-6 space-y-4">
        <Stat testId="stat-time" label="Total listening time" value={formatListeningTime(stats?.totalSeconds ?? 0)} />
        <Stat testId="stat-verse" label="Most-listened verse" value={stats?.mostVerse ? `${stats.mostVerse.label} · ${stats.mostVerse.plays}` : "—"} />
        <Stat testId="stat-chapter" label="Most-listened chapter" value={stats?.mostChapter ? `${stats.mostChapter.label} · ${stats.mostChapter.plays} verses` : "—"} />
        <Stat testId="stat-book" label="Most-listened book" value={stats?.mostBook ? `${stats.mostBook.label} · ${stats.mostBook.plays} verses` : "—"} />
        <Stat testId="stat-favorite" label="Favourite loop" value={stats?.favoriteLoop ? `${stats.favoriteLoop.name} · ${formatListeningTime(stats.favoriteLoop.seconds)}` : "—"} />
      </dl>
      <div className="mt-8 space-y-6">
        <div>
          <h2 className="text-lg">App color</h2>
          <div className="mt-3 flex items-center justify-between gap-3">
            <label className="text-sm" htmlFor="app-color">Chrome</label>
            <input
              id="app-color"
              data-testid="app-color"
              type="color"
              value={playback.appColor}
              aria-label="App color"
              onChange={(event) => playback.setAppColor(event.target.value)}
            />
          </div>
          <div className="mt-3 flex items-center justify-between gap-3">
            <label className="text-sm" htmlFor="paper-color">Page</label>
            <input
              id="paper-color"
              data-testid="paper-color"
              type="color"
              value={playback.paperColor}
              aria-label="Page color"
              onChange={(event) => playback.setPaperColor(event.target.value)}
            />
          </div>
        </div>
        <ColorEditor
          title="Verse colors"
          testPrefix="verse"
          scale={playback.colors.verse}
          onChange={(scale) => playback.setColors({ ...playback.colors, verse: scale })}
        />
        <ColorEditor
          title="Chapter colors"
          testPrefix="chapter"
          scale={playback.colors.chapter}
          onChange={(scale) => playback.setColors({ ...playback.colors, chapter: scale })}
        />
        <ColorEditor
          title="Book colors"
          testPrefix="book"
          scale={playback.colors.book}
          onChange={(scale) => playback.setColors({ ...playback.colors, book: scale })}
        />
      </div>
    </main>
  );
}

function Stat({ testId, label, value }: { testId: string; label: string; value: string }) {
  return (
    <div data-testid={testId}>
      <dt className="text-xs uppercase tracking-wide text-muted">{label}</dt>
      <dd className="text-lg">{value}</dd>
    </div>
  );
}

function ColorEditor({
  title,
  testPrefix,
  scale,
  onChange,
}: {
  title: string;
  testPrefix: string;
  scale: ColorScale;
  onChange: (scale: ColorScale) => void;
}) {
  return (
    <section>
      <h2 className="text-lg">{title}</h2>
      <StopEditor testId={`${testPrefix}-start`} label="Starting color" stop={scale.start} onChange={(start) => onChange({ ...scale, start })} />
      <StopEditor testId={`${testPrefix}-end`} label="Ending color" stop={scale.end} onChange={(end) => onChange({ ...scale, end })} />
    </section>
  );
}

function StopEditor({
  testId,
  label,
  stop,
  onChange,
}: {
  testId: string;
  label: string;
  stop: ColorStop;
  onChange: (stop: ColorStop) => void;
}) {
  return (
    <div className="mt-3">
      <div className="flex items-center justify-between gap-3">
        <label className="text-sm" htmlFor={testId}>{label}</label>
        <input
          id={testId}
          data-testid={testId}
          type="color"
          value={stop.hex}
          aria-label={label}
          onChange={(event) => onChange({ ...stop, hex: event.target.value })}
        />
      </div>
      <Slider.Root
        data-testid={`${testId}-alpha`}
        className="relative mt-3 flex h-6 items-center"
        min={0}
        max={100}
        step={1}
        value={[Math.round(stop.alpha * 100)]}
        onValueChange={([value]) => onChange({ ...stop, alpha: value / 100 })}
        aria-label={`${label} opacity`}
      >
        <Slider.Track className="relative h-1 flex-1 rounded bg-line">
          <Slider.Range className="absolute h-full rounded bg-accent" />
        </Slider.Track>
        <Slider.Thumb className="block h-4 w-4 rounded-full border border-accent bg-paper" />
      </Slider.Root>
    </div>
  );
}

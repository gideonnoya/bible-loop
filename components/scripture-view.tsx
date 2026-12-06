"use client";

import { useEffect, useState } from "react";
import { bookName, verseKey, type VerseRef } from "@/lib/bible";
import { compositeOnPaper, exposureColor, readableOn, verseJoin } from "@/lib/color";
import { getCount, selectionVerseRefs, translationsForVerse } from "@/lib/configuration";
import { usePlayback } from "./playback-provider";

type ChapterPayload = {
  verses: { verse: number; texts: Record<string, string> }[];
};

export function ScriptureView() {
  const playback = usePlayback();
  const request = `${playback.displayBook}:${playback.displayChapter}`;
  const [loaded, setLoaded] = useState<{ request: string; text: ChapterPayload | null; failed: boolean }>({
    request: "",
    text: null,
    failed: false,
  });
  const text = loaded.request === request ? loaded.text : null;
  const failed = loaded.request === request && loaded.failed;
  const playingKey = playback.playingVerse ? verseKey(playback.playingVerse) : "";

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/text?book=${playback.displayBook}&chapter=${playback.displayChapter}`, { cache: "no-store" })
      .then((response) => {
        if (!response.ok) throw new Error("text");
        return response.json() as Promise<ChapterPayload>;
      })
      .then((payload) => {
        if (!cancelled) setLoaded({ request, text: payload, failed: false });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ request, text: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [playback.displayBook, playback.displayChapter, request]);

  useEffect(() => {
    if (!playback.centerToken || !text || !playingKey) return;
    const verse = playback.playingVerse;
    if (!verse || verse.book !== playback.displayBook || verse.chapter !== playback.displayChapter) return;
    const element = document.querySelector(`[data-verse-key="${playingKey}"]`);
    element?.scrollIntoView({
      block: "center",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }, [playback.centerToken, playback.displayBook, playback.displayChapter, playback.playingVerse, playingKey, text]);

  const selected = new Set(
    (playback.selection ? selectionVerseRefs(playback.selection) : [])
      .filter((verse) => verse.book === playback.displayBook && verse.chapter === playback.displayChapter)
      .map((verse) => verseKey(verse)),
  );
  const colors = text?.verses.map((verse) => {
    const exposure = playback.stats?.verses[`${playback.displayBook}.${playback.displayChapter}.${verse.verse}`];
    return exposureColor(
      exposure?.seconds ?? 0,
      exposure?.plays ?? 0,
      playback.stats?.maxPlays.verse ?? 0,
      playback.colors.verse,
    );
  }) ?? [];

  return (
    <div data-testid="scripture" className="pb-96">
      <header className="raised sticky top-0 z-20 flex flex-wrap items-center gap-2 bg-paper px-3 py-2">
        <button type="button" data-testid="book-button" className="chip min-h-11 px-3 text-left text-base" onClick={playback.openBookPicker}>
          {bookName(playback.displayBook)}
        </button>
        <button
          type="button"
          data-testid="chapter-button"
          className="chip min-h-11 min-w-11 text-base"
          onPointerDown={(event) => hold(event, () => playback.holdChapter(playback.displayBook, playback.displayChapter))}
          onClick={() => playback.openChapterPicker(playback.displayBook, "browse")}
        >
          {playback.displayChapter}
        </button>
        <button
          type="button"
          data-testid="select-chapters"
          className="chip min-h-11 px-3 text-sm text-muted"
          onClick={() => playback.openChapterPicker(playback.displayBook, "select")}
        >
          Select
        </button>
        <button
          type="button"
          data-testid="download-chapter"
          className="chip ml-auto min-h-11 px-3 text-sm text-accent"
          onClick={() => playback.downloadChapter(playback.displayBook, playback.displayChapter)}
        >
          Download
        </button>
      </header>
      {playback.download ? (
        <p data-testid="download-progress" className="px-4 py-2 text-sm text-muted">
          {playback.download.error ?? `Downloading ${playback.download.label} ${playback.download.done}/${playback.download.total}`}
        </p>
      ) : null}
      {failed ? <p className="px-4 py-8 text-sm text-muted">This chapter did not load.</p> : null}
      {!text && !failed ? <p className="px-4 py-8 text-sm text-muted">Loading the chapter.</p> : null}
      <div className="flex flex-col">
        {text?.verses.map((verse, index) => {
          const ref: VerseRef = { book: playback.displayBook, chapter: playback.displayChapter, verse: verse.verse };
          const key = verseKey(ref);
          const lines = translationsForVerse(playback.configuration, ref).filter((id) => verse.texts[id]);
          const repeats = getCount(playback.configuration, ref);
          const own = colors[index];
          const background = blend(colors[index - 1] ?? null, own, colors[index + 1] ?? null, playback.paperColor);
          const tone = readableOn(own, playback.paperColor);
          const playing = key === playingKey;
          return (
            <article
              key={key}
              data-testid="verse-box"
              data-verse-key={key}
              data-playing={playing ? "true" : "false"}
              data-selected={selected.has(key) ? "true" : "false"}
              data-lines={lines.length}
              className="w-full px-4 py-3 text-left"
              style={{ background, color: tone.ink, ["--verse-muted" as string]: tone.muted, boxShadow: "none", border: 0, marginBottom: "-1px" }}
              onClick={(event) => {
                if (event.currentTarget.getAttribute("data-held") === "true") {
                  event.currentTarget.removeAttribute("data-held");
                  return;
                }
                playback.tapVerse(ref);
              }}
              onPointerDown={(event) => hold(event, () => playback.holdVerse(ref))}
              onContextMenu={(event) => event.preventDefault()}
            >
              {lines.length === 0 ? (
                <p className="font-serif text-lg">
                  <span className="mr-2 text-sm text-[var(--verse-muted)]">{verse.verse}</span>
                  <RepeatMark count={repeats} />
                </p>
              ) : (
                lines.map((id, lineIndex) => (
                  <p key={id} data-testid={`line-${id}`} className={`text-left font-serif text-lg leading-relaxed ${playing && playback.playingTranslation === id ? "font-medium" : ""}`}>
                    {lineIndex === 0 ? <span className={`mr-2 align-baseline text-sm text-[var(--verse-muted)] ${selected.has(key) ? "font-semibold underline" : ""}`}>{verse.verse}</span> : <span className="mr-2 inline-block w-6" />}
                    {lineIndex === 0 ? <RepeatMark count={repeats} /> : null}
                    <span className="mr-2 align-baseline text-[0.65rem] tracking-wide text-[var(--verse-muted)]">{id}</span>
                    {verse.texts[id]}
                  </p>
                ))
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}

function RepeatMark({ count }: { count: number }) {
  if (count <= 1) return null;
  return (
    <span data-testid="verse-repeats" className="mr-2 align-baseline text-[0.65rem] tracking-wide text-[var(--verse-muted)]">
      ×{count}
    </span>
  );
}

const held = new WeakMap<EventTarget, number>();

function hold(event: React.PointerEvent, onHold: () => void) {
  const target = event.currentTarget;
  window.clearTimeout(held.get(target));
  const timer = window.setTimeout(() => {
    target.setAttribute("data-held", "true");
    onHold();
  }, 480);
  held.set(target, timer);
  const clear = () => window.clearTimeout(timer);
  target.addEventListener("pointerup", clear, { once: true });
  target.addEventListener("pointercancel", clear, { once: true });
  target.addEventListener("pointerleave", clear, { once: true });
}

function blend(previous: string | null, own: string | null, next: string | null, paper: string) {
  const mid = compositeOnPaper(own, paper);
  const top = verseJoin(own, previous, paper);
  const bottom = verseJoin(own, next, paper);
  if (top === mid && bottom === mid) return mid;
  // The shared edge is only the last pixels. A long fade paints a darker band on the lighter verse.
  if (top === mid) return `linear-gradient(to bottom, ${mid} 0px, ${mid} calc(100% - 2px), ${bottom} 100%)`;
  if (bottom === mid) return `linear-gradient(to bottom, ${top} 0px, ${mid} 2px, ${mid} 100%)`;
  return `linear-gradient(to bottom, ${top} 0px, ${mid} 2px, ${mid} calc(100% - 2px), ${bottom} 100%)`;
}

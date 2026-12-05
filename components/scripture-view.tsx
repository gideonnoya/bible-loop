"use client";

import { useEffect, useState } from "react";
import { bookName, verseKey, type VerseRef } from "@/lib/bible";
import { exposureColor } from "@/lib/color";
import { selectionVerseRefs } from "@/lib/configuration";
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
    fetch(`/api/text?book=${playback.displayBook}&chapter=${playback.displayChapter}`)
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
    <div data-testid="scripture" className="pb-80">
      <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-line/80 bg-paper/95 px-4 py-3 backdrop-blur">
        <button type="button" data-testid="book-button" className="min-h-11 text-left text-base" onClick={playback.openBookPicker}>
          {bookName(playback.displayBook)}
        </button>
        <button
          type="button"
          data-testid="chapter-button"
          className="min-h-11 min-w-11 text-base"
          onPointerDown={(event) => hold(event, () => playback.holdChapter(playback.displayBook, playback.displayChapter))}
          onClick={() => playback.openChapterPicker(playback.displayBook, "browse")}
        >
          {playback.displayChapter}
        </button>
        <button
          type="button"
          data-testid="select-chapters"
          className="min-h-11 rounded border border-line px-3 text-sm"
          onClick={() => playback.openChapterPicker(playback.displayBook, "select")}
        >
          Select
        </button>
        <button
          type="button"
          data-testid="download-chapter"
          className="ml-auto min-h-11 text-sm text-accent"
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
      <div>
        {text?.verses.map((verse, index) => {
          const ref: VerseRef = { book: playback.displayBook, chapter: playback.displayChapter, verse: verse.verse };
          const key = verseKey(ref);
          const lines = playback.configuration.translations.filter((id) => verse.texts[id]);
          const own = colors[index];
          const background = blend(colors[index - 1] ?? null, own, colors[index + 1] ?? null);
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
              style={{
                background,
                boxShadow: selected.has(key) ? "inset 0 0 0 2px #6d4c2f" : "inset 0 -1px 0 rgba(33,28,22,0.08)",
              }}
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
                  <span className="mr-2 text-sm text-muted">{verse.verse}</span>
                </p>
              ) : (
                lines.map((id, lineIndex) => (
                  <p key={id} data-testid={`line-${id}`} className={`text-left font-serif text-lg leading-relaxed ${playing && playback.playingTranslation === id ? "text-ink" : "text-ink/90"}`}>
                    {lineIndex === 0 ? <span className="mr-2 align-baseline text-sm text-muted">{verse.verse}</span> : <span className="mr-2 inline-block w-6" />}
                    <span className="mr-2 align-baseline text-[0.65rem] tracking-wide text-muted">{id}</span>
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

function blend(previous: string | null, own: string | null, next: string | null) {
  const paper = "#f3eee4";
  const top = previous ?? paper;
  const mid = own ?? paper;
  const bottom = next ?? paper;
  return `linear-gradient(to bottom, ${top} 0%, ${mid} 16%, ${mid} 84%, ${bottom} 100%)`;
}

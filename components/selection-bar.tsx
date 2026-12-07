"use client";

import { useEffect, useState } from "react";
import { DEFAULT_TRANSLATION_ORDER, verseKey } from "@/lib/bible";
import { formatWhen } from "@/lib/format";
import { flattenRange, loopLabel, selectionVerseRefs, translationsForVerse } from "@/lib/configuration";
import { authClient } from "@/lib/auth/client";
import { usePlayback } from "./playback-provider";

export function SelectionBar() {
  const playback = usePlayback();
  const session = authClient.useSession();
  const accountId = session.data?.user?.id ?? "";
  const selection = playback.selection;
  const [exposure, setExposure] = useState<{ key: string; plays: number; byTranslation: Record<string, { plays: number }>; lastPlayedAt: string | null } | null>(null);

  const single = selection && selection.kind === "verses" && (!selection.end || (selection.anchor.book === selection.end.book && selection.anchor.chapter === selection.end.chapter && selection.anchor.verse === selection.end.verse))
    ? selection.anchor
    : null;

  const singleKey = single ? `${single.book}.${single.chapter}.${single.verse}` : "";
  const shown = exposure && exposure.key === singleKey ? exposure : null;
  useEffect(() => {
    if (!single || !playback.anonId) return;
    let cancelled = false;
    const key = `${single.book}.${single.chapter}.${single.verse}`;
    fetch(`/api/exposure?book=${single.book}&chapter=${single.chapter}&verse=${single.verse}`)
      .then((response) => response.json())
      .then((payload) => {
        if (!cancelled) setExposure({ key, ...payload });
      })
      .catch(() => {
        if (!cancelled) setExposure({ key, plays: 0, byTranslation: {}, lastPlayedAt: null });
      });
    return () => {
      cancelled = true;
    };
  }, [playback.anonId, single, accountId]);

  if (!selection) return null;
  const loopKeys = new Set(flattenRange(playback.configuration.range).map((verse) => verseKey(verse)));
  const continueAt = selectionVerseRefs(selection).find((ref) => loopKeys.has(verseKey(ref))) ?? null;
  const label = selection.kind === "chapters"
    ? loopLabel({
        range: { kind: "chapters", book: selection.book, chapters: selection.chapters },
        translations: playback.configuration.translations,
        counts: {},
      })
    : loopLabel({
        range: { kind: "verses", start: selection.anchor, end: selection.end ?? selection.anchor },
        translations: playback.configuration.translations,
        counts: {},
      });
  const heard = shown
    ? Object.entries(shown.byTranslation)
        .filter(([, item]) => item.plays > 0)
        .map(([id, item]) => `${id} ${item.plays}`)
        .join(", ")
    : "";

  return (
    <div data-testid="selection-bar" className="floating rounded-2xl bg-player px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <p data-testid="selection-label" className="truncate text-sm">{label}</p>
        <button
          type="button"
          data-testid="close-selection"
          className="chip grid h-9 w-9 shrink-0 place-items-center text-muted"
          onClick={playback.clearSelection}
          aria-label="Close"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true" className="h-3.5 w-3.5">
            <path d="M3.5 3.5 12.5 12.5M12.5 3.5 3.5 12.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      {single ? (
        <p data-testid="verse-exposure" className="py-1 text-xs text-muted">
          {shown
            ? `Heard ${shown.plays} times${heard ? ` · ${heard}` : ""} · ${formatWhen(shown.lastPlayedAt)}`
            : "Loading how often this verse was heard."}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-1 pt-1" data-testid="verse-translations">
        {DEFAULT_TRANSLATION_ORDER.map((id) => {
          const refs = selectionVerseRefs(selection);
          const included = refs.filter((ref) => translationsForVerse(playback.configuration, ref).includes(id)).length;
          const pressed = included === 0 ? false : included === refs.length ? true : "mixed";
          return (
            <button
              key={id}
              type="button"
              data-testid={`verse-translation-${id}`}
              aria-pressed={pressed === "mixed" ? "mixed" : pressed}
              aria-label={`${id} for the selected verses`}
              className={`min-h-11 px-3 text-sm ${pressed === false ? "chip text-muted" : "chip-accent"}`}
              onClick={() => playback.toggleVerseTranslation(id)}
            >
              {id}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <div className="flex items-center gap-2" data-testid="repeat-control">
          <button type="button" className="chip min-h-11 min-w-11 text-muted" onClick={() => playback.setPendingCount(playback.pendingCount - 1)} aria-label="Decrease repeats">
            −
          </button>
          <span data-testid="pending-count" className="w-8 text-center text-sm">{playback.pendingCount}</span>
          <button type="button" className="chip min-h-11 min-w-11 text-muted" onClick={() => playback.setPendingCount(playback.pendingCount + 1)} aria-label="Increase repeats">
            +
          </button>
        </div>
        <button
          type="button"
          data-testid="set-repeats"
          disabled={!playback.repeatsApply}
          className="chip min-h-11 px-3 text-sm text-accent disabled:text-muted"
          onClick={() => playback.setRepeats()}
        >
          Set repeats
        </button>
        <button type="button" data-testid="set-loop" className="chip-accent min-h-11 px-3 text-sm" onClick={playback.setAsLoop}>
          Set as loop
        </button>
        {continueAt ? (
          <button
            type="button"
            data-testid="continue-from-verse"
            className="chip min-h-11 px-3 text-sm text-accent"
            onClick={() => playback.continueFromVerse(continueAt)}
          >
            Continue from here
          </button>
        ) : null}
      </div>
      {!playback.repeatsApply ? <p className="pt-1 text-xs text-muted">These verses are outside the current loop.</p> : null}
      <span className="sr-only">{selectionVerseRefs(selection).length}</span>
    </div>
  );
}

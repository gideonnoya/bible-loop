"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as Popover from "@radix-ui/react-popover";
import { useEffect, useState } from "react";
import { DEFAULT_TRANSLATION_ORDER, SLEEP_MINUTES, SPEEDS, bookName, type TranslationId } from "@/lib/bible";
import { getCount, loopLabel } from "@/lib/configuration";
import { encodeLoop } from "@/lib/configuration";
import { formatSpeed } from "@/lib/format";
import { bindPlayerProgress, usePlayback } from "./playback-provider";

const menuItem = "flex min-h-11 cursor-pointer items-center rounded px-3 text-sm outline-none data-[highlighted]:bg-line";

export function PlayerBar() {
  const playback = usePlayback();
  const [now, setNow] = useState(0);
  const [saveOpen, setSaveOpen] = useState(false);
  const count = playback.playingVerse ? getCount(playback.configuration, playback.playingVerse) : 1;

  useEffect(() => {
    if (!playback.sleepUntil) return;
    const update = () => setNow(Date.now());
    const first = window.setTimeout(update, 0);
    const id = window.setInterval(update, 15000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [playback.sleepUntil]);

  const minutesLeft = playback.sleepUntil && now
    ? Math.max(1, Math.ceil((playback.sleepUntil - now) / 60_000))
    : null;

  return (
    <div data-testid="player" className="fixed inset-x-0 bottom-14 z-30 border-t border-line bg-player">
      <div className="h-0.5 overflow-hidden bg-line">
        <div ref={bindPlayerProgress} data-testid="player-progress" className="h-full origin-left bg-accent" style={{ transform: "scaleX(0)" }} />
      </div>
      {playback.offline ? (
        <OfflineNotice />
      ) : (
        <div className="px-2 py-1.5">
          <div className="flex items-baseline justify-between gap-3 px-1">
            <div data-testid="now-playing" className="truncate text-sm">
              {playback.playingVerse
                ? `${bookName(playback.playingVerse.book)} ${playback.playingVerse.chapter}:${playback.playingVerse.verse}`
                : loopLabel(playback.configuration)}
            </div>
            <div data-testid="repeat-indicator" className="shrink-0 truncate text-xs text-muted">
              {playback.playingTranslation ?? playback.configuration.translations[0]} · {playback.cursor.repeatIndex + 1}/{count}
              {minutesLeft ? ` · ${minutesLeft} min` : ""}
            </div>
          </div>
          <div className="flex items-center justify-between">
            <button
              type="button"
              data-testid="play-pause"
              onClick={playback.togglePlay}
              className="min-h-11 min-w-16 rounded-full bg-accent px-3 text-sm text-white"
            >
              {playback.playing ? "Pause" : "Play"}
            </button>
            <SpeedMenu />
            <SleepMenu minutesLeft={minutesLeft} />
            <TranslationsMenu />
            <button type="button" data-testid="save-loop" className="min-h-11 px-2 text-sm text-accent" onClick={() => setSaveOpen(true)}>
              Save
            </button>
            <ShareButton />
          </div>
        </div>
      )}
      {saveOpen ? <SaveForm onClose={() => setSaveOpen(false)} /> : null}
    </div>
  );
}

function SpeedMenu() {
  const { speed, setSpeed } = usePlayback();
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger data-testid="speed-button" className="min-h-11 px-2 text-sm text-ink">
        {formatSpeed(speed)}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content side="top" align="end" className="z-50 min-w-24 rounded-lg border border-line bg-player p-1 shadow-lg">
          {SPEEDS.map((item) => (
            <DropdownMenu.Item key={item} className={menuItem} data-testid={`speed-${item}`} onSelect={() => setSpeed(item)}>
              {formatSpeed(item)}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function SleepMenu({ minutesLeft }: { minutesLeft: number | null }) {
  const { setSleepMinutes, sleepUntil } = usePlayback();
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger data-testid="sleep-button" className="min-h-11 px-2 text-sm text-ink">
        {minutesLeft ? `${minutesLeft}m` : sleepUntil ? "On" : "Sleep"}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content side="top" align="end" className="z-50 min-w-28 rounded-lg border border-line bg-player p-1 shadow-lg">
          {SLEEP_MINUTES.map((minutes) => (
            <DropdownMenu.Item key={minutes} className={menuItem} data-testid={`sleep-${minutes}`} onSelect={() => setSleepMinutes(minutes)}>
              {minutes} min
            </DropdownMenu.Item>
          ))}
          <DropdownMenu.Item className={menuItem} data-testid="sleep-off" onSelect={() => setSleepMinutes(null)}>
            Off
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function TranslationsMenu() {
  const { configuration, setTranslations } = usePlayback();
  const move = (index: number, direction: -1 | 1) => {
    const next = [...configuration.translations];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    setTranslations(next);
  };
  const toggle = (id: TranslationId) => {
    if (configuration.translations.includes(id)) {
      if (configuration.translations.length === 1) return;
      setTranslations(configuration.translations.filter((item) => item !== id));
      return;
    }
    setTranslations([...configuration.translations, id]);
  };
  return (
    <Popover.Root>
      <Popover.Trigger data-testid="translations-button" className="min-h-11 px-2 text-sm text-ink">
        Texts
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content side="top" align="end" className="z-50 w-56 rounded-lg border border-line bg-player p-3 shadow-lg">
          <p className="mb-2 text-xs text-muted">Order used for reading and playback</p>
          <ul className="space-y-1">
            {configuration.translations.map((id, index) => (
              <li key={id} className="flex items-center justify-between gap-2 text-sm">
                <span>{id}</span>
                <span className="flex gap-1">
                  <button type="button" className="min-h-9 px-2" data-testid={`translation-up-${id}`} onClick={() => move(index, -1)} aria-label={`Move ${id} up`}>
                    Up
                  </button>
                  <button type="button" className="min-h-9 px-2" data-testid={`translation-down-${id}`} onClick={() => move(index, 1)} aria-label={`Move ${id} down`}>
                    Down
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex gap-2">
            {DEFAULT_TRANSLATION_ORDER.map((id) => {
              const on = configuration.translations.includes(id);
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`translation-toggle-${id}`}
                  aria-pressed={on}
                  onClick={() => toggle(id)}
                  className={`min-h-9 flex-1 rounded border text-xs ${on ? "border-accent text-accent" : "border-line text-muted"}`}
                >
                  {id}
                </button>
              );
            })}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function ShareButton() {
  const { configuration } = usePlayback();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      data-testid="share-loop"
      className="min-h-11 px-2 text-sm text-accent"
      onClick={async () => {
        const link = `${window.location.origin}/listen?loop=${encodeLoop(configuration)}`;
        if (navigator.share) {
          try {
            await navigator.share({ title: "Bible Loop", url: link });
            return;
          } catch {
            /* fall through to copy when share is dismissed or unavailable */
          }
        }
        await navigator.clipboard.writeText(link);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? "Copied" : "Share"}
    </button>
  );
}

function SaveForm({ onClose }: { onClose: () => void }) {
  const { saveCurrent } = usePlayback();
  const [name, setName] = useState("");
  const [favorite, setFavorite] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      data-testid="save-form"
      className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!name.trim()) {
          setError("A name is required.");
          return;
        }
        try {
          await saveCurrent(name.trim(), favorite);
          onClose();
        } catch {
          setError("The loop could not be saved.");
        }
      }}
    >
      <input
        data-testid="save-name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="Name this loop"
        aria-label="Loop name"
        className="min-h-11 flex-1 rounded border border-line bg-paper px-3 text-sm"
      />
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input data-testid="save-favorite" type="checkbox" checked={favorite} onChange={(event) => setFavorite(event.target.checked)} />
        Favourite
      </label>
      <button type="submit" data-testid="save-submit" className="min-h-11 rounded bg-accent px-3 text-sm text-white">
        Save
      </button>
      <button type="button" className="min-h-11 px-2 text-sm text-muted" onClick={onClose}>
        Close
      </button>
      {error ? <p className="w-full text-xs text-accent">{error}</p> : null}
    </form>
  );
}

function OfflineNotice() {
  const { offline, download, downloadChapter, downloadBook } = usePlayback();
  if (!offline) return null;
  const name = bookName(offline.book);
  const message = offline.bookHasAny
    ? `${name} ${offline.chapter} isn't on this device. Download this chapter to listen offline.`
    : `${name} isn't on this device. Download the book to listen offline.`;
  return (
    <div data-testid="offline-message" className="space-y-2 px-3 py-3 text-sm">
      <p>{message}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" data-testid="offline-download-chapter" className="min-h-11 rounded border border-accent px-3 text-accent" onClick={() => downloadChapter(offline.book, offline.chapter)}>
          Download {name} {offline.chapter}
        </button>
        <button type="button" data-testid="offline-download-book" className="min-h-11 rounded bg-accent px-3 text-white" onClick={() => downloadBook(offline.book)}>
          Download {name}
        </button>
      </div>
      {download ? <p data-testid="download-progress">{download.error ?? `${download.label} ${download.done}/${download.total}`}</p> : null}
    </div>
  );
}

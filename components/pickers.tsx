"use client";

import * as Dialog from "@radix-ui/react-dialog";
import * as Progress from "@radix-ui/react-progress";
import * as ToggleGroup from "@radix-ui/react-toggle-group";
import { useState } from "react";
import { BOOKS, DEFAULT_TRANSLATION_ORDER, TRANSLATIONS, bookName, chapterKey, type TranslationId } from "@/lib/bible";
import { bookHasDownload } from "@/lib/client-api";
import { exposureColor, readableOn } from "@/lib/color";
import { usePlayback } from "./playback-provider";

export function Pickers() {
  const playback = usePlayback();
  const picker = playback.picker;
  const [downloadBookCode, setDownloadBookCode] = useState<string | null>(null);
  return (
    <>
      <Dialog.Root open={picker !== null} onOpenChange={(open) => { if (!open) playback.closePicker(); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="veil fixed inset-0 z-50" />
          <Dialog.Content className="floating fixed inset-x-3 top-6 z-50 max-h-[80dvh] overflow-y-auto rounded-2xl bg-paper p-4" aria-describedby={undefined}>
            {picker?.type === "book" ? <BookGrid onDownload={setDownloadBookCode} /> : null}
            {picker?.type === "chapter" ? <ChapterGrid book={picker.book} mode={picker.mode} /> : null}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      {downloadBookCode ? <BookDownloadDialog book={downloadBookCode} onClose={() => setDownloadBookCode(null)} /> : null}
    </>
  );
}

function BookGrid({ onDownload }: { onDownload: (book: string) => void }) {
  const playback = usePlayback();
  return (
    <div>
      <Dialog.Title className="mb-3 text-lg">Books</Dialog.Title>
      <div className="grid grid-cols-2 gap-2">
        {BOOKS.map((book) => {
          const exposure = playback.stats?.books[book.code];
          const color = exposureColor(exposure?.seconds ?? 0, exposure?.plays ?? 0, playback.stats?.maxPlays.book ?? 0, playback.colors.book);
          const tone = readableOn(color, playback.paperColor);
          return (
            <div key={book.code} className="relative">
              <button
                type="button"
                data-testid={`book-${book.code}`}
                className="tile min-h-11 w-full py-2 pl-3 pr-24 text-left"
                style={{ backgroundColor: color ?? "transparent", color: color ? tone.ink : undefined }}
                onClick={() => playback.browseChapter(book.code, 1)}
                onPointerDown={(event) => armHold(event, () => playback.holdBook(book.code))}
                onContextMenu={(event) => event.preventDefault()}
              >
                {book.name}
              </button>
              <button
                type="button"
                data-testid={`download-book-${book.code}`}
                className="chip absolute right-1 top-1 min-h-9 px-2 text-xs text-ink"
                onClick={() => onDownload(book.code)}
              >
                Download
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BookDownloadDialog({ book, onClose }: { book: string; onClose: () => void }) {
  const playback = usePlayback();
  const preset = playback.configuration.translations;
  const [chosen, setChosen] = useState<TranslationId[]>(preset.length > 0 ? [...preset] : ["ESV"]);
  const current = playback.download?.book === book ? playback.download : null;
  const other = playback.download && playback.download.book !== book && !playback.download.error && playback.download.done < playback.download.total
    ? playback.download
    : null;
  const busy = Boolean(current && !current.error && current.done < current.total) || Boolean(other);
  const percent = current && current.total > 0 ? Math.round((current.done / current.total) * 100) : 0;
  const saved = bookHasDownload(book, [...DEFAULT_TRANSLATION_ORDER]);
  const status = current?.error
    ?? (other ? `${other.label} is still saving.` : null)
    ?? (current && current.total > 0 && current.done >= current.total ? "Saved" : null)
    ?? (current && current.total > 0 ? `${current.done} of ${current.total}` : null)
    ?? (saved ? "Saved on this device." : "Choose the translations to save.");

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="veil fixed inset-0 z-[60]" />
        <Dialog.Content className="floating fixed inset-x-3 top-24 z-[60] rounded-2xl bg-paper p-4" aria-describedby={undefined}>
          <Dialog.Title className="text-lg">Download {bookName(book)}</Dialog.Title>
          <p className="mt-1 text-sm text-muted">Choose which translations to save on this device.</p>
          <ToggleGroup.Root
            type="multiple"
            value={chosen}
            onValueChange={(value) => {
              if (!busy) setChosen(value as TranslationId[]);
            }}
            aria-label="Translations to save"
            className="mt-3 flex flex-wrap gap-2"
          >
            {DEFAULT_TRANSLATION_ORDER.map((id) => (
              <ToggleGroup.Item
                key={id}
                value={id}
                data-testid={`download-translation-${id}`}
                className={`min-h-11 px-3 text-sm ${chosen.includes(id) ? "chip-accent" : "chip text-ink"}`}
              >
                {TRANSLATIONS[id].language} {id}
              </ToggleGroup.Item>
            ))}
          </ToggleGroup.Root>
          <Progress.Root
            data-testid="book-download-progress"
            value={percent}
            className="relative mt-4 h-2 overflow-hidden rounded-full bg-line"
          >
            <Progress.Indicator className="h-full bg-accent transition-[width]" style={{ width: `${percent}%` }} />
          </Progress.Root>
          <p data-testid="book-download-status" className="mt-2 text-sm text-muted">{status}</p>
          <button
            type="button"
            data-testid="start-book-download"
            className="chip-accent mt-4 min-h-11 px-4 text-sm disabled:opacity-50"
            disabled={chosen.length === 0 || busy}
            onClick={() => { void playback.downloadBook(book, chosen); }}
          >
            {busy && current ? "Saving" : "Save"}
          </button>
          {saved ? (
            <button
              type="button"
              data-testid="remove-book-download"
              className="chip mt-2 min-h-11 px-4 text-sm text-ink disabled:opacity-50"
              disabled={Boolean(current && !current.error && current.done < current.total)}
              onClick={() => { void playback.removeBookDownload(book); }}
            >
              Remove download
            </button>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ChapterGrid({ book, mode }: { book: string; mode: "browse" | "select" }) {
  const playback = usePlayback();
  const meta = BOOKS.find((item) => item.code === book);
  const selected = playback.selection?.kind === "chapters" && playback.selection.book === book ? playback.selection.chapters : [];
  return (
    <div>
      <Dialog.Title className="mb-3 text-lg">{bookName(book)}</Dialog.Title>
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: meta?.chapters ?? 0 }, (_, index) => index + 1).map((chapter) => {
          const exposure = playback.stats?.chapters[chapterKey(book, chapter)];
          const color = exposureColor(exposure?.seconds ?? 0, exposure?.plays ?? 0, playback.stats?.maxPlays.chapter ?? 0, playback.colors.chapter);
          const tone = readableOn(color, playback.paperColor);
          const on = selected.includes(chapter);
          return (
            <button
              key={chapter}
              type="button"
              data-testid={`chapter-${chapter}`}
              data-selected={on ? "true" : "false"}
              className={`tile flex h-8 w-8 items-center justify-center text-sm ${on ? "font-semibold underline" : ""}`}
              style={{ backgroundColor: color ?? "transparent", color: color ? tone.ink : undefined }}
              onClick={() => {
                if (mode === "select") playback.toggleChapter(book, chapter);
                else playback.browseChapter(book, chapter);
              }}
              onPointerDown={(event) => {
                if (mode === "browse") armHold(event, () => playback.holdChapter(book, chapter));
              }}
              onContextMenu={(event) => event.preventDefault()}
            >
              {chapter}
            </button>
          );
        })}
      </div>
      {mode === "select" ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" data-testid="picker-set-loop" className="chip-accent min-h-11 px-3 text-sm" onClick={playback.setAsLoop}>
            Set as loop
          </button>
          <button type="button" data-testid="picker-set-repeats" className="chip min-h-11 px-3 text-sm text-accent" onClick={() => playback.setRepeats()}>
            Set repeats {playback.pendingCount}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function armHold(event: React.PointerEvent, onHold: () => void) {
  const target = event.currentTarget;
  const timer = window.setTimeout(() => {
    target.setAttribute("data-held", "true");
    onHold();
  }, 480);
  const clear = () => window.clearTimeout(timer);
  target.addEventListener("pointerup", clear, { once: true });
  target.addEventListener("pointercancel", clear, { once: true });
  target.addEventListener("pointerleave", clear, { once: true });
}

"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { BOOKS, bookName, chapterKey } from "@/lib/bible";
import { exposureColor, readableOn } from "@/lib/color";
import { usePlayback } from "./playback-provider";

export function Pickers() {
  const playback = usePlayback();
  const picker = playback.picker;
  return (
    <Dialog.Root open={picker !== null} onOpenChange={(open) => { if (!open) playback.closePicker(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#211c16]/30" />
        <Dialog.Content className="fixed inset-x-3 top-6 z-50 max-h-[80dvh] overflow-y-auto bg-paper p-4" aria-describedby={undefined}>
          {picker?.type === "book" ? <BookGrid /> : null}
          {picker?.type === "chapter" ? <ChapterGrid book={picker.book} mode={picker.mode} /> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function BookGrid() {
  const playback = usePlayback();
  return (
    <div>
      <Dialog.Title className="mb-3 text-lg">Books</Dialog.Title>
      <div className="grid grid-cols-2 gap-x-4">
        {BOOKS.map((book) => {
          const exposure = playback.stats?.books[book.code];
          const color = exposureColor(exposure?.seconds ?? 0, exposure?.plays ?? 0, playback.stats?.maxPlays.book ?? 0, playback.colors.book);
          const tone = readableOn(color, playback.paperColor);
          return (
            <div key={book.code} className="relative">
              <button
                type="button"
                data-testid={`book-${book.code}`}
                className="min-h-11 w-full px-1 py-2 text-left"
                style={{ background: color ?? "transparent", color: color ? tone.ink : undefined }}
                onClick={() => playback.browseChapter(book.code, 1)}
                onPointerDown={(event) => armHold(event, () => playback.holdBook(book.code))}
                onContextMenu={(event) => event.preventDefault()}
              >
                {book.name}
              </button>
              <button
                type="button"
                data-testid={`download-book-${book.code}`}
                className="absolute right-0 top-1 min-h-9 px-1 text-xs"
                style={{ color: color ? tone.muted : undefined }}
                onClick={() => playback.downloadBook(book.code)}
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

function ChapterGrid({ book, mode }: { book: string; mode: "browse" | "select" }) {
  const playback = usePlayback();
  const meta = BOOKS.find((item) => item.code === book);
  const selected = playback.selection?.kind === "chapters" && playback.selection.book === book ? playback.selection.chapters : [];
  return (
    <div>
      <Dialog.Title className="mb-3 text-lg">{bookName(book)}</Dialog.Title>
      <div className="flex flex-wrap gap-1">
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
              className={`flex h-8 w-8 items-center justify-center text-sm ${on ? "font-semibold underline" : ""}`}
              style={{ background: color ?? "transparent", color: color ? tone.ink : undefined }}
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
          <button type="button" data-testid="picker-set-loop" className="min-h-11 px-1 text-sm text-accent" onClick={playback.setAsLoop}>
            Set as loop
          </button>
          <button type="button" data-testid="picker-set-repeats" className="min-h-11 px-1 text-sm text-accent" onClick={() => playback.setRepeats()}>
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

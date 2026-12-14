import raw from "../data/timings.json";
import { BOOKS, bookByCode, type TranslationId, type VerseRef } from "./bible";

type ChapterTiming = {
  file: string;
  duration: number;
  verses: [number, number][];
  missing: number[];
};

type Timings = Record<TranslationId, Record<string, Record<string, ChapterTiming>>>;

const timings = raw as unknown as Timings;

/** Default gap between a verse's end and the next verse's start. */
export const DEFAULT_VERSE_GAP = 0.2;
export const DEFAULT_TIMESTAMP_OFFSET = 0;

export type TimingAdjustments = {
  /** Seconds between this verse's end and the next verse's start. */
  gap?: number;
  /** Seconds added to every verse timestamp. */
  offset?: number;
};

export type VerseWindow = {
  start: number;
  end: number;
  file: string;
  duration: number;
};

export function clampVerseGap(value: number) {
  if (!Number.isFinite(value)) return DEFAULT_VERSE_GAP;
  return Math.min(2, Math.max(0, Math.round(value * 100) / 100));
}

export function clampTimestampOffset(value: number) {
  if (!Number.isFinite(value)) return DEFAULT_TIMESTAMP_OFFSET;
  return Math.min(30, Math.max(-30, Math.round(value * 100) / 100));
}

export function chapterTiming(translation: TranslationId, book: string, chapter: number) {
  return timings[translation]?.[book]?.[String(chapter)] ?? null;
}

export function translationHasVerse(translation: TranslationId, ref: VerseRef) {
  const chapter = chapterTiming(translation, ref.book, ref.chapter);
  if (!chapter) return false;
  return chapter.verses.some(([verse]) => verse === ref.verse);
}

export function verseWindow(
  translation: TranslationId,
  ref: VerseRef,
  adjustments?: TimingAdjustments,
): VerseWindow | null {
  const chapter = chapterTiming(translation, ref.book, ref.chapter);
  if (!chapter) return null;
  const index = chapter.verses.findIndex(([verse]) => verse === ref.verse);
  if (index < 0) return null;
  const gap = clampVerseGap(adjustments?.gap ?? DEFAULT_VERSE_GAP);
  const offset = clampTimestampOffset(adjustments?.offset ?? DEFAULT_TIMESTAMP_OFFSET);
  const shift = (seconds: number) => Math.min(chapter.duration, Math.max(0, seconds + offset));
  const start = shift(chapter.verses[index][1]);
  const nextStart = index + 1 < chapter.verses.length ? shift(chapter.verses[index + 1][1]) : null;
  let end = nextStart ?? chapter.duration;
  if (!(end > start + 0.2)) {
    end = Math.min(chapter.duration, start + 1.2);
  }
  if (!(end > start + 0.05)) {
    end = Math.min(chapter.duration, start + 0.6);
  }
  if (nextStart != null) {
    const earlier = Math.min(end, nextStart - gap);
    if (earlier > start + 0.35) end = earlier;
  }
  if (end > chapter.duration) end = chapter.duration;
  return { start, end, file: chapter.file, duration: end - start };
}

export function chapterVerseNumbers(book: string, chapter: number) {
  const numbers = new Set<number>();
  for (const translation of ["ESV", "PDT", "HSV"] as const) {
    const chapterTiming = timings[translation]?.[book]?.[String(chapter)];
    if (!chapterTiming) continue;
    for (const [verse] of chapterTiming.verses) numbers.add(verse);
  }
  return [...numbers].sort((a, b) => a - b);
}

export function chapterVerseRefs(book: string, chapter: number): VerseRef[] {
  return chapterVerseNumbers(book, chapter).map((verse) => ({ book, chapter, verse }));
}

export function knownBooks() {
  return BOOKS.filter((book) => Boolean(timings.ESV[book.code]));
}

export function chapterExists(book: string, chapter: number) {
  const meta = bookByCode(book);
  if (!meta || chapter < 1 || chapter > meta.chapters) return false;
  return Boolean(timings.ESV[book]?.[String(chapter)]);
}

export function bookAudioFiles(book: string, translations: TranslationId[]) {
  const meta = bookByCode(book);
  if (!meta) return [];
  const files: { translation: TranslationId; file: string; chapter: number }[] = [];
  for (let chapter = 1; chapter <= meta.chapters; chapter += 1) {
    for (const translation of translations) {
      const timing = chapterTiming(translation, book, chapter);
      if (timing) files.push({ translation, file: timing.file, chapter });
    }
  }
  return files;
}

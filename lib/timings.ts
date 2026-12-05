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

/** Stop before the next verse's start so its first words are not in this verse. */
const VERSE_END_LEAD = 0.2;

export type VerseWindow = {
  start: number;
  end: number;
  file: string;
  duration: number;
};

export function chapterTiming(translation: TranslationId, book: string, chapter: number) {
  return timings[translation]?.[book]?.[String(chapter)] ?? null;
}

export function verseWindow(
  translation: TranslationId,
  ref: VerseRef,
): VerseWindow | null {
  const chapter = chapterTiming(translation, ref.book, ref.chapter);
  if (!chapter) return null;
  const index = chapter.verses.findIndex(([verse]) => verse === ref.verse);
  if (index < 0) return null;
  const start = chapter.verses[index][1];
  const nextStart = index + 1 < chapter.verses.length ? chapter.verses[index + 1][1] : null;
  let end = nextStart ?? chapter.duration;
  if (!(end > start + 0.2)) {
    end = Math.min(chapter.duration, start + 1.2);
  }
  if (!(end > start + 0.05)) {
    end = start + 0.6;
  }
  if (nextStart != null) {
    const earlier = Math.min(end, nextStart - VERSE_END_LEAD);
    if (earlier > start + 0.35) end = earlier;
  }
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

import {
  BOOKS,
  DEFAULT_TRANSLATION_ORDER,
  TRANSLATION_IDS,
  bookByCode,
  bookName,
  compareRefs,
  isTranslationId,
  verseKey,
  type TranslationId,
  type VerseRef,
} from "./bible";
import { chapterExists, chapterVerseRefs } from "./timings";

export type LoopRange =
  | { kind: "verses"; start: VerseRef; end: VerseRef }
  | { kind: "chapters"; book: string; chapters: number[] };

export type LoopConfiguration = {
  range: LoopRange;
  translations: TranslationId[];
  counts: Record<string, number>;
};

export type Cursor = {
  verseIndex: number;
  repeatIndex: number;
  translationIndex: number;
};

export function defaultConfiguration(): LoopConfiguration {
  return {
    range: { kind: "chapters", book: "MAT", chapters: [1] },
    translations: [...DEFAULT_TRANSLATION_ORDER],
    counts: {},
  };
}

export function getCount(configuration: LoopConfiguration, ref: VerseRef) {
  const count = configuration.counts[verseKey(ref)];
  return count && count > 1 ? count : 1;
}

export function flattenRange(range: LoopRange): VerseRef[] {
  if (range.kind === "chapters") {
    const chapters = [...range.chapters].sort((a, b) => a - b);
    return chapters.flatMap((chapter) => chapterVerseRefs(range.book, chapter));
  }
  const [start, end] = compareRefs(range.start, range.end) <= 0
    ? [range.start, range.end]
    : [range.end, range.start];
  const verses: VerseRef[] = [];
  let started = false;
  for (const book of bookList()) {
    if (!started && book.code !== start.book) continue;
    started = true;
    const firstChapter = book.code === start.book ? start.chapter : 1;
    const lastChapter = book.code === end.book ? end.chapter : book.chapters;
    for (let chapter = firstChapter; chapter <= lastChapter; chapter += 1) {
      for (const ref of chapterVerseRefs(book.code, chapter)) {
        if (book.code === start.book && chapter === start.chapter && ref.verse < start.verse) continue;
        if (book.code === end.book && chapter === end.chapter && ref.verse > end.verse) continue;
        verses.push(ref);
      }
    }
    if (book.code === end.book) break;
  }
  return verses;
}

function bookList() {
  return BOOKS;
}

export function canonicalize(configuration: LoopConfiguration): LoopConfiguration {
  const counts: Record<string, number> = {};
  for (const [key, value] of Object.entries(configuration.counts)) {
    const count = Math.floor(Number(value));
    if (count > 1) counts[key] = Math.min(count, 99);
  }
  const orderedCounts = Object.fromEntries(Object.keys(counts).sort().map((key) => [key, counts[key]]));
  if (configuration.range.kind === "chapters") {
    return {
      range: {
        kind: "chapters",
        book: configuration.range.book,
        chapters: [...new Set(configuration.range.chapters)].sort((a, b) => a - b),
      },
      translations: [...configuration.translations],
      counts: orderedCounts,
    };
  }
  const [start, end] = compareRefs(configuration.range.start, configuration.range.end) <= 0
    ? [configuration.range.start, configuration.range.end]
    : [configuration.range.end, configuration.range.start];
  return {
    range: { kind: "verses", start, end },
    translations: [...configuration.translations],
    counts: orderedCounts,
  };
}

export function configurationKey(configuration: LoopConfiguration) {
  return JSON.stringify(canonicalize(configuration));
}

export function loopLabel(configuration: LoopConfiguration) {
  const range = canonicalize(configuration).range;
  if (range.kind === "chapters") {
    const name = bookName(range.book);
    return `${name} ${formatChapterList(range.chapters)}`;
  }
  const { start, end } = range;
  if (start.book === end.book && start.chapter === end.chapter) {
    if (start.verse === end.verse) return `${bookName(start.book)} ${start.chapter}:${start.verse}`;
    return `${bookName(start.book)} ${start.chapter}:${start.verse}–${end.verse}`;
  }
  if (start.book === end.book) {
    return `${bookName(start.book)} ${start.chapter}:${start.verse}–${end.chapter}:${end.verse}`;
  }
  return `${bookName(start.book)} ${start.chapter}:${start.verse}–${bookName(end.book)} ${end.chapter}:${end.verse}`;
}

function formatChapterList(chapters: number[]) {
  if (chapters.length === 0) return "";
  const parts: string[] = [];
  let start = chapters[0];
  let previous = chapters[0];
  for (const chapter of chapters.slice(1)) {
    if (chapter === previous + 1) {
      previous = chapter;
      continue;
    }
    parts.push(start === previous ? `${start}` : `${start}–${previous}`);
    start = chapter;
    previous = chapter;
  }
  parts.push(start === previous ? `${start}` : `${start}–${previous}`);
  return parts.join(", ");
}

function isVerseRef(value: unknown): value is VerseRef {
  if (!value || typeof value !== "object") return false;
  const ref = value as VerseRef;
  return (
    typeof ref.book === "string" &&
    bookByCode(ref.book) !== null &&
    Number.isInteger(ref.chapter) &&
    Number.isInteger(ref.verse) &&
    chapterExists(ref.book, ref.chapter) &&
    chapterVerseRefs(ref.book, ref.chapter).some((verse) => verse.verse === ref.verse)
  );
}

export function parseConfiguration(value: unknown): LoopConfiguration | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<LoopConfiguration>;
  if (!raw.range || typeof raw.range !== "object") return null;
  let range: LoopRange;
  if (raw.range.kind === "chapters") {
    const book = raw.range.book;
    const chapters = raw.range.chapters;
    if (typeof book !== "string" || !bookByCode(book) || !Array.isArray(chapters) || chapters.length === 0) {
      return null;
    }
    if (!chapters.every((chapter) => Number.isInteger(chapter) && chapterExists(book, chapter))) return null;
    range = { kind: "chapters", book, chapters: [...new Set(chapters)] };
  } else if (raw.range.kind === "verses") {
    if (!isVerseRef(raw.range.start) || !isVerseRef(raw.range.end)) return null;
    range = { kind: "verses", start: raw.range.start, end: raw.range.end };
  } else {
    return null;
  }
  if (!Array.isArray(raw.translations) || raw.translations.length === 0) return null;
  const translations: TranslationId[] = [];
  for (const translation of raw.translations) {
    if (typeof translation !== "string" || !isTranslationId(translation)) return null;
    if (!translations.includes(translation)) translations.push(translation);
  }
  if (translations.length === 0) return null;
  const counts: Record<string, number> = {};
  if (raw.counts && typeof raw.counts === "object") {
    for (const [key, count] of Object.entries(raw.counts)) {
      if (!/^[\dA-Z]{2,3}\.\d+\.\d+$/.test(key)) return null;
      if (typeof count !== "number" || !Number.isInteger(count) || count < 2 || count > 99) return null;
      counts[key] = count;
    }
  }
  const configuration = canonicalize({ range, translations, counts });
  if (flattenRange(configuration.range).length === 0) return null;
  return configuration;
}

export function encodeLoop(configuration: LoopConfiguration) {
  const json = JSON.stringify(canonicalize(configuration));
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function decodeLoop(value: string): LoopConfiguration | null {
  try {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const json = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    return parseConfiguration(json);
  } catch {
    return null;
  }
}

export function selectionVerseRefs(selection: VerseSelection): VerseRef[] {
  if (selection.kind === "chapters") {
    return [...selection.chapters]
      .sort((a, b) => a - b)
      .flatMap((chapter) => chapterVerseRefs(selection.book, chapter));
  }
  const end = selection.end ?? selection.anchor;
  return flattenRange({ kind: "verses", start: selection.anchor, end });
}

export type VerseSelection =
  | { kind: "verses"; anchor: VerseRef; end?: VerseRef }
  | { kind: "chapters"; book: string; chapters: number[] };

export function emptyCountsFor(configuration: LoopConfiguration, refs: VerseRef[], count: number) {
  const next = { ...configuration.counts };
  for (const ref of refs) {
    const key = verseKey(ref);
    if (count > 1) next[key] = count;
    else delete next[key];
  }
  return next;
}

export const ALL_TRANSLATION_IDS = TRANSLATION_IDS;

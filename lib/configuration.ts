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
  verseTranslations?: Record<string, TranslationId[]>;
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

export function translationsForVerse(configuration: LoopConfiguration, ref: VerseRef): TranslationId[] {
  const order = configuration.translations;
  const specific = configuration.verseTranslations?.[verseKey(ref)];
  if (!specific || specific.length === 0) return [...order];
  const picked = order.filter((id) => specific.includes(id));
  return picked.length > 0 ? picked : [...order];
}

export function translationsUsed(configuration: LoopConfiguration, refs: VerseRef[]): TranslationId[] {
  const seen = new Set<TranslationId>();
  for (const ref of refs) {
    for (const id of translationsForVerse(configuration, ref)) seen.add(id);
  }
  return configuration.translations.filter((id) => seen.has(id));
}

export function toggleVerseTranslations(
  configuration: LoopConfiguration,
  refs: VerseRef[],
  id: TranslationId,
): LoopConfiguration {
  if (refs.length === 0 || !isTranslationId(id)) return configuration;
  const selected = new Set(refs.map((ref) => verseKey(ref)));
  const lists = refs.map((ref) => translationsForVerse(configuration, ref));
  const allOn = lists.every((list) => list.includes(id));
  let translations = configuration.translations;
  const verseTranslations = { ...(configuration.verseTranslations ?? {}) };
  if (!allOn && !translations.includes(id)) {
    translations = DEFAULT_TRANSLATION_ORDER.filter((item) => item === id || translations.includes(item));
    for (const ref of flattenRange(configuration.range)) {
      const key = verseKey(ref);
      if (selected.has(key) || verseTranslations[key]) continue;
      verseTranslations[key] = [...configuration.translations];
    }
  }
  for (let index = 0; index < refs.length; index += 1) {
    const current = lists[index];
    const next = allOn ? current.filter((item) => item !== id) : current.includes(id) ? current : [...current, id];
    verseTranslations[verseKey(refs[index])] = next.length > 0 ? next : current;
  }
  return canonicalize({ ...configuration, translations, verseTranslations });
}

function verseTranslationMap(configuration: LoopConfiguration): Record<string, TranslationId[]> | undefined {
  const order = configuration.translations;
  const raw = configuration.verseTranslations ?? {};
  const result: Record<string, TranslationId[]> = {};
  for (const key of Object.keys(raw).sort()) {
    const picked = order.filter((id) => (raw[key] ?? []).includes(id));
    if (picked.length === 0 || picked.length === order.length) continue;
    result[key] = picked;
  }
  return Object.keys(result).length > 0 ? result : undefined;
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
  const verseTranslations = verseTranslationMap(configuration);
  const shared = {
    translations: [...configuration.translations],
    ...(verseTranslations ? { verseTranslations } : {}),
    counts: orderedCounts,
  };
  if (configuration.range.kind === "chapters") {
    return {
      range: {
        kind: "chapters",
        book: configuration.range.book,
        chapters: [...new Set(configuration.range.chapters)].sort((a, b) => a - b),
      },
      ...shared,
    };
  }
  const [start, end] = compareRefs(configuration.range.start, configuration.range.end) <= 0
    ? [configuration.range.start, configuration.range.end]
    : [configuration.range.end, configuration.range.start];
  return {
    range: { kind: "verses", start, end },
    ...shared,
  };
}

export function configurationKey(configuration: LoopConfiguration) {
  return JSON.stringify(canonicalize(configuration));
}

/** Short translations, and the verses that play more than once, as ranges. */
export function loopVersionNote(configuration: LoopConfiguration) {
  const canonical = canonicalize(configuration);
  const refs = flattenRange(canonical.range);
  const translations = translationNote(canonical, refs);
  const repeats = repeatNote(canonical, refs);
  return repeats ? `${translations} · ${repeats}` : translations;
}

/** Passage, short translations, and repeat ranges, without repeating a title that is already the passage. */
export function finishedVersionSummary(name: string, configuration: LoopConfiguration) {
  const passage = loopLabel(configuration);
  const note = loopVersionNote(configuration);
  return name === passage ? note : `${passage} · ${note}`;
}

function translationNote(configuration: LoopConfiguration, refs: VerseRef[]) {
  const fallback = configuration.translations.join(",");
  const signatures = new Set(refs.map((ref) => translationsForVerse(configuration, ref).join(",")));
  if (signatures.size <= 1) return shortList(signatures.values().next().value ?? fallback);
  const groups = groupRun(refs, (ref) => translationsForVerse(configuration, ref).join(","));
  const playsFallback = groups.some((group) => group.value === fallback);
  if (!playsFallback) {
    return groups.map((group) => `${formatVerseSpan(group.refs, refs)} ${shortList(group.value)}`).join(", ");
  }
  const exceptions = groups.filter((group) => group.value !== fallback);
  const extra = exceptions.map((group) => `${formatVerseSpan(group.refs, refs)} ${shortList(group.value)}`).join(", ");
  return extra ? `${shortList(fallback)} · ${extra}` : shortList(fallback);
}

function repeatNote(configuration: LoopConfiguration, refs: VerseRef[]) {
  const groups = groupRun(refs, (ref) => {
    const count = getCount(configuration, ref);
    return count > 1 ? count : null;
  });
  return groups.map((group) => `${formatVerseSpan(group.refs, refs)} ×${group.value}`).join(", ");
}

function shortList(joined: string) {
  return joined.split(",").join(", ");
}

function groupRun<T>(refs: VerseRef[], valueAt: (ref: VerseRef) => T | null) {
  const groups: { refs: VerseRef[]; value: T }[] = [];
  let previousIndex = -1;
  for (let index = 0; index < refs.length; index += 1) {
    const value = valueAt(refs[index]);
    if (value === null) {
      previousIndex = -1;
      continue;
    }
    const current = groups[groups.length - 1];
    const previous = current?.refs[current.refs.length - 1];
    const extend = current !== undefined
      && Object.is(current.value, value)
      && previousIndex === index - 1
      && previous !== undefined
      && versesAreConsecutive(previous, refs[index]);
    if (extend) current.refs.push(refs[index]);
    else groups.push({ refs: [refs[index]], value });
    previousIndex = index;
  }
  return groups;
}

function versesAreConsecutive(a: VerseRef, b: VerseRef) {
  if (a.book === b.book && a.chapter === b.chapter) return b.verse === a.verse + 1;
  if (a.book === b.book && b.chapter === a.chapter + 1 && b.verse === 1) {
    return chapterVerseRefs(a.book, a.chapter).at(-1)?.verse === a.verse;
  }
  if (b.chapter !== 1 || b.verse !== 1) return false;
  const index = BOOKS.findIndex((book) => book.code === a.book);
  const book = BOOKS[index];
  const next = BOOKS[index + 1];
  if (!book || !next || next.code !== b.book || a.chapter !== book.chapters) return false;
  return chapterVerseRefs(a.book, a.chapter).at(-1)?.verse === a.verse;
}

function formatVerseSpan(group: VerseRef[], loop: VerseRef[]) {
  const first = group[0];
  const last = group[group.length - 1];
  const oneBook = loop.every((ref) => ref.book === loop[0]?.book);
  const oneChapter = oneBook && loop.every((ref) => ref.chapter === loop[0]?.chapter);
  if (sameVerse(first, last)) {
    if (oneChapter) return `${first.verse}`;
    if (oneBook) return `${first.chapter}:${first.verse}`;
    return `${bookName(first.book)} ${first.chapter}:${first.verse}`;
  }
  if (oneChapter && first.chapter === last.chapter) return `${first.verse}–${last.verse}`;
  if (first.book === last.book) {
    const body = first.chapter === last.chapter
      ? `${first.chapter}:${first.verse}–${last.verse}`
      : `${first.chapter}:${first.verse}–${last.chapter}:${last.verse}`;
    return oneBook ? body : `${bookName(first.book)} ${body}`;
  }
  return `${bookName(first.book)} ${first.chapter}:${first.verse}–${bookName(last.book)} ${last.chapter}:${last.verse}`;
}

function sameVerse(a: VerseRef, b: VerseRef) {
  return a.book === b.book && a.chapter === b.chapter && a.verse === b.verse;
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
  const verseTranslations: Record<string, TranslationId[]> = {};
  if (raw.verseTranslations && typeof raw.verseTranslations === "object") {
    for (const [key, value] of Object.entries(raw.verseTranslations)) {
      if (!/^[\dA-Z]{2,3}\.\d+\.\d+$/.test(key) || !Array.isArray(value)) return null;
      const ids: TranslationId[] = [];
      for (const id of value) {
        if (typeof id !== "string" || !isTranslationId(id) || !translations.includes(id)) return null;
        if (!ids.includes(id)) ids.push(id);
      }
      if (ids.length === 0) return null;
      verseTranslations[key] = ids;
    }
  }
  const counts: Record<string, number> = {};
  if (raw.counts && typeof raw.counts === "object") {
    for (const [key, count] of Object.entries(raw.counts)) {
      if (!/^[\dA-Z]{2,3}\.\d+\.\d+$/.test(key)) return null;
      if (typeof count !== "number" || !Number.isInteger(count) || count < 2 || count > 99) return null;
      counts[key] = count;
    }
  }
  const configuration = canonicalize({
    range,
    translations,
    ...(Object.keys(verseTranslations).length > 0 ? { verseTranslations } : {}),
    counts,
  });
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

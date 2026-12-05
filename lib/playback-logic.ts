import { verseKey, type VerseRef } from "./bible";
import { verseWindow } from "./timings";
import {
  flattenRange,
  getCount,
  type Cursor,
  type LoopConfiguration,
} from "./configuration";

export function stepCursor(
  cursor: Cursor,
  verseCount: number,
  translationCount: number,
  counts: number[],
): { cursor: Cursor; finishedPass: boolean } {
  if (verseCount <= 0 || translationCount <= 0) {
    return { cursor: { verseIndex: 0, repeatIndex: 0, translationIndex: 0 }, finishedPass: false };
  }
  let { verseIndex, repeatIndex, translationIndex } = cursor;
  if (verseIndex < 0 || verseIndex >= verseCount) {
    return { cursor: { verseIndex: 0, repeatIndex: 0, translationIndex: 0 }, finishedPass: false };
  }
  translationIndex += 1;
  if (translationIndex >= translationCount) {
    translationIndex = 0;
    repeatIndex += 1;
    const count = Math.max(1, counts[verseIndex] ?? 1);
    if (repeatIndex >= count) {
      repeatIndex = 0;
      verseIndex += 1;
      if (verseIndex >= verseCount) {
        return { cursor: { verseIndex: 0, repeatIndex: 0, translationIndex: 0 }, finishedPass: true };
      }
    }
  }
  return { cursor: { verseIndex, repeatIndex, translationIndex }, finishedPass: false };
}

export function resumeCursor(verses: VerseRef[], verse: VerseRef | null): Cursor {
  if (!verse) return { verseIndex: 0, repeatIndex: 0, translationIndex: 0 };
  const verseIndex = verses.findIndex(
    (item) => item.book === verse.book && item.chapter === verse.chapter && item.verse === verse.verse,
  );
  return { verseIndex: verseIndex < 0 ? 0 : verseIndex, repeatIndex: 0, translationIndex: 0 };
}

export function resolvePlayable(configuration: LoopConfiguration, cursor: Cursor) {
  const verses = flattenRange(configuration.range);
  const translationCount = configuration.translations.length;
  if (verses.length === 0 || translationCount === 0) {
    return { cursor: { verseIndex: 0, repeatIndex: 0, translationIndex: 0 }, finishes: 0, playable: false };
  }
  let current = { ...cursor };
  if (current.verseIndex < 0 || current.verseIndex >= verses.length || current.translationIndex < 0 || current.translationIndex >= translationCount) {
    current = { verseIndex: 0, repeatIndex: 0, translationIndex: 0 };
  }
  const counts = verses.map((verse) => getCount(configuration, verse));
  let finishes = 0;
  const limit = verses.length * translationCount * 4 + 8;
  for (let attempt = 0; attempt < limit; attempt += 1) {
    const verse = verses[current.verseIndex];
    const translation = configuration.translations[current.translationIndex];
    const window = verseWindow(translation, verse);
    if (window && window.duration > 0.05) {
      return { cursor: current, finishes, playable: true };
    }
    const next = stepCursor(current, verses.length, translationCount, counts);
    current = next.cursor;
    if (next.finishedPass) finishes += 1;
    if (finishes > 1) break;
  }
  return { cursor: current, finishes, playable: false };
}

export function currentVerse(configuration: LoopConfiguration, cursor: Cursor): VerseRef | null {
  const verses = flattenRange(configuration.range);
  return verses[cursor.verseIndex] ?? null;
}

export function sameVerse(a: VerseRef | null, b: VerseRef | null) {
  if (!a || !b) return false;
  return verseKey(a) === verseKey(b);
}

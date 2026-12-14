import { verseKey, type TranslationId, type VerseRef } from "./bible";
import { translationHasVerse, verseWindow, type TimingAdjustments } from "./timings";
import {
  flattenRange,
  getCount,
  translationsForVerse,
  type Cursor,
  type LoopConfiguration,
} from "./configuration";

/** Verses and translations this loop can actually play. A verse number another translation adds, such as John 1:52, is not part of an ESV pass. */
export function playbackOutline(configuration: LoopConfiguration) {
  const verses: VerseRef[] = [];
  const lists: TranslationId[][] = [];
  for (const verse of flattenRange(configuration.range)) {
    const list = translationsForVerse(configuration, verse).filter((id) => translationHasVerse(id, verse));
    if (list.length === 0) continue;
    verses.push(verse);
    lists.push(list);
  }
  return { verses, lists };
}

function translationsAt(translationCount: number | readonly number[], verseIndex: number) {
  const value = typeof translationCount === "number" ? translationCount : translationCount[verseIndex] ?? 1;
  return Math.max(1, value);
}

export function stepCursor(
  cursor: Cursor,
  verseCount: number,
  translationCount: number | readonly number[],
  counts: number[],
): { cursor: Cursor; finishedPass: boolean } {
  const translationTotal = typeof translationCount === "number" ? translationCount : translationCount.reduce((sum, count) => sum + count, 0);
  if (verseCount <= 0 || translationTotal <= 0) {
    return { cursor: { verseIndex: 0, repeatIndex: 0, translationIndex: 0 }, finishedPass: false };
  }
  let { verseIndex, repeatIndex, translationIndex } = cursor;
  if (verseIndex < 0 || verseIndex >= verseCount) {
    return { cursor: { verseIndex: 0, repeatIndex: 0, translationIndex: 0 }, finishedPass: false };
  }
  translationIndex += 1;
  if (translationIndex >= translationsAt(translationCount, verseIndex)) {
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

export function resolvePlayable(
  configuration: LoopConfiguration,
  cursor: Cursor,
  adjustments?: TimingAdjustments,
) {
  const { verses, lists } = playbackOutline(configuration);
  const translationCounts = lists.map((list) => list.length);
  if (verses.length === 0 || translationCounts.every((count) => count === 0)) {
    return { cursor: { verseIndex: 0, repeatIndex: 0, translationIndex: 0 }, finishes: 0, playable: false };
  }
  let current = { ...cursor };
  const startingList = lists[current.verseIndex] ?? [];
  if (
    current.verseIndex < 0 ||
    current.verseIndex >= verses.length ||
    current.translationIndex < 0 ||
    current.translationIndex >= startingList.length
  ) {
    current = { verseIndex: 0, repeatIndex: 0, translationIndex: 0 };
  }
  const counts = verses.map((verse) => getCount(configuration, verse));
  let finishes = 0;
  const limit = verses.length * Math.max(...translationCounts, 1) * 4 + 8;
  for (let attempt = 0; attempt < limit; attempt += 1) {
    const verse = verses[current.verseIndex];
    const translation = lists[current.verseIndex]?.[current.translationIndex];
    const window = translation ? verseWindow(translation, verse, adjustments) : null;
    if (window && window.duration > 0.05) {
      return { cursor: current, finishes, playable: true };
    }
    const next = stepCursor(current, verses.length, translationCounts, counts);
    current = next.cursor;
    if (next.finishedPass) finishes += 1;
    if (finishes > 1) break;
  }
  return { cursor: current, finishes, playable: false };
}

/** A clip that ends before it has played would otherwise chain into the next verse immediately. */
export function clipEndedEarly(elapsedMs: number, currentTime: number, duration: number) {
  if (elapsedMs < 120 && currentTime < 0.05) return true;
  return duration > 0.5 && currentTime < 0.2;
}

/** A decoded clip with almost no audio is a truncated file, not a finished verse. */
export function clipHasNoAudio(duration: number) {
  return Number.isFinite(duration) && duration < 0.05;
}

export function currentVerse(configuration: LoopConfiguration, cursor: Cursor): VerseRef | null {
  return playbackOutline(configuration).verses[cursor.verseIndex] ?? null;
}

export function sameVerse(a: VerseRef | null, b: VerseRef | null) {
  if (!a || !b) return false;
  return verseKey(a) === verseKey(b);
}

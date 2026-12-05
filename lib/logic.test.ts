import assert from "node:assert/strict";
import test from "node:test";
import { compositeOnPaper, exposureColor, mixColor, verseJoin } from "./color";
import {
  configurationKey,
  decodeLoop,
  defaultConfiguration,
  encodeLoop,
  flattenRange,
  parseConfiguration,
  toggleVerseTranslations,
  translationsForVerse,
} from "./configuration";
import { resumeCursor, stepCursor } from "./playback-logic";
import { chapterVerseNumbers } from "./timings";

test("verse range and chapter range flatten in order", () => {
  const luke = flattenRange({
    kind: "verses",
    start: { book: "LUK", chapter: 1, verse: 37 },
    end: { book: "LUK", chapter: 1, verse: 38 },
  });
  assert.deepEqual(
    luke.map((verse) => verse.verse),
    [37, 38],
  );
  const chapters = flattenRange({ kind: "chapters", book: "MAT", chapters: [3, 1] });
  assert.equal(chapters[0].chapter, 1);
  assert.equal(chapters.at(-1)?.chapter, 3);
  assert.equal(chapters.filter((verse) => verse.chapter === 2).length, 0);
  assert.equal(flattenRange({ kind: "chapters", book: "MAT", chapters: [1] }).length, 25);
});

test("timestamp verse numbers include gaps and the extra Dutch verse", () => {
  assert.equal(chapterVerseNumbers("MAT", 17).includes(21), true);
  assert.equal(chapterVerseNumbers("JHN", 1).includes(52), true);
  assert.equal(chapterVerseNumbers("JHN", 1).length, 52);
});

test("a count plays every translation that many times before the next verse", () => {
  const counts = [10, 1];
  let cursor = { verseIndex: 0, repeatIndex: 0, translationIndex: 0 };
  let finished = false;
  for (let step = 0; step < 30; step += 1) {
    const next = stepCursor(cursor, 2, 3, counts);
    cursor = next.cursor;
    finished = next.finishedPass;
  }
  assert.equal(finished, false);
  assert.deepEqual(cursor, { verseIndex: 1, repeatIndex: 0, translationIndex: 0 });
  for (let step = 0; step < 2; step += 1) {
    cursor = stepCursor(cursor, 2, 3, counts).cursor;
  }
  const last = stepCursor(cursor, 2, 3, counts);
  assert.equal(last.finishedPass, true);
  assert.deepEqual(last.cursor, { verseIndex: 0, repeatIndex: 0, translationIndex: 0 });
});

test("a verse can keep several translations while the next verse keeps its own", () => {
  const onlyEnglish = { ...defaultConfiguration(), translations: ["ESV" as const] };
  const added = toggleVerseTranslations(onlyEnglish, [{ book: "MAT", chapter: 1, verse: 1 }], "PDT");
  assert.deepEqual(translationsForVerse(added, { book: "MAT", chapter: 1, verse: 1 }), ["ESV", "PDT"]);
  assert.deepEqual(translationsForVerse(added, { book: "MAT", chapter: 1, verse: 2 }), ["ESV"]);
  const both = toggleVerseTranslations(added, [{ book: "MAT", chapter: 1, verse: 1 }], "HSV");
  assert.deepEqual(translationsForVerse(both, { book: "MAT", chapter: 1, verse: 1 }), ["ESV", "PDT", "HSV"]);
  const decoded = decodeLoop(encodeLoop(both));
  assert.deepEqual(translationsForVerse(decoded!, { book: "MAT", chapter: 1, verse: 1 }), ["ESV", "PDT", "HSV"]);
  assert.deepEqual(translationsForVerse(decoded!, { book: "MAT", chapter: 1, verse: 2 }), ["ESV"]);
  let cursor = { verseIndex: 0, repeatIndex: 0, translationIndex: 0 };
  const perVerse = [3, 1];
  cursor = stepCursor(cursor, 2, perVerse, [1, 1]).cursor;
  assert.deepEqual(cursor, { verseIndex: 0, repeatIndex: 0, translationIndex: 1 });
  cursor = stepCursor(cursor, 2, perVerse, [1, 1]).cursor;
  assert.deepEqual(cursor, { verseIndex: 0, repeatIndex: 0, translationIndex: 2 });
  cursor = stepCursor(cursor, 2, perVerse, [1, 1]).cursor;
  assert.deepEqual(cursor, { verseIndex: 1, repeatIndex: 0, translationIndex: 0 });
});

test("resume starts the verse over, not a later translation", () => {
  const verses = flattenRange({ kind: "chapters", book: "LUK", chapters: [1] });
  const cursor = resumeCursor(verses, { book: "LUK", chapter: 1, verse: 37 });
  assert.deepEqual(cursor, { verseIndex: 36, repeatIndex: 0, translationIndex: 0 });
});

test("shared loop encoding round-trips and a count of one stays omitted", () => {
  const configuration = defaultConfiguration();
  configuration.counts["MAT.1.1"] = 4;
  const decoded = decodeLoop(encodeLoop(configuration));
  assert.ok(decoded);
  assert.equal(decoded?.counts["MAT.1.1"], 4);
  assert.equal(configurationKey(decoded!), configurationKey(configuration));
  const once = parseConfiguration({ ...configuration, counts: { "MAT.1.2": 1 } });
  assert.equal(once, null);
});

test("zero listening time has no color and the most-listened unit is the ending color", () => {
  const scale = {
    start: { hex: "#e7c27a", alpha: 0.5 },
    end: { hex: "#8a4b12", alpha: 1 },
  };
  assert.equal(exposureColor(0, 0, 10, scale), null);
  assert.equal(exposureColor(0, 4, 10, scale), null);
  const first = exposureColor(3, 1, 10, scale);
  const most = exposureColor(30, 10, 10, scale);
  assert.equal(first, mixColor(scale.start, scale.end, 0));
  assert.equal(most, mixColor(scale.start, scale.end, 1));
  assert.notEqual(first, most);
});

test("a verse edge meets its neighbor at their blend", () => {
  const green = "rgba(31, 92, 56, 1.000)";
  const gold = "rgba(138, 75, 18, 1.000)";
  const join = verseJoin(green, gold);
  assert.equal(verseJoin(gold, green), join);
  assert.equal(join, compositeOnPaper(gold));
  assert.equal(verseJoin(green, null), compositeOnPaper(null));
  const translucent = "rgba(92, 185, 88, 0.725)";
  const solid = "rgb(18, 140, 55)";
  const edge = verseJoin(translucent, solid);
  assert.equal(verseJoin(solid, translucent), edge);
  assert.equal(edge, compositeOnPaper(translucent));
  assert.equal(edge.includes("rgba"), false);
  const painted = compositeOnPaper(translucent);
  assert.equal(painted.startsWith("rgb("), true);
  assert.equal(painted.includes("0.725"), false);
});

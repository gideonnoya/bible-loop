import assert from "node:assert/strict";
import test from "node:test";
import { compositeOnPaper, contrastRatio, exposureColor, mixColor, readableAccent, readableOn, verseJoin } from "./color";
import {
  configurationKey,
  decodeLoop,
  defaultConfiguration,
  encodeLoop,
  finishedVersionSummary,
  flattenRange,
  loopVersionNote,
  parseConfiguration,
  toggleVerseTranslations,
  translationsForVerse,
} from "./configuration";
import { buildLoopHistory, versionListeningSeconds } from "./loop-history";
import { clipEndedEarly, clipHasNoAudio, playbackOutline, resolvePlayable, resumeCursor, stepCursor } from "./playback-logic";
import { looksLikeDecodableAudio } from "./audio-bytes";
import { bookDownloadKeys } from "./client-api";
import { bookAudioFiles, chapterTiming, chapterVerseNumbers, verseWindow } from "./timings";
import { encodeWavClip } from "./verse-clips";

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

test("a verse clip is only that verse, not the whole chapter", () => {
  const samples = new Float32Array(16000);
  samples[8000] = 0.5;
  const pcm = {
    sampleRate: 8000,
    numberOfChannels: 1,
    length: samples.length,
    getChannelData: () => samples,
  };
  const clip = encodeWavClip(pcm, 1, 1.5);
  return clip.arrayBuffer().then((buffer) => {
    const view = new DataView(buffer);
    assert.equal(String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3)), "RIFF");
    assert.equal(view.getUint32(40, true), 8000);
    assert.equal(buffer.byteLength, 44 + 8000);
    assert.equal(view.getInt16(44, true), 0x3fff);
  });
});

test("bytes that are not an audio file are not decoded", () => {
  assert.equal(looksLikeDecodableAudio(new Uint8Array(32).buffer), false);
  const stub = new Uint8Array(64);
  stub.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 1]);
  assert.equal(looksLikeDecodableAudio(stub.buffer), false);
  const tagged = new Uint8Array(256);
  tagged.set([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0]);
  assert.equal(looksLikeDecodableAudio(tagged.buffer), true);
  const frame = new Uint8Array(128);
  frame.set([0xff, 0xfb, 0x90, 0x00]);
  assert.equal(looksLikeDecodableAudio(frame.buffer), true);
  const noise = new Uint8Array(256);
  noise[0] = 1;
  assert.equal(looksLikeDecodableAudio(noise.buffer), false);
});

test("removing a book download targets every saved chapter file", () => {
  const keys = bookDownloadKeys("PHM", ["ESV", "HSV"]);
  assert.equal(keys.length, 2);
  assert.equal(keys[0].startsWith("ENGESVN1DA/"), true);
  assert.equal(keys[1].startsWith("NLDHSVN1DA/"), true);
  assert.equal(keys.every((key) => key.endsWith(".mp3")), true);
  assert.equal(bookDownloadKeys("MAT", ["PDT"]).length, 28);
});

test("a book download keeps one file for each chosen translation and chapter", () => {
  const files = bookAudioFiles("PHM", ["ESV", "HSV"]);
  assert.equal(files.length, 2);
  assert.deepEqual(files.map((file) => file.translation), ["ESV", "HSV"]);
  assert.equal(files.every((file) => file.chapter === 1), true);
  assert.equal(bookAudioFiles("MAT", ["PDT"]).length, 28);
  assert.equal(bookAudioFiles("PHM", []).length, 0);
});

test("a verse ends a fifth of a second before the next verse starts", () => {
  const timing = chapterTiming("ESV", "LUK", 1);
  assert.ok(timing);
  const first = verseWindow("ESV", { book: "LUK", chapter: 1, verse: 1 });
  const nextStart = timing.verses.find(([verse]) => verse === 2)?.[1];
  assert.ok(first);
  assert.ok(nextStart);
  assert.equal(first.end, nextStart - 0.2);
  const lastNumber = timing.verses.at(-1)?.[0];
  assert.ok(lastNumber);
  const last = verseWindow("ESV", { book: "LUK", chapter: 1, verse: lastNumber });
  assert.equal(last?.end, timing.duration);
});

test("the verse gap and one timestamp offset move every window", () => {
  const timing = chapterTiming("ESV", "LUK", 1);
  assert.ok(timing);
  const rawStart = timing.verses.find(([verse]) => verse === 1)?.[1];
  const nextStart = timing.verses.find(([verse]) => verse === 2)?.[1];
  assert.ok(rawStart != null && nextStart != null);
  const gapped = verseWindow("ESV", { book: "LUK", chapter: 1, verse: 1 }, { gap: 0.5 });
  assert.equal(gapped?.end, nextStart - 0.5);
  const shifted = verseWindow("ESV", { book: "LUK", chapter: 1, verse: 1 }, { offset: 0.4 });
  assert.ok(Math.abs((shifted?.start ?? 0) - (rawStart + 0.4)) < 1e-9);
  assert.ok(Math.abs((shifted?.end ?? 0) - (nextStart + 0.4 - 0.2)) < 1e-9);
  const last = timing.verses.at(-1);
  assert.ok(last);
  const lastWindow = verseWindow("ESV", { book: "LUK", chapter: 1, verse: last[0] }, { offset: 0.4 });
  assert.ok(Math.abs((lastWindow?.start ?? 0) - (last[1] + 0.4)) < 1e-9);
  assert.equal(lastWindow?.end, timing.duration);
  const clamped = verseWindow("ESV", { book: "LUK", chapter: 1, verse: 1 }, { offset: -30 });
  assert.equal(clamped?.start, 0);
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

test("a clip that ends before it plays does not skip ahead", () => {
  assert.equal(clipEndedEarly(20, 0, 6), true);
  assert.equal(clipEndedEarly(30, 0, 0.02), true);
  assert.equal(clipEndedEarly(40, 0.01, 8), true);
  assert.equal(clipEndedEarly(400, 2.4, 6), false);
  assert.equal(clipEndedEarly(200, 0.4, 0.45), false);
  assert.equal(clipHasNoAudio(0.02), true);
  assert.equal(clipHasNoAudio(Number.NaN), false);
  assert.equal(clipHasNoAudio(6), false);
});

test("a pass finishes on the verses the translation has", () => {
  const esv = {
    range: { kind: "chapters" as const, book: "JHN", chapters: [1] },
    translations: ["ESV" as const],
    counts: {},
  };
  const english = playbackOutline(esv);
  assert.equal(english.verses.length, 51);
  assert.equal(english.verses.at(-1)?.verse, 51);
  const dutch = playbackOutline({ ...esv, translations: ["HSV"] });
  assert.equal(dutch.verses.length, 52);
  assert.equal(dutch.verses.at(-1)?.verse, 52);
  const both = playbackOutline({ ...esv, translations: ["ESV", "HSV"] });
  assert.deepEqual(both.lists.at(-1), ["HSV"]);
  const last = {
    verseIndex: english.verses.length - 1,
    repeatIndex: 0,
    translationIndex: english.lists.at(-1)!.length - 1,
  };
  const stepped = stepCursor(
    last,
    english.verses.length,
    english.lists.map((list) => list.length),
    english.verses.map(() => 1),
  );
  assert.equal(stepped.finishedPass, true);
  assert.deepEqual(stepped.cursor, { verseIndex: 0, repeatIndex: 0, translationIndex: 0 });
  const resolved = resolvePlayable(esv, stepped.cursor);
  assert.equal(resolved.playable, true);
  assert.equal(resolved.finishes, 0);
  assert.equal(english.verses[resolved.cursor.verseIndex]?.verse, 1);
});

test("finished chapter versions keep their own listening time", () => {
  const chapter = (translations: ["ESV"] | ["ESV", "PDT", "HSV"], counts: Record<string, number> = {}) => ({
    range: { kind: "chapters" as const, book: "MAT", chapters: [1] },
    translations,
    counts,
  });
  const first = chapter(["ESV", "PDT", "HSV"]);
  const changed = chapter(["ESV"], { "MAT.1.1": 4 });
  const firstKey = configurationKey(first);
  const changedKey = configurationKey(changed);
  const history = buildLoopHistory({
    finishes: [
      { configurationKey: firstKey, configuration: changed, finishes: 2, lastFinished: "2026-12-01T10:00:00.000Z" },
      { configurationKey: changedKey, configuration: changed, finishes: 1, lastFinished: "2026-12-14T10:00:00.000Z" },
    ],
    seconds: [
      { configurationKey: firstKey, configuration: changed, seconds: 50 },
      { configurationKey: changedKey, configuration: changed, seconds: 70 },
    ],
    saved: [
      { id: "saved-1", name: "Morning", configurationKey: firstKey, configuration: first, favorite: true },
      { id: "saved-2", name: "Morning", configurationKey: changedKey, configuration: changed, favorite: true },
    ],
    last: { configurationKey: changedKey, configuration: changed, savedLoopId: "saved-2" },
  });
  assert.equal(history.finished.length, 2);
  const original = history.finished.find((row) => row.key === firstKey);
  const next = history.finished.find((row) => row.key === changedKey);
  assert.equal(original?.seconds, 50);
  assert.equal(original?.finishes, 2);
  assert.equal(original?.configuration.translations.join(","), "ESV,PDT,HSV");
  assert.equal(next?.seconds, 70);
  assert.equal(next?.finishes, 1);
  assert.equal(history.favorites.find((row) => row.key === firstKey)?.seconds, 50);
  assert.equal(history.favorites.find((row) => row.key === changedKey)?.seconds, 70);
  assert.equal(history.lastListened?.seconds, 70);
  assert.equal(
    versionListeningSeconds(
      [
        { configurationKey: firstKey, configuration: changed, seconds: 50 },
        { configurationKey: changedKey, configuration: changed, seconds: 70 },
      ],
      firstKey,
    ),
    50,
  );
});

test("a finished version names its translations and repeated verses in ranges", () => {
  const counts: Record<string, number> = {};
  for (const verse of [1, 2, 3, 4, 8, 9]) counts[`MAT.1.${verse}`] = 4;
  counts["MAT.1.6"] = 2;
  const repeated = {
    range: { kind: "chapters" as const, book: "MAT", chapters: [1] },
    translations: ["ESV", "PDT", "HSV"] as ["ESV", "PDT", "HSV"],
    verseTranslations: { "MAT.1.10": ["HSV" as const], "MAT.1.11": ["HSV" as const], "MAT.1.12": ["HSV" as const] },
    counts,
  };
  assert.equal(loopVersionNote(repeated), "ESV, PDT, HSV · 10–12 HSV · 1–4 ×4, 6 ×2, 8–9 ×4");
  assert.equal(loopVersionNote(repeated).includes("1 ×4, 2 ×4"), false);
  assert.equal(finishedVersionSummary("Morning", repeated), "Matthew 1 · ESV, PDT, HSV · 10–12 HSV · 1–4 ×4, 6 ×2, 8–9 ×4");
  assert.equal(finishedVersionSummary("Matthew 1", repeated), loopVersionNote(repeated));

  const split = loopVersionNote({
    range: { kind: "chapters", book: "MAT", chapters: [1] },
    translations: ["ESV"],
    counts: { "MAT.1.1": 4, "MAT.1.2": 2, "MAT.1.3": 4 },
  });
  assert.equal(split, "ESV · 1 ×4, 2 ×2, 3 ×4");

  const chapter1 = flattenRange({ kind: "chapters", book: "MAT", chapters: [1] });
  const end = chapter1[chapter1.length - 1];
  const across = loopVersionNote({
    range: { kind: "chapters", book: "MAT", chapters: [1, 2] },
    translations: ["ESV"],
    counts: { [`${end.book}.${end.chapter}.${end.verse}`]: 3, "MAT.2.1": 3, "MAT.2.2": 3 },
  });
  assert.equal(across, `ESV · 1:${end.verse}–2:2 ×3`);

  const hole = loopVersionNote({
    range: { kind: "chapters", book: "MAT", chapters: [1, 3] },
    translations: ["ESV"],
    counts: { [`${end.book}.${end.chapter}.${end.verse}`]: 3, "MAT.3.1": 3 },
  });
  assert.equal(hole, `ESV · 1:${end.verse} ×3, 3:1 ×3`);
  assert.equal(hole.includes("–"), false);

  const outside = loopVersionNote({
    range: { kind: "chapters", book: "MAT", chapters: [1] },
    translations: ["ESV"],
    counts: { "JHN.1.1": 5, "MAT.1.2": 1 },
  });
  assert.equal(outside, "ESV");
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

test("text stays readable on pale, dark, and changed colors", () => {
  for (const background of ["#f3eee4", "#e7c27a", "#8a4b12", "#1f5c38", "#1d4e89", "rgba(18, 140, 55, 1)", "rgba(208, 234, 180, 1)", "#ffffff", "#000000"]) {
    const tone = readableOn(background);
    assert.ok(contrastRatio(tone.ink, background) >= 4.5, background);
    assert.ok(contrastRatio(tone.muted, background) >= 4.5, `${background} muted`);
  }
  const pale = readableAccent("#f6e7a8", ["#f3eee4"]);
  assert.ok(contrastRatio(pale, "#f3eee4") >= 4.5);
  assert.notEqual(pale.toLowerCase(), "#f6e7a8");
  const kept = readableAccent("#6d4c2f", ["#f3eee4"]);
  assert.equal(kept.toLowerCase(), "#6d4c2f");
  const tint = "rgba(18, 140, 55, 0.4)";
  assert.notEqual(compositeOnPaper(tint, "#f3eee4"), compositeOnPaper(tint, "#d7e4f5"));
  for (const paper of ["#f3eee4", "#1b1a17", "#d7e4f5"]) {
    assert.ok(contrastRatio(readableOn(null, paper).ink, paper) >= 4.5, paper);
  }
});

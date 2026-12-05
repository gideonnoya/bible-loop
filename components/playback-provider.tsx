"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  SPEEDS,
  TRANSLATIONS,
  bookByCode,
  bookName,
  verseKey,
  type Speed,
  type TranslationId,
  type VerseRef,
} from "@/lib/bible";
import { applyAppColor, DEFAULT_APP_COLOR, PAPER, parseColorSettings, parseHex, type ColorSettings } from "@/lib/color";
import {
  bookHasDownload,
  downloadAudioFile,
  enqueue,
  flushQueue,
  getAnonId,
  resolveAudioSource,
  saveLoopRequest,
  writeColorsRaw,
  writeSession,
  type SessionSnapshot,
} from "@/lib/client-api";
import {
  canonicalize,
  configurationKey,
  decodeLoop,
  defaultConfiguration,
  emptyCountsFor,
  flattenRange,
  getCount,
  parseConfiguration,
  selectionVerseRefs,
  toggleVerseTranslations,
  translationsForVerse,
  translationsUsed,
  type Cursor,
  type LoopConfiguration,
  type VerseSelection,
} from "@/lib/configuration";
import type { PlaybackEventInput } from "@/lib/events";
import { currentVerse, resolvePlayable, resumeCursor, stepCursor } from "@/lib/playback-logic";
import { chapterTiming, chapterVerseRefs } from "@/lib/timings";

export type Exposure = { plays: number; seconds: number };

export type StatsSnapshot = {
  totalSeconds: number;
  mostVerse: { label: string; plays: number; seconds: number } | null;
  mostChapter: { label: string; plays: number; seconds: number } | null;
  mostBook: { label: string; plays: number; seconds: number } | null;
  favoriteLoop: { name: string; seconds: number; key: string } | null;
  maxPlays: { verse: number; chapter: number; book: number };
  verses: Record<string, Exposure>;
  chapters: Record<string, Exposure>;
  books: Record<string, Exposure>;
};

type Picker = null | { type: "book" } | { type: "chapter"; book: string; mode: "browse" | "select" };

type DownloadState = { label: string; done: number; total: number; error: string | null };

type EngineState = {
  ready: boolean;
  engaged: boolean;
  configuration: LoopConfiguration;
  cursor: Cursor;
  playing: boolean;
  speed: Speed;
  sleepUntil: number | null;
  passCompleted: boolean;
  displayBook: string;
  displayChapter: number;
  centerToken: number;
  offline: { book: string; chapter: number; bookHasAny: boolean } | null;
  selection: VerseSelection | null;
  pendingCount: number;
  picker: Picker;
  sharePrompt: LoopConfiguration | null;
  playNonce: number;
  finishSerial: number;
  download: DownloadState | null;
  historyTick: number;
  appColor: string;
  paperColor: string;
  anonId: string;
  colors: ColorSettings;
  stats: StatsSnapshot | null;
};

type Segment = {
  start: number;
  end: number;
  verse: VerseRef;
  translation: TranslationId;
  configuration: LoopConfiguration;
  recorded: boolean;
};

type PlaybackValue = EngineState & {
  playingVerse: VerseRef | null;
  playingTranslation: TranslationId | null;
  togglePlay: () => void;
  setSpeed: (speed: Speed) => void;
  setSleepMinutes: (minutes: number | null) => void;
  setDisplay: (book: string, chapter: number) => void;
  openBookPicker: () => void;
  openChapterPicker: (book: string, mode: "browse" | "select") => void;
  closePicker: () => void;
  tapVerse: (ref: VerseRef) => void;
  holdVerse: (ref: VerseRef) => void;
  toggleChapter: (book: string, chapter: number) => void;
  browseChapter: (book: string, chapter: number) => void;
  holdChapter: (book: string, chapter: number) => void;
  holdBook: (book: string) => void;
  setPendingCount: (count: number) => void;
  setAsLoop: () => void;
  setRepeats: () => boolean;
  clearSelection: () => void;
  setTranslations: (translations: TranslationId[]) => void;
  toggleVerseTranslation: (id: TranslationId) => void;
  saveCurrent: (name: string, favorite: boolean) => Promise<void>;
  acceptShare: (name: string | null) => Promise<void>;
  dismissShare: () => void;
  openShared: (encoded: string) => void;
  playConfiguration: (configuration: LoopConfiguration) => void;
  downloadChapter: (book: string, chapter: number) => Promise<void>;
  downloadBook: (book: string) => Promise<void>;
  setColors: (colors: ColorSettings) => void;
  setAppColor: (hex: string) => void;
  setPaperColor: (hex: string) => void;
  refreshStats: () => Promise<void>;
  repeatsApply: boolean;
};

const PlaybackContext = createContext<PlaybackValue | null>(null);

let progressNode: HTMLDivElement | null = null;

export function bindPlayerProgress(node: HTMLDivElement | null) {
  progressNode = node;
}
let openedSharedLoop: string | null = null;
let bootCache: string | undefined;

function subscribeBoot() {
  return () => {};
}

function readBoot() {
  if (bootCache === undefined) {
    bootCache = JSON.stringify({
      anonId: getAnonId(),
      session: localStorage.getItem("bible-loop-session"),
      colors: localStorage.getItem("bible-loop-colors"),
      appColor: localStorage.getItem("bible-loop-app-color"),
      paperColor: localStorage.getItem("bible-loop-paper-color"),
    });
  }
  return bootCache;
}

function bootState(boot: string | null): EngineState {
  const base = initialState();
  if (!boot) return base;
  const parsedBoot = JSON.parse(boot) as { anonId: string; session: string | null; colors: string | null; appColor: string | null; paperColor: string | null };
  const colors = parseColorSettings(parsedBoot.colors ? JSON.parse(parsedBoot.colors) : null);
  const stored = parsedBoot.session ? (JSON.parse(parsedBoot.session) as SessionSnapshot) : null;
  const configuration = stored ? parseConfiguration(stored.configuration) : null;
  const appColor = parsedBoot.appColor && parseHex(parsedBoot.appColor) ? parsedBoot.appColor : DEFAULT_APP_COLOR;
  const paperColor = parsedBoot.paperColor && parseHex(parsedBoot.paperColor) ? parsedBoot.paperColor : PAPER;
  if (!stored || !configuration) {
    return { ...base, ready: true, anonId: parsedBoot.anonId, colors, appColor, paperColor };
  }
  const verses = flattenRange(configuration.range);
  const cursor = resumeCursor(verses, stored.verse);
  const verse = verses[cursor.verseIndex];
  return {
    ...base,
    ready: true,
    anonId: parsedBoot.anonId,
    colors,
    appColor,
    paperColor,
    engaged: stored.engaged,
    configuration,
    cursor,
    playing: Boolean(stored.playing),
    speed: isSpeed(stored.speed) ? stored.speed : 1,
    sleepUntil: stored.sleepUntil,
    passCompleted: stored.passCompleted,
    displayBook: verse?.book ?? stored.displayBook,
    displayChapter: verse?.chapter ?? stored.displayChapter,
  };
}

function isSpeed(value: number): value is Speed {
  return (SPEEDS as readonly number[]).includes(value);
}

function sharedPending(configuration: LoopConfiguration, refs: VerseRef[]) {
  if (refs.length === 0) return 1;
  const first = getCount(configuration, refs[0]);
  return refs.every((ref) => getCount(configuration, ref) === first) ? first : 1;
}

function initialState(): EngineState {
  const configuration = defaultConfiguration();
  return {
    ready: false,
    engaged: false,
    configuration,
    cursor: { verseIndex: 0, repeatIndex: 0, translationIndex: 0 },
    playing: false,
    speed: 1,
    sleepUntil: null,
    passCompleted: false,
    displayBook: "MAT",
    displayChapter: 1,
    centerToken: 0,
    offline: null,
    selection: null,
    pendingCount: 1,
    picker: null,
    sharePrompt: null,
    playNonce: 0,
    finishSerial: 0,
    download: null,
    historyTick: 0,
    appColor: DEFAULT_APP_COLOR,
    paperColor: PAPER,
    anonId: "",
    colors: parseColorSettings(null),
    stats: null,
  };
}

export function PlaybackProvider({ children }: { children: ReactNode }) {
  const boot = useSyncExternalStore(subscribeBoot, readBoot, () => null);
  const [state, setState] = useState<EngineState>(initialState);
  const [appliedBoot, setAppliedBoot] = useState<string | null>(null);
  if (boot !== null && appliedBoot !== boot) {
    setAppliedBoot(boot);
    setState(bootState(boot));
  }
  const resolvedPlayback = state.ready && state.playing
    ? resolvePlayable(state.configuration, state.cursor)
    : null;
  if (resolvedPlayback && !resolvedPlayback.playable) {
    setState((current) => current.playing
      ? { ...current, playing: false, finishSerial: current.finishSerial + resolvedPlayback.finishes }
      : current);
  } else if (
    resolvedPlayback?.playable &&
    (resolvedPlayback.cursor.verseIndex !== state.cursor.verseIndex ||
      resolvedPlayback.cursor.repeatIndex !== state.cursor.repeatIndex ||
      resolvedPlayback.cursor.translationIndex !== state.cursor.translationIndex)
  ) {
    const nextVerse = flattenRange(state.configuration.range)[resolvedPlayback.cursor.verseIndex];
    setState((current) => ({
      ...current,
      cursor: resolvedPlayback.cursor,
      passCompleted: current.passCompleted || resolvedPlayback.finishes > 0,
      finishSerial: current.finishSerial + resolvedPlayback.finishes,
      displayBook: nextVerse?.book ?? current.displayBook,
      displayChapter: nextVerse?.chapter ?? current.displayChapter,
      centerToken: current.centerToken + 1,
    }));
  }
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const segmentRef = useRef<Segment | null>(null);
  const tokenRef = useRef(0);
  const rafRef = useRef(0);
  const blobRef = useRef<string | null>(null);
  const refreshStats = useCallback(async () => {
    if (!state.anonId) return;
    const response = await fetch(`/api/stats?anonId=${state.anonId}`);
    if (!response.ok) return;
    const stats = (await response.json()) as StatsSnapshot;
    setState((current) => ({ ...current, stats }));
  }, [state.anonId]);

  useEffect(() => {
    const onOnline = () => {
      const id = stateRef.current.anonId;
      if (id) void flushQueue(id).then(() => refreshStats());
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [refreshStats]);

  useEffect(() => {
    if (!state.ready || !state.anonId) return;
    const anonId = state.anonId;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetch(`/api/stats?anonId=${anonId}`).then(async (response) => {
        if (!response.ok || cancelled) return;
        const stats = (await response.json()) as StatsSnapshot;
        if (!cancelled) setState((current) => ({ ...current, stats }));
      });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [state.ready, state.anonId]);

  useEffect(() => {
    applyAppColor(state.appColor, state.paperColor);
  }, [state.appColor, state.paperColor]);

  useEffect(() => {
    if (!state.ready || !state.engaged) return;
    const verse = currentVerse(state.configuration, state.cursor);
    const snapshot: SessionSnapshot = {
      configuration: state.configuration,
      verse,
      playing: state.playing,
      speed: state.speed,
      sleepUntil: state.sleepUntil,
      passCompleted: state.passCompleted,
      displayBook: state.displayBook,
      displayChapter: state.displayChapter,
      engaged: state.engaged,
    };
    writeSession(snapshot);
  }, [
    state.ready,
    state.engaged,
    state.configuration,
    state.cursor,
    state.playing,
    state.speed,
    state.sleepUntil,
    state.passCompleted,
    state.displayBook,
    state.displayChapter,
  ]);

  const recordSegment = useCallback((completed: boolean) => {
    const segment = segmentRef.current;
    const audio = audioRef.current;
    if (!segment || segment.recorded || !audio) return;
    const heard = Math.min(segment.end, Math.max(segment.start, audio.currentTime)) - segment.start;
    const duration = Math.max(segment.end - segment.start, 0.001);
    if (!completed && heard < 0.2) return;
    segment.recorded = true;
    const event: PlaybackEventInput = {
      book: segment.verse.book,
      chapter: segment.verse.chapter,
      verse: segment.verse.verse,
      translation: segment.translation,
      configuration: segment.configuration,
      heardSeconds: completed ? duration : heard,
      verseDuration: duration,
      completed,
    };
    const anonId = stateRef.current.anonId;
    if (!anonId) return;
    void enqueue(anonId, { kind: "events", events: [event] }).then(() => refreshStats());
  }, [refreshStats]);

  const finishSegment = useCallback((completed: boolean) => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    recordSegment(completed);
    if (!completed) return;
    const current = stateRef.current;
    const verses = flattenRange(current.configuration.range);
    const counts = verses.map((verse) => getCount(current.configuration, verse));
    const translationCounts = verses.map((verse) => translationsForVerse(current.configuration, verse).length);
    const next = stepCursor(current.cursor, verses.length, translationCounts, counts);
    const verse = verses[next.cursor.verseIndex] ?? verses[0];
    if (next.finishedPass && current.anonId) {
      void enqueue(current.anonId, { kind: "finish", configuration: current.configuration }).then(() => refreshStats());
    }
    if (verse && current.anonId) {
      void enqueue(current.anonId, { kind: "last", configuration: current.configuration, verse });
    }
    setState((engine) => ({
      ...engine,
      cursor: next.cursor,
      passCompleted: engine.passCompleted || next.finishedPass,
      displayBook: verse?.book ?? engine.displayBook,
      displayChapter: verse?.chapter ?? engine.displayChapter,
      centerToken: engine.centerToken + 1,
    }));
  }, [recordSegment, refreshStats]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!state.ready || !audio) return;
    if (!state.playing) {
      audio.pause();
      return;
    }
    const token = ++tokenRef.current;
    let cancelled = false;
    const configuration = state.configuration;
    const resolved = resolvePlayable(configuration, state.cursor);
    if (!resolved.playable) return;
    const verses = flattenRange(configuration.range);
    const verse = verses[state.cursor.verseIndex];
    const translation = verse ? translationsForVerse(configuration, verse)[state.cursor.translationIndex] : undefined;
    if (!verse || !translation) return;
    const timing = chapterTiming(translation, verse.book, verse.chapter);
    const window = timing?.verses.find(([number]) => number === verse.verse);
    if (!timing || !window) return;
    const start = window[1];
    let end = timing.verses[timing.verses.findIndex(([number]) => number === verse.verse) + 1]?.[1] ?? timing.duration;
    if (!(end > start + 0.2)) end = Math.min(timing.duration, start + 1.2);
    if (!(end > start + 0.05)) end = start + 0.6;
    const fileset = TRANSLATIONS[translation].fileset;

    const run = async () => {
      const source = await resolveAudioSource(fileset, timing.file);
      if (cancelled || token !== tokenRef.current) {
        if ("src" in source && source.blob) URL.revokeObjectURL(source.src);
        return;
      }
      if ("offline" in source) {
        setState((current) => ({
          ...current,
          playing: false,
          offline: {
            book: verse.book,
            chapter: verse.chapter,
            bookHasAny: bookHasDownload(verse.book, translationsUsed(configuration, chapterVerseRefs(verse.book, verse.chapter))),
          },
        }));
        return;
      }
      if (blobRef.current) URL.revokeObjectURL(blobRef.current);
      blobRef.current = source.blob ? source.src : null;
      audio.src = source.src;
      audio.playbackRate = stateRef.current.speed;
      audio.preservesPitch = true;
      try {
        if (audio.readyState < 1) {
          await new Promise<void>((resolve, reject) => {
            const ok = () => { cleanup(); resolve(); };
            const err = () => { cleanup(); reject(new Error("audio")); };
            const cleanup = () => {
              audio.removeEventListener("loadedmetadata", ok);
              audio.removeEventListener("error", err);
            };
            audio.addEventListener("loadedmetadata", ok);
            audio.addEventListener("error", err);
          });
        }
      } catch {
        if (!cancelled) {
          setState((current) => ({
            ...current,
            playing: false,
            offline: {
              book: verse.book,
              chapter: verse.chapter,
              bookHasAny: bookHasDownload(verse.book, translationsUsed(configuration, chapterVerseRefs(verse.book, verse.chapter))),
            },
          }));
        }
        return;
      }
      if (cancelled || token !== tokenRef.current) return;
      try {
        audio.currentTime = start;
      } catch {
        /* seek when the browser allows it */
      }
      segmentRef.current = {
        start,
        end,
        verse,
        translation,
        configuration,
        recorded: false,
      };
      try {
        await audio.play();
      } catch {
        if (!cancelled) setState((current) => ({ ...current, playing: false }));
        return;
      }
      if (token !== tokenRef.current) return;
      if (cancelled) {
        audio.pause();
        return;
      }
      if (stateRef.current.anonId) {
        void enqueue(stateRef.current.anonId, { kind: "last", configuration, verse });
      }
      const tick = () => {
        if (cancelled || token !== tokenRef.current) return;
        const span = Math.max(end - start, 0.001);
        const progress = Math.min(1, Math.max(0, (audio.currentTime - start) / span));
        if (progressNode) progressNode.style.transform = `scaleX(${progress})`;
        if (audio.currentTime >= end - 0.04 || audio.ended) {
          finishSegment(true);
          return;
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    };
    void run();
    return () => {
      cancelled = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      recordSegment(false);
      audio.pause();
    };
  }, [
    state.ready,
    state.playing,
    state.playNonce,
    state.cursor.verseIndex,
    state.cursor.repeatIndex,
    state.cursor.translationIndex,
    state.configuration,
    state.anonId,
    state.cursor,
    finishSegment,
    recordSegment,
    refreshStats,
  ]);

  const postedFinishes = useRef(0);
  useEffect(() => {
    if (!state.anonId || state.finishSerial === postedFinishes.current) return;
    const count = state.finishSerial - postedFinishes.current;
    postedFinishes.current = state.finishSerial;
    for (let index = 0; index < count; index += 1) {
      void enqueue(state.anonId, { kind: "finish", configuration: state.configuration }).then(() => refreshStats());
    }
  }, [state.finishSerial, state.anonId, state.configuration, refreshStats]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = state.speed;
  }, [state.speed]);

  useEffect(() => {
    if (!state.sleepUntil) return;
    const id = window.setInterval(() => {
      if (Date.now() >= (stateRef.current.sleepUntil ?? Infinity)) {
        recordSegment(false);
        setState((current) => ({ ...current, playing: false, sleepUntil: null }));
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [state.sleepUntil, recordSegment]);

  const applyConfiguration = useCallback((configuration: LoopConfiguration, playing: boolean) => {
    const verse = flattenRange(configuration.range)[0];
    setState((current) => ({
      ...current,
      configuration,
      cursor: { verseIndex: 0, repeatIndex: 0, translationIndex: 0 },
      playing,
      engaged: true,
      passCompleted: false,
      playNonce: current.playNonce + 1,
      displayBook: verse?.book ?? current.displayBook,
      displayChapter: verse?.chapter ?? current.displayChapter,
      selection: null,
      picker: null,
      sharePrompt: null,
      offline: null,
      centerToken: 0,
    }));
  }, []);

  const value = useMemo<PlaybackValue>(() => {
    const playingVerse = currentVerse(state.configuration, state.cursor);
    const playingTranslation = playingVerse
      ? translationsForVerse(state.configuration, playingVerse)[state.cursor.translationIndex] ?? null
      : null;
    const selected = state.selection ? selectionVerseRefs(state.selection) : [];
    const inLoop = new Set(flattenRange(state.configuration.range).map((verse) => verseKey(verse)));
    const repeatsApply = selected.some((verse) => inLoop.has(verseKey(verse)));

    return {
      ...state,
      playingVerse,
      playingTranslation,
      repeatsApply,
      togglePlay: () => {
        setState((current) => current.playing
          ? { ...current, playing: false }
          : { ...current, playing: true, engaged: true, offline: null });
      },
      setSpeed: (speed) => setState((current) => ({ ...current, speed })),
      setSleepMinutes: (minutes) =>
        setState((current) => ({
          ...current,
          sleepUntil: minutes ? Date.now() + minutes * 60_000 : null,
        })),
      setDisplay: (book, chapter) => setState((current) => ({ ...current, displayBook: book, displayChapter: chapter })),
      openBookPicker: () => setState((current) => ({ ...current, picker: { type: "book" } })),
      openChapterPicker: (book, mode) => setState((current) => ({ ...current, picker: { type: "chapter", book, mode } })),
      closePicker: () => setState((current) => ({ ...current, picker: null })),
      tapVerse: (ref) =>
        setState((current) => {
          const selection = current.selection;
          if (!selection || selection.kind !== "verses" || selection.end) {
            return {
              ...current,
              selection: { kind: "verses", anchor: ref },
              pendingCount: getCount(current.configuration, ref),
            };
          }
          const end = ref;
          const refs = selectionVerseRefs({ kind: "verses", anchor: selection.anchor, end });
          return {
            ...current,
            selection: { kind: "verses", anchor: selection.anchor, end },
            pendingCount: sharedPending(current.configuration, refs),
          };
        }),
      holdVerse: (ref) =>
        setState((current) => ({
          ...current,
          selection: { kind: "verses", anchor: ref },
          pendingCount: getCount(current.configuration, ref),
        })),
      toggleChapter: (book, chapter) =>
        setState((current) => {
          const selection = current.selection;
          const chapters = selection && selection.kind === "chapters" && selection.book === book
            ? selection.chapters.includes(chapter)
              ? selection.chapters.filter((item) => item !== chapter)
              : [...selection.chapters, chapter]
            : [chapter];
          if (chapters.length === 0) return { ...current, selection: null, pendingCount: 1 };
          const next = { kind: "chapters" as const, book, chapters };
          return { ...current, selection: next, pendingCount: sharedPending(current.configuration, selectionVerseRefs(next)) };
        }),
      browseChapter: (book, chapter) =>
        setState((current) => ({ ...current, displayBook: book, displayChapter: chapter, picker: null })),
      holdChapter: (book, chapter) =>
        setState((current) => {
          const next = { kind: "chapters" as const, book, chapters: [chapter] };
          return {
            ...current,
            picker: { type: "chapter", book, mode: "select" },
            selection: next,
            pendingCount: sharedPending(current.configuration, selectionVerseRefs(next)),
          };
        }),
      holdBook: (book) =>
        setState((current) => ({
          ...current,
          picker: { type: "chapter", book, mode: "select" },
        })),
      setPendingCount: (count) => setState((current) => ({ ...current, pendingCount: Math.min(99, Math.max(1, count)) })),
      setAsLoop: () => {
        if (!state.selection) return;
        const refs = selectionVerseRefs(state.selection);
        if (refs.length === 0) return;
        const counts = emptyCountsFor(
          { ...state.configuration, counts: {} },
          refs,
          state.pendingCount,
        );
        const range = state.selection.kind === "chapters"
          ? { kind: "chapters" as const, book: state.selection.book, chapters: [...state.selection.chapters] }
          : { kind: "verses" as const, start: state.selection.anchor, end: state.selection.end ?? state.selection.anchor };
        applyConfiguration({
          range,
          translations: state.configuration.translations,
          verseTranslations: state.configuration.verseTranslations,
          counts,
        }, state.playing);
      },
      setRepeats: () => {
        if (!state.selection) return false;
        const refs = selectionVerseRefs(state.selection);
        const allowed = new Set(flattenRange(state.configuration.range).map((verse) => verseKey(verse)));
        const inside = refs.filter((verse) => allowed.has(verseKey(verse)));
        if (inside.length === 0) return false;
        const counts = emptyCountsFor(state.configuration, inside, state.pendingCount);
        const configuration = { ...state.configuration, counts };
        const verses = flattenRange(configuration.range);
        const lists = verses.map((verse) => translationsForVerse(configuration, verse));
        const count = getCount(configuration, verses[state.cursor.verseIndex] ?? verses[0]);
        const translationCount = lists[state.cursor.verseIndex]?.length ?? 1;
        let cursor = state.cursor;
        if (cursor.repeatIndex >= count || cursor.translationIndex >= translationCount) {
          const stepped = stepCursor(
            {
              verseIndex: cursor.verseIndex,
              repeatIndex: Math.min(cursor.repeatIndex, count - 1),
              translationIndex: translationCount - 1,
            },
            verses.length,
            lists.map((list) => list.length),
            verses.map((verse) => getCount(configuration, verse)),
          );
          cursor = stepped.cursor;
        }
        setState((current) => ({
          ...current,
          configuration,
          cursor,
          passCompleted: false,
          engaged: true,
          playNonce: current.playNonce + 1,
        }));
        return true;
      },
      clearSelection: () => setState((current) => ({ ...current, selection: null })),
      setTranslations: (translations) => {
        if (translations.length === 0) return;
        setState((current) => ({
          ...current,
          configuration: canonicalize({ ...current.configuration, translations }),
          cursor: { ...current.cursor, translationIndex: 0 },
          passCompleted: false,
          playNonce: current.playNonce + 1,
        }));
      },
      toggleVerseTranslation: (id) => {
        if (!state.selection) return;
        setState((current) => {
          if (!current.selection) return current;
          return {
            ...current,
            configuration: toggleVerseTranslations(current.configuration, selectionVerseRefs(current.selection), id),
            cursor: { ...current.cursor, translationIndex: 0 },
            passCompleted: false,
            playNonce: current.playNonce + 1,
          };
        });
      },
      saveCurrent: async (name, favorite) => {
        const current = state;
        await saveLoopRequest(current.anonId, name, current.configuration, favorite);
        if (current.anonId) {
          await enqueue(current.anonId, {
            kind: "last",
            configuration: current.configuration,
            verse: currentVerse(current.configuration, current.cursor),
          });
        }
        setState((engine) => ({ ...engine, engaged: true, historyTick: engine.historyTick + 1 }));
      },
      acceptShare: async (name) => {
        const prompt = state.sharePrompt;
        if (!prompt) return;
        if (name) await saveLoopRequest(state.anonId, name, state.configuration, true);
        applyConfiguration(prompt, true);
        stripLoopParam();
      },
      dismissShare: () => {
        setState((current) => ({ ...current, sharePrompt: null }));
        stripLoopParam();
      },
      openShared: (encoded) => {
        if (openedSharedLoop === encoded) return;
        const configuration = decodeLoop(encoded);
        if (!configuration) return;
        openedSharedLoop = encoded;
        const current = state;
        const same = configurationKey(current.configuration) === configurationKey(configuration);
        if (!current.engaged || current.passCompleted || same) {
          if (!same) applyConfiguration(configuration, true);
          stripLoopParam();
          return;
        }
        setState((engine) => ({ ...engine, sharePrompt: configuration }));
      },
      playConfiguration: (configuration) => applyConfiguration(configuration, true),
      downloadChapter: async (book, chapter) => {
        const translations = translationsUsed(state.configuration, chapterVerseRefs(book, chapter));
        const files = translations.flatMap((translation) => {
          const timing = chapterTiming(translation, book, chapter);
          return timing ? [{ translation, file: timing.file }] : [];
        });
        setState((current) => ({
          ...current,
          download: { label: `${bookName(book)} ${chapter}`, done: 0, total: files.length, error: null },
        }));
        try {
          for (let index = 0; index < files.length; index += 1) {
            const file = files[index];
            await downloadAudioFile(TRANSLATIONS[file.translation].fileset, file.file);
            setState((current) => ({
              ...current,
              download: current.download
                ? { ...current.download, done: index + 1 }
                : current.download,
            }));
          }
          setState((current) => ({
            ...current,
            download: null,
            offline: current.offline?.book === book && current.offline.chapter === chapter ? null : current.offline,
            playing: current.offline?.book === book && current.offline.chapter === chapter ? true : current.playing,
          }));
        } catch {
          setState((current) => ({
            ...current,
            download: current.download
              ? { ...current.download, error: "The download stopped. Try again when you are online." }
              : current.download,
          }));
        }
      },
      downloadBook: async (book) => {
        const meta = bookByCode(book);
        if (!meta) return;
        const files = [];
        for (let chapter = 1; chapter <= meta.chapters; chapter += 1) {
          for (const translation of translationsUsed(state.configuration, chapterVerseRefs(book, chapter))) {
            const timing = chapterTiming(translation, book, chapter);
            if (timing) files.push({ translation, file: timing.file, chapter });
          }
        }
        setState((current) => ({
          ...current,
          download: { label: bookName(book), done: 0, total: files.length, error: null },
        }));
        try {
          for (let index = 0; index < files.length; index += 1) {
            const file = files[index];
            await downloadAudioFile(TRANSLATIONS[file.translation].fileset, file.file);
            setState((current) => ({
              ...current,
              download: current.download ? { ...current.download, done: index + 1 } : current.download,
            }));
          }
          setState((current) => ({ ...current, download: null }));
        } catch {
          setState((current) => ({
            ...current,
            download: current.download
              ? { ...current.download, error: "The download stopped. Try again when you are online." }
              : current.download,
          }));
        }
      },
      setColors: (colors) => {
        writeColorsRaw(colors);
        setState((current) => ({ ...current, colors }));
      },
      setAppColor: (hex) => {
        if (!parseHex(hex)) return;
        localStorage.setItem("bible-loop-app-color", hex);
        setState((current) => ({ ...current, appColor: hex }));
      },
      setPaperColor: (hex) => {
        if (!parseHex(hex)) return;
        localStorage.setItem("bible-loop-paper-color", hex);
        setState((current) => ({ ...current, paperColor: hex }));
      },
      refreshStats,
    };
  }, [applyConfiguration, refreshStats, state]);

  return (
    <PlaybackContext.Provider value={value}>
      {children}
      <audio ref={audioRef} data-testid="audio" preload="auto" className="hidden" />
    </PlaybackContext.Provider>
  );
}

function stripLoopParam() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("loop")) return;
  url.searchParams.delete("loop");
  const next = `${url.pathname}${url.search}${url.hash}`;
  window.history.replaceState(null, "", next);
}

export function usePlayback() {
  const value = useContext(PlaybackContext);
  if (!value) throw new Error("Playback is unavailable.");
  return value;
}

export function chapterRefs(book: string, chapter: number) {
  return chapterVerseRefs(book, chapter);
}

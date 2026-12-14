"use client";

import { useRouter } from "next/navigation";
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
  TRANSLATION_IDS,
  TRANSLATIONS,
  bookByCode,
  bookName,
  formatRef,
  verseKey,
  type Speed,
  type TranslationId,
  type VerseRef,
} from "@/lib/bible";
import { authClient } from "@/lib/auth/client";
import { applyAppColor, DEFAULT_APP_COLOR, DEFAULT_COLORS, PAPER, parseColorSettings, parseHex, type ColorSettings } from "@/lib/color";
import {
  bookHasDownload,
  downloadAudioFile,
  forgetAudioFile,
  enqueue,
  flushQueue,
  getAnonId,
  loadSettings,
  saveLoopRequest,
  saveSettings,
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
import { clipEndedEarly, clipHasNoAudio, currentVerse, resolvePlayable, resumeCursor, stepCursor } from "@/lib/playback-logic";
import {
  bookAudioFiles,
  chapterTiming,
  chapterVerseRefs,
  clampTimestampOffset,
  clampVerseGap,
  DEFAULT_TIMESTAMP_OFFSET,
  DEFAULT_VERSE_GAP,
  verseWindow,
  type TimingAdjustments,
} from "@/lib/timings";
import { dropChapterAudio, verseClipUrl } from "@/lib/verse-clips";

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

type DownloadState = { book: string; label: string; done: number; total: number; error: string | null };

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
  downloadsTick: number;
  historyTick: number;
  appColor: string;
  paperColor: string;
  anonId: string;
  colors: ColorSettings;
  stats: StatsSnapshot | null;
  verseGap: number;
  timestampOffset: number;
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
  continueFromVerse: (ref: VerseRef) => void;
  clearSelection: () => void;
  setTranslations: (translations: TranslationId[]) => void;
  toggleVerseTranslation: (id: TranslationId) => void;
  saveCurrent: (name: string, favorite: boolean) => Promise<void>;
  acceptShare: (name: string | null) => Promise<boolean>;
  dismissShare: () => void;
  openShared: (encoded: string | null) => void;
  playConfiguration: (configuration: LoopConfiguration) => void;
  downloadBook: (book: string, translations: TranslationId[]) => Promise<void>;
  removeBookDownload: (book: string) => Promise<void>;
  setColors: (colors: ColorSettings) => void;
  setAppColor: (hex: string) => void;
  setPaperColor: (hex: string) => void;
  setVerseGap: (seconds: number) => void;
  setTimestampOffset: (seconds: number) => void;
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
      verseGap: localStorage.getItem("bible-loop-verse-gap"),
      timestampOffset: localStorage.getItem("bible-loop-timestamp-offset"),
    });
  }
  return bootCache;
}

function bootState(boot: string | null): EngineState {
  const base = initialState();
  if (!boot) return base;
  const parsedBoot = JSON.parse(boot) as {
    anonId: string;
    session: string | null;
    colors: string | null;
    appColor: string | null;
    paperColor: string | null;
    verseGap: string | null;
    timestampOffset: string | null;
  };
  const verseGap = clampVerseGap(parsedBoot.verseGap == null ? DEFAULT_VERSE_GAP : Number(parsedBoot.verseGap));
  const timestampOffset = clampTimestampOffset(
    parsedBoot.timestampOffset == null ? DEFAULT_TIMESTAMP_OFFSET : Number(parsedBoot.timestampOffset),
  );
  const colors = parseColorSettings(parsedBoot.colors ? JSON.parse(parsedBoot.colors) : null);
  const stored = parsedBoot.session ? (JSON.parse(parsedBoot.session) as SessionSnapshot) : null;
  const configuration = stored ? parseConfiguration(stored.configuration) : null;
  const appColor = parsedBoot.appColor && parseHex(parsedBoot.appColor) ? parsedBoot.appColor : DEFAULT_APP_COLOR;
  const paperColor = parsedBoot.paperColor && parseHex(parsedBoot.paperColor) ? parsedBoot.paperColor : PAPER;
  if (!stored || !configuration) {
    return { ...base, ready: true, anonId: parsedBoot.anonId, colors, appColor, paperColor, verseGap, timestampOffset };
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
    verseGap,
    timestampOffset,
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
    downloadsTick: 0,
    historyTick: 0,
    appColor: DEFAULT_APP_COLOR,
    paperColor: PAPER,
    anonId: "",
    colors: parseColorSettings(null),
    stats: null,
    verseGap: DEFAULT_VERSE_GAP,
    timestampOffset: DEFAULT_TIMESTAMP_OFFSET,
  };
}

export function PlaybackProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const boot = useSyncExternalStore(subscribeBoot, readBoot, () => null);
  const [state, setState] = useState<EngineState>(initialState);
  const [appliedBoot, setAppliedBoot] = useState<string | null>(null);
  if (boot !== null && appliedBoot !== boot) {
    setAppliedBoot(boot);
    setState(bootState(boot));
  }
  const timing: TimingAdjustments = { gap: state.verseGap, offset: state.timestampOffset };
  const resolvedPlayback = state.ready && state.playing
    ? resolvePlayable(state.configuration, state.cursor, timing)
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
  const settingsGeneration = useRef(0);
  const colorSnapshot = useRef({ colors: state.colors, appColor: state.appColor, paperColor: state.paperColor });
  const session = authClient.useSession();
  const accountId = session.data?.user?.id ?? "";
  const applyDefaultColors = useCallback(() => {
    writeColorsRaw(DEFAULT_COLORS);
    localStorage.setItem("bible-loop-app-color", DEFAULT_APP_COLOR);
    localStorage.setItem("bible-loop-paper-color", PAPER);
    setState((current) => ({
      ...current,
      colors: DEFAULT_COLORS,
      appColor: DEFAULT_APP_COLOR,
      paperColor: PAPER,
    }));
  }, []);

  useEffect(() => {
    colorSnapshot.current = { colors: state.colors, appColor: state.appColor, paperColor: state.paperColor };
  }, [state.colors, state.appColor, state.paperColor]);

  useEffect(() => {
    if (!state.ready) return;
    const generation = settingsGeneration.current;
    let cancelled = false;
    const snapshot = colorSnapshot.current;
    void loadSettings().then(async (settings) => {
      if (cancelled || generation !== settingsGeneration.current || !settings) return;
      if (!settings.saved) {
        const result = await saveSettings(snapshot);
        if (cancelled || generation !== settingsGeneration.current) return;
        if (result && result.saved === false) applyDefaultColors();
        return;
      }
      const colors = parseColorSettings(settings.colors);
      const appColor = parseHex(settings.appColor) ? settings.appColor : DEFAULT_APP_COLOR;
      const paperColor = parseHex(settings.paperColor) ? settings.paperColor : PAPER;
      writeColorsRaw(colors);
      localStorage.setItem("bible-loop-app-color", appColor);
      localStorage.setItem("bible-loop-paper-color", paperColor);
      setState((current) => ({ ...current, colors, appColor, paperColor }));
    });
    return () => {
      cancelled = true;
    };
  }, [state.ready, accountId, applyDefaultColors]);
  const refreshStats = useCallback(async () => {
    if (!state.ready) return;
    const response = await fetch("/api/stats");
    if (!response.ok) return;
    const stats = (await response.json()) as StatsSnapshot;
    setState((current) => ({ ...current, stats }));
  }, [state.ready]);

  useEffect(() => {
    const onOnline = () => {
      if (!stateRef.current.ready) return;
      void flushQueue().then(() => refreshStats());
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [refreshStats]);

  useEffect(() => {
    if (!state.ready) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetch("/api/stats").then(async (response) => {
        if (!response.ok || cancelled) return;
        const stats = (await response.json()) as StatsSnapshot;
        if (!cancelled) setState((current) => ({ ...current, stats }));
      });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [state.ready, accountId]);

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
    if (!stateRef.current.ready) return;
    void enqueue({ kind: "events", events: [event] }).then(() => refreshStats());
  }, [refreshStats]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!state.ready || !audio) return;
    if (!state.playing) {
      audio.pause();
      if (navigator.mediaSession) navigator.mediaSession.playbackState = "paused";
      return;
    }
    const token = ++tokenRef.current;
    let cancelled = false;
    let advancing = false;
    const configuration = state.configuration;
    const timing: TimingAdjustments = { gap: state.verseGap, offset: state.timestampOffset };
    const verses = flattenRange(configuration.range);
    const lists = verses.map((verse) => translationsForVerse(configuration, verse));
    const translationCounts = lists.map((list) => list.length);
    const counts = verses.map((verse) => getCount(configuration, verse));
    type Step = {
      cursor: { verseIndex: number; repeatIndex: number; translationIndex: number };
      verse: VerseRef;
      translation: TranslationId;
      start: number;
      end: number;
      fileset: string;
      file: string;
      finishedPass: boolean;
    };
    const describe = (
      cursor: { verseIndex: number; repeatIndex: number; translationIndex: number },
      finishedPass: boolean,
    ): Step | null => {
      const playable = resolvePlayable(configuration, cursor, timing);
      if (!playable.playable) return null;
      const verse = verses[playable.cursor.verseIndex];
      const translation = lists[playable.cursor.verseIndex]?.[playable.cursor.translationIndex];
      const chapter = translation ? chapterTiming(translation, verse.book, verse.chapter) : null;
      const window = translation ? verseWindow(translation, verse, timing) : null;
      if (!verse || !translation || !chapter || !window) return null;
      return {
        cursor: { ...playable.cursor },
        verse,
        translation,
        start: window.start,
        end: window.end,
        fileset: TRANSLATIONS[translation].fileset,
        file: chapter.file,
        finishedPass,
      };
    };
    const after = (step: Step): Step | null => {
      const next = stepCursor(step.cursor, verses.length, translationCounts, counts);
      return describe(next.cursor, next.finishedPass);
    };
    const clipKey = (step: Step) => `${step.fileset}/${step.file}/${step.start.toFixed(3)}/${step.end.toFixed(3)}`;
    const urls = new Map<string, string>();

    const markOffline = (verse: VerseRef) => {
      setState((current) => ({
        ...current,
        playing: false,
        offline: {
          book: verse.book,
          chapter: verse.chapter,
          bookHasAny: bookHasDownload(verse.book, translationsUsed(configuration, chapterVerseRefs(verse.book, verse.chapter))),
        },
      }));
    };
    let active: Step | null = null;
    let startedAt = 0;
    const warm = async (step: Step) => {
      const key = clipKey(step);
      const existing = urls.get(key);
      if (existing) return existing;
      const url = await verseClipUrl(step.fileset, step.file, step.start, step.end);
      urls.set(key, url);
      return url;
    };
    const startClip = (step: Step, url: string) => {
      active = step;
      startedAt = performance.now();
      segmentRef.current = {
        start: 0,
        end: Math.max(step.end - step.start, 0.05),
        verse: step.verse,
        translation: step.translation,
        configuration,
        recorded: false,
      };
      audio.playbackRate = stateRef.current.speed;
      audio.preservesPitch = true;
      audio.src = url;
      try {
        audio.currentTime = 0;
      } catch {
        /* the clip starts at the beginning once it loads */
      }
      void audio.play().catch(() => {
        if (!cancelled && token === tokenRef.current) setState((current) => ({ ...current, playing: false }));
      });
      if (navigator.mediaSession) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: formatRef(step.verse),
          artist: step.translation,
          album: "Bible Loop",
        });
        navigator.mediaSession.playbackState = "playing";
      }
      if (stateRef.current.ready) {
        if (step.finishedPass) void enqueue({ kind: "finish", configuration }).then(() => refreshStats());
        void enqueue({ kind: "last", configuration, verse: step.verse });
      }
      setState((engine) => ({
        ...engine,
        cursor: step.cursor,
        passCompleted: engine.passCompleted || step.finishedPass,
        displayBook: step.verse.book,
        displayChapter: step.verse.chapter,
        centerToken: engine.centerToken + 1,
        offline: null,
      }));
      const follow = after(step);
      if (follow) void warm(follow).catch(() => undefined);
    };
    const onEnded = () => {
      if (cancelled || token !== tokenRef.current || advancing || !active) return;
      if (clipHasNoAudio(audio.duration)) {
        setState((engine) => ({ ...engine, playing: false }));
        return;
      }
      if (clipEndedEarly(performance.now() - startedAt, audio.currentTime, audio.duration)) {
        if (audio.paused && audio.duration > 0.5) void audio.play().catch(() => undefined);
        return;
      }
      const current = active;
      advancing = true;
      recordSegment(true);
      const sleepUntil = stateRef.current.sleepUntil;
      if (sleepUntil && Date.now() >= sleepUntil) {
        setState((engine) => ({ ...engine, playing: false, sleepUntil: null }));
        advancing = false;
        return;
      }
      const step = after(current);
      if (!step) {
        setState((engine) => ({ ...engine, playing: false }));
        advancing = false;
        return;
      }
      const cached = urls.get(clipKey(step));
      if (cached) {
        startClip(step, cached);
        advancing = false;
        return;
      }
      void warm(step).then((url) => {
        if (cancelled || token !== tokenRef.current) return;
        startClip(step, url);
        advancing = false;
      }).catch((error: unknown) => {
        if (!cancelled && !(error instanceof Error && error.message === "cancelled")) markOffline(step.verse);
        advancing = false;
      });
    };
    const onTime = () => {
      const segment = segmentRef.current;
      if (!segment || !progressNode) return;
      const span = Math.max(segment.end - segment.start, 0.001);
      const progress = Math.min(1, Math.max(0, (audio.currentTime - segment.start) / span));
      progressNode.style.transform = `scaleX(${progress})`;
    };
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("timeupdate", onTime);
    const run = async () => {
      const first = describe(stateRef.current.cursor, false);
      if (!first) {
        setState((engine) => ({ ...engine, playing: false }));
        return;
      }
      try {
        const url = await warm(first);
        if (cancelled || token !== tokenRef.current) return;
        startClip(first, url);
      } catch (error) {
        if (!cancelled && token === tokenRef.current && !(error instanceof Error && error.message === "cancelled")) {
          markOffline(first.verse);
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("timeupdate", onTime);
      recordSegment(false);
      audio.pause();
    };
  }, [
    state.ready,
    state.playing,
    state.playNonce,
    state.configuration,
    state.verseGap,
    state.timestampOffset,
    recordSegment,
    refreshStats,
  ]);

  const postedFinishes = useRef(0);
  useEffect(() => {
    if (!state.ready || state.finishSerial === postedFinishes.current) return;
    const count = state.finishSerial - postedFinishes.current;
    postedFinishes.current = state.finishSerial;
    for (let index = 0; index < count; index += 1) {
      void enqueue({ kind: "finish", configuration: state.configuration }).then(() => refreshStats());
    }
  }, [state.finishSerial, state.ready, state.configuration, refreshStats]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = state.speed;
  }, [state.speed]);

  useEffect(() => {
    const session = navigator.mediaSession;
    if (!session) return;
    const play = () => setState((current) => ({ ...current, playing: true, engaged: true, offline: null }));
    const pause = () => setState((current) => ({ ...current, playing: false }));
    try {
      session.setActionHandler("play", play);
      session.setActionHandler("pause", pause);
    } catch {
      /* this browser does not keep lock-screen actions */
    }
    return () => {
      try {
        session.setActionHandler("play", null);
        session.setActionHandler("pause", null);
      } catch {
        /* already cleared */
      }
    };
  }, []);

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

  const stripLoopParam = useCallback(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("loop")) return;
    url.searchParams.delete("loop");
    const next = `${url.pathname}${url.search}${url.hash}`;
    router.replace(next, { scroll: false });
  }, [router]);

  const openShared = useCallback((encoded: string | null) => {
    if (!encoded) {
      openedSharedLoop = null;
      return;
    }
    if (openedSharedLoop === encoded) return;
    const configuration = decodeLoop(encoded);
    if (!configuration) {
      openedSharedLoop = encoded;
      stripLoopParam();
      return;
    }
    openedSharedLoop = encoded;
    const same = configurationKey(state.configuration) === configurationKey(configuration);
    if (!state.engaged || state.passCompleted || same) {
      if (!same) applyConfiguration(configuration, true);
      stripLoopParam();
      return;
    }
    setState((engine) => ({ ...engine, sharePrompt: configuration }));
  }, [applyConfiguration, state.configuration, state.engaged, state.passCompleted, stripLoopParam]);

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
      setVerseGap: (seconds) => {
        const verseGap = clampVerseGap(seconds);
        localStorage.setItem("bible-loop-verse-gap", String(verseGap));
        setState((current) => ({ ...current, verseGap }));
      },
      setTimestampOffset: (seconds) => {
        const timestampOffset = clampTimestampOffset(seconds);
        localStorage.setItem("bible-loop-timestamp-offset", String(timestampOffset));
        setState((current) => ({ ...current, timestampOffset }));
      },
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
      continueFromVerse: (ref) => {
        const verses = flattenRange(state.configuration.range);
        const verseIndex = verses.findIndex(
          (verse) => verse.book === ref.book && verse.chapter === ref.chapter && verse.verse === ref.verse,
        );
        if (verseIndex < 0) return;
        setState((current) => ({
          ...current,
          cursor: { verseIndex, repeatIndex: 0, translationIndex: 0 },
          playing: true,
          engaged: true,
          offline: null,
          selection: null,
          picker: null,
          playNonce: current.playNonce + 1,
          displayBook: ref.book,
          displayChapter: ref.chapter,
          centerToken: current.centerToken + 1,
        }));
      },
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
        await saveLoopRequest(name, current.configuration, favorite);
        if (current.ready) {
          await enqueue({
            kind: "last",
            configuration: current.configuration,
            verse: currentVerse(current.configuration, current.cursor),
          });
        }
        setState((engine) => ({ ...engine, engaged: true, historyTick: engine.historyTick + 1 }));
      },
      acceptShare: async (name) => {
        const prompt = stateRef.current.sharePrompt;
        if (!prompt) return false;
        if (name) {
          try {
            await saveLoopRequest(name, stateRef.current.configuration, true);
          } catch {
            return false;
          }
        }
        applyConfiguration(prompt, true);
        stripLoopParam();
        return true;
      },
      dismissShare: () => {
        setState((current) => ({ ...current, sharePrompt: null }));
        stripLoopParam();
      },
      openShared,
      playConfiguration: (configuration) => applyConfiguration(configuration, true),
      removeBookDownload: async (book) => {
        if (!bookByCode(book)) return;
        const files = bookAudioFiles(book, [...TRANSLATION_IDS]);
        for (const file of files) {
          const fileset = TRANSLATIONS[file.translation].fileset;
          dropChapterAudio(fileset, file.file);
          await forgetAudioFile(fileset, file.file);
        }
        const current = stateRef.current;
        const active = current.offline?.book === book
          || current.displayBook === book
          || flattenRange(current.configuration.range).some((verse) => verse.book === book);
        if (active && audioRef.current) {
          audioRef.current.pause();
          audioRef.current.removeAttribute("src");
          audioRef.current.load();
        }
        setState((engine) => {
          const playingBook = engine.offline?.book === book
            || engine.displayBook === book
            || flattenRange(engine.configuration.range).some((verse) => verse.book === book);
          return {
            ...engine,
            playing: playingBook ? false : engine.playing,
            offline: engine.offline?.book === book ? null : engine.offline,
            playNonce: playingBook ? engine.playNonce + 1 : engine.playNonce,
            download: engine.download?.book === book ? null : engine.download,
            downloadsTick: engine.downloadsTick + 1,
          };
        });
      },
      downloadBook: async (book, translations) => {
        const active = stateRef.current.download;
        if (active && !active.error && active.done < active.total) return;
        const chosen = translations.filter((id, index) => translations.indexOf(id) === index);
        if (!bookByCode(book) || chosen.length === 0) return;
        const files = bookAudioFiles(book, chosen);
        setState((current) => ({
          ...current,
          download: { book, label: bookName(book), done: 0, total: files.length, error: null },
        }));
        try {
          for (let index = 0; index < files.length; index += 1) {
            const file = files[index];
            await downloadAudioFile(TRANSLATIONS[file.translation].fileset, file.file);
            setState((current) => ({
              ...current,
              download: current.download?.book === book
                ? { ...current.download, done: index + 1, error: null }
                : current.download,
            }));
          }
        } catch {
          setState((current) => ({
            ...current,
            download: current.download?.book === book
              ? { ...current.download, error: "The download stopped. Try again when you are online." }
              : current.download,
          }));
        }
      },
      setColors: (colors) => {
        writeColorsRaw(colors);
        settingsGeneration.current += 1;
        const generation = settingsGeneration.current;
        const next = { colors, appColor: state.appColor, paperColor: state.paperColor };
        void saveSettings(next).then((result) => {
          if (generation !== settingsGeneration.current) return;
          if (result && result.saved === false) applyDefaultColors();
        });
        setState((current) => ({ ...current, colors }));
      },
      setAppColor: (hex) => {
        if (!parseHex(hex)) return;
        localStorage.setItem("bible-loop-app-color", hex);
        settingsGeneration.current += 1;
        const generation = settingsGeneration.current;
        const next = { colors: state.colors, appColor: hex, paperColor: state.paperColor };
        void saveSettings(next).then((result) => {
          if (generation !== settingsGeneration.current) return;
          if (result && result.saved === false) applyDefaultColors();
        });
        setState((current) => ({ ...current, appColor: hex }));
      },
      setPaperColor: (hex) => {
        if (!parseHex(hex)) return;
        localStorage.setItem("bible-loop-paper-color", hex);
        settingsGeneration.current += 1;
        const generation = settingsGeneration.current;
        const next = { colors: state.colors, appColor: state.appColor, paperColor: hex };
        void saveSettings(next).then((result) => {
          if (generation !== settingsGeneration.current) return;
          if (result && result.saved === false) applyDefaultColors();
        });
        setState((current) => ({ ...current, paperColor: hex }));
      },
      refreshStats,
    };
  }, [applyConfiguration, applyDefaultColors, openShared, refreshStats, state, stripLoopParam]);

  return (
    <PlaybackContext.Provider value={value}>
      {children}
      <audio ref={audioRef} data-testid="audio" preload="auto" className="hidden" />
    </PlaybackContext.Provider>
  );
}

export function usePlayback() {
  const value = useContext(PlaybackContext);
  if (!value) throw new Error("Playback is unavailable.");
  return value;
}

export function chapterRefs(book: string, chapter: number) {
  return chapterVerseRefs(book, chapter);
}

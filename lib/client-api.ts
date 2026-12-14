import { TRANSLATIONS, type TranslationId, type VerseRef } from "./bible";
import type { ColorSettings } from "./color";
import type { LoopConfiguration } from "./configuration";
import type { PlaybackEventInput } from "./events";
import { bookAudioFiles } from "./timings";

const ANON_KEY = "bible-loop-anon-id";
const SESSION_KEY = "bible-loop-session";
const COLOR_KEY = "bible-loop-colors";
const QUEUE_KEY = "bible-loop-queue";
const DOWNLOADS_KEY = "bible-loop-downloaded";
const AUDIO_CACHE = "bible-loop-audio-v1";

export type SessionSnapshot = {
  configuration: LoopConfiguration;
  verse: VerseRef | null;
  playing: boolean;
  speed: number;
  sleepUntil: number | null;
  passCompleted: boolean;
  displayBook: string;
  displayChapter: number;
  engaged: boolean;
};

type QueueItem =
  | { kind: "events"; events: PlaybackEventInput[] }
  | { kind: "finish"; configuration: LoopConfiguration }
  | { kind: "last"; configuration: LoopConfiguration; verse: VerseRef | null };

export function getAnonId() {
  const existing = localStorage.getItem(ANON_KEY);
  if (existing) return existing;
  const id = crypto.randomUUID();
  localStorage.setItem(ANON_KEY, id);
  return id;
}

export function readSession(): SessionSnapshot | null {
  const raw = localStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SessionSnapshot;
  } catch {
    return null;
  }
}

export function writeSession(session: SessionSnapshot) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function readColorsRaw() {
  const raw = localStorage.getItem(COLOR_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

export function writeColorsRaw(value: unknown) {
  localStorage.setItem(COLOR_KEY, JSON.stringify(value));
}

function requestHeaders() {
  return { "content-type": "application/json" };
}

let memoryQueue: QueueItem[] | null = null;
let flushing = false;

function queue() {
  if (!memoryQueue) {
    try {
      const parsed = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]") as QueueItem[];
      memoryQueue = Array.isArray(parsed) ? parsed : [];
    } catch {
      memoryQueue = [];
    }
  }
  return memoryQueue;
}

function persistQueue() {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue().slice(-200)));
}

export async function enqueue(item: QueueItem) {
  queue().push(item);
  persistQueue();
  await flushQueue();
}

export async function flushQueue() {
  if (flushing || typeof navigator === "undefined" || !navigator.onLine) return;
  flushing = true;
  let failed = false;
  try {
    while (queue().length > 0) {
      const ok = await sendItem(queue()[0]);
      if (!ok) {
        failed = true;
        break;
      }
      queue().shift();
      persistQueue();
    }
  } catch {
    failed = true;
    persistQueue();
  } finally {
    flushing = false;
  }
  if (!failed && queue().length > 0) await flushQueue();
}

async function sendItem(item: QueueItem) {
  if (item.kind === "events") {
    const response = await fetch("/api/events", {
      method: "POST",
      headers: requestHeaders(),
      body: JSON.stringify({ events: item.events }),
    });
    return response.ok;
  }
  if (item.kind === "finish") {
    const response = await fetch("/api/loops", {
      method: "POST",
      headers: requestHeaders(),
      body: JSON.stringify({ action: "finish", configuration: item.configuration }),
    });
    return response.ok;
  }
  const response = await fetch("/api/loops", {
    method: "POST",
    headers: requestHeaders(),
    body: JSON.stringify({ action: "last", configuration: item.configuration, verse: item.verse }),
  });
  return response.ok;
}

export async function saveLoopRequest(name: string, configuration: LoopConfiguration, favorite: boolean) {
  const response = await fetch("/api/loops", {
    method: "POST",
    headers: requestHeaders(),
    body: JSON.stringify({ action: "save", name, configuration, favorite }),
  });
  if (!response.ok) throw new Error("Save failed.");
  return response.json() as Promise<{ id: string }>;
}

export async function setLoopFavoriteRequest(configuration: LoopConfiguration, favorite: boolean, name = "") {
  const response = await fetch("/api/loops", {
    method: "POST",
    headers: requestHeaders(),
    body: JSON.stringify({ action: "favorite", name, configuration, favorite }),
  });
  if (!response.ok) throw new Error("Save failed.");
  return response.json() as Promise<{ id?: string; ok?: boolean }>;
}

export type PersonSettingsResponse = {
  saved: boolean;
  appColor: string;
  paperColor: string;
  colors: ColorSettings;
};

export async function loadSettings() {
  const response = await fetch("/api/settings");
  if (!response.ok) return null;
  return response.json() as Promise<PersonSettingsResponse>;
}

export async function saveSettings(value: { appColor: string; paperColor: string; colors: ColorSettings }) {
  const response = await fetch("/api/settings", {
    method: "POST",
    headers: requestHeaders(),
    body: JSON.stringify(value),
  });
  if (!response.ok) return null;
  return response.json() as Promise<PersonSettingsResponse>;
}

function audioRequest(fileset: string, file: string) {
  return new Request(
    `https://bible-loop.local/audio/${encodeURIComponent(fileset)}/${encodeURIComponent(file)}`,
  );
}

export async function isAudioCached(fileset: string, file: string) {
  if (typeof caches === "undefined") return false;
  const cache = await caches.open(AUDIO_CACHE);
  return Boolean(await cache.match(audioRequest(fileset, file)));
}

export async function cachedAudioSource(fileset: string, file: string) {
  if (!(await isAudioCached(fileset, file))) return null;
  const cache = await caches.open(AUDIO_CACHE);
  const hit = await cache.match(audioRequest(fileset, file));
  if (!hit) return null;
  return URL.createObjectURL(await hit.blob());
}

export async function readAudioBytes(fileset: string, file: string, options?: { ignoreCache?: boolean }) {
  if (!options?.ignoreCache && typeof caches !== "undefined" && (await isAudioCached(fileset, file))) {
    const cache = await caches.open(AUDIO_CACHE);
    const hit = await cache.match(audioRequest(fileset, file));
    if (hit) return hit.arrayBuffer();
  }
  if (typeof navigator !== "undefined" && !navigator.onLine) return null;
  const response = await fetch(
    `/api/audio/file?fileset=${encodeURIComponent(fileset)}&file=${encodeURIComponent(file)}`,
  );
  if (!response.ok) return null;
  return response.arrayBuffer();
}

export async function forgetAudioFile(fileset: string, file: string) {
  if (typeof caches !== "undefined") {
    const cache = await caches.open(AUDIO_CACHE);
    await cache.delete(audioRequest(fileset, file));
  }
  const current = readDownloadKeys();
  current.delete(downloadStorageKey(fileset, file));
  localStorage.setItem(DOWNLOADS_KEY, JSON.stringify([...current]));
}

export function downloadStorageKey(fileset: string, file: string) {
  return `${fileset}/${file}`;
}

export function bookDownloadKeys(book: string, translations: TranslationId[]) {
  return bookAudioFiles(book, translations).map((entry) =>
    downloadStorageKey(TRANSLATIONS[entry.translation].fileset, entry.file),
  );
}

function readDownloadKeys() {
  try {
    const parsed = JSON.parse(localStorage.getItem(DOWNLOADS_KEY) || "[]") as unknown;
    if (!Array.isArray(parsed)) return new Set<string>();
    return new Set<string>(parsed.filter((item) => typeof item === "string"));
  } catch {
    return new Set<string>();
  }
}

const signedUrls = new Map<string, { url: string; expires: number }>();

export async function resolveAudioSource(fileset: string, file: string) {
  const cached = await cachedAudioSource(fileset, file);
  if (cached) return { src: cached, blob: true as const };
  if (!navigator.onLine) return { offline: true as const };
  const key = `${fileset}/${file}`;
  const existing = signedUrls.get(key);
  if (existing && existing.expires > Date.now() + 60_000) return { src: existing.url, blob: false as const };
  const response = await fetch(
    `/api/audio?fileset=${encodeURIComponent(fileset)}&file=${encodeURIComponent(file)}`,
  );
  if (!response.ok) return { offline: true as const };
  const payload = (await response.json()) as { url?: string };
  if (!payload.url) return { offline: true as const };
  signedUrls.set(key, { url: payload.url, expires: Date.now() + 50 * 60 * 1000 });
  return { src: payload.url, blob: false as const };
}

function rememberDownload(fileset: string, file: string) {
  const current = readDownloadKeys();
  current.add(downloadStorageKey(fileset, file));
  localStorage.setItem(DOWNLOADS_KEY, JSON.stringify([...current]));
}

export function bookHasDownload(book: string, translations: TranslationId[]) {
  const saved = readDownloadKeys();
  return bookDownloadKeys(book, translations).some((key) => saved.has(key));
}

export async function downloadAudioFile(fileset: string, file: string) {
  const response = await fetch(
    `/api/audio/file?fileset=${encodeURIComponent(fileset)}&file=${encodeURIComponent(file)}`,
  );
  if (!response.ok) throw new Error("Download failed.");
  const cache = await caches.open(AUDIO_CACHE);
  await cache.put(audioRequest(fileset, file), response);
  rememberDownload(fileset, file);
}

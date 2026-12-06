import { neon } from "@neondatabase/serverless";
import { bookName, formatRef, verseKey, type VerseRef } from "./bible";
import {
  configurationKey,
  loopLabel,
  parseConfiguration,
  type LoopConfiguration,
} from "./configuration";
import type { PlaybackEventInput } from "./events";

export type { PlaybackEventInput };

let schema: Promise<void> | null = null;

function database() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Database is not configured.");
  return neon(url);
}

export function ensureSchema() {
  schema ??= migrate();
  return schema;
}

async function migrate() {
  const sql = database();
  await sql`CREATE TABLE IF NOT EXISTS playback_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    anon_id uuid NOT NULL,
    book text NOT NULL,
    chapter integer NOT NULL,
    verse integer NOT NULL,
    translation text NOT NULL,
    configuration_key text NOT NULL,
    configuration jsonb NOT NULL,
    heard_seconds double precision NOT NULL,
    verse_duration double precision NOT NULL,
    completed boolean NOT NULL DEFAULT false,
    played_at timestamptz NOT NULL DEFAULT now()
  )`;
  await sql`CREATE INDEX IF NOT EXISTS playback_events_anon_idx ON playback_events (anon_id, played_at DESC)`;
  await sql`CREATE INDEX IF NOT EXISTS playback_events_key_idx ON playback_events (configuration_key)`;
  await sql`CREATE TABLE IF NOT EXISTS saved_loops (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    anon_id uuid NOT NULL,
    name text NOT NULL,
    configuration_key text NOT NULL,
    configuration jsonb NOT NULL,
    favorite boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
  )`;
  await sql`CREATE INDEX IF NOT EXISTS saved_loops_anon_idx ON saved_loops (anon_id, created_at DESC)`;
  await sql`CREATE TABLE IF NOT EXISTS loop_finishes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    anon_id uuid NOT NULL,
    configuration_key text NOT NULL,
    configuration jsonb NOT NULL,
    saved_loop_id uuid,
    finished_at timestamptz NOT NULL DEFAULT now()
  )`;
  await sql`CREATE INDEX IF NOT EXISTS loop_finishes_anon_idx ON loop_finishes (anon_id, finished_at DESC)`;
  await sql`CREATE TABLE IF NOT EXISTS last_listened (
    anon_id uuid PRIMARY KEY,
    configuration_key text NOT NULL,
    configuration jsonb NOT NULL,
    saved_loop_id uuid,
    verse_book text,
    verse_chapter integer,
    verse_num integer,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`;
}

function loopIdentity(configuration: LoopConfiguration | null, fallback: string) {
  if (!configuration) return fallback;
  return configurationKey(configuration);
}

function asConfiguration(value: unknown) {
  if (typeof value === "string") return parseConfiguration(JSON.parse(value));
  return parseConfiguration(value);
}

export async function insertEvents(anonId: string, events: PlaybackEventInput[]) {
  const sql = database();
  await ensureSchema();
  for (const event of events) {
    const duration = Math.max(event.verseDuration, 0.001);
    const heard = Math.max(0, Math.min(event.heardSeconds, duration));
    if (heard <= 0) continue;
    const key = configurationKey(event.configuration);
    await sql`INSERT INTO playback_events (
      anon_id, book, chapter, verse, translation, configuration_key, configuration,
      heard_seconds, verse_duration, completed
    ) VALUES (
      ${anonId}::uuid,
      ${event.book},
      ${event.chapter},
      ${event.verse},
      ${event.translation},
      ${key},
      ${JSON.stringify(event.configuration)}::jsonb,
      ${heard},
      ${duration},
      ${event.completed}
    )`;
  }
}

export async function insertFinish(anonId: string, configuration: LoopConfiguration) {
  const sql = database();
  await ensureSchema();
  const key = configurationKey(configuration);
  const saved = await sql`SELECT id FROM saved_loops
    WHERE anon_id = ${anonId}::uuid AND configuration_key = ${key}
    ORDER BY created_at DESC LIMIT 1`;
  const savedId = saved[0]?.id ? String(saved[0].id) : null;
  await sql`INSERT INTO loop_finishes (anon_id, configuration_key, configuration, saved_loop_id)
    VALUES (
      ${anonId}::uuid,
      ${key},
      ${JSON.stringify(configuration)}::jsonb,
      ${savedId}::uuid
    )`;
}

export async function saveLoop(
  anonId: string,
  name: string,
  configuration: LoopConfiguration,
  favorite: boolean,
) {
  const sql = database();
  await ensureSchema();
  const key = configurationKey(configuration);
  const rows = await sql`INSERT INTO saved_loops (anon_id, name, configuration_key, configuration, favorite)
    VALUES (
      ${anonId}::uuid,
      ${name},
      ${key},
      ${JSON.stringify(configuration)}::jsonb,
      ${favorite}
    )
    RETURNING id`;
  return { id: String(rows[0].id) };
}

export async function setLoopFavorite(
  anonId: string,
  name: string,
  configuration: LoopConfiguration,
  favorite: boolean,
) {
  const sql = database();
  await ensureSchema();
  const key = configurationKey(configuration);
  if (!favorite) {
    await sql`UPDATE saved_loops SET favorite = false
      WHERE anon_id = ${anonId}::uuid AND configuration_key = ${key}`;
    return { ok: true };
  }
  const existing = await sql`SELECT id FROM saved_loops
    WHERE anon_id = ${anonId}::uuid AND configuration_key = ${key}
    ORDER BY created_at DESC LIMIT 1`;
  if (existing[0]?.id) {
    await sql`UPDATE saved_loops
      SET favorite = true, name = ${name}
      WHERE anon_id = ${anonId}::uuid AND configuration_key = ${key}`;
    return { id: String(existing[0].id) };
  }
  return saveLoop(anonId, name, configuration, true);
}

export async function touchLastListened(
  anonId: string,
  configuration: LoopConfiguration,
  verse: VerseRef | null,
) {
  const sql = database();
  await ensureSchema();
  const key = configurationKey(configuration);
  const saved = await sql`SELECT id FROM saved_loops
    WHERE anon_id = ${anonId}::uuid AND configuration_key = ${key}
    ORDER BY created_at DESC LIMIT 1`;
  const savedId = saved[0]?.id ? String(saved[0].id) : null;
  await sql`INSERT INTO last_listened (
    anon_id, configuration_key, configuration, saved_loop_id, verse_book, verse_chapter, verse_num, updated_at
  ) VALUES (
    ${anonId}::uuid,
    ${key},
    ${JSON.stringify(configuration)}::jsonb,
    ${savedId}::uuid,
    ${verse?.book ?? null},
    ${verse?.chapter ?? null},
    ${verse?.verse ?? null},
    now()
  )
  ON CONFLICT (anon_id) DO UPDATE SET
    configuration_key = EXCLUDED.configuration_key,
    configuration = EXCLUDED.configuration,
    saved_loop_id = EXCLUDED.saved_loop_id,
    verse_book = EXCLUDED.verse_book,
    verse_chapter = EXCLUDED.verse_chapter,
    verse_num = EXCLUDED.verse_num,
    updated_at = now()`;
}

export async function loopHasFinish(anonId: string, key: string) {
  const sql = database();
  await ensureSchema();
  const rows = await sql`SELECT 1 FROM loop_finishes
    WHERE anon_id = ${anonId}::uuid AND configuration_key = ${key} LIMIT 1`;
  return rows.length > 0;
}

type Exposure = { plays: number; seconds: number };

function addExposure(map: Map<string, Exposure>, key: string, plays: number, seconds: number) {
  const current = map.get(key) ?? { plays: 0, seconds: 0 };
  current.plays += plays;
  current.seconds += seconds;
  map.set(key, current);
}

export async function statsFor(anonId: string) {
  const sql = database();
  await ensureSchema();
  const rows = await sql`SELECT book, chapter, verse,
      count(*) FILTER (WHERE completed)::int AS plays,
      coalesce(sum(heard_seconds), 0)::float AS seconds
    FROM playback_events
    WHERE anon_id = ${anonId}::uuid
    GROUP BY book, chapter, verse`;
  const verses: Record<string, Exposure> = {};
  const chapters = new Map<string, Exposure>();
  const books = new Map<string, Exposure>();
  let totalSeconds = 0;
  for (const row of rows) {
    const plays = Number(row.plays) || 0;
    const seconds = Number(row.seconds) || 0;
    const book = String(row.book);
    const chapter = Number(row.chapter);
    const verse = Number(row.verse);
    verses[verseKey({ book, chapter, verse })] = { plays, seconds };
    addExposure(chapters, `${book}.${chapter}`, plays, seconds);
    addExposure(books, book, plays, seconds);
    totalSeconds += seconds;
  }
  const verseEntries = Object.entries(verses);
  const mostVerse = topEntry(verseEntries);
  const mostChapter = topEntry([...chapters.entries()]);
  const mostBook = topEntry([...books.entries()]);
  const loopRows = await sql`SELECT configuration_key,
      (array_agg(configuration ORDER BY played_at DESC))[1] AS configuration,
      coalesce(sum(heard_seconds), 0)::float AS seconds
    FROM playback_events
    WHERE anon_id = ${anonId}::uuid
    GROUP BY configuration_key
    ORDER BY seconds DESC
    LIMIT 1`;
  let favoriteLoop = null;
  if (loopRows[0]) {
    const configuration = asConfiguration(loopRows[0].configuration);
    if (configuration) {
      const names = await sql`SELECT name FROM saved_loops
        WHERE anon_id = ${anonId}::uuid AND configuration_key = ${String(loopRows[0].configuration_key)}
        ORDER BY created_at DESC LIMIT 1`;
      favoriteLoop = {
        key: String(loopRows[0].configuration_key),
        name: names[0]?.name ? String(names[0].name) : loopLabel(configuration),
        seconds: Number(loopRows[0].seconds) || 0,
        configuration,
      };
    }
  }
  return {
    totalSeconds,
    mostVerse: mostVerse
      ? describeVerse(mostVerse.key, mostVerse.exposure)
      : null,
    mostChapter: mostChapter
      ? describeChapter(mostChapter.key, mostChapter.exposure)
      : null,
    mostBook: mostBook ? describeBook(mostBook.key, mostBook.exposure) : null,
    favoriteLoop,
    maxPlays: {
      verse: mostVerse?.exposure.plays ?? 0,
      chapter: mostChapter?.exposure.plays ?? 0,
      book: mostBook?.exposure.plays ?? 0,
    },
    verses,
    chapters: Object.fromEntries(chapters),
    books: Object.fromEntries(books),
  };
}

function topEntry(entries: [string, Exposure][]) {
  let best: { key: string; exposure: Exposure } | null = null;
  for (const [key, exposure] of entries) {
    if (!best || exposure.plays > best.exposure.plays || (exposure.plays === best.exposure.plays && exposure.seconds > best.exposure.seconds)) {
      best = { key, exposure };
    }
  }
  return best;
}

function describeVerse(key: string, exposure: Exposure) {
  const [book, chapter, verse] = key.split(".");
  const ref = { book, chapter: Number(chapter), verse: Number(verse) };
  return { ...ref, label: formatRef(ref), ...exposure };
}

function describeChapter(key: string, exposure: Exposure) {
  const [book, chapter] = key.split(".");
  return { book, chapter: Number(chapter), label: `${bookName(book)} ${chapter}`, ...exposure };
}

function describeBook(key: string, exposure: Exposure) {
  return { book: key, label: bookName(key), ...exposure };
}

export async function exposureFor(anonId: string, book: string, chapter: number, verse: number) {
  const sql = database();
  await ensureSchema();
  const rows = await sql`SELECT translation,
      count(*) FILTER (WHERE completed)::int AS plays,
      coalesce(sum(heard_seconds), 0)::float AS seconds,
      max(played_at) AS last_played_at
    FROM playback_events
    WHERE anon_id = ${anonId}::uuid AND book = ${book} AND chapter = ${chapter} AND verse = ${verse}
    GROUP BY translation`;
  const byTranslation: Record<string, Exposure> = {};
  let plays = 0;
  let seconds = 0;
  let lastPlayedAt: string | null = null;
  for (const row of rows) {
    const item = { plays: Number(row.plays) || 0, seconds: Number(row.seconds) || 0 };
    byTranslation[String(row.translation)] = item;
    plays += item.plays;
    seconds += item.seconds;
    const last = row.last_played_at ? new Date(String(row.last_played_at)).toISOString() : null;
    if (last && (!lastPlayedAt || last > lastPlayedAt)) lastPlayedAt = last;
  }
  return { plays, seconds, byTranslation, lastPlayedAt };
}

export type LoopRow = {
  key: string;
  name: string;
  configuration: LoopConfiguration;
  lastFinished: string | null;
  finishes: number;
  seconds: number;
  savedId: string | null;
  favorite: boolean;
};

export async function listLoops(anonId: string) {
  const sql = database();
  await ensureSchema();
  const finishes = await sql`SELECT configuration_key,
      (array_agg(configuration ORDER BY finished_at DESC))[1] AS configuration,
      max(finished_at) AS last_finished,
      count(*)::int AS finishes
    FROM loop_finishes
    WHERE anon_id = ${anonId}::uuid
    GROUP BY configuration_key`;
  const saved = await sql`SELECT id, name, configuration_key, configuration, favorite, created_at
    FROM saved_loops WHERE anon_id = ${anonId}::uuid ORDER BY created_at DESC`;
  const secondsRows = await sql`SELECT configuration_key,
      (array_agg(configuration ORDER BY played_at DESC))[1] AS configuration,
      coalesce(sum(heard_seconds), 0)::float AS seconds
    FROM playback_events WHERE anon_id = ${anonId}::uuid GROUP BY configuration_key`;
  const seconds = new Map<string, number>();
  for (const row of secondsRows) {
    const configuration = asConfiguration(row.configuration);
    const key = loopIdentity(configuration, String(row.configuration_key));
    seconds.set(key, (seconds.get(key) ?? 0) + (Number(row.seconds) || 0));
  }
  const savedByKey = new Map<string, { id: string; name: string; favorite: boolean; configuration: LoopConfiguration }>();
  for (const row of saved) {
    const configuration = asConfiguration(row.configuration);
    if (!configuration) continue;
    const key = loopIdentity(configuration, String(row.configuration_key));
    const favorite = Boolean(row.favorite);
    const current = savedByKey.get(key);
    if (!current) {
      savedByKey.set(key, { id: String(row.id), name: String(row.name), favorite, configuration });
      continue;
    }
    if (favorite && !current.favorite) {
      savedByKey.set(key, { id: String(row.id), name: String(row.name), favorite: true, configuration });
    }
  }
  const finished: LoopRow[] = [];
  const finishByKey = new Map<string, { configuration: LoopConfiguration; lastFinished: string | null; finishes: number }>();
  for (const row of finishes) {
    const configuration = asConfiguration(row.configuration);
    if (!configuration) continue;
    const key = loopIdentity(configuration, String(row.configuration_key));
    const lastFinished = row.last_finished ? new Date(String(row.last_finished)).toISOString() : null;
    const count = Number(row.finishes) || 0;
    const existing = finishByKey.get(key);
    if (!existing) {
      finishByKey.set(key, { configuration, lastFinished, finishes: count });
      continue;
    }
    existing.finishes += count;
    if (lastFinished && (!existing.lastFinished || lastFinished > existing.lastFinished)) {
      existing.lastFinished = lastFinished;
      existing.configuration = configuration;
    }
  }
  for (const [key, row] of finishByKey) {
    const savedLoop = savedByKey.get(key);
    finished.push({
      key,
      name: savedLoop?.favorite ? savedLoop.name : loopLabel(row.configuration),
      configuration: row.configuration,
      lastFinished: row.lastFinished,
      finishes: row.finishes,
      seconds: seconds.get(key) ?? 0,
      savedId: savedLoop?.id ?? null,
      favorite: savedLoop?.favorite ?? false,
    });
  }
  finished.sort((a, b) => new Date(b.lastFinished ?? 0).getTime() - new Date(a.lastFinished ?? 0).getTime());
  const favorites: LoopRow[] = [];
  for (const [key, savedLoop] of savedByKey) {
    if (!savedLoop.favorite) continue;
    const match = finished.find((item) => item.key === key);
    favorites.push({
      key,
      name: savedLoop.name,
      configuration: savedLoop.configuration,
      lastFinished: match?.lastFinished ?? null,
      finishes: match?.finishes ?? 0,
      seconds: seconds.get(key) ?? 0,
      savedId: savedLoop.id,
      favorite: true,
    });
  }
  const lastRows = await sql`SELECT configuration_key, configuration, saved_loop_id, updated_at
    FROM last_listened WHERE anon_id = ${anonId}::uuid`;
  let lastListened: LoopRow | null = null;
  if (lastRows[0]) {
    const configuration = asConfiguration(lastRows[0].configuration);
    if (configuration) {
      const key = loopIdentity(configuration, String(lastRows[0].configuration_key));
      const savedLoop = savedByKey.get(key);
      const match = finished.find((item) => item.key === key);
      lastListened = {
        key,
        name: savedLoop?.favorite ? savedLoop.name : loopLabel(configuration),
        configuration,
        lastFinished: match?.lastFinished ?? null,
        finishes: match?.finishes ?? 0,
        seconds: seconds.get(key) ?? 0,
        savedId: savedLoop?.id ?? (lastRows[0].saved_loop_id ? String(lastRows[0].saved_loop_id) : null),
        favorite: savedLoop?.favorite ?? false,
      };
    }
  }
  return { finished, favorites, lastListened };
}

export async function discover(limit = 5) {
  const sql = database();
  await ensureSchema();
  const rows = await sql`SELECT configuration_key,
      (array_agg(configuration ORDER BY played_at DESC))[1] AS configuration,
      coalesce(sum(heard_seconds), 0)::float AS seconds
    FROM playback_events
    GROUP BY configuration_key
    ORDER BY seconds DESC
    LIMIT ${limit}`;
  const items = [];
  for (const row of rows) {
    const configuration = asConfiguration(row.configuration);
    if (!configuration) continue;
    const key = String(row.configuration_key);
    const names = await sql`SELECT name FROM saved_loops
      WHERE configuration_key = ${key}
      ORDER BY created_at DESC LIMIT 1`;
    items.push({
      key,
      name: names[0]?.name ? String(names[0].name) : loopLabel(configuration),
      seconds: Number(row.seconds) || 0,
      configuration,
    });
  }
  return items;
}

function sameLoop(configuration: LoopConfiguration | null, storedKey: string, key: string) {
  return loopIdentity(configuration, storedKey) === key || storedKey === key;
}

export async function loopStats(anonId: string, key: string) {
  const sql = database();
  await ensureSchema();
  const eventGroups = await sql`SELECT configuration_key,
      (array_agg(configuration ORDER BY played_at DESC))[1] AS configuration,
      coalesce(sum(heard_seconds), 0)::float AS seconds,
      count(*) FILTER (WHERE completed)::int AS plays
    FROM playback_events
    WHERE anon_id = ${anonId}::uuid
    GROUP BY configuration_key`;
  let seconds = 0;
  let plays = 0;
  for (const row of eventGroups) {
    const configuration = asConfiguration(row.configuration);
    if (!sameLoop(configuration, String(row.configuration_key), key)) continue;
    seconds += Number(row.seconds) || 0;
    plays += Number(row.plays) || 0;
  }
  const finishGroups = await sql`SELECT configuration_key,
      (array_agg(configuration ORDER BY finished_at DESC))[1] AS configuration,
      count(*)::int AS finishes,
      max(finished_at) AS last_finished
    FROM loop_finishes
    WHERE anon_id = ${anonId}::uuid
    GROUP BY configuration_key`;
  let finishes = 0;
  let lastFinished: string | null = null;
  for (const row of finishGroups) {
    const configuration = asConfiguration(row.configuration);
    if (!sameLoop(configuration, String(row.configuration_key), key)) continue;
    finishes += Number(row.finishes) || 0;
    const last = row.last_finished ? new Date(String(row.last_finished)).toISOString() : null;
    if (last && (!lastFinished || last > lastFinished)) lastFinished = last;
  }
  const verseGroups = await sql`SELECT configuration_key,
      (array_agg(configuration ORDER BY played_at DESC))[1] AS configuration,
      book, chapter, verse,
      count(*) FILTER (WHERE completed)::int AS plays
    FROM playback_events
    WHERE anon_id = ${anonId}::uuid
    GROUP BY configuration_key, book, chapter, verse`;
  let top: { book: string; chapter: number; verse: number; plays: number } | null = null;
  const versePlays = new Map<string, { book: string; chapter: number; verse: number; plays: number }>();
  for (const row of verseGroups) {
    const configuration = asConfiguration(row.configuration);
    if (!sameLoop(configuration, String(row.configuration_key), key)) continue;
    const id = `${row.book}.${row.chapter}.${row.verse}`;
    const current = versePlays.get(id) ?? {
      book: String(row.book),
      chapter: Number(row.chapter),
      verse: Number(row.verse),
      plays: 0,
    };
    current.plays += Number(row.plays) || 0;
    versePlays.set(id, current);
    if (!top || current.plays > top.plays) top = current;
  }
  return {
    seconds,
    plays,
    finishes,
    lastFinished,
    mostVerse: top ? formatRef(top) : null,
  };
}

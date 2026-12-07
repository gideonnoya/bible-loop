import { neon, type NeonQueryFunctionInTransaction, type NeonQueryInTransaction } from "@neondatabase/serverless";
import { bookName, formatRef, verseKey, type VerseRef } from "./bible";
import {
  configurationKey,
  loopLabel,
  parseConfiguration,
  type LoopConfiguration,
} from "./configuration";
import { isUuid, type Actor } from "./device";
import type { PlaybackEventInput } from "./events";

export type { Actor, PlaybackEventInput };

type Tx = NeonQueryFunctionInTransaction<false, false>;
type Row = Record<string, unknown>;

const PERSON_TABLES = ["playback_events", "saved_loops", "loop_finishes", "last_listened", "person_settings"] as const;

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
  await sql`ALTER TABLE playback_events ADD COLUMN IF NOT EXISTS user_id uuid`;
  await sql`ALTER TABLE saved_loops ADD COLUMN IF NOT EXISTS user_id uuid`;
  await sql`ALTER TABLE loop_finishes ADD COLUMN IF NOT EXISTS user_id uuid`;
  await sql`ALTER TABLE last_listened ADD COLUMN IF NOT EXISTS user_id uuid`;
  await sql`CREATE INDEX IF NOT EXISTS playback_events_user_idx ON playback_events (user_id)`;
  await sql`CREATE INDEX IF NOT EXISTS saved_loops_user_idx ON saved_loops (user_id)`;
  await sql`CREATE INDEX IF NOT EXISTS loop_finishes_user_idx ON loop_finishes (user_id)`;
  await sql`CREATE INDEX IF NOT EXISTS last_listened_user_idx ON last_listened (user_id)`;
  await sql`CREATE TABLE IF NOT EXISTS person_settings (
    anon_id uuid PRIMARY KEY,
    user_id uuid,
    app_color text NOT NULL,
    paper_color text NOT NULL,
    colors jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`;
  await sql`CREATE INDEX IF NOT EXISTS person_settings_user_idx ON person_settings (user_id)`;
  await sql`DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bible_loop_app') THEN
        CREATE ROLE bible_loop_app NOLOGIN NOBYPASSRLS;
      END IF;
    END
    $$`;
  await sql`ALTER ROLE bible_loop_app NOLOGIN NOBYPASSRLS`;
  await sql`GRANT bible_loop_app TO CURRENT_USER`;
  await sql`GRANT USAGE ON SCHEMA public TO bible_loop_app`;
  await sql`CREATE OR REPLACE FUNCTION public.bible_loop_actor_user()
    RETURNS uuid
    LANGUAGE sql
    STABLE
    AS $$
      SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
    $$`;
  await sql`CREATE OR REPLACE FUNCTION public.bible_loop_actor_anon()
    RETURNS uuid
    LANGUAGE sql
    STABLE
    AS $$
      SELECT NULLIF(current_setting('app.anon_id', true), '')::uuid
    $$`;
  await sql`CREATE OR REPLACE FUNCTION public.bible_loop_visible(row_user uuid, row_anon uuid)
    RETURNS boolean
    LANGUAGE sql
    STABLE
    AS $$
      SELECT CASE
        WHEN public.bible_loop_actor_user() IS NOT NULL THEN row_user = public.bible_loop_actor_user()
        ELSE row_user IS NULL AND row_anon = public.bible_loop_actor_anon()
      END
    $$`;
  await sql`CREATE OR REPLACE FUNCTION public.bible_loop_writable(row_user uuid, row_anon uuid)
    RETURNS boolean
    LANGUAGE sql
    STABLE
    AS $$
      SELECT CASE
        WHEN public.bible_loop_actor_user() IS NOT NULL THEN
          row_user = public.bible_loop_actor_user() AND row_anon = public.bible_loop_actor_anon()
        ELSE
          row_user IS NULL AND row_anon = public.bible_loop_actor_anon()
      END
    $$`;
  await sql`CREATE OR REPLACE FUNCTION public.bible_loop_claim()
    RETURNS void
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public
    AS $$
    DECLARE
      uid uuid := public.bible_loop_actor_user();
      aid uuid := public.bible_loop_actor_anon();
    BEGIN
      IF uid IS NULL OR aid IS NULL THEN
        RETURN;
      END IF;
      UPDATE playback_events SET user_id = uid WHERE anon_id = aid AND user_id IS NULL;
      UPDATE saved_loops SET user_id = uid WHERE anon_id = aid AND user_id IS NULL;
      UPDATE loop_finishes SET user_id = uid WHERE anon_id = aid AND user_id IS NULL;
      UPDATE last_listened SET user_id = uid WHERE anon_id = aid AND user_id IS NULL;
      UPDATE person_settings SET user_id = uid WHERE anon_id = aid AND user_id IS NULL;
    END;
    $$`;
  await sql`CREATE OR REPLACE FUNCTION public.bible_loop_save_settings(next_app text, next_paper text, next_colors jsonb)
    RETURNS boolean
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public
    AS $$
    DECLARE
      uid uuid := public.bible_loop_actor_user();
      aid uuid := public.bible_loop_actor_anon();
      wrote boolean;
    BEGIN
      IF aid IS NULL THEN
        RAISE EXCEPTION 'missing device';
      END IF;
      WITH changed AS (
        INSERT INTO person_settings (anon_id, user_id, app_color, paper_color, colors)
        VALUES (aid, uid, next_app, next_paper, next_colors)
        ON CONFLICT (anon_id) DO UPDATE SET
          user_id = COALESCE(person_settings.user_id, EXCLUDED.user_id),
          app_color = EXCLUDED.app_color,
          paper_color = EXCLUDED.paper_color,
          colors = EXCLUDED.colors,
          updated_at = now()
        WHERE person_settings.user_id IS NULL OR person_settings.user_id = uid
        RETURNING 1
      )
      SELECT EXISTS (SELECT 1 FROM changed) INTO wrote;
      RETURN wrote;
    END;
    $$`;
  await sql`CREATE OR REPLACE FUNCTION public.bible_loop_touch_last(
      config_key text,
      config jsonb,
      next_book text,
      next_chapter integer,
      next_verse integer
    )
    RETURNS void
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public
    AS $$
    DECLARE
      uid uuid := public.bible_loop_actor_user();
      aid uuid := public.bible_loop_actor_anon();
      saved uuid;
    BEGIN
      IF aid IS NULL THEN
        RAISE EXCEPTION 'missing device';
      END IF;
      SELECT id INTO saved FROM saved_loops
        WHERE configuration_key = config_key
          AND (
            (uid IS NOT NULL AND user_id = uid)
            OR (uid IS NULL AND user_id IS NULL AND anon_id = aid)
          )
        ORDER BY created_at DESC
        LIMIT 1;
      INSERT INTO last_listened (
        anon_id, user_id, configuration_key, configuration, saved_loop_id,
        verse_book, verse_chapter, verse_num, updated_at
      ) VALUES (
        aid, uid, config_key, config, saved, next_book, next_chapter, next_verse, now()
      )
      ON CONFLICT (anon_id) DO UPDATE SET
        user_id = COALESCE(last_listened.user_id, EXCLUDED.user_id),
        configuration_key = EXCLUDED.configuration_key,
        configuration = EXCLUDED.configuration,
        saved_loop_id = EXCLUDED.saved_loop_id,
        verse_book = EXCLUDED.verse_book,
        verse_chapter = EXCLUDED.verse_chapter,
        verse_num = EXCLUDED.verse_num,
        updated_at = now()
      WHERE last_listened.user_id IS NULL OR last_listened.user_id = uid;
    END;
    $$`;
  await sql`CREATE OR REPLACE FUNCTION public.bible_loop_discover(lim integer)
    RETURNS TABLE(configuration_key text, configuration jsonb, seconds double precision)
    LANGUAGE sql
    STABLE
    SECURITY DEFINER
    SET search_path = public
    AS $$
      SELECT playback_events.configuration_key,
        (array_agg(playback_events.configuration ORDER BY playback_events.played_at DESC))[1],
        coalesce(sum(playback_events.heard_seconds), 0)::float8
      FROM playback_events
      GROUP BY playback_events.configuration_key
      ORDER BY 3 DESC
      LIMIT least(greatest(lim, 0), 20)
    $$`;
  for (const table of PERSON_TABLES) {
    await sql.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
    await sql.query(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
    await sql.query(`DROP POLICY IF EXISTS bible_loop_owner ON ${table}`);
    await sql.query(
      `CREATE POLICY bible_loop_owner ON ${table} FOR ALL USING (public.bible_loop_visible(user_id, anon_id)) WITH CHECK (public.bible_loop_writable(user_id, anon_id))`,
    );
    await sql.query(`REVOKE ALL ON TABLE ${table} FROM PUBLIC`);
    await sql.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ${table} TO bible_loop_app`);
  }
  const functions = [
    "public.bible_loop_actor_user()",
    "public.bible_loop_actor_anon()",
    "public.bible_loop_visible(uuid, uuid)",
    "public.bible_loop_writable(uuid, uuid)",
    "public.bible_loop_claim()",
    "public.bible_loop_save_settings(text, text, jsonb)",
    "public.bible_loop_touch_last(text, jsonb, text, integer, integer)",
    "public.bible_loop_discover(integer)",
  ];
  for (const fn of functions) {
    await sql.query(`REVOKE ALL ON FUNCTION ${fn} FROM PUBLIC`);
    await sql.query(`GRANT EXECUTE ON FUNCTION ${fn} TO bible_loop_app`);
  }
}

function loopIdentity(configuration: LoopConfiguration | null, fallback: string) {
  if (!configuration) return fallback;
  return configurationKey(configuration);
}

function asConfiguration(value: unknown) {
  if (typeof value === "string") return parseConfiguration(JSON.parse(value));
  return parseConfiguration(value);
}

async function withActor(actor: Actor, work: (tx: Tx) => NeonQueryInTransaction[]) {
  if (!isUuid(actor.anonId) || (actor.userId !== null && !isUuid(actor.userId))) {
    throw new Error("Missing device.");
  }
  await ensureSchema();
  const sql = database();
  const userId = actor.userId ?? "";
  const anonId = actor.anonId;
  const results = await sql.transaction((tx) => [
    tx`SELECT set_config('app.user_id', ${userId}, true)`,
    tx`SELECT set_config('app.anon_id', ${anonId}, true)`,
    tx`SELECT set_config('role', 'bible_loop_app', true)`,
    tx`SELECT public.bible_loop_claim()`,
    ...work(tx),
  ]);
  return results.slice(4) as Row[][];
}

export async function insertEvents(actor: Actor, events: PlaybackEventInput[]) {
  const pending: { event: PlaybackEventInput; heard: number; duration: number; key: string }[] = [];
  for (const event of events) {
    const duration = Math.max(event.verseDuration, 0.001);
    const heard = Math.max(0, Math.min(event.heardSeconds, duration));
    if (heard <= 0) continue;
    pending.push({ event, heard, duration, key: configurationKey(event.configuration) });
  }
  if (pending.length === 0) return;
  const userId = actor.userId;
  const anonId = actor.anonId;
  await withActor(actor, (tx) =>
    pending.map(
      (row) => tx`INSERT INTO playback_events (
        anon_id, user_id, book, chapter, verse, translation, configuration_key, configuration,
        heard_seconds, verse_duration, completed
      ) VALUES (
        ${anonId}::uuid,
        ${userId}::uuid,
        ${row.event.book},
        ${row.event.chapter},
        ${row.event.verse},
        ${row.event.translation},
        ${row.key},
        ${JSON.stringify(row.event.configuration)}::jsonb,
        ${row.heard},
        ${row.duration},
        ${row.event.completed}
      )`,
    ),
  );
}

export async function insertFinish(actor: Actor, configuration: LoopConfiguration) {
  const key = configurationKey(configuration);
  const userId = actor.userId;
  const anonId = actor.anonId;
  await withActor(actor, (tx) => [
    tx`INSERT INTO loop_finishes (anon_id, user_id, configuration_key, configuration, saved_loop_id)
      SELECT ${anonId}::uuid, ${userId}::uuid, ${key}, ${JSON.stringify(configuration)}::jsonb, (
        SELECT id FROM saved_loops
        WHERE configuration_key = ${key}
          AND (
            (${userId}::uuid IS NOT NULL AND user_id = ${userId}::uuid)
            OR (${userId}::uuid IS NULL AND user_id IS NULL AND anon_id = ${anonId}::uuid)
          )
        ORDER BY created_at DESC
        LIMIT 1
      )`,
  ]);
}

export async function saveLoop(actor: Actor, name: string, configuration: LoopConfiguration, favorite: boolean) {
  const key = configurationKey(configuration);
  const userId = actor.userId;
  const anonId = actor.anonId;
  const [rows] = await withActor(actor, (tx) => [
    tx`INSERT INTO saved_loops (anon_id, user_id, name, configuration_key, configuration, favorite)
      VALUES (
        ${anonId}::uuid,
        ${userId}::uuid,
        ${name},
        ${key},
        ${JSON.stringify(configuration)}::jsonb,
        ${favorite}
      )
      RETURNING id`,
  ]);
  return { id: String(rows[0].id) };
}

export async function setLoopFavorite(actor: Actor, name: string, configuration: LoopConfiguration, favorite: boolean) {
  const key = configurationKey(configuration);
  const userId = actor.userId;
  const anonId = actor.anonId;
  if (!favorite) {
    await withActor(actor, (tx) => [
      tx`UPDATE saved_loops SET favorite = false
        WHERE anon_id = ${anonId}::uuid
          AND configuration_key = ${key}
          AND (
            (${userId}::uuid IS NOT NULL AND user_id = ${userId}::uuid)
            OR (${userId}::uuid IS NULL AND user_id IS NULL)
          )`,
    ]);
    return { ok: true };
  }
  const [rows] = await withActor(actor, (tx) => [
    tx`WITH updated AS (
        UPDATE saved_loops
        SET favorite = true, name = ${name}
        WHERE anon_id = ${anonId}::uuid
          AND configuration_key = ${key}
          AND (
            (${userId}::uuid IS NOT NULL AND user_id = ${userId}::uuid)
            OR (${userId}::uuid IS NULL AND user_id IS NULL)
          )
        RETURNING id
      ),
      inserted AS (
        INSERT INTO saved_loops (anon_id, user_id, name, configuration_key, configuration, favorite)
        SELECT ${anonId}::uuid, ${userId}::uuid, ${name}, ${key}, ${JSON.stringify(configuration)}::jsonb, true
        WHERE NOT EXISTS (SELECT 1 FROM updated)
        RETURNING id
      )
      SELECT id FROM updated
      UNION ALL
      SELECT id FROM inserted`,
  ]);
  return { id: rows[0]?.id ? String(rows[0].id) : undefined };
}

export async function touchLastListened(actor: Actor, configuration: LoopConfiguration, verse: VerseRef | null) {
  const key = configurationKey(configuration);
  await withActor(actor, (tx) => [
    tx`SELECT public.bible_loop_touch_last(
      ${key},
      ${JSON.stringify(configuration)}::jsonb,
      ${verse?.book ?? null},
      ${verse?.chapter ?? null},
      ${verse?.verse ?? null}
    )`,
  ]);
}

export async function loopHasFinish(actor: Actor, key: string) {
  const userId = actor.userId;
  const anonId = actor.anonId;
  const [rows] = await withActor(actor, (tx) => [
    tx`SELECT 1 FROM loop_finishes
      WHERE configuration_key = ${key}
        AND (
          (${userId}::uuid IS NOT NULL AND user_id = ${userId}::uuid)
          OR (${userId}::uuid IS NULL AND user_id IS NULL AND anon_id = ${anonId}::uuid)
        )
      LIMIT 1`,
  ]);
  return rows.length > 0;
}

type Exposure = { plays: number; seconds: number };

function addExposure(map: Map<string, Exposure>, key: string, plays: number, seconds: number) {
  const current = map.get(key) ?? { plays: 0, seconds: 0 };
  current.plays += plays;
  current.seconds += seconds;
  map.set(key, current);
}

export async function statsFor(actor: Actor) {
  const userId = actor.userId;
  const anonId = actor.anonId;
  const [rows, loopRows, nameRows] = await withActor(actor, (tx) => [
    tx`SELECT book, chapter, verse,
        count(*) FILTER (WHERE completed)::int AS plays,
        coalesce(sum(heard_seconds), 0)::float AS seconds
      FROM playback_events
      WHERE (
        (${userId}::uuid IS NOT NULL AND user_id = ${userId}::uuid)
        OR (${userId}::uuid IS NULL AND user_id IS NULL AND anon_id = ${anonId}::uuid)
      )
      GROUP BY book, chapter, verse`,
    tx`SELECT configuration_key,
        (array_agg(configuration ORDER BY played_at DESC))[1] AS configuration,
        coalesce(sum(heard_seconds), 0)::float AS seconds
      FROM playback_events
      WHERE (
        (${userId}::uuid IS NOT NULL AND user_id = ${userId}::uuid)
        OR (${userId}::uuid IS NULL AND user_id IS NULL AND anon_id = ${anonId}::uuid)
      )
      GROUP BY configuration_key
      ORDER BY seconds DESC
      LIMIT 1`,
    tx`SELECT name, configuration_key, configuration FROM saved_loops
      WHERE (
        (${userId}::uuid IS NOT NULL AND user_id = ${userId}::uuid)
        OR (${userId}::uuid IS NULL AND user_id IS NULL AND anon_id = ${anonId}::uuid)
      )
      ORDER BY created_at DESC`,
  ]);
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
  let favoriteLoop = null;
  if (loopRows[0]) {
    const configuration = asConfiguration(loopRows[0].configuration);
    if (configuration) {
      const key = loopIdentity(configuration, String(loopRows[0].configuration_key));
      const named = nameRows.find((row) => {
        const saved = asConfiguration(row.configuration);
        return loopIdentity(saved, String(row.configuration_key)) === key;
      });
      favoriteLoop = {
        key,
        name: named?.name ? String(named.name) : loopLabel(configuration),
        seconds: Number(loopRows[0].seconds) || 0,
        configuration,
      };
    }
  }
  return {
    totalSeconds,
    mostVerse: mostVerse ? describeVerse(mostVerse.key, mostVerse.exposure) : null,
    mostChapter: mostChapter ? describeChapter(mostChapter.key, mostChapter.exposure) : null,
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

export async function exposureFor(actor: Actor, book: string, chapter: number, verse: number) {
  const userId = actor.userId;
  const anonId = actor.anonId;
  const [rows] = await withActor(actor, (tx) => [
    tx`SELECT translation,
        count(*) FILTER (WHERE completed)::int AS plays,
        coalesce(sum(heard_seconds), 0)::float AS seconds,
        max(played_at) AS last_played_at
      FROM playback_events
      WHERE book = ${book} AND chapter = ${chapter} AND verse = ${verse}
        AND (
          (${userId}::uuid IS NOT NULL AND user_id = ${userId}::uuid)
          OR (${userId}::uuid IS NULL AND user_id IS NULL AND anon_id = ${anonId}::uuid)
        )
      GROUP BY translation`,
  ]);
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

export async function listLoops(actor: Actor) {
  const userId = actor.userId;
  const anonId = actor.anonId;
  const [finishes, saved, secondsRows, lastRows] = await withActor(actor, (tx) => [
    tx`SELECT configuration_key,
        (array_agg(configuration ORDER BY finished_at DESC))[1] AS configuration,
        max(finished_at) AS last_finished,
        count(*)::int AS finishes
      FROM loop_finishes
      WHERE (
        (${userId}::uuid IS NOT NULL AND user_id = ${userId}::uuid)
        OR (${userId}::uuid IS NULL AND user_id IS NULL AND anon_id = ${anonId}::uuid)
      )
      GROUP BY configuration_key`,
    tx`SELECT id, name, configuration_key, configuration, favorite, created_at
      FROM saved_loops
      WHERE (
        (${userId}::uuid IS NOT NULL AND user_id = ${userId}::uuid)
        OR (${userId}::uuid IS NULL AND user_id IS NULL AND anon_id = ${anonId}::uuid)
      )
      ORDER BY created_at DESC`,
    tx`SELECT configuration_key,
        (array_agg(configuration ORDER BY played_at DESC))[1] AS configuration,
        coalesce(sum(heard_seconds), 0)::float AS seconds
      FROM playback_events
      WHERE (
        (${userId}::uuid IS NOT NULL AND user_id = ${userId}::uuid)
        OR (${userId}::uuid IS NULL AND user_id IS NULL AND anon_id = ${anonId}::uuid)
      )
      GROUP BY configuration_key`,
    tx`SELECT configuration_key, configuration, saved_loop_id, updated_at
      FROM last_listened
      WHERE (
        (${userId}::uuid IS NOT NULL AND user_id = ${userId}::uuid)
        OR (${userId}::uuid IS NULL AND user_id IS NULL AND anon_id = ${anonId}::uuid)
      )
      ORDER BY updated_at DESC
      LIMIT 1`,
  ]);
  return assembleLoops(finishes, saved, secondsRows, lastRows);
}

function assembleLoops(finishes: Row[], saved: Row[], secondsRows: Row[], lastRows: Row[]) {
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

export async function discover(actor: Actor, limit = 5) {
  const bounded = Math.max(0, Math.min(20, Math.trunc(limit)));
  const [rows] = await withActor(actor, (tx) => [
    tx`SELECT configuration_key, configuration, seconds FROM public.bible_loop_discover(${bounded}::int)`,
  ]);
  const items = [];
  for (const row of rows) {
    const configuration = asConfiguration(row.configuration);
    if (!configuration) continue;
    items.push({
      key: String(row.configuration_key),
      name: loopLabel(configuration),
      seconds: Number(row.seconds) || 0,
      configuration,
    });
  }
  return items;
}

function sameLoop(configuration: LoopConfiguration | null, storedKey: string, key: string) {
  return loopIdentity(configuration, storedKey) === key || storedKey === key;
}

export async function loopStats(actor: Actor, key: string) {
  const userId = actor.userId;
  const anonId = actor.anonId;
  const [eventGroups, finishGroups, verseGroups] = await withActor(actor, (tx) => [
    tx`SELECT configuration_key,
        (array_agg(configuration ORDER BY played_at DESC))[1] AS configuration,
        coalesce(sum(heard_seconds), 0)::float AS seconds,
        count(*) FILTER (WHERE completed)::int AS plays
      FROM playback_events
      WHERE (
        (${userId}::uuid IS NOT NULL AND user_id = ${userId}::uuid)
        OR (${userId}::uuid IS NULL AND user_id IS NULL AND anon_id = ${anonId}::uuid)
      )
      GROUP BY configuration_key`,
    tx`SELECT configuration_key,
        (array_agg(configuration ORDER BY finished_at DESC))[1] AS configuration,
        count(*)::int AS finishes,
        max(finished_at) AS last_finished
      FROM loop_finishes
      WHERE (
        (${userId}::uuid IS NOT NULL AND user_id = ${userId}::uuid)
        OR (${userId}::uuid IS NULL AND user_id IS NULL AND anon_id = ${anonId}::uuid)
      )
      GROUP BY configuration_key`,
    tx`SELECT configuration_key,
        (array_agg(configuration ORDER BY played_at DESC))[1] AS configuration,
        book, chapter, verse,
        count(*) FILTER (WHERE completed)::int AS plays
      FROM playback_events
      WHERE (
        (${userId}::uuid IS NOT NULL AND user_id = ${userId}::uuid)
        OR (${userId}::uuid IS NULL AND user_id IS NULL AND anon_id = ${anonId}::uuid)
      )
      GROUP BY configuration_key, book, chapter, verse`,
  ]);
  let seconds = 0;
  let plays = 0;
  for (const row of eventGroups) {
    const configuration = asConfiguration(row.configuration);
    if (!sameLoop(configuration, String(row.configuration_key), key)) continue;
    seconds += Number(row.seconds) || 0;
    plays += Number(row.plays) || 0;
  }
  let finishes = 0;
  let lastFinished: string | null = null;
  for (const row of finishGroups) {
    const configuration = asConfiguration(row.configuration);
    if (!sameLoop(configuration, String(row.configuration_key), key)) continue;
    finishes += Number(row.finishes) || 0;
    const last = row.last_finished ? new Date(String(row.last_finished)).toISOString() : null;
    if (last && (!lastFinished || last > lastFinished)) lastFinished = last;
  }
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

export type StoredSettings = {
  appColor: string;
  paperColor: string;
  colors: unknown;
};

export async function readSettings(actor: Actor): Promise<StoredSettings | null> {
  const userId = actor.userId;
  const anonId = actor.anonId;
  const [rows] = await withActor(actor, (tx) => [
    tx`SELECT app_color, paper_color, colors FROM person_settings
      WHERE (
        (${userId}::uuid IS NOT NULL AND user_id = ${userId}::uuid)
        OR (${userId}::uuid IS NULL AND user_id IS NULL AND anon_id = ${anonId}::uuid)
      )
      ORDER BY updated_at DESC
      LIMIT 1`,
  ]);
  const row = rows[0];
  if (!row) return null;
  return {
    appColor: String(row.app_color),
    paperColor: String(row.paper_color),
    colors: row.colors,
  };
}

export async function writeSettings(actor: Actor, appColor: string, paperColor: string, colors: unknown) {
  const [rows] = await withActor(actor, (tx) => [
    tx`SELECT public.bible_loop_save_settings(
      ${appColor},
      ${paperColor},
      ${JSON.stringify(colors)}::jsonb
    ) AS saved`,
  ]);
  return Boolean(rows[0]?.saved);
}

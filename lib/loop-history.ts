import {
  configurationKey,
  loopLabel,
  parseConfiguration,
  type LoopConfiguration,
} from "./configuration";

export type LoopHistoryRow = {
  key: string;
  name: string;
  configuration: LoopConfiguration;
  lastFinished: string | null;
  finishes: number;
  seconds: number;
  savedId: string | null;
  favorite: boolean;
};

type HistoryFinish = {
  configurationKey: string;
  configuration: unknown;
  finishes: number;
  lastFinished: string | Date | null;
};

type HistorySeconds = {
  configurationKey: string;
  configuration: unknown;
  seconds: number;
};

type HistorySaved = {
  id: string;
  name: string;
  configurationKey: string;
  configuration: unknown;
  favorite: boolean;
};

type HistoryLast = {
  configurationKey: string;
  configuration: unknown;
  savedLoopId: string | null;
};

/** The version a row was stored as. A later configuration body cannot move this listening time onto a different version. */
export function versionIdentity(storedKey: string, configuration: unknown) {
  const fromKey = configurationFromKey(storedKey);
  if (fromKey) return configurationKey(fromKey);
  const parsed = parseConfiguration(configuration);
  if (parsed) return configurationKey(parsed);
  return storedKey;
}

export function configurationFromKey(storedKey: string) {
  try {
    return parseConfiguration(JSON.parse(storedKey));
  } catch {
    return null;
  }
}

function storedConfiguration(storedKey: string, configuration: unknown) {
  return configurationFromKey(storedKey) ?? parseConfiguration(configuration);
}

function finishedAt(value: string | Date | null) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function buildLoopHistory(input: {
  finishes: HistoryFinish[];
  seconds: HistorySeconds[];
  saved: HistorySaved[];
  last: HistoryLast | null;
}) {
  const seconds = new Map<string, number>();
  for (const row of input.seconds) {
    const key = versionIdentity(row.configurationKey, row.configuration);
    seconds.set(key, (seconds.get(key) ?? 0) + (Number(row.seconds) || 0));
  }
  const savedByKey = new Map<string, { id: string; name: string; favorite: boolean; configuration: LoopConfiguration }>();
  for (const row of input.saved) {
    const configuration = storedConfiguration(row.configurationKey, row.configuration);
    if (!configuration) continue;
    const key = versionIdentity(row.configurationKey, configuration);
    const favorite = Boolean(row.favorite);
    const current = savedByKey.get(key);
    if (!current) {
      savedByKey.set(key, { id: row.id, name: row.name, favorite, configuration });
      continue;
    }
    if (favorite && !current.favorite) {
      savedByKey.set(key, { id: row.id, name: row.name, favorite: true, configuration });
    }
  }
  const finishByKey = new Map<string, { configuration: LoopConfiguration; lastFinished: string | null; finishes: number }>();
  for (const row of input.finishes) {
    const configuration = storedConfiguration(row.configurationKey, row.configuration);
    if (!configuration) continue;
    const key = versionIdentity(row.configurationKey, configuration);
    const lastFinished = finishedAt(row.lastFinished);
    const count = Number(row.finishes) || 0;
    const existing = finishByKey.get(key);
    if (!existing) {
      finishByKey.set(key, { configuration, lastFinished, finishes: count });
      continue;
    }
    existing.finishes += count;
    if (lastFinished && (!existing.lastFinished || lastFinished > existing.lastFinished)) {
      existing.lastFinished = lastFinished;
    }
  }
  const finished: LoopHistoryRow[] = [];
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
  const favorites: LoopHistoryRow[] = [];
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
  let lastListened: LoopHistoryRow | null = null;
  if (input.last) {
    const configuration = storedConfiguration(input.last.configurationKey, input.last.configuration);
    if (configuration) {
      const key = versionIdentity(input.last.configurationKey, configuration);
      const savedLoop = savedByKey.get(key);
      const match = finished.find((item) => item.key === key);
      lastListened = {
        key,
        name: savedLoop?.favorite ? savedLoop.name : loopLabel(configuration),
        configuration,
        lastFinished: match?.lastFinished ?? null,
        finishes: match?.finishes ?? 0,
        seconds: seconds.get(key) ?? 0,
        savedId: savedLoop?.id ?? input.last.savedLoopId,
        favorite: savedLoop?.favorite ?? false,
      };
    }
  }
  return { finished, favorites, lastListened };
}

export function versionListeningSeconds(
  rows: { configurationKey: string; configuration: unknown; seconds: number }[],
  key: string,
) {
  const wanted = versionIdentity(key, null);
  let seconds = 0;
  for (const row of rows) {
    if (versionIdentity(row.configurationKey, row.configuration) !== wanted) continue;
    seconds += Number(row.seconds) || 0;
  }
  return seconds;
}

"use client";

import * as Dialog from "@radix-ui/react-dialog";
import * as Select from "@radix-ui/react-select";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { authClient } from "@/lib/auth/client";
import { setLoopFavoriteRequest } from "@/lib/client-api";
import { configurationKey, encodeLoop, finishedVersionSummary, type LoopConfiguration } from "@/lib/configuration";
import { formatListeningTime, formatWhen } from "@/lib/format";
import { usePlayback } from "./playback-provider";

type LoopRow = {
  key: string;
  name: string;
  configuration: LoopConfiguration;
  lastFinished: string | null;
  finishes: number;
  seconds: number;
  favorite: boolean;
};

type LoopsPayload = {
  finished: LoopRow[];
  favorites: LoopRow[];
  lastListened: LoopRow | null;
};

export function LoopsView() {
  const playback = usePlayback();
  const router = useRouter();
  const session = authClient.useSession();
  const accountId = session.data?.user?.id ?? "";
  const [loops, setLoops] = useState<LoopsPayload | null>(null);
  const [filteredAt, setFilteredAt] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(() => setFilteredAt(Date.now()), 0);
    return () => window.clearTimeout(timer);
  }, []);
  const [order, setOrder] = useState("newest");
  const [filter, setFilter] = useState("all");
  const [open, setOpen] = useState<LoopRow | null>(null);
  const [detail, setDetail] = useState<{ seconds: number; finishes: number; lastFinished: string | null; mostVerse: string | null } | null>(null);

  useEffect(() => {
    if (!playback.anonId) return;
    let cancelled = false;
    fetch("/api/loops")
      .then((response) => response.json())
      .then((payload: LoopsPayload) => {
        if (!cancelled) setLoops(payload);
      })
      .catch(() => {
        if (!cancelled) setLoops({ finished: [], favorites: [], lastListened: null });
      });
    return () => {
      cancelled = true;
    };
  }, [playback.anonId, playback.passCompleted, playback.historyTick, accountId]);

  useEffect(() => {
    if (!open || !playback.anonId) return;
    let cancelled = false;
    fetch(`/api/loops?key=${encodeURIComponent(open.key)}`)
      .then((response) => response.json())
      .then((payload) => {
        if (!cancelled) setDetail(payload);
      })
      .catch(() => {
        if (!cancelled) setDetail(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, playback.anonId, accountId]);

  const currentKey = configurationKey(playback.configuration);
  const savedFavorites = (loops?.favorites ?? []).filter((row) => {
    const unfinished = row.finishes === 0;
    const isCurrent = row.key === currentKey || row.key === loops?.lastListened?.key;
    return !(unfinished && isCurrent);
  });

  const finished = (loops?.finished ?? []).filter((row) => {
    if (!row.lastFinished || filter === "all") return filter === "all" ? true : Boolean(row.lastFinished);
    const time = new Date(row.lastFinished).getTime();
    if (filter === "day") return time >= filteredAt - 86_400_000;
    if (filter === "week") return time >= filteredAt - 7 * 86_400_000;
    return true;
  }).sort((a, b) => {
    const left = new Date(a.lastFinished ?? 0).getTime();
    const right = new Date(b.lastFinished ?? 0).getTime();
    return order === "oldest" ? left - right : right - left;
  });

  const play = (row: LoopRow) => {
    playback.playConfiguration(row.configuration);
    setOpen(null);
    router.push("/listen");
  };

  const reload = async () => {
    if (!playback.anonId) return;
    const response = await fetch("/api/loops");
    const payload = (await response.json()) as LoopsPayload;
    setLoops(payload);
    setOpen((current) => {
      if (!current) return null;
      const rows = [...payload.finished, ...payload.favorites, ...(payload.lastListened ? [payload.lastListened] : [])];
      const match = rows.find((row) => row.key === current.key);
      if (!match) return { ...current, favorite: false };
      const favorite = rows.find((row) => row.key === current.key && row.favorite);
      return favorite ?? { ...match, favorite: false };
    });
  };

  return (
    <main data-testid="loops-page" className="px-4 pb-96 pt-6">
      <h1 className="text-2xl">Loops</h1>
      <section className="raised mt-6 rounded-2xl bg-player p-4">
        <div className="flex items-end justify-between gap-3">
          <h2 className="text-lg">Finished</h2>
          <div className="flex gap-2">
            <FilterSelect value={filter} onChange={setFilter} />
            <OrderSelect value={order} onChange={setOrder} />
          </div>
        </div>
        {finished.length === 0 ? <p className="mt-2 text-sm text-muted">A loop appears here after it plays through once.</p> : null}
        <ul className="mt-3 space-y-2">
          {finished.map((row) => (
            <li key={row.key}>
              <button type="button" data-testid="finished-row" className="tile flex w-full min-h-14 flex-col items-start bg-paper px-3 py-2 text-left" onClick={() => setOpen(row)}>
                <span>{row.name}</span>
                <VersionDetails name={row.name} configuration={row.configuration} />
                <span className="text-xs text-muted">Last finished {formatWhen(row.lastFinished)} · {formatListeningTime(row.seconds)}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section className="raised mt-8 rounded-2xl bg-player p-4">
        <h2 className="text-lg">Favourites</h2>
        {savedFavorites.length === 0 ? <p className="mt-2 text-sm text-muted">Saved favourites show up here.</p> : null}
        <ul className="mt-3 space-y-2">
          {savedFavorites.map((row) => (
            <li key={row.key}>
              <button type="button" data-testid="favorite-row" className="tile flex w-full min-h-14 flex-col items-start bg-paper px-3 py-2 text-left" onClick={() => setOpen(row)}>
                <span>{row.name}</span>
                <VersionDetails name={row.name} configuration={row.configuration} />
                <span className="text-xs text-muted">
                  {formatListeningTime(row.seconds)}{row.finishes === 0 ? " · Not finished yet" : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section className="raised mt-8 rounded-2xl bg-player p-4">
        <h2 className="text-lg">Last listened</h2>
        {loops?.lastListened ? (
          <button type="button" data-testid="last-listened" className="tile mt-3 flex w-full min-h-14 flex-col items-start bg-paper px-3 py-2 text-left" onClick={() => setOpen(loops.lastListened)}>
            <span>{loops.lastListened.name}</span>
            <span className="text-xs text-muted">
              {loops.lastListened.finishes > 0 ? `Finished ${formatWhen(loops.lastListened.lastFinished)}` : "Not finished yet"}
            </span>
          </button>
        ) : (
          <p className="mt-2 text-sm text-muted">Nothing has been listened to yet.</p>
        )}
      </section>
      <Dialog.Root open={open !== null} onOpenChange={(next) => { if (!next) setOpen(null); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="veil fixed inset-0 z-50" />
          <Dialog.Content className="floating fixed left-1/2 top-24 z-50 w-[min(24rem,calc(100%-1.5rem))] -translate-x-1/2 rounded-2xl bg-paper p-4" aria-describedby={undefined}>
            <Dialog.Title>{open?.name}</Dialog.Title>
            {open ? <p className="mt-1"><VersionDetails name={open.name} configuration={open.configuration} /></p> : null}
            <div data-testid="loop-stats" className="mt-3 space-y-1 text-sm">
              <p>Listening time {formatListeningTime(detail?.seconds ?? open?.seconds ?? 0)}</p>
              <p>Finished {detail?.finishes ?? open?.finishes ?? 0} times</p>
              <p>Last finished {formatWhen(detail?.lastFinished ?? open?.lastFinished ?? null)}</p>
              <p>Most heard verse {detail?.mostVerse ?? "—"}</p>
            </div>
            {open ? (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button type="button" data-testid="play-loop-again" className="chip-accent min-h-11 px-4 text-sm" onClick={() => play(open)}>
                  Play again
                </button>
                <ShareLoop configuration={open.configuration} />
                <LoopFavorite key={`${open.key}:${open.favorite}`} row={open} onChanged={reload} />
              </div>
            ) : null}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </main>
  );
}

function VersionDetails({ name, configuration }: { name: string; configuration: LoopConfiguration }) {
  const pieces = finishedVersionSummary(name, configuration).split(/(\s·\s|,\s)/);
  return (
    <span className="text-xs text-muted">
      {pieces.map((piece, index) => (
        <span key={index} className={piece === " · " || piece === ", " ? undefined : "whitespace-nowrap"}>{piece}</span>
      ))}
    </span>
  );
}

function ShareLoop({ configuration }: { configuration: LoopConfiguration }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      data-testid="share-loop"
      className="chip min-h-11 px-3 text-sm text-accent"
      onClick={async () => {
        const link = `${window.location.origin}/listen?loop=${encodeLoop(configuration)}`;
        if (navigator.share) {
          try {
            await navigator.share({ title: "Bible Loop", url: link });
            return;
          } catch (error) {
            if (error instanceof DOMException && error.name === "AbortError") return;
          }
        }
        try {
          await navigator.clipboard.writeText(link);
        } catch {
          return;
        }
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? "Copied" : "Share"}
    </button>
  );
}

function LoopFavorite({ row, onChanged }: { row: LoopRow; onChanged: () => Promise<void> }) {
  const [name, setName] = useState(row.name);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  if (row.favorite) {
    return (
      <>
        <button
          type="button"
          data-testid="remove-favorite"
          className="chip min-h-11 px-3 text-sm"
          disabled={pending}
          onClick={async () => {
            setPending(true);
            setError(null);
            try {
              await setLoopFavoriteRequest(row.configuration, false);
              await onChanged();
            } catch {
              setError("The favourite could not be removed.");
            } finally {
              setPending(false);
            }
          }}
        >
          Remove from favourites
        </button>
        {error ? <p className="w-full text-xs text-accent">{error}</p> : null}
      </>
    );
  }
  return (
    <form
      data-testid="save-form"
      className="flex w-full flex-wrap items-center gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!name.trim()) {
          setError("A name is required.");
          return;
        }
        setPending(true);
        try {
          await setLoopFavoriteRequest(row.configuration, true, name.trim());
          setError(null);
          await onChanged();
        } catch {
          setError("The loop could not be saved.");
        } finally {
          setPending(false);
        }
      }}
    >
      <input
        data-testid="save-name"
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          setError(null);
        }}
        placeholder="Name this loop"
        aria-label="Loop name"
        className="inset-field min-h-11 min-w-0 flex-1 rounded-lg bg-paper px-3 text-sm"
      />
      <button type="submit" data-testid="save-submit" className="chip-accent min-h-11 px-3 text-sm" disabled={pending}>
        Save to favourites
      </button>
      {error ? <p className="w-full text-xs text-accent">{error}</p> : null}
    </form>
  );
}

function OrderSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <Select.Root value={value} onValueChange={onChange}>
      <Select.Trigger data-testid="finished-order" className="chip min-h-11 px-3 text-sm" aria-label="Order finished loops">
        <Select.Value />
      </Select.Trigger>
      <Select.Portal>
        <Select.Content className="floating z-50 rounded-xl bg-paper p-1">
          <Select.Viewport>
            <Select.Item value="newest" className="min-h-11 px-3 py-2 text-sm outline-none data-[highlighted]:bg-line">
              <Select.ItemText>Newest</Select.ItemText>
            </Select.Item>
            <Select.Item value="oldest" className="min-h-11 px-3 py-2 text-sm outline-none data-[highlighted]:bg-line">
              <Select.ItemText>Oldest</Select.ItemText>
            </Select.Item>
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}

function FilterSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <Select.Root value={value} onValueChange={onChange}>
      <Select.Trigger data-testid="finished-filter" className="chip min-h-11 px-3 text-sm" aria-label="Filter finished loops">
        <Select.Value />
      </Select.Trigger>
      <Select.Portal>
        <Select.Content className="floating z-50 rounded-xl bg-paper p-1">
          <Select.Viewport>
            <Select.Item value="all" className="min-h-11 rounded px-3 py-2 text-sm outline-none data-[highlighted]:bg-line">
              <Select.ItemText>All</Select.ItemText>
            </Select.Item>
            <Select.Item value="day" className="min-h-11 rounded px-3 py-2 text-sm outline-none data-[highlighted]:bg-line">
              <Select.ItemText>Past day</Select.ItemText>
            </Select.Item>
            <Select.Item value="week" className="min-h-11 rounded px-3 py-2 text-sm outline-none data-[highlighted]:bg-line">
              <Select.ItemText>Past week</Select.ItemText>
            </Select.Item>
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}

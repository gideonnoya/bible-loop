"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useState } from "react";
import { usePlayback } from "./playback-provider";

export function SharePrompt() {
  const playback = usePlayback();
  const [name, setName] = useState("");
  const open = playback.sharePrompt !== null;
  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) playback.dismissShare(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#211c16]/30" />
        <Dialog.Content className="fixed left-1/2 top-1/3 z-50 w-[min(24rem,calc(100%-1.5rem))] -translate-x-1/2 rounded-xl border border-line bg-paper p-4 shadow-xl" aria-describedby={undefined}>
          <Dialog.Title className="text-lg">Replace the current loop?</Dialog.Title>
          <p className="mt-2 text-sm text-muted">This loop has not finished a full pass. You can save it to favourites first.</p>
          <input
            data-testid="share-save-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Name to save"
            aria-label="Name for the current loop"
            className="mt-3 min-h-11 w-full rounded border border-line bg-player px-3 text-sm"
          />
          <div className="mt-3 flex flex-col gap-2">
            <button
              type="button"
              data-testid="share-save-replace"
              className="min-h-11 rounded bg-accent px-3 text-sm text-white disabled:opacity-50"
              disabled={!name.trim()}
              onClick={() => playback.acceptShare(name.trim())}
            >
              Save to favourites and replace
            </button>
            <button type="button" data-testid="share-replace" className="min-h-11 rounded border border-line px-3 text-sm" onClick={() => playback.acceptShare(null)}>
              Replace
            </button>
            <button type="button" data-testid="share-keep" className="min-h-11 text-sm text-muted" onClick={playback.dismissShare}>
              Keep current
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

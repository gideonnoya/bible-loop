"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useState } from "react";
import { usePlayback } from "./playback-provider";

export function SharePrompt() {
  const playback = usePlayback();
  const open = playback.sharePrompt !== null;
  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) playback.dismissShare(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="veil fixed inset-0 z-50" />
        <Dialog.Content className="floating fixed left-1/2 top-1/3 z-50 w-[min(24rem,calc(100%-1.5rem))] -translate-x-1/2 rounded-2xl bg-paper p-4" aria-describedby={undefined}>
          {open ? <SharePromptForm /> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function SharePromptForm() {
  const playback = usePlayback();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Dialog.Title className="text-lg">Replace the current loop?</Dialog.Title>
      <p className="mt-2 text-sm text-muted">This loop has not finished a full pass. You can save it to favourites first.</p>
      <input
        data-testid="share-save-name"
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          setError(null);
        }}
        placeholder="Name to save"
        aria-label="Name for the current loop"
        className="inset-field mt-3 min-h-11 w-full rounded-lg bg-player px-3 text-sm"
      />
      <div className="mt-3 flex flex-col gap-2">
        <button
          type="button"
          data-testid="share-save-replace"
          className="chip-accent min-h-11 px-3 text-sm disabled:opacity-50"
          disabled={!name.trim()}
          onClick={() => {
            void playback.acceptShare(name.trim()).then((saved) => {
              if (!saved) setError("The current loop could not be saved.");
            });
          }}
        >
          Save to favourites and replace
        </button>
        {error ? <p data-testid="share-save-error" className="text-sm text-accent">{error}</p> : null}
        <button type="button" data-testid="share-replace" className="chip min-h-11 px-3 text-sm" onClick={() => { void playback.acceptShare(null); }}>
          Replace
        </button>
        <button type="button" data-testid="share-keep" className="chip min-h-11 px-3 text-sm text-muted" onClick={playback.dismissShare}>
          Keep current
        </button>
      </div>
    </>
  );
}

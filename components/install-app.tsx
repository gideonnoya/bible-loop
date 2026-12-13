"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useState } from "react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function installFallback() {
  const nav = navigator as Navigator & { standalone?: boolean };
  const installed = window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
  if (installed) return "Bible Loop is already installed on this device.";
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios) return "In Safari, tap Share, then Add to Home Screen.";
  return "Open the browser menu and choose Install app or Add to Home Screen.";
}

export function InstallAppButton() {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [help, setHelp] = useState<string | null>(null);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => setPrompt(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  return (
    <>
      <button
        type="button"
        data-testid="install-app"
        className="chip ml-auto min-h-11 px-3 text-sm text-accent"
        onClick={() => {
          if (!prompt) {
            setHelp(installFallback());
            return;
          }
          const pending = prompt;
          setPrompt(null);
          void pending.prompt().then(() => pending.userChoice).catch(() => setHelp(installFallback()));
        }}
      >
        Install app
      </button>
      <Dialog.Root open={help !== null} onOpenChange={(open) => { if (!open) setHelp(null); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="veil fixed inset-0 z-50" />
          <Dialog.Content
            className="floating fixed inset-x-3 top-24 z-50 rounded-2xl bg-paper p-4"
            aria-describedby={undefined}
          >
            <Dialog.Title className="text-lg">Install app</Dialog.Title>
            <p data-testid="install-fallback" className="mt-2 text-sm">{help}</p>
            <Dialog.Close className="chip mt-4 min-h-11 px-3 text-sm text-ink">Close</Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

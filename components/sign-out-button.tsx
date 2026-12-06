"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth/client";

export function useSignOut() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    setPending(true);
    setError(null);
    try {
      await authClient.signOut();
      router.push("/");
      router.refresh();
    } catch {
      setError("Could not sign out. Try again.");
      setPending(false);
    }
  }

  return { signOut, pending, error };
}

export function SignOutButton({ className, testId }: { className: string; testId: string }) {
  const { signOut, pending, error } = useSignOut();
  return (
    <div>
      {error ? <p role="alert" className="mb-2 text-sm text-accent">{error}</p> : null}
      <button type="button" data-testid={testId} disabled={pending} className={className} onClick={() => void signOut()}>
        {pending ? "Signing out" : "Sign out"}
      </button>
    </div>
  );
}

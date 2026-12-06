"use client";

import * as Label from "@radix-ui/react-label";
import Link from "next/link";
import { useActionState } from "react";
import { signInWithEmail, signUpWithEmail, type AuthFormState } from "@/app/auth/actions";

const inputClass = "inset-field min-h-11 w-full rounded-lg bg-paper px-3 text-sm";

function Status({ state }: { state: AuthFormState }) {
  if (state?.error) return <p role="alert" className="text-sm text-accent">{state.error}</p>;
  if (state?.message) return <p role="status" className="text-sm text-muted">{state.message}</p>;
  return null;
}

function EmailField({ id }: { id: string }) {
  return (
    <div className="flex flex-col gap-1">
      <Label.Root htmlFor={id} className="text-sm">Email</Label.Root>
      <input
        id={id}
        name="email"
        type="email"
        autoComplete="email"
        autoCapitalize="none"
        spellCheck={false}
        required
        data-testid={`${id}-input`}
        className={inputClass}
      />
    </div>
  );
}

function PasswordField({ id, autoComplete }: { id: string; autoComplete: "current-password" | "new-password" }) {
  return (
    <div className="flex flex-col gap-1">
      <Label.Root htmlFor={id} className="text-sm">Password</Label.Root>
      <input
        id={id}
        name="password"
        type="password"
        autoComplete={autoComplete}
        required
        minLength={8}
        data-testid={`${id}-input`}
        className={inputClass}
      />
    </div>
  );
}

export function SignInForm() {
  const [state, action, pending] = useActionState(signInWithEmail, null);
  return (
    <main data-testid="sign-in-page" className="px-4 pb-96 pt-8">
      <h1 className="font-serif text-4xl">Sign in</h1>
      <p className="mt-2 max-w-sm text-sm text-muted">Use the email and password for your Bible Loop account.</p>
      <form action={action} className="raised mt-6 max-w-sm space-y-3 rounded-2xl bg-player p-4">
        <EmailField id="sign-in-email" />
        <PasswordField id="sign-in-password" autoComplete="current-password" />
        <Status state={state} />
        <button
          type="submit"
          data-testid="sign-in-submit"
          disabled={pending}
          className="chip-accent min-h-11 w-full px-3 text-sm disabled:opacity-50"
        >
          {pending ? "Signing in" : "Sign in"}
        </button>
      </form>
      <p className="mt-4 text-sm">
        <Link href="/auth/sign-up" data-testid="create-account-link" className="text-accent">Create account</Link>
      </p>
    </main>
  );
}

export function SignUpForm() {
  const [state, action, pending] = useActionState(signUpWithEmail, null);
  return (
    <main data-testid="sign-up-page" className="px-4 pb-96 pt-8">
      <h1 className="font-serif text-4xl">Create account</h1>
      <p className="mt-2 max-w-sm text-sm text-muted">A name, email, and password are enough to start.</p>
      <form action={action} className="raised mt-6 max-w-sm space-y-3 rounded-2xl bg-player p-4">
        <div className="flex flex-col gap-1">
          <Label.Root htmlFor="sign-up-name" className="text-sm">Name</Label.Root>
          <input
            id="sign-up-name"
            name="name"
            type="text"
            autoComplete="name"
            required
            data-testid="sign-up-name-input"
            className={inputClass}
          />
        </div>
        <EmailField id="sign-up-email" />
        <PasswordField id="sign-up-password" autoComplete="new-password" />
        <Status state={state} />
        <button
          type="submit"
          data-testid="create-account-submit"
          disabled={pending}
          className="chip-accent min-h-11 w-full px-3 text-sm disabled:opacity-50"
        >
          {pending ? "Creating account" : "Create account"}
        </button>
      </form>
      <p className="mt-4 text-sm">
        <Link href="/auth/sign-in" data-testid="sign-in-link" className="text-accent">Sign in</Link>
      </p>
    </main>
  );
}

import { Suspense } from "react";
import Link from "next/link";
import { auth } from "@/lib/auth/server";
import { SignOutButton } from "@/components/sign-out-button";

async function AccountDetails() {
  const { data } = await auth.getSession();
  const user = data?.user;
  if (!user) {
    return (
      <div className="mt-6 flex max-w-sm flex-col gap-2">
        <p className="text-sm text-muted">Sign in to see this account.</p>
        <Link href="/auth/sign-in" className="chip-accent inline-flex min-h-11 items-center justify-center px-4 text-sm">Sign in</Link>
        <Link href="/auth/sign-up" className="chip inline-flex min-h-11 items-center justify-center px-4 text-sm">Create account</Link>
      </div>
    );
  }

  return (
    <div className="mt-6 max-w-sm">
      <p data-testid="account-name" className="text-lg">{user.name}</p>
      <p data-testid="account-email" className="text-sm text-muted">{user.email}</p>
      <SignOutButton testId="sign-out" className="chip-accent mt-6 min-h-11 px-4 text-sm disabled:opacity-50" />
    </div>
  );
}

export default function AccountPage() {
  return (
    <main data-testid="account-page" className="px-4 pb-96 pt-8">
      <h1 className="font-serif text-4xl">Account</h1>
      <Suspense fallback={<p className="mt-6 text-sm text-muted">Loading account.</p>}>
        <AccountDetails />
      </Suspense>
    </main>
  );
}

"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { authClient } from "@/lib/auth/client";
import { useSignOut } from "./sign-out-button";

const itemClass = "flex min-h-11 cursor-pointer items-center rounded-lg px-3 text-sm outline-none data-[highlighted]:bg-line";

export function AccountMenu({ active }: { active: boolean }) {
  const pathname = usePathname();
  const { data, isPending, refetch } = authClient.useSession();
  const { signOut, pending } = useSignOut();
  const user = data?.user ?? null;
  const refetchSession = useRef(refetch);

  useEffect(() => {
    refetchSession.current = refetch;
  }, [refetch]);

  useEffect(() => {
    void refetchSession.current();
  }, [pathname]);

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        data-testid="account-menu"
        className={`flex h-11 flex-1 items-center justify-center text-sm ${active ? "chip-on font-semibold" : "text-muted"}`}
      >
        Account
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content side="top" align="end" className="floating z-50 min-w-52 rounded-xl bg-paper p-1">
          {isPending ? <DropdownMenu.Item disabled className={itemClass}>Loading account.</DropdownMenu.Item> : null}
          {!isPending && !user ? (
            <>
              <DropdownMenu.Item asChild>
                <Link href="/auth/sign-in" data-testid="menu-sign-in" className={itemClass}>Sign in</Link>
              </DropdownMenu.Item>
              <DropdownMenu.Item asChild>
                <Link href="/auth/sign-up" data-testid="menu-create-account" className={itemClass}>Create account</Link>
              </DropdownMenu.Item>
            </>
          ) : null}
          {!isPending && user ? (
            <>
              <DropdownMenu.Label className="px-3 py-2 text-sm">
                <span className="block truncate">{user.name}</span>
                <span className="block truncate text-muted">{user.email}</span>
              </DropdownMenu.Label>
              <DropdownMenu.Item asChild>
                <Link href="/account" data-testid="menu-account" className={itemClass}>Account</Link>
              </DropdownMenu.Item>
              <DropdownMenu.Item
                data-testid="menu-sign-out"
                className={`${itemClass} w-full text-left`}
                disabled={pending}
                onSelect={() => void signOut()}
              >
                {pending ? "Signing out" : "Sign out"}
              </DropdownMenu.Item>
            </>
          ) : null}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

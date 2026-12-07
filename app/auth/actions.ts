"use server";

import { allowSiteOrigin } from "@/lib/auth/trusted-origin";
import { auth } from "@/lib/auth/server";
import { redirect } from "next/navigation";

export type AuthFormState = { error?: string; message?: string } | null;

type AuthFailure = { message?: string; code?: string } | null;

function field(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function safeAuthMessage(message: string | undefined, fallback: string) {
  if (!message) return fallback;
  const hidden = [process.env.NEON_AUTH_BASE_URL, process.env.NEON_AUTH_COOKIE_SECRET];
  if (hidden.some((value) => value && message.includes(value))) return fallback;
  if (message.length > 180) return fallback;
  return message;
}

function explain(error: AuthFailure, fallback: string) {
  const code = (error?.code ?? "").toLowerCase();
  if (code === "invalid_credentials") return "That email and password did not match.";
  if (code === "user_already_exists" || code === "email_exists") {
    return "An account with that email already exists. Sign in instead.";
  }
  if (code === "email_not_confirmed") return "Confirm your email, then sign in.";
  if (code === "weak_password") return "Use a password of at least 8 characters.";
  if (code === "email_address_invalid") return "Enter a valid email.";
  if (code === "invalid_origin") return "This site address is not allowed to sign in yet.";
  return safeAuthMessage(error?.message, fallback);
}

function invalidOrigin(error: AuthFailure) {
  return (error?.code ?? "").toLowerCase() === "invalid_origin";
}

function emailError(email: string) {
  if (!email) return "Enter your email.";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Enter a valid email.";
  return null;
}

export async function signInWithEmail(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const email = field(formData, "email").trim();
  const password = field(formData, "password");
  const invalidEmail = emailError(email);
  if (invalidEmail) return { error: invalidEmail };
  if (password.length < 8 || password.length > 128) return { error: "Enter a password of at least 8 characters." };

  try {
    await allowSiteOrigin();
    let { error } = await auth.signIn.email({ email, password });
    if (invalidOrigin(error)) {
      await allowSiteOrigin();
      ({ error } = await auth.signIn.email({ email, password }));
    }
    if (error) return { error: explain(error, "Could not sign in. Try again.") };
  } catch {
    return { error: "Could not sign in. Try again." };
  }

  redirect("/account");
}

export async function signUpWithEmail(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const name = field(formData, "name").trim();
  const email = field(formData, "email").trim();
  const password = field(formData, "password");
  if (!name || name.length > 80) return { error: "Enter your name." };
  const invalidEmail = emailError(email);
  if (invalidEmail) return { error: invalidEmail };
  if (password.length < 8 || password.length > 128) return { error: "Use a password of at least 8 characters." };

  try {
    await allowSiteOrigin();
    let { data, error } = await auth.signUp.email({ name, email, password });
    if (invalidOrigin(error)) {
      await allowSiteOrigin();
      ({ data, error } = await auth.signUp.email({ name, email, password }));
    }
    if (error) return { error: explain(error, "Could not create the account. Try again.") };
    const token = data && typeof data === "object" && "token" in data ? data.token : null;
    if (!token) return { message: "Account created. Check your email, then sign in." };
  } catch {
    return { error: "Could not create the account. Try again." };
  }

  redirect("/account");
}

"use client";

import { useActionState } from "react";
import { signInAction } from "@/app/actions";

export function LoginForm() {
  const [problem, submit, busy] = useActionState(signInAction, null);
  return (
    <form action={submit}>
      <label className="label" htmlFor="username">
        Username
      </label>
      <input
        className="field mb-4"
        id="username"
        name="username"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        autoFocus
      />
      <label className="label" htmlFor="password">
        Password
      </label>
      <input
        className="field"
        id="password"
        name="password"
        type="password"
        autoComplete="current-password"
        aria-describedby="problem"
        required
      />
      <p id="problem" role="alert" className="min-h-6 py-1 font-semibold">
        {problem}
      </p>
      <button className="button w-full" disabled={busy}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}

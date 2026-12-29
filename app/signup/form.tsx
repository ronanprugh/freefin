"use client";

import { useActionState, useState } from "react";
import { signUpAction } from "@/app/actions";
import { useLinkSecret } from "@/components/link-secret";
import { MIN_PASSWORD } from "@/lib/password-rules";

export function SignUpForm() {
  const [problem, submit, busy] = useActionState(signUpAction, null);
  // Controlled, so they survive the reset after a rejected attempt.
  const [values, setValues] = useState({ key: "", username: "" });

  useLinkSecret("key", (key) => {
    if (key) setValues((v) => ({ ...v, key }));
  });

  return (
    <form action={submit} className="grid gap-4">
      <label>
        <span className="label">Sign-up key</span>
        <input
          className="field"
          name="key"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={60}
          required
          value={values.key}
          onChange={(e) => setValues({ ...values, key: e.target.value })}
        />
      </label>
      <label>
        <span className="label">Username</span>
        <input
          className="field"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          minLength={3}
          maxLength={60}
          required
          value={values.username}
          onChange={(e) => setValues({ ...values, username: e.target.value })}
        />
      </label>
      <label>
        <span className="label">
          Password, at least {MIN_PASSWORD} characters
        </span>
        <input
          className="field"
          name="next"
          type="password"
          autoComplete="new-password"
          minLength={MIN_PASSWORD}
          required
        />
      </label>
      <label>
        <span className="label">Password again</span>
        <input
          className="field"
          name="again"
          type="password"
          autoComplete="new-password"
          required
        />
      </label>
      <p role="alert" className="min-h-6 font-semibold">
        {problem}
      </p>
      <button className="button w-full" disabled={busy}>
        {busy ? "Signing up…" : "Sign up"}
      </button>
    </form>
  );
}

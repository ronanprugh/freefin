"use client";

import { useActionState, useState } from "react";
import { changeSignInAction } from "@/app/actions";
import { MIN_PASSWORD } from "@/lib/password-rules";

export function SignInDetailsForm({
  username,
  password,
}: {
  username: string;
  /** Whether a new password is needed, offered, or not asked about. */
  password: "required" | "optional" | "keep";
}) {
  const [problem, submit, busy] = useActionState(changeSignInAction, null);
  // Controlled, so it survives the reset after a rejected attempt.
  const [name, setName] = useState(username);
  const required = password === "required";
  return (
    <form action={submit} className="grid gap-4">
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
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {password === "optional" && (
        <label>
          <span className="label">Current password</span>
          <input
            className="field"
            name="current"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
      )}
      {password !== "keep" && (
        <>
          <label>
            <span className="label">
              {required
                ? `New password, at least ${MIN_PASSWORD} characters`
                : "New password, or blank to keep yours"}
            </span>
            <input
              className="field"
              name="next"
              type="password"
              autoComplete="new-password"
              minLength={MIN_PASSWORD}
              required={required}
            />
          </label>
          <label>
            <span className="label">New password again</span>
            <input
              className="field"
              name="again"
              type="password"
              autoComplete="new-password"
              required={required}
            />
          </label>
        </>
      )}
      <p role="alert" className="min-h-6 font-semibold">
        {problem}
      </p>
      <button className="button w-full" disabled={busy}>
        {busy ? "Saving…" : "Save"}
      </button>
    </form>
  );
}

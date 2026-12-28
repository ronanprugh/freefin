"use client";

import { useActionState } from "react";
import { changePasswordAction } from "@/app/actions";
import { MIN_PASSWORD } from "@/lib/password-rules";

export function PasswordForm({ askCurrent }: { askCurrent: boolean }) {
  const [problem, submit, busy] = useActionState(changePasswordAction, null);
  return (
    <form action={submit} className="grid gap-4">
      {askCurrent && (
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
      <label>
        <span className="label">
          New password, at least {MIN_PASSWORD} characters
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
        <span className="label">New password again</span>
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
        {busy ? "Saving…" : "Save password"}
      </button>
    </form>
  );
}

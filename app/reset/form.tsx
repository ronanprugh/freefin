"use client";

import { useActionState, useState } from "react";
import { resetPasswordAction } from "@/app/actions";
import { useLinkSecret } from "@/components/link-secret";
import { MIN_PASSWORD } from "@/lib/password-rules";

export function ResetForm() {
  const [problem, submit, busy] = useActionState(resetPasswordAction, null);
  const [token, setToken] = useState<string | null>(null);
  useLinkSecret("token", setToken);

  if (token === "")
    return (
      <p role="alert" className="font-semibold">
        This page needs a reset link from the person who runs the app. Open the
        whole link they sent you.
      </p>
    );
  return (
    <form action={submit} className="grid gap-4">
      <input type="hidden" name="token" value={token ?? ""} />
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
      <button className="button w-full" disabled={busy || !token}>
        {busy ? "Saving…" : "Save and sign in"}
      </button>
    </form>
  );
}

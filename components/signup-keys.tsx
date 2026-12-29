"use client";

import { useState } from "react";
import { cancelSignupKeyAction, createSignupKeyAction } from "@/app/actions";
import type { SignupKeyView } from "@/lib/server/signup";
import { OneTime } from "./one-time";
import { useSave } from "./toast";

const day = (d: Date) =>
  d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "America/Chicago",
  });

/** For the admin: makes keys that each let one person sign up. */
export function SignupKeys({ keys }: { keys: SignupKeyView[] }) {
  const [busy, save] = useSave();
  const [note, setNote] = useState("");
  const [made, setMade] = useState<{ key: string; note: string } | null>(null);

  return (
    <>
      <form
        className="mt-3 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          save(
            () => createSignupKeyAction({ note }),
            (key) => {
              setMade({ key, note: note.trim() });
              setNote("");
            },
          );
        }}
      >
        <label className="min-w-0 flex-1 sm:max-w-64">
          <span className="label">Who is it for? (optional)</span>
          <input
            className="field"
            maxLength={60}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <button className="button" disabled={busy}>
          Create key
        </button>
      </form>

      {made && (
        <OneTime
          title={`Copy this${made.note && ` for ${made.note}`} now. It won't be shown again.`}
          text={made.key}
          copies={[
            {
              label: "Copy sign-up link",
              what: "Link",
              text: `${location.origin}/signup#key=${made.key}`,
            },
            { label: "Copy key", what: "Key", text: made.key },
          ]}
        />
      )}

      {keys.length > 0 && (
        <ul className="card mt-4 divide-y divide-line">
          {keys.map((k) => (
            <li
              key={k.id}
              className="flex min-h-13 items-center gap-3 px-3 py-1.5 leading-tight"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">
                  {k.note || "No name"}
                </span>
                <span className="block truncate text-sm text-soft">
                  {k.usedAt
                    ? `Used by ${k.usedBy ?? "someone"}, ${day(k.usedAt)}`
                    : `Not used yet, created ${day(k.createdAt)}`}
                </span>
              </span>
              {!k.usedAt && (
                <button
                  className="min-h-11 px-2 text-sm font-semibold underline underline-offset-4"
                  aria-label={`Cancel the key for ${k.note || "no name"}`}
                  disabled={busy}
                  onClick={() =>
                    save(
                      () => cancelSignupKeyAction({ id: k.id }),
                      () => setMade(null),
                    )
                  }
                >
                  Cancel
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

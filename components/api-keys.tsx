"use client";

import { useState } from "react";
import { createApiKeyAction, removeApiKeyAction } from "@/app/actions";
import type { ApiKeyView } from "@/lib/server/api-keys";
import { OneTime } from "./one-time";
import { useSave } from "./toast";

const ACCESS = [
  ["read", "Read only"],
  ["change", "Read and change"],
] as const;
const day = (d: Date) =>
  d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "America/Chicago",
  });

/** Keys that let other programs use the user's data. */
export function ApiKeys({ keys }: { keys: ApiKeyView[] }) {
  const [busy, save] = useSave();
  const [name, setName] = useState("");
  const [access, setAccess] = useState<"read" | "change">("read");
  const [made, setMade] = useState<{ key: string; name: string } | null>(null);
  return (
    <>
      <form
        className="mt-3 grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          save(
            () => createApiKeyAction({ name, access }),
            (key) => {
              setMade({ key, name: name.trim() });
              setName("");
            },
          );
        }}
      >
        <label className="sm:max-w-64">
          <span className="label">What will use it?</span>
          <input
            className="field"
            maxLength={60}
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <fieldset className="flex flex-wrap gap-x-6">
          <legend className="label">It can</legend>
          {ACCESS.map(([value, label]) => (
            <label key={value} className="flex min-h-11 items-center gap-2">
              <input
                type="radio"
                name="access"
                checked={access === value}
                onChange={() => setAccess(value)}
              />
              {label}
            </label>
          ))}
        </fieldset>
        <button className="button justify-self-start" disabled={busy}>
          Create API key
        </button>
      </form>
      {made && (
        <OneTime
          title={`Copy the key for ${made.name} now. It won't be shown again.`}
          text={made.key}
          copies={[
            { label: "Copy key", what: "Key", text: made.key },
            {
              label: "Copy Claude Code command",
              what: "Command",
              text: `claude mcp add --transport http freefin ${location.origin}/api/mcp --header "Authorization: Bearer ${made.key}"`,
            },
          ]}
        />
      )}
      <details className="mt-3">
        <summary className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">
          Connect it to Claude
        </summary>
        <ol className="mt-1 list-decimal space-y-1 pl-5">
          <li>Create a key above and copy it.</li>
          <li>
            In Claude&apos;s apps, add a custom connector with this site&apos;s
            address followed by <code>/api/mcp</code>. Add a request header
            named <code>authorization</code>, with the value <code>Bearer</code>
            , a space, and your key.
          </li>
          <li>
            In Claude Code, run the command that comes with a new key instead.
          </li>
        </ol>
      </details>
      {keys.length > 0 && (
        <ul className="card mt-4 divide-y divide-line">
          {keys.map((k) => (
            <li
              key={k.id}
              className="flex min-h-13 items-center gap-3 px-3 py-1.5 leading-tight"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{k.name}</span>
                <span className="block text-sm text-soft">
                  {ACCESS.find(([value]) => value === k.access)?.[1]},{" "}
                  {k.usedAt ? `last used ${day(k.usedAt)}` : "not used yet"}
                </span>
              </span>
              <button
                className="min-h-11 px-2 text-sm font-semibold underline underline-offset-4"
                aria-label={`Remove the key for ${k.name}`}
                disabled={busy}
                onClick={() =>
                  save(
                    () => removeApiKeyAction({ id: k.id }),
                    () => setMade(null),
                  )
                }
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

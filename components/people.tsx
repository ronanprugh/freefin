"use client";

import { useState } from "react";
import { createResetAction } from "@/app/actions";
import type { PersonView } from "@/lib/server/resets";
import { OneTime } from "./one-time";
import { useSave } from "./toast";

/** For the admin: helps someone who forgot their password. */
export function People({ people }: { people: PersonView[] }) {
  const [busy, save] = useSave();
  const [made, setMade] = useState<{ link: string; name: string } | null>(null);
  return (
    <>
      <h3 className="mt-6 font-semibold">People</h3>
      <p className="mt-1 text-sm text-soft">
        If someone forgets their password, send them a reset link. It works
        once, for 24 hours, and their old password works until they use it.
      </p>
      {made && (
        <OneTime
          title={`Copy this for ${made.name} now. It won't be shown again.`}
          text={made.link}
          copies={[{ label: "Copy reset link", what: "Link", text: made.link }]}
        />
      )}
      <ul className="card mt-3 divide-y divide-line">
        {people.map((p) => {
          const name = p.username ?? "someone";
          return (
            <li
              key={p.id}
              className="flex min-h-13 items-center gap-3 px-3 py-1.5"
            >
              <span className="min-w-0 flex-1 truncate font-semibold">
                {name}
              </span>
              <button
                className="min-h-11 px-2 text-sm font-semibold underline underline-offset-4"
                aria-label={`Create a reset link for ${name}`}
                disabled={busy}
                onClick={() =>
                  save(
                    () => createResetAction({ id: p.id }),
                    (token) =>
                      setMade({
                        name,
                        link: `${location.origin}/reset#token=${token}`,
                      }),
                  )
                }
              >
                Create reset link
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

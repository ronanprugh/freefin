"use client";

import { useToast } from "./toast";

/** Shows a secret the only time it can be seen, with ways to copy it. */
export function OneTime({
  title,
  text,
  copies,
}: {
  title: string;
  text: string;
  copies: { label: string; what: string; text: string }[];
}) {
  const show = useToast();
  return (
    <div className="mt-4 rounded-xl bg-ask-ground px-4 py-3">
      <p className="font-semibold text-ask">{title}</p>
      <p className="mt-2 font-mono break-all select-all">{text}</p>
      <div className="mt-3 flex flex-wrap gap-3">
        {copies.map((c) => (
          <button
            key={c.label}
            className="button-quiet"
            onClick={() =>
              navigator.clipboard.writeText(c.text).then(
                () => show(`${c.what} copied.`),
                () => show("Couldn't copy. Select it and copy it.", true),
              )
            }
          >
            {c.label}
          </button>
        ))}
      </div>
    </div>
  );
}

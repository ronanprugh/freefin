"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { saveBudgetAction } from "@/app/actions";
import { formatWhole, parseAmount } from "@/lib/money";
import { CategoryIcon } from "./category-icon";
import { useSave, useToast } from "./toast";

interface Choice {
  id: string;
  name: string;
  target: number | null;
  usual: number;
}

const plain = (cents: number) =>
  cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100);
/** Up to the next $5, as people set targets. */
const rounded = (cents: number) => Math.ceil(cents / 500) * 500;

/** A target for each category, added up while typing. */
export function BudgetForm({
  choices,
  usualIncome,
}: {
  choices: Choice[];
  usualIncome: number;
}) {
  const router = useRouter();
  const show = useToast();
  const [busy, save] = useSave();
  const [typed, setTyped] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      choices.map((c) => [c.id, c.target === null ? "" : plain(c.target)]),
    ),
  );
  /** Null for no target, and undefined for something that isn't an amount. */
  const read = (id: string) => {
    if (!typed[id].trim()) return null;
    const cents = parseAmount(typed[id]);
    return cents === null || cents < 0 ? undefined : cents || null;
  };
  const total = choices.reduce((n, c) => n + (read(c.id) ?? 0), 0);
  const left = usualIncome - total;
  const fillable = choices.filter((c) => c.usual > 0 && !typed[c.id].trim());

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const bad = choices.find((c) => read(c.id) === undefined);
        if (bad) {
          document.getElementById(`target-${bad.id}`)?.focus();
          return show(`Enter an amount for ${bad.name}, like 250.`, true);
        }
        save(
          () =>
            saveBudgetAction(
              choices.map((c) => ({
                categoryId: c.id,
                cents: read(c.id) ?? null,
              })),
            ),
          () => router.push("/budget"),
        );
      }}
    >
      {fillable.length > 0 && (
        <button
          type="button"
          className="button-quiet mb-4"
          onClick={() =>
            setTyped({
              ...typed,
              ...Object.fromEntries(
                fillable.map((c) => [c.id, plain(rounded(c.usual))]),
              ),
            })
          }
        >
          Fill in my usual amounts
        </button>
      )}
      <ul className="card divide-y divide-line">
        {choices.map((c) => (
          <li key={c.id}>
            <label className="flex min-h-14 items-center gap-3 px-3 py-1.5">
              <CategoryIcon id={c.id} />
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate font-semibold">{c.name}</span>
                <span className="block text-sm text-soft">
                  {c.usual > 0
                    ? `Usually ${formatWhole(c.usual)}`
                    : "Not a usual expense"}
                </span>
              </span>
              <span aria-hidden className="text-soft">
                $
              </span>
              <input
                id={`target-${c.id}`}
                className="field !w-28 text-right tabular-nums"
                inputMode="decimal"
                placeholder="None"
                aria-invalid={read(c.id) === undefined || undefined}
                value={typed[c.id]}
                onChange={(e) => setTyped({ ...typed, [c.id]: e.target.value })}
              />
            </label>
          </li>
        ))}
      </ul>
      <div className="sticky bottom-0 -mx-1 mt-4 px-1 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-line bg-ground py-3 max-sm:bottom-[calc(3.5rem+env(safe-area-inset-bottom))]">
        <p className="leading-tight">
          <span className="block text-xl font-bold tabular-nums">
            {formatWhole(total)} a month
          </span>
          {usualIncome > 0 && total > 0 && (
            <span className="text-sm text-soft tabular-nums">
              {formatWhole(Math.abs(left))} {left < 0 ? "more" : "less"} than
              your usual income of {formatWhole(usualIncome)}
            </span>
          )}
        </p>
        <button className="button" disabled={busy}>
          Save budget
        </button>
      </div>
    </form>
  );
}

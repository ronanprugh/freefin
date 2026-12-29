"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { hideRecurringAction, showRecurringAction } from "@/app/actions";
import { formatTxnDate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import type { Recurring } from "@/lib/recurring";
import { CategoryIcon } from "./category-icon";
import { useSave } from "./toast";

/** Past charges shown before "See all". */
const SHOWN = 6;

/** One subscription or bill. Opens to its past charges. */
export function RecurringRow({
  item: r,
  detail,
  hidden = false,
}: {
  item: Recurring;
  /** When it's due, or when it stopped. */
  detail: string;
  hidden?: boolean;
}) {
  const [busy, save] = useSave();
  const { merchantKey, period, cents } = r;
  return (
    <li>
      <details className="group">
        <summary className="flex min-h-13 list-none items-center gap-3 px-3 py-1.5 leading-tight hover:bg-raised [&::-webkit-details-marker]:hidden">
          <CategoryIcon id={r.categoryId} />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{r.label}</span>
            <span className="block truncate text-sm text-soft">{detail}</span>
          </span>
          <span className="text-right tabular-nums">
            <span className="block font-semibold">
              {r.varies && (
                <span className="text-sm font-normal text-soft">about </span>
              )}
              {formatCents(r.cents)}
            </span>
            {r.was !== null && (
              <span className="block text-sm text-soft">
                was {formatCents(r.was)}
              </span>
            )}
          </span>
          <ChevronDown
            aria-hidden
            className="size-4 shrink-0 text-soft group-open:rotate-180"
          />
        </summary>
        <div className="px-3 pb-3 pl-11 text-sm">
          <p className="truncate text-soft">Paid from {r.account}</p>
          <ul className="mt-1">
            {r.charges.slice(0, SHOWN).map((c) => (
              <li key={c.id} className="flex justify-between gap-4 py-1">
                <span>{formatTxnDate(c.date)}</span>
                <span className="tabular-nums">{formatCents(c.cents)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap items-center gap-x-5">
            <Link
              className="flex min-h-11 items-center font-semibold underline underline-offset-4"
              href={`/?${new URLSearchParams({ q: r.label, month: "all" })}#transactions`}
            >
              See all transactions
            </Link>
            <button
              className="min-h-11 font-semibold underline underline-offset-4"
              disabled={busy}
              onClick={() =>
                save(() =>
                  hidden
                    ? showRecurringAction({ merchantKey, period })
                    : hideRecurringAction({ merchantKey, period, cents }),
                )
              }
            >
              {hidden ? "It is recurring" : "Not recurring"}
            </button>
          </div>
        </div>
      </details>
    </li>
  );
}

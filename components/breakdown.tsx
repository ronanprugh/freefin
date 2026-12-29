"use client";

import Link from "next/link";
import { useState } from "react";
import { categoryColor } from "@/lib/category-color";
import { formatCents, formatWhole } from "@/lib/money";
import { formatShare, pieSlices } from "@/lib/pie";
import { CategoryIcon } from "./category-icon";

/** Rows before "Show all". */
const FEW = 8;

/** Where the month's money went, as a ring and a list. */
export function Breakdown({
  spent,
  categories,
}: {
  spent: number;
  categories: {
    key: string;
    name: string;
    cents: number;
    href: string;
    current: boolean;
  }[];
}) {
  const [over, setOver] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const slices = pieSlices(categories);
  const shares = new Map(slices.map((s) => [s.key, s.share]));
  const largest = Math.max(...categories.map((c) => c.cents), 1);
  const picked = categories.find((c) => c.key === over && shares.has(c.key));
  if (!categories.length)
    return <p className="py-6">No spending this month.</p>;
  const shown = all ? categories : categories.slice(0, FEW);

  return (
    <div className="grid items-start gap-6 sm:grid-cols-[2fr_3fr] sm:gap-10">
      <div className="relative mx-auto w-full max-w-56">
        <svg
          viewBox="0 0 100 100"
          role="img"
          aria-label={`Spending by category. ${slices
            .slice(0, 3)
            .map(
              (s) =>
                `${categories.find((c) => c.key === s.key)!.name} ${formatShare(s.share)}`,
            )
            .join(", ")}`}
          onPointerLeave={(e) => e.pointerType === "mouse" && setOver(null)}
        >
          {slices.map((s) => (
            <path
              key={s.key}
              d={s.path}
              style={{ fill: categoryColor(s.key) }}
              stroke="var(--band)"
              strokeWidth="0.8"
              opacity={picked && picked.key !== s.key ? 0.35 : 1}
              onPointerEnter={() => setOver(s.key)}
              onPointerDown={() => setOver(s.key)}
            />
          ))}
        </svg>
        <p className="pointer-events-none absolute inset-0 grid place-content-center text-center leading-tight">
          <span className="text-2xl font-bold tabular-nums">
            {formatWhole(picked ? picked.cents : spent)}
          </span>
          <span className="mx-auto max-w-24 text-xs">
            {picked
              ? `${picked.name}, ${formatShare(shares.get(picked.key)!)}`
              : "spent"}
          </span>
        </p>
      </div>
      <div>
        <ul>
          {shown.map((c) => (
            <li key={c.key}>
              <Link
                href={c.href}
                aria-current={c.current || undefined}
                className="-mx-2 block rounded-lg px-2 py-1.5 hover:bg-black/5 aria-[current=true]:bg-black/10"
                onPointerEnter={(e) =>
                  e.pointerType === "mouse" && setOver(c.key)
                }
                onPointerLeave={() => setOver(null)}
              >
                <span className="flex items-center gap-2.5 text-sm font-semibold">
                  <CategoryIcon id={c.key} className="size-4" />
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  <span className="font-normal text-band-soft tabular-nums">
                    {shares.has(c.key) && formatShare(shares.get(c.key)!)}
                  </span>
                  <span className="min-w-20 text-right tabular-nums">
                    {c.cents < 0
                      ? `${formatCents(-c.cents)} back`
                      : formatCents(c.cents)}
                  </span>
                </span>
                <span
                  className="mt-1 block h-1.5 rounded-r"
                  style={{
                    width: `${Math.max((c.cents / largest) * 100, 0.5)}%`,
                    background: categoryColor(c.key),
                  }}
                />
              </Link>
            </li>
          ))}
        </ul>
        {categories.length > FEW && (
          <button
            className="min-h-11 text-sm font-semibold underline underline-offset-4"
            onClick={() => setAll(!all)}
          >
            {all ? "Show fewer" : `Show all ${categories.length}`}
          </button>
        )}
      </div>
    </div>
  );
}

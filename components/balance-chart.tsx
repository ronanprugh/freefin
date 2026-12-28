"use client";

import { useState } from "react";
import { amountTicks, dayTicks } from "@/lib/chart-axis";
import { dayNumber, formatDate } from "@/lib/dates";
import { formatCents, formatWhole } from "@/lib/money";
import type { Point } from "@/lib/net-worth";

const compact = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
/** Few enough points to mark each one. */
const DOTS = 40;

/** A balance over time, in the surrounding text color. Needs two days. */
export function BalanceChart({
  points,
  label,
  note,
}: {
  points: Point[];
  label: string;
  /** How the estimated part was worked out. */
  note: string;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  if (points.length < 2) return null;
  const last = points.length - 1;
  const [from, to] = [dayNumber(points[0].day), dayNumber(points[last].day)];
  const values = points.map((p) => p.cents);
  const amounts = amountTicks(Math.min(...values), Math.max(...values));
  const [bottom, top] = [amounts[0], amounts[amounts.length - 1]];
  const x = (day: string) => ((dayNumber(day) - from) / (to - from)) * 100;
  const y = (cents: number) => 100 - ((cents - bottom) / (top - bottom)) * 100;
  const shown = points[picked ?? last];
  // Dashed up to the first balance that the bank reported.
  const real = points.findIndex((p) => !p.estimated);
  const firstReal = real < 0 ? last : real;
  const line = (list: Point[]) =>
    list.map((p) => `${x(p.day)},${y(p.cents)}`).join(" ");
  const about = (p: Point) =>
    `${p.estimated ? "about " : ""}${formatCents(p.cents)}`;
  const change = points[last].cents - points[0].cents;
  const pick = (i: number) => setPicked(Math.min(last, Math.max(0, i)));

  return (
    <figure>
      <figcaption className="mb-3 text-sm font-semibold tabular-nums">
        {change === 0
          ? "No change"
          : `${change > 0 ? "Up" : "Down"} ${points[0].estimated ? "about " : ""}${formatWhole(Math.abs(change))}`}{" "}
        since {formatDate(points[0].day)}
      </figcaption>
      <div className="flex text-xs tabular-nums">
        {/* The widest label sets the width. The rest line up with their lines. */}
        <div aria-hidden className="relative mr-2 text-right">
          {amounts.map((a) => (
            <span key={a} className="invisible block h-0">
              {compact.format(a / 100)}
            </span>
          ))}
          {amounts.map((a) => (
            <span
              key={a}
              className="absolute right-0 -translate-y-1/2"
              style={{ top: `${y(a)}%` }}
            >
              {compact.format(a / 100)}
            </span>
          ))}
        </div>
        <div
          className="relative h-44 min-w-0 flex-1 touch-pan-y sm:h-56"
          role="slider"
          tabIndex={0}
          aria-label={`${label} by day`}
          aria-valuemin={0}
          aria-valuemax={last}
          aria-valuenow={picked ?? last}
          aria-valuetext={`${formatDate(shown.day)}: ${about(shown)}`}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const at = ((e.clientX - box.left) / box.width) * 100;
            let near = 0;
            points.forEach((p, i) => {
              if (Math.abs(x(p.day) - at) < Math.abs(x(points[near].day) - at))
                near = i;
            });
            pick(near);
          }}
          onPointerLeave={() => setPicked(null)}
          onBlur={() => setPicked(null)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") pick((picked ?? last) - 1);
            else if (e.key === "ArrowRight") pick((picked ?? last) + 1);
            else return;
            e.preventDefault();
          }}
        >
          {amounts.map((a) => (
            <i
              key={a}
              className={`absolute inset-x-0 border-t border-current ${a === bottom ? "opacity-60" : "opacity-20"}`}
              style={{ top: `${y(a)}%` }}
            />
          ))}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 size-full overflow-visible"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinejoin="round"
            aria-hidden
          >
            <polyline
              points={line(points.slice(firstReal))}
              vectorEffect="non-scaling-stroke"
            />
            <polyline
              points={line(points.slice(0, firstReal + 1))}
              strokeDasharray="6 4"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {points.length <= DOTS &&
            points.map((p) => (
              <i
                key={p.day}
                className="absolute size-1.5 -translate-1/2 rounded-full bg-current"
                style={{ left: `${x(p.day)}%`, top: `${y(p.cents)}%` }}
              />
            ))}
          {picked !== null && (
            <i
              className="absolute inset-y-0 border-l border-current"
              style={{ left: `${x(shown.day)}%` }}
            />
          )}
          <i
            className="absolute size-3 -translate-1/2 rounded-full bg-current"
            style={{ left: `${x(shown.day)}%`, top: `${y(shown.cents)}%` }}
          />
          {picked !== null && (
            <p
              aria-hidden
              className="pointer-events-none absolute top-1 z-10 rounded-md border border-line bg-ground px-2 py-1 whitespace-nowrap text-ink shadow-md"
              style={
                x(shown.day) < 50
                  ? { left: `calc(${x(shown.day)}% + 0.75rem)` }
                  : { right: `calc(${100 - x(shown.day)}% + 0.75rem)` }
              }
            >
              {formatDate(shown.day)}
              <span className="block text-sm font-bold">{about(shown)}</span>
            </p>
          )}
          {dayTicks(points[0].day, points[last].day).map((t) => (
            <span
              key={t.day}
              aria-hidden
              className={`absolute top-full border-current pt-2 whitespace-nowrap before:absolute before:top-0 before:h-1.5 before:border-l before:border-current ${
                x(t.day) < 4
                  ? "before:left-0"
                  : x(t.day) > 96
                    ? "-translate-x-full before:right-0"
                    : "-translate-x-1/2 before:left-1/2"
              }`}
              style={{ left: `${x(t.day)}%` }}
            >
              {t.label}
              {t.year && <span className="block">{t.year}</span>}
            </span>
          ))}
        </div>
      </div>
      <p className="mt-12 max-w-prose text-xs">
        {points[0].estimated && `Dashed: ${note}`}
      </p>
    </figure>
  );
}

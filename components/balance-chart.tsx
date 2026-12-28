"use client";

import { useState } from "react";
import { dayNumber, formatDate, formatDay } from "@/lib/dates";
import { formatCents, formatWhole } from "@/lib/money";
import type { Point } from "@/lib/net-worth";

/** A balance over time, in the surrounding text color. Needs two days. */
export function BalanceChart({
  points,
  label,
  investments = false,
}: {
  points: Point[];
  label: string;
  /** Whether any of it is invested. */
  investments?: boolean;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  if (points.length < 2) return null;
  const last = points.length - 1;
  const [from, to] = [dayNumber(points[0].day), dayNumber(points[last].day)];
  const values = points.map((p) => p.cents);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const x = (p: Point) => ((dayNumber(p.day) - from) / (to - from)) * 100;
  // A flat line sits in the middle.
  const y = (p: Point) =>
    high === low ? 50 : 100 - ((p.cents - low) / (high - low)) * 100;
  const shown = points[picked ?? last];
  // Dashed up to the first balance that the bank reported.
  const firstReal = Math.max(
    0,
    points.findIndex((p) => !p.estimated),
  );
  const line = (list: Point[]) => list.map((p) => `${x(p)},${y(p)}`).join(" ");
  const about = (p: Point) =>
    `${formatDate(p.day)}: ${p.estimated ? "about " : ""}${formatCents(p.cents)}`;
  const change = points[last].cents - points[0].cents;
  const pick = (i: number) => setPicked(Math.min(last, Math.max(0, i)));

  return (
    <figure>
      <figcaption className="mb-3 text-sm font-semibold tabular-nums">
        {picked === null
          ? `${change === 0 ? "No change" : `${change > 0 ? "Up" : "Down"} ${points[0].estimated ? "about " : ""}${formatWhole(Math.abs(change))}`} since ${formatDate(points[0].day)}`
          : about(shown)}
      </figcaption>
      <div
        className="relative h-20 touch-pan-y sm:h-28"
        role="slider"
        tabIndex={0}
        aria-label={`${label} by day`}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={picked ?? last}
        aria-valuetext={about(shown)}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const at = ((e.clientX - box.left) / box.width) * 100;
          let near = 0;
          points.forEach((p, i) => {
            if (Math.abs(x(p) - at) < Math.abs(x(points[near]) - at)) near = i;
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
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-visible"
          fill="none"
          stroke="currentColor"
          strokeLinejoin="round"
          aria-hidden
        >
          <polyline
            points={line(points.slice(firstReal))}
            strokeWidth="3"
            vectorEffect="non-scaling-stroke"
          />
          <polyline
            points={line(points.slice(0, firstReal + 1))}
            strokeWidth="3"
            strokeDasharray="6 5"
            vectorEffect="non-scaling-stroke"
          />
          {picked !== null && (
            <line
              x1={x(shown)}
              x2={x(shown)}
              y1="0"
              y2="100"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
        <i
          className="absolute size-3 -translate-1/2 rounded-full bg-current"
          style={{ left: `${x(shown)}%`, top: `${y(shown)}%` }}
        />
      </div>
      <div className="mt-2 flex justify-between gap-4 text-xs tabular-nums">
        <span>{formatDay(points[0].day)}</span>
        {high !== low && (
          <span>
            Low {formatWhole(low)}, high {formatWhole(high)}
          </span>
        )}
        <span>{formatDay(points[last].day)}</span>
      </div>
      {firstReal > 0 && (
        <p className="mt-2 max-w-prose text-xs">
          The dashed part is worked out from your transactions
          {investments &&
            ". For investments it follows money moved in and out, not market prices"}
          .
        </p>
      )}
    </figure>
  );
}

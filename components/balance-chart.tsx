"use client";

import { useState } from "react";
import { dayNumber, formatDate, formatDay } from "@/lib/dates";
import { formatCents, formatWhole } from "@/lib/money";
import type { Point } from "@/lib/net-worth";

/** A balance over time, in the surrounding text color. Needs two days. */
export function BalanceChart({
  points,
  label,
}: {
  points: Point[];
  label: string;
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
  const change = points[last].cents - points[0].cents;
  const pick = (i: number) => setPicked(Math.min(last, Math.max(0, i)));

  return (
    <figure>
      <figcaption className="mb-3 text-sm font-semibold tabular-nums">
        {picked === null
          ? `${change === 0 ? "No change" : `${change > 0 ? "Up" : "Down"} ${formatWhole(Math.abs(change))}`} since ${formatDate(points[0].day)}`
          : `${formatDate(shown.day)}: ${formatCents(shown.cents)}`}
      </figcaption>
      <div
        className="relative h-20 touch-pan-y sm:h-28"
        role="slider"
        tabIndex={0}
        aria-label={`${label} by day`}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={picked ?? last}
        aria-valuetext={`${formatDate(shown.day)}: ${formatCents(shown.cents)}`}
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
            points={points.map((p) => `${x(p)},${y(p)}`).join(" ")}
            strokeWidth="3"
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
    </figure>
  );
}

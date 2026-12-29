"use client";

import { useState } from "react";
import { formatWhole } from "@/lib/money";

/** Running spend for the month over last month's, with a value per day. */
export function LineChart({
  line,
  previous,
  names,
}: {
  line: number[];
  previous: number[];
  names: [string, string];
}) {
  const [day, setDay] = useState<number | null>(null);
  const days = Math.max(line.length, previous.length, 28);
  const top = Math.max(...line, ...previous, 1) * 1.05;
  const floor = Math.min(...line, ...previous, 0);
  const x = (i: number) => ((i + 0.5) / days) * 100;
  const y = (v: number) => 100 - ((v - floor) / (top - floor)) * 100;
  const points = (list: number[]) =>
    list.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  const shown = day ?? line.length - 1;
  const at = (list: number[]) =>
    shown < list.length ? formatWhole(list[shown]) : "–";
  const move = (d: number) =>
    setDay(Math.min(days - 1, Math.max(0, shown + d)));

  const point = (e: React.PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.floor(((e.clientX - box.left) / box.width) * days);
    setDay(Math.min(days - 1, Math.max(0, i)));
  };

  return (
    <figure>
      <figcaption className="mb-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <span className="font-semibold">Through day {shown + 1}</span>
        <span className="flex items-center gap-2">
          <i className="h-0.75 w-5 bg-band-ink" /> {names[0]} {at(line)}
        </span>
        <span className="flex items-center gap-2">
          <i className="w-5 border-t-2 border-dashed border-band-soft" />{" "}
          {names[1]} {at(previous)}
        </span>
      </figcaption>
      <div
        className="relative h-36 sm:h-44"
        role="slider"
        tabIndex={0}
        aria-label="Day of the month"
        aria-valuemin={1}
        aria-valuemax={days}
        aria-valuenow={shown + 1}
        aria-valuetext={`Day ${shown + 1}: ${names[0]} ${at(line)}, ${names[1]} ${at(previous)}`}
        // A finger taps a day, because dragging swipes to the next panel.
        onPointerDown={point}
        onPointerMove={(e) => e.pointerType === "mouse" && point(e)}
        onPointerLeave={(e) => e.pointerType === "mouse" && setDay(null)}
        onBlur={() => setDay(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") move(-1);
          else if (e.key === "ArrowRight") move(1);
          else return;
          e.preventDefault();
        }}
      >
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-visible"
          fill="none"
          aria-hidden
        >
          <g vectorEffect="non-scaling-stroke" strokeLinejoin="round">
            <line
              x1="0"
              x2="100"
              y1={y(0)}
              y2={y(0)}
              stroke="var(--band-soft)"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
            <polyline
              points={points(previous)}
              stroke="var(--band-soft)"
              strokeWidth="2"
              strokeDasharray="5 5"
              vectorEffect="non-scaling-stroke"
            />
            <polyline
              points={points(line)}
              stroke="var(--band-ink)"
              strokeWidth="3"
              vectorEffect="non-scaling-stroke"
            />
            {day !== null && (
              <line
                x1={x(day)}
                x2={x(day)}
                y1="0"
                y2="100"
                stroke="var(--band-ink)"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            )}
          </g>
        </svg>
        {shown < line.length && (
          <i
            className="absolute size-3 -translate-1/2 rounded-full bg-band-ink ring-2 ring-band"
            style={{ left: `${x(shown)}%`, top: `${y(line[shown])}%` }}
          />
        )}
      </div>
      <div className="mt-1 flex justify-between text-sm text-band-soft">
        <span>1</span>
        <span>{days}</span>
      </div>
    </figure>
  );
}

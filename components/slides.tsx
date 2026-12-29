"use client";

import { useEffect, useRef, useState } from "react";

/** Panels side by side. Swipe between them, or press their names. */
export function Slides({
  slides,
}: {
  slides: { name: string; content: React.ReactNode }[];
}) {
  const track = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [height, setHeight] = useState<number | null>(null);

  // As tall as the panel that shows, not as the tallest one.
  useEffect(() => {
    const panel = track.current?.children[active];
    if (!(panel instanceof HTMLElement)) return;
    const watch = new ResizeObserver(() => setHeight(panel.offsetHeight));
    watch.observe(panel);
    return () => watch.disconnect();
  }, [active]);

  const go = (i: number) => {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    track.current?.scrollTo({
      left: i * track.current.clientWidth,
      behavior: still ? "instant" : "smooth",
    });
  };

  return (
    <>
      <div className="flex gap-5 px-4 text-sm sm:px-6">
        {slides.map((s, i) => (
          <button
            key={s.name}
            aria-pressed={i === active}
            className="min-h-11 border-b-2 border-transparent font-semibold text-band-soft aria-pressed:border-current aria-pressed:text-band-ink"
            onClick={() => go(i)}
          >
            {s.name}
          </button>
        ))}
      </div>
      <div
        ref={track}
        className="flex snap-x snap-mandatory [scrollbar-width:none] items-start overflow-x-auto overflow-y-hidden overscroll-x-contain transition-[height] motion-reduce:transition-none [&::-webkit-scrollbar]:hidden"
        style={height === null ? undefined : { height }}
        onScroll={(e) => {
          const { scrollLeft, clientWidth } = e.currentTarget;
          setActive(Math.round(scrollLeft / clientWidth));
        }}
      >
        {slides.map((s, i) => (
          <div
            key={s.name}
            role="group"
            aria-label={s.name}
            inert={i !== active}
            className={`w-full shrink-0 snap-start snap-always px-4 pt-4 pb-5 sm:px-6 ${
              height === null && i !== active ? "h-0 overflow-hidden !py-0" : ""
            }`}
          >
            {s.content}
          </div>
        ))}
      </div>
    </>
  );
}

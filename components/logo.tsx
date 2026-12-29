import { useId } from "react";

/** The fin from app/icon.svg, in the theme's stripes. */
export function Logo() {
  const id = useId();
  return (
    <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
      <rect width="32" height="32" rx="8" fill="var(--band)" />
      <clipPath id={id}>
        <path d="M4 26.5C6.5 14 14 6 27 5C21.5 11 21 19 27.5 26.5Z" />
      </clipPath>
      <g clipPath={`url(#${id})`}>
        {[1, 2, 3, 4, 5].map((n, i) => (
          <rect
            key={n}
            y={4.8 + i * 4.59}
            width="32"
            height="3.64"
            fill={`var(--stripe-${n})`}
          />
        ))}
      </g>
    </svg>
  );
}

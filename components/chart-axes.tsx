import { amountMarks } from "@/lib/chart-axis";

const compact = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** Where an amount sits, as a percentage from the top. */
export function heightOf(amounts: number[]) {
  const [bottom, top] = [amounts[0], amounts[amounts.length - 1]];
  return (cents: number) => 100 - ((cents - bottom) / (top - bottom)) * 100;
}

/** Amounts to the left of a plot. Goes beside it in a flex row. */
export function AmountLabels({ amounts }: { amounts: number[] }) {
  const y = heightOf(amounts);
  return (
    <div aria-hidden className="relative mr-3 text-right text-xs tabular-nums">
      {/* The widest label sets the width. The rest line up with their lines. */}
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
  );
}

/** Both axes, with long marks at the labels and short ones between them. */
export function Axes({
  amounts,
  long,
  short,
}: {
  amounts: number[];
  /** Marks along the bottom, as percentages from the left. */
  long: number[];
  short: number[];
}) {
  const y = heightOf(amounts);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {amounts.slice(1).map((a) => (
        <i
          key={a}
          className="absolute inset-x-0 border-t border-current opacity-20"
          style={{ top: `${y(a)}%` }}
        />
      ))}
      <div className="absolute inset-0 border-b border-l border-current opacity-70">
        {amounts.map((a) => (
          <i
            key={a}
            className="absolute right-full w-2 border-t border-current"
            style={{ top: `${y(a)}%` }}
          />
        ))}
        {amountMarks(amounts).map((a) => (
          <i
            key={a}
            className="absolute right-full w-1 border-t border-current"
            style={{ top: `${y(a)}%` }}
          />
        ))}
        {long.map((x) => (
          <i
            key={x}
            className="absolute top-full h-2 border-l border-current"
            style={{ left: `${x}%` }}
          />
        ))}
        {short.map((x) => (
          <i
            key={x}
            className="absolute top-full h-1 border-l border-current"
            style={{ left: `${x}%` }}
          />
        ))}
      </div>
    </div>
  );
}

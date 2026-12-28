import { formatSigned } from "@/lib/money";

/** Money out is red. Money in is green, and has a plus sign too. */
export function Amount({
  cents,
  className = "",
}: {
  cents: number;
  className?: string;
}) {
  const color = cents < 0 ? "text-out" : cents > 0 ? "text-in" : "";
  return (
    <span className={`tabular-nums ${color} ${className}`}>
      {formatSigned(cents)}
    </span>
  );
}

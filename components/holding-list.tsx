import type { Held } from "@/lib/holdings";
import { formatCents } from "@/lib/money";

const shares = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });

/** What someone owns, largest first, with its gain where the bank gives cost. */
export function HoldingList({
  title,
  list,
  none,
  first = Infinity,
}: {
  title: string;
  list: (Held & { accounts?: string[] })[];
  /** Said when there are none. */
  none: string;
  /** How many to show before the rest fold away. */
  first?: number;
}) {
  const total = list.reduce((n, h) => n + h.cents, 0);
  const rest = list.slice(first);
  const row = (h: (typeof list)[number]) => (
    <Row key={`${h.securityId}|${h.ticker}`} holding={h} total={total} />
  );
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="!text-base">{title}</h2>
        {list.length > 0 && (
          <p className="font-bold tabular-nums">{formatCents(total)}</p>
        )}
      </div>
      {list.length === 0 && (
        <p className="px-3 py-3 text-soft">None yet. {none}</p>
      )}
      <ul className="divide-y divide-line">{list.slice(0, first).map(row)}</ul>
      {rest.length > 0 && (
        <details className="border-t border-line">
          <summary className="flex min-h-11 items-center px-3 font-semibold underline underline-offset-4">
            {rest.length} more
          </summary>
          <ul className="divide-y divide-line border-t border-line">
            {rest.map(row)}
          </ul>
        </details>
      )}
    </section>
  );
}

function Row({
  holding: h,
  total,
}: {
  holding: Held & { accounts?: string[] };
  total: number;
}) {
  const gain = h.costCents === null ? null : h.cents - h.costCents;
  const share = total > 0 ? (h.cents / total) * 100 : 0;
  return (
    <li className="flex items-center gap-3 px-3 py-1.5 leading-tight">
      <span className="min-w-0 flex-1">
        <span className="block font-semibold break-words">{h.name}</span>
        <span className="block text-sm break-words text-soft">
          {[
            h.ticker,
            !h.cash &&
              `${shares.format(h.quantity)} at ${formatCents(Math.round(h.price * 100))}`,
            h.accounts && h.accounts.length > 1
              ? `${h.accounts.length} accounts`
              : h.accounts?.[0],
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </span>
      <span className="shrink-0 text-right tabular-nums">
        <span className="block font-semibold">{formatCents(h.cents)}</span>
        <span className="block text-sm text-soft">
          {gain === null
            ? `${share.toFixed(share < 10 ? 1 : 0)}% of total`
            : `${gain < 0 ? "Down" : "Up"} ${formatCents(Math.abs(gain))} (${Math.abs((gain / h.costCents!) * 100).toFixed(1)}%)`}
        </span>
      </span>
    </li>
  );
}

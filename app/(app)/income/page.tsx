import { ChevronDown } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { formatDay, formatMonth, formatMonthShort } from "@/lib/dates";
import type { Source } from "@/lib/income";
import { formatCents, formatWhole } from "@/lib/money";
import { requireUser } from "@/lib/server/auth";
import { loadIncome } from "@/lib/server/queries";

export const metadata: Metadata = { title: "Income" };
const SHOWN = 5;
/** Height of the tallest month's bar. */
const CHART = 150;

const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const short = (cents: number) => `$${compact.format(cents / 100)}`;

export default async function IncomePage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string | string[] }>;
}) {
  await requireUser();
  const { year: asked } = await searchParams;
  const data = await loadIncome(asked);
  if (!data)
    return (
      <div className="page">
        <h1>Income</h1>
        <p className="mt-2 mb-6 max-w-prose">
          No transactions yet. Link a bank or upload a CSV to see what comes in.
        </p>
        <Link className="button" href="/import">
          Add transactions
        </Link>
      </div>
    );

  const { view: v, year, before, after, current } = data;
  const peak = Math.max(...v.months.map((m) => m.pay + m.other), 1);
  const mixed =
    v.months.some((m) => m.pay > 0) && v.months.some((m) => m.other > 0);
  const { waiting } = v;
  const shown = waiting.sources.slice(0, SHOWN);
  const hidden = waiting.cents - shown.reduce((n, w) => n + w.cents, 0);

  return (
    <>
      <section className="bg-band text-band-ink">
        <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8">
          <div className="flex min-h-11 items-center justify-between gap-2">
            <h1 className="!text-xl">
              Income in {year}
              {current && " so far"}
            </h1>
            <div className="flex gap-1">
              {before && (
                <YearLink year={before} label="Previous year" sign="←" />
              )}
              {after && <YearLink year={after} label="Next year" sign="→" />}
            </div>
          </div>
          <div className="mt-2 flex flex-wrap items-end gap-x-12 gap-y-5">
            <div className="grow">
              <p className="text-5xl font-bold tracking-tight tabular-nums">
                {formatWhole(v.total)}
              </p>
              <p className="mt-1">came in</p>
            </div>
            {v.average !== null && (
              <p>
                <span className="block text-2xl font-bold tabular-nums">
                  {formatWhole(v.average)}
                </span>
                in an average full month
              </p>
            )}
          </div>
        </div>
      </section>

      <div className="page grid gap-10">
        {waiting.count > 0 && (
          <section className="rounded-xl bg-ask-ground px-4 py-3">
            <h2 className="!text-base text-ask">
              {formatWhole(waiting.cents)} isn&apos;t counted yet
            </h2>
            <p className="mt-1">
              {waiting.count === 1
                ? "1 deposit has no category. Sort it"
                : `${waiting.count} deposits have no category. Sort them`}{" "}
              as income, a transfer or a payback.
            </p>
            <ul className="mt-2">
              {shown.map((w) => (
                <li key={w.name}>
                  <Link
                    href={`/transactions?q=${encodeURIComponent(w.name)}`}
                    className="-mx-2 flex min-h-11 items-center justify-between gap-4 rounded-lg px-2 hover:bg-ground"
                  >
                    <span className="min-w-0 break-words underline underline-offset-4">
                      {w.name}
                      {w.payments.length > 1 && ` (${w.payments.length})`}
                    </span>
                    <span className="font-semibold tabular-nums">
                      {formatCents(w.cents)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {hidden > 0 && (
              <p className="mt-1 mb-1 text-sm">
                And {formatCents(hidden)} from {waiting.sources.length - SHOWN}{" "}
                more.
              </p>
            )}
          </section>
        )}

        {v.total > 0 && (
          <section>
            <h2>Month by month</h2>
            {mixed && (
              <p className="mt-1 flex flex-wrap gap-x-5 text-sm text-soft">
                <span className="flex items-center gap-1.5">
                  <span aria-hidden className="size-2.5 rounded-xs bg-bar" />
                  Paychecks
                </span>
                <span className="flex items-center gap-1.5">
                  <span aria-hidden className="size-2.5 rounded-xs bg-soft" />
                  Everything else
                </span>
              </p>
            )}
            <ol className="mt-4 flex">
              {v.months.map((m) => (
                <li
                  key={m.month}
                  className="min-w-0 flex-1 text-center text-[10px] tabular-nums sm:text-xs"
                  title={`${formatMonth(m.month)}: ${formatCents(m.pay)} in paychecks, ${formatCents(m.other)} from everything else`}
                >
                  <span className="sr-only">
                    {formatMonth(m.month)}: {formatWhole(m.pay)} in paychecks,{" "}
                    {formatWhole(m.other)} from everything else
                  </span>
                  <span
                    aria-hidden
                    className="flex flex-col items-center justify-end gap-0.5 border-b border-soft"
                    style={{ height: CHART + 20 }}
                  >
                    {m.pay + m.other > 0 && short(m.pay + m.other)}
                    {m.other > 0 && (
                      <span
                        className="w-3/4 max-w-10 rounded-t bg-soft"
                        style={{ height: (m.other / peak) * CHART }}
                      />
                    )}
                    {m.pay > 0 && (
                      <span
                        className={`w-3/4 max-w-10 bg-bar ${m.other > 0 ? "" : "rounded-t"}`}
                        style={{ height: (m.pay / peak) * CHART }}
                      />
                    )}
                  </span>
                  <span aria-hidden>{formatMonthShort(m.month)}</span>
                </li>
              ))}
            </ol>
          </section>
        )}

        <section>
          <h2>Where it came from</h2>
          {v.types.length === 0 && (
            <p className="mt-3 text-soft">No income sorted in {year}.</p>
          )}
          {v.types.map((type) => (
            <div key={type.name} className="mt-4">
              <h3 className="flex justify-between gap-4 border-b border-line pb-1 text-soft">
                <span className="min-w-0 break-words">{type.name}</span>
                {type.sources.length > 1 && (
                  <span className="tabular-nums">
                    {formatCents(type.cents)}
                  </span>
                )}
              </h3>
              <ul className="divide-y divide-line">
                {type.sources.map((s) => (
                  <SourceRow key={s.name} {...s} />
                ))}
              </ul>
            </div>
          ))}
          {v.invested > 0 && (
            <p className="mt-6 text-soft">
              Dividends and interest in your investment accounts,{" "}
              {formatCents(v.invested)}, are counted on{" "}
              <Link
                href={`/investments?year=${year}`}
                className="font-semibold text-ink underline underline-offset-4"
              >
                Investments
              </Link>
              .
            </p>
          )}
        </section>
      </div>
    </>
  );
}

function SourceRow({ name, cents, typical, payments }: Source) {
  const [last, first] = [payments[0], payments[payments.length - 1]];
  const about = [
    payments.length > 1
      ? `${payments.length} payments, ${formatDay(first.date)} to ${formatDay(last.date)}`
      : formatDay(last.date),
    payments.length > 2 && `usually ${formatWhole(typical)}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li>
      <details className="group">
        <summary className="-mx-2 flex min-h-14 list-none items-center gap-3 rounded-lg px-2 py-2 hover:bg-raised [&::-webkit-details-marker]:hidden">
          <ChevronDown
            aria-hidden
            className="size-4 shrink-0 -rotate-90 text-soft transition-transform group-open:rotate-0 motion-reduce:transition-none"
          />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold break-words">{name}</span>
            <span className="block text-sm text-soft">{about}</span>
          </span>
          <span className="font-semibold tabular-nums">
            {formatCents(cents)}
          </span>
        </summary>
        <ul className="pb-3 pl-7">
          {payments.map((p, i) => (
            <li
              key={`${p.date}|${i}`}
              className="flex justify-between gap-4 py-1.5"
            >
              <span className="min-w-0 break-words">
                {formatDay(p.date)}
                <span className="text-soft">
                  {" "}
                  to {p.accounts.join(" and ")}
                </span>
              </span>
              <span className="tabular-nums">{formatCents(p.cents)}</span>
            </li>
          ))}
          <li>
            <Link
              href={`/transactions?q=${encodeURIComponent(name)}`}
              className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
            >
              See or change these transactions
            </Link>
          </li>
        </ul>
      </details>
    </li>
  );
}

function YearLink(props: { year: string; label: string; sign: string }) {
  return (
    <Link
      href={`/income?year=${props.year}`}
      aria-label={props.label}
      className="grid size-11 place-items-center rounded-lg text-xl hover:bg-black/10"
    >
      {props.sign}
    </Link>
  );
}

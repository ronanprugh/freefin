import { ChevronDown } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  formatDay,
  formatMonth,
  formatMonthShort,
  formatTxnDate,
} from "@/lib/dates";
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
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser();
  const data = await loadIncome(await searchParams);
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

  const { view: v, year, month, before, after, now } = data;
  const unit = month ? "month" : "year";
  const when = month ? formatMonth(month) : year;
  const current = now.startsWith(month ?? year);
  const search = (name: string) =>
    `/transactions?${new URLSearchParams({ q: name, ...(month && { month }) })}`;
  const chart = v.months.some((m) => m.pay + m.other > 0) && (
    <MonthChart months={v.months} selected={month} />
  );
  const { waiting } = v;
  const shown = waiting.sources.slice(0, SHOWN);
  const hidden = waiting.cents - shown.reduce((n, w) => n + w.cents, 0);

  return (
    <>
      <section className="bg-band text-band-ink">
        <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8">
          <div className="flex min-h-11 items-center justify-between gap-2">
            <h1 className="!text-xl">
              Income in {when}
              {current && " so far"}
            </h1>
            <div className="flex gap-1">
              {before && (
                <Step
                  href={`/income?${unit}=${before}`}
                  label={`Previous ${unit}`}
                  sign="←"
                />
              )}
              {after && (
                <Step
                  href={`/income?${unit}=${after}`}
                  label={`Next ${unit}`}
                  sign="→"
                />
              )}
            </div>
          </div>
          <nav aria-label="Period" className="mt-1 flex gap-5">
            <PeriodLink
              href={
                now.startsWith(year) ? "/income" : `/income?month=${year}-12`
              }
              current={month !== null}
            >
              Month
            </PeriodLink>
            <PeriodLink href={`/income?year=${year}`} current={month === null}>
              Year
            </PeriodLink>
          </nav>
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
                {month
                  ? "average of earlier months"
                  : "in an average full month"}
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
                    href={search(w.name)}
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

        {!month && chart}

        <section>
          <h2>Where it came from</h2>
          {v.types.length === 0 && (
            <p className="mt-3 text-soft">
              No income in {when}
              {current && " yet"}.
            </p>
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
                  <SourceRow
                    key={`${when}|${s.name}`}
                    {...s}
                    href={search(s.name)}
                    open={month !== null && s.payments.length > 1}
                  />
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

        {month && chart}
      </div>
    </>
  );
}

function MonthChart({
  months,
  selected,
}: {
  months: { month: string; pay: number; other: number }[];
  selected: string | null;
}) {
  const peak = Math.max(...months.map((m) => m.pay + m.other), 1);
  const mixed =
    months.some((m) => m.pay > 0) && months.some((m) => m.other > 0);
  return (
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
        {months.map((m) => (
          <li key={m.month} className="min-w-0 flex-1">
            <Link
              href={`/income?month=${m.month}`}
              aria-current={m.month === selected ? "true" : undefined}
              aria-label={`${formatMonth(m.month)}: ${formatWhole(m.pay)} in paychecks, ${formatWhole(m.other)} from everything else`}
              title={`${formatMonth(m.month)}: ${formatCents(m.pay)} in paychecks, ${formatCents(m.other)} from everything else`}
              className="group block rounded-t-lg text-center text-[10px] tabular-nums hover:bg-raised sm:text-xs"
            >
              <span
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
              <span className="mt-1 inline-block rounded px-1 py-0.5 group-aria-[current=true]:bg-fill group-aria-[current=true]:font-bold group-aria-[current=true]:text-on-fill">
                {formatMonthShort(m.month)}
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

function SourceRow({
  name,
  cents,
  typical,
  payments,
  href,
  open,
}: Source & { href: string; open: boolean }) {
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
      <details className="group" open={open}>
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
                {formatTxnDate(p.date)}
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
              href={href}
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

function Step(props: { href: string; label: string; sign: string }) {
  return (
    <Link
      href={props.href}
      aria-label={props.label}
      className="grid size-11 place-items-center rounded-lg text-xl hover:bg-black/10"
    >
      {props.sign}
    </Link>
  );
}

function PeriodLink(props: {
  href: string;
  current: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={props.href}
      aria-current={props.current ? "true" : undefined}
      className="flex min-h-11 items-center decoration-2 underline-offset-6 hover:underline aria-[current=true]:font-bold aria-[current=true]:underline"
    >
      {props.children}
    </Link>
  );
}

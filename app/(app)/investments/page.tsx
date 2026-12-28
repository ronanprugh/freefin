import { ChevronDown } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BalanceChart } from "@/components/balance-chart";
import {
  formatDay,
  formatMonth,
  formatMonthShort,
  formatTxnDate,
} from "@/lib/dates";
import type { Payment } from "@/lib/investments";
import { formatCents, formatSigned, formatWhole } from "@/lib/money";
import { estimateNote } from "@/lib/net-worth";
import { requireUser } from "@/lib/server/auth";
import { loadInvestments } from "@/lib/server/queries";

export const metadata: Metadata = { title: "Investments" };
const SHOWN = 6;
/** Tallest a month's bars may be, both directions together. */
const CHART = 150;

const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const short = (cents: number) => `$${compact.format(cents / 100)}`;

export default async function InvestmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string | string[] }>;
}) {
  await requireUser();
  const { year: asked } = await searchParams;
  const data = await loadInvestments(asked);
  if (!data)
    return (
      <div className="page">
        <h1>Investments</h1>
        <p className="mt-2 mb-6 max-w-prose">
          No investment activity yet. Upload a file that includes an investment
          account. If the app took it for a bank account, change that in
          Settings.
        </p>
        <Link className="button" href="/settings">
          Check your accounts
        </Link>
      </div>
    );

  const { held, value, history, view: v, year, before, after, current } = data;
  const net = v.added - v.taken;
  const top = Math.max(...v.months.map((m) => m.added));
  const bottom = Math.max(...v.months.map((m) => m.taken));
  const scale = CHART / Math.max(top + bottom, 1);
  const most = Math.max(...v.bought.map((b) => b.cents), 1);
  const total = (list: { cents: number }[]) =>
    list.reduce((n, x) => n + x.cents, 0);
  const rest = v.bought.slice(SHOWN);

  return (
    <>
      <section className="bg-band text-band-ink">
        <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8">
          <div className="flex min-h-11 items-center justify-between gap-2">
            <h1 className="!text-xl">
              Investments in {year}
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
                {formatWhole(Math.abs(net))}
              </p>
              <p className="mt-1">
                {net < 0 ? "taken out" : "added"}
                {net < 0 &&
                  v.added > 0 &&
                  `, after ${formatWhole(v.added)} added`}
                {net >= 0 &&
                  v.taken > 0 &&
                  `, after ${formatWhole(v.taken)} taken out`}
              </p>
            </div>
            <Figure cents={v.income} label="dividends and interest" />
            <Figure cents={v.fees} label="fees" />
          </div>
        </div>
      </section>

      <div className="page grid gap-10">
        {value !== null && (
          <section>
            <h2>Value now</h2>
            <p className="mt-1 mb-4 text-4xl font-bold tracking-tight tabular-nums">
              {formatWhole(value)}
            </p>
            <BalanceChart
              points={history}
              label="Investment value"
              note={estimateNote(held)}
            />
          </section>
        )}

        {top + bottom > 0 && (
          <section>
            <h2>Money in and out</h2>
            <p className="mt-1 flex flex-wrap gap-x-5 text-sm text-soft">
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="size-2.5 rounded-xs bg-bar" />
                Added {formatWhole(v.added)}
              </span>
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="size-2.5 rounded-xs bg-soft" />
                Taken out {formatWhole(v.taken)}
              </span>
            </p>
            <ol className="mt-4 flex">
              {v.months.map((m) => (
                <li
                  key={m.month}
                  className="min-w-0 flex-1 text-center text-[10px] tabular-nums sm:text-xs"
                  title={`${formatMonth(m.month)}: ${formatCents(m.added)} added, ${formatCents(m.taken)} taken out`}
                >
                  <span className="sr-only">
                    {formatMonth(m.month)}: {formatWhole(m.added)} added,{" "}
                    {formatWhole(m.taken)} taken out
                  </span>
                  <span
                    aria-hidden
                    className="flex flex-col items-center justify-end gap-0.5"
                    style={{ height: top * scale + 20 }}
                  >
                    {m.added > 0 && short(m.added)}
                    <span
                      className="w-3/4 max-w-6 rounded-t bg-bar"
                      style={{ height: m.added * scale }}
                    />
                  </span>
                  <span
                    aria-hidden
                    className="flex flex-col items-center gap-0.5 border-t border-soft"
                    style={{ height: bottom ? bottom * scale + 20 : 4 }}
                  >
                    <span
                      className="w-3/4 max-w-6 rounded-b bg-soft"
                      style={{ height: m.taken * scale }}
                    />
                    {m.taken > 0 && short(m.taken)}
                  </span>
                  <span aria-hidden>{formatMonthShort(m.month)}</span>
                </li>
              ))}
            </ol>
          </section>
        )}

        <section>
          <h2>Dividends and interest</h2>
          {v.payouts.length === 0 ? (
            <p className="mt-3 text-soft">None in {year}.</p>
          ) : (
            <>
              {v.reinvested > 0 && (
                <p className="mt-1 text-soft">
                  {formatCents(v.reinvested)} of {formatCents(v.income)} was
                  reinvested.
                </p>
              )}
              <ul className="mt-2 divide-y divide-line">
                {v.payouts.map((m) => (
                  <li key={m.month}>
                    <details className="group">
                      <summary className="-mx-2 flex min-h-12 list-none items-center gap-3 rounded-lg px-2 font-semibold hover:bg-raised [&::-webkit-details-marker]:hidden">
                        <ChevronDown
                          aria-hidden
                          className="size-4 shrink-0 -rotate-90 text-soft transition-transform group-open:rotate-0 motion-reduce:transition-none"
                        />
                        <span className="flex-1">{formatMonth(m.month)}</span>
                        <span className="tabular-nums">
                          {formatCents(m.cents)}
                        </span>
                      </summary>
                      <ul className="pb-3 pl-7">
                        {m.payments.map((p) => (
                          <li
                            key={`${p.name}|${p.account}`}
                            className="flex items-start justify-between gap-4 py-2"
                          >
                            <span className="min-w-0">
                              <span className="block break-words">
                                {p.name}
                              </span>
                              <span className="block text-sm break-words text-soft">
                                {describe(p)}
                              </span>
                            </span>
                            <span className="tabular-nums">
                              {formatCents(p.cents)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <div className="grid gap-10 sm:grid-cols-2">
          <section className="min-w-0">
            <h2>What you bought</h2>
            <p className="mt-1 text-soft">
              {formatWhole(total(v.bought))} bought and{" "}
              {formatWhole(total(v.sold))} sold, not counting reinvestments.
            </p>
            <ul className="mt-2">
              {v.bought.slice(0, SHOWN).map((b) => (
                <Bought key={b.name} {...b} most={most} />
              ))}
            </ul>
            {rest.length > 0 && (
              <details>
                <summary className="flex min-h-11 items-center font-semibold underline underline-offset-4">
                  {rest.length} more, {formatWhole(total(rest))}
                </summary>
                <ul>
                  {rest.map((b) => (
                    <Bought key={b.name} {...b} most={most} />
                  ))}
                </ul>
              </details>
            )}
          </section>
          <div className="grid min-w-0 content-start gap-10">
            <section>
              <h2>Accounts</h2>
              <ul className="mt-2 divide-y divide-line">
                {v.accounts.map((a) => {
                  const account = held.find((h) => h.name === a.name)!;
                  const balance = account.balances.at(-1);
                  return (
                    <li key={a.name}>
                      <Link
                        href={`/accounts/${account.id}`}
                        className="-mx-2 flex items-start justify-between gap-4 rounded-lg px-2 py-2.5 hover:bg-raised"
                      >
                        <span className="min-w-0">
                          <span className="block font-semibold break-words">
                            {a.name}
                          </span>
                          <span className="block text-sm text-soft">
                            {formatWhole(a.added)} in, {formatWhole(a.taken)}{" "}
                            out
                          </span>
                          <span className="block text-sm text-soft">
                            {formatWhole(a.income)} income,{" "}
                            {formatWhole(a.fees)} fees
                          </span>
                        </span>
                        <span className="shrink-0 text-right tabular-nums">
                          <span
                            className={
                              balance
                                ? "block font-semibold"
                                : "block text-soft"
                            }
                          >
                            {balance
                              ? formatWhole(balance.cents)
                              : "No balance"}
                          </span>
                          {balance && !account.live && (
                            <span className="block text-sm text-soft">
                              as of {formatDay(balance.day)}
                            </span>
                          )}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
            <section>
              <h2>Recent activity</h2>
              <ul className="mt-2 divide-y divide-line">
                {v.recent.map((r) => (
                  <li
                    key={r.key}
                    className="flex items-start justify-between gap-4 py-2.5"
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold break-words">
                        {r.name}
                      </span>
                      <span className="block text-sm break-words text-soft">
                        {[formatTxnDate(r.date), r.what, r.account]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <span className="font-semibold tabular-nums">
                      {formatSigned(r.cents)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      </div>
    </>
  );
}

function describe(p: Payment): string {
  const days =
    p.first === p.last
      ? formatDay(p.first)
      : `${formatDay(p.first)} to ${formatDay(p.last)}`;
  return [
    days,
    p.count > 1 && `${p.count} payments`,
    p.reinvested && "Reinvested",
    p.account,
  ]
    .filter(Boolean)
    .join(" · ");
}

function Figure({ cents, label }: { cents: number; label: string }) {
  return (
    <p>
      <span className="block text-2xl font-bold tabular-nums">
        {formatWhole(cents)}
      </span>
      {label}
    </p>
  );
}

function Bought(props: { name: string; cents: number; most: number }) {
  return (
    <li className="py-2">
      <span className="flex justify-between gap-4">
        <span className="min-w-0 break-words">{props.name}</span>
        <span className="font-semibold tabular-nums">
          {formatCents(props.cents)}
        </span>
      </span>
      <span
        className="mt-1.5 block h-2 rounded-r bg-bar"
        style={{ width: `${Math.max((props.cents / props.most) * 100, 0.5)}%` }}
      />
    </li>
  );
}

function YearLink(props: { year: string; label: string; sign: string }) {
  return (
    <Link
      href={`/investments?year=${props.year}`}
      aria-label={props.label}
      className="grid size-11 place-items-center rounded-lg text-xl hover:bg-black/10"
    >
      {props.sign}
    </Link>
  );
}

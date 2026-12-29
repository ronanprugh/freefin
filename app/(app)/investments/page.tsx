import { ChevronDown, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BalanceChart } from "@/components/balance-chart";
import { BankLogo } from "@/components/bank-logo";
import { HoldingList } from "@/components/holding-list";
import {
  formatDay,
  formatMonth,
  formatMonthShort,
  formatTxnDate,
} from "@/lib/dates";
import { combine } from "@/lib/holdings";
import type { Payment } from "@/lib/investments";
import { formatCents, formatSigned, formatWhole } from "@/lib/money";
import { estimateNote } from "@/lib/net-worth";
import { requireUser } from "@/lib/server/auth";
import { loadHoldings, loadInvestments } from "@/lib/server/queries";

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
  const [data, holdings] = await Promise.all([
    loadInvestments(asked),
    loadHoldings(),
  ]);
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
  const worth = (a: (typeof held)[number]) =>
    a.balances.at(-1)?.cents ?? -Infinity;
  const byValue = held.toSorted((a, b) => (worth(b) > worth(a) ? 1 : -1));
  const total = (list: { cents: number }[]) =>
    list.reduce((n, x) => n + x.cents, 0);
  const rest = v.bought.slice(SHOWN);

  return (
    <>
      <section className="hero">
        <div className="px-4 py-4 sm:px-6">
          <h1 className="!text-xl">Investments</h1>
          {value === null ? (
            <p className="mt-2 max-w-prose">
              Balances and holdings come with each bank sync. Link your
              investment bank in{" "}
              <Link
                className="font-semibold underline underline-offset-4"
                href="/settings#banks"
              >
                Settings
              </Link>
              .
            </p>
          ) : (
            <>
              <p className="mt-1 text-4xl font-bold tracking-tight tabular-nums">
                {formatWhole(value)}
              </p>
            </>
          )}
        </div>
      </section>

      <div className="page grid gap-6 !pt-5">
        <section className="card">
          <div className="card-head">
            <h2 className="!text-base">Accounts</h2>
            {value !== null && (
              <p className="font-bold tabular-nums">{formatCents(value)}</p>
            )}
          </div>
          <ul className="divide-y divide-line">
            {byValue.map((a) => {
              const balance = a.balances.at(-1);
              const count = holdings.filter((h) => h.accountId === a.id).length;
              return (
                <li key={a.id}>
                  <Link
                    href={`/accounts/${a.id}`}
                    className="flex min-h-13 items-center gap-3 px-3 py-1.5 leading-tight hover:bg-raised"
                  >
                    {a.logo && a.bank && (
                      <BankLogo link={a.logo} bank={a.bank} />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold break-words">
                        {a.name}
                      </span>
                      <span className="block text-sm text-soft">
                        {[
                          !a.logo && (a.bank ?? "CSV uploads"),
                          a.mask && `****${a.mask}`,
                          count > 0 &&
                            `${count} holding${count === 1 ? "" : "s"}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <span className="shrink-0 text-right tabular-nums">
                      <span
                        className={
                          balance ? "block font-semibold" : "block text-soft"
                        }
                      >
                        {balance ? formatCents(balance.cents) : "No balance"}
                      </span>
                      {balance && !a.live && (
                        <span className="block text-sm text-soft">
                          as of {formatDay(balance.day)}
                        </span>
                      )}
                    </span>
                    <ChevronRight
                      aria-hidden
                      className="size-4 shrink-0 text-soft"
                    />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        <HoldingList
          title={held.length > 1 ? "All holdings" : "Holdings"}
          list={combine(holdings)}
          none="They come with the next sync, for banks that share them."
          first={8}
        />
      </div>

      <div className="page grid gap-10 !pt-4">
        {value !== null && (
          <section>
            <h2 className="mb-3">Value over time</h2>
            <BalanceChart
              points={history}
              label="Investment value"
              note={estimateNote(held)}
            />
          </section>
        )}

        <section>
          <div className="flex min-h-11 items-center justify-between gap-2">
            <h2>
              {year}
              {current && " so far"}
            </h2>
            <div className="flex gap-1">
              {before && (
                <YearLink year={before} label="Previous year" sign="←" />
              )}
              {after && <YearLink year={after} label="Next year" sign="→" />}
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-12 gap-y-4">
            <Figure
              cents={Math.abs(net)}
              label={net < 0 ? "taken out" : "added"}
            />
            <Figure cents={v.income} label="dividends and interest" />
            <Figure cents={v.fees} label="fees" />
          </div>
        </section>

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
              <h2>By account</h2>
              <ul className="mt-2 divide-y divide-line">
                {v.accounts.map((a) => (
                  <li key={a.name} className="py-2.5">
                    <span className="block font-semibold break-words">
                      {a.name}
                    </span>
                    <span className="block text-sm text-soft">
                      {formatWhole(a.added)} in, {formatWhole(a.taken)} out,{" "}
                      {formatWhole(a.income)} income, {formatWhole(a.fees)} fees
                    </span>
                  </li>
                ))}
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
      scroll={false}
      aria-label={props.label}
      className="grid size-11 place-items-center rounded-lg text-xl hover:bg-raised"
    >
      {props.sign}
    </Link>
  );
}

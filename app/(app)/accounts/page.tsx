import type { Metadata } from "next";
import Link from "next/link";
import { BalanceChart } from "@/components/balance-chart";
import { BankLogo } from "@/components/bank-logo";
import { formatDay } from "@/lib/dates";
import { formatCents, formatWhole } from "@/lib/money";
import { GROUPS, groupOf, totalByDay, totalNow } from "@/lib/net-worth";
import { requireUser } from "@/lib/server/auth";
import {
  currentDay,
  loadBalances,
  type AccountBalance,
} from "@/lib/server/queries";

export const metadata: Metadata = { title: "Accounts" };

/** Set in globals.css. */
const TINTS: Record<(typeof GROUPS)[number], string> = {
  Checking: "var(--checking)",
  Savings: "var(--savings)",
  Investments: "var(--investments)",
  "Cards and loans": "var(--owed)",
};

export default async function AccountsPage() {
  await requireUser();
  const accounts = await loadBalances();
  const today = currentDay();
  const net = totalNow(accounts);
  const counted = accounts.filter((a) => a.live && a.balances.length);
  const rest = accounts.filter((a) => !counted.includes(a));
  const owed = totalNow(counted.filter((a) => a.owed));

  return (
    <>
      <section className="bg-band text-band-ink">
        <div className="page !py-4">
          <h1 className="!text-xl">Net worth</h1>
          {net === null ? (
            <p className="mt-2 max-w-prose">
              Balances come with each bank sync. Link a bank, or press Sync now
              on one you already linked, in{" "}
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
                {formatWhole(net)}
              </p>
              {owed !== null && (
                <p className="text-sm">
                  {formatWhole(net - owed)} in accounts, {formatWhole(-owed)}{" "}
                  owed
                </p>
              )}
              <div className="mt-3">
                <BalanceChart
                  points={totalByDay(accounts)}
                  label="Net worth"
                  investments={accounts.some((a) => a.kind === "investment")}
                />
              </div>
            </>
          )}
        </div>
      </section>
      <div className="page grid gap-4 !pt-4">
        {GROUPS.map((title) => (
          <Group
            key={title}
            title={title}
            tint={TINTS[title]}
            list={counted.filter((a) => groupOf(a) === title)}
            today={today}
          />
        ))}
        <Group title="Not in net worth" list={rest} today={today} />
      </div>
    </>
  );
}

function Group({
  title,
  tint,
  list,
  today,
}: {
  title: string;
  tint?: string;
  list: AccountBalance[];
  today: string;
}) {
  if (!list.length) return null;
  const total = totalNow(list);
  return (
    <section
      className="card border-l-4"
      style={
        tint
          ? ({ "--tint": tint, borderLeftColor: tint } as React.CSSProperties)
          : undefined
      }
    >
      <div className="card-head">
        <h2 className="!text-base">{title}</h2>
        {total !== null && (
          <p className="font-bold tabular-nums">{formatCents(total)}</p>
        )}
      </div>
      <ul className="divide-y divide-line">
        {list.map((a) => {
          const last = a.balances.at(-1);
          return (
            <li key={a.id}>
              <Link
                href={`/accounts/${a.id}`}
                className="flex min-h-11 items-center justify-between gap-3 px-3 py-0.5 leading-tight hover:bg-raised sm:min-h-10"
              >
                {a.logo && a.bank && <BankLogo link={a.logo} bank={a.bank} />}
                <span className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-3">
                  <span className="block font-semibold break-words">
                    {a.name}
                  </span>
                  <span className="block text-xs break-words text-soft sm:text-sm">
                    {[
                      !a.logo && (a.bank ?? "CSV uploads"),
                      a.mask && `****${a.mask}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 text-right tabular-nums sm:flex sm:flex-row-reverse sm:items-baseline sm:gap-3">
                  <span
                    className={last ? "block font-semibold" : "block text-soft"}
                  >
                    {last ? formatCents(last.cents) : "No balance"}
                  </span>
                  {last && last.day !== today && (
                    <span className="block text-xs text-soft sm:text-sm">
                      as of {formatDay(last.day)}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

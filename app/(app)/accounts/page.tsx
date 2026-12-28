import type { Metadata } from "next";
import Link from "next/link";
import { BalanceChart } from "@/components/balance-chart";
import { formatDay } from "@/lib/dates";
import { formatCents, formatWhole } from "@/lib/money";
import { totalByDay, totalNow } from "@/lib/net-worth";
import { requireUser } from "@/lib/server/auth";
import {
  currentDay,
  loadBalances,
  type AccountBalance,
} from "@/lib/server/queries";

export const metadata: Metadata = { title: "Accounts" };

const GROUPS: [string, (a: AccountBalance) => boolean][] = [
  ["Cash", (a) => !a.owed && a.kind === "bank"],
  ["Investments", (a) => !a.owed && a.kind === "investment"],
  ["Cards and loans", (a) => a.owed],
];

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
        <div className="page">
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
              <p className="mt-2 text-5xl font-bold tracking-tight tabular-nums">
                {formatWhole(net)}
              </p>
              {owed !== null && (
                <p className="mt-1">
                  {formatWhole(net - owed)} in accounts, {formatWhole(-owed)}{" "}
                  owed
                </p>
              )}
              <div className="mt-6">
                <BalanceChart points={totalByDay(accounts)} label="Net worth" />
              </div>
            </>
          )}
        </div>
      </section>
      <div className="page grid gap-8">
        {GROUPS.map(([title, fits]) => (
          <Group
            key={title}
            title={title}
            list={counted.filter(fits)}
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
  list,
  today,
}: {
  title: string;
  list: AccountBalance[];
  today: string;
}) {
  if (!list.length) return null;
  const total = totalNow(list);
  return (
    <section>
      <div className="flex items-baseline justify-between gap-4">
        <h2>{title}</h2>
        {total !== null && (
          <p className="font-bold tabular-nums">{formatCents(total)}</p>
        )}
      </div>
      <ul className="mt-2 divide-y divide-line">
        {list.map((a) => {
          const last = a.balances.at(-1);
          return (
            <li key={a.id}>
              <Link
                href={`/accounts/${a.id}`}
                className="-mx-2 flex min-h-14 items-center justify-between gap-4 rounded-lg px-2 py-2.5 hover:bg-raised"
              >
                <span className="min-w-0">
                  <span className="block font-semibold break-words">
                    {a.name}
                  </span>
                  <span className="block text-sm break-words text-soft">
                    {[a.bank ?? "CSV uploads", a.mask && `ending in ${a.mask}`]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 text-right tabular-nums">
                  <span
                    className={last ? "block font-semibold" : "block text-soft"}
                  >
                    {last ? formatCents(last.cents) : "No balance"}
                  </span>
                  {last && last.day !== today && (
                    <span className="block text-sm text-soft">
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

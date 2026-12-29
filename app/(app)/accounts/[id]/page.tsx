import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BalanceChart } from "@/components/balance-chart";
import { BankLogo } from "@/components/bank-logo";
import { HoldingList } from "@/components/holding-list";
import { pageOf, Pages } from "@/components/pages";
import { TxnList } from "@/components/txn-list";
import { formatDate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { estimateNote } from "@/lib/net-worth";
import { requireUser } from "@/lib/server/auth";
import {
  loadBalances,
  loadCategories,
  loadHoldings,
  loadTxns,
} from "@/lib/server/queries";

export const metadata: Metadata = { title: "Account" };

export default async function AccountPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  await requireUser();
  const { id } = await params;
  const [accounts, txns, categories, holdings, asked] = await Promise.all([
    loadBalances(),
    loadTxns({ accountId: id }),
    loadCategories(),
    loadHoldings(id),
    searchParams,
  ]);
  const account = accounts.find((a) => a.id === id);
  if (!account) notFound();
  const last = account.balances.at(-1);
  const { page, pages, items } = pageOf(txns, asked.page);

  return (
    <>
      <section className="hero">
        <div className="px-4 py-3 sm:px-6">
          <Link
            href="/accounts"
            className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
          >
            All accounts
          </Link>
          <div className="mt-1 flex items-center gap-2">
            {account.logo && account.bank && (
              <BankLogo link={account.logo} bank={account.bank} />
            )}
            <h1 className="min-w-0 !text-xl break-words">{account.name}</h1>
          </div>
          <p className="text-sm break-words">
            {[
              account.nickname && account.original,
              !account.logo && (account.bank ?? "CSV uploads"),
              account.mask && `****${account.mask}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {last ? (
            <>
              <p className="mt-1 text-4xl font-bold tracking-tight tabular-nums">
                {formatCents(last.cents)}
              </p>
              <p className="text-sm">
                {account.owed && last.cents < 0 && "Owed as of "}
                {!(account.owed && last.cents < 0) && "Balance as of "}
                {formatDate(last.day)}
                {!account.live && ". It no longer syncs."}
              </p>
              <div className="mt-3">
                <BalanceChart
                  points={account.balances}
                  label="Balance"
                  note={estimateNote([account])}
                />
              </div>
            </>
          ) : (
            <p className="mt-3">
              {account.live
                ? "Its balance comes with the next sync."
                : "Only accounts that sync through Plaid have a balance."}
            </p>
          )}
        </div>
      </section>
      <div className="page grid gap-6 !pt-5">
        {account.kind === "investment" && page === 1 && (
          <HoldingList
            title="Holdings"
            list={holdings}
            none={
              account.live
                ? "They come with the next sync, if the bank shares them."
                : "Only accounts that sync through Plaid show holdings."
            }
          />
        )}
        <section>
          <h2>Transactions</h2>
          {txns.length ? (
            <TxnList
              key={page}
              txns={items}
              total={txns.length}
              categories={categories}
            />
          ) : (
            <p className="mt-3 text-soft">None yet.</p>
          )}
          <Pages
            page={page}
            pages={pages}
            link={(n) => `/accounts/${account.id}?page=${n}`}
          />
        </section>
      </div>
    </>
  );
}

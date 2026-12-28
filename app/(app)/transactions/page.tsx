import type { Metadata } from "next";
import Link from "next/link";
import { CategoryFilter } from "@/components/category-select";
import { TxnList } from "@/components/txn-list";
import { addMonths, formatMonth, isMonth } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { requireUser } from "@/lib/server/auth";
import {
  currentDay,
  loadAccounts,
  loadCategories,
  loadTxns,
} from "@/lib/server/queries";

export const metadata: Metadata = { title: "Transactions" };
const PAGE = 100;

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser();
  const raw = await searchParams;
  const get = (k: string) => {
    const v = raw[k];
    return typeof v === "string" ? v.trim() : "";
  };
  const month = isMonth(get("month")) ? get("month") : "";
  const [q, category, account] = [get("q"), get("category"), get("account")];

  const [txns, categories, accounts] = await Promise.all([
    loadTxns(
      month ? { from: `${month}-01`, before: `${addMonths(month, 1)}-01` } : {},
    ),
    loadCategories(),
    loadAccounts(),
  ]);
  const text = q.toLowerCase();
  const found = txns.filter(
    (t) =>
      (!category ||
        (t.splits.length
          ? t.splits.some((s) => s.categoryId === category)
          : t.categoryId === category)) &&
      (!account || t.account === account) &&
      (!text ||
        `${t.label} ${t.description} ${t.note ?? ""} ${formatCents(Math.abs(t.amountCents))}`
          .toLowerCase()
          .includes(text)),
  );
  const pages = Math.max(1, Math.ceil(found.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number.parseInt(get("page")) || 1));
  const filters = Object.entries({ q, month, category, account }).filter(
    ([, v]) => v,
  );
  const link = (n: number) =>
    `/transactions?${new URLSearchParams([...filters, ["page", String(n)]])}`;
  const now = currentDay().slice(0, 7);
  const months = Array.from({ length: 24 }, (_, i) => addMonths(now, -i));

  return (
    <div className="page">
      <h1>Transactions</h1>
      <form
        key={JSON.stringify(filters)}
        className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        <Field label="Search" className="col-span-2 sm:col-span-4">
          <input
            className="field"
            type="search"
            name="q"
            defaultValue={q}
            placeholder="Merchant, note or amount"
          />
        </Field>
        <Field label="Month">
          <select className="field" name="month" defaultValue={month}>
            <option value="">All months</option>
            {month && !months.includes(month) && (
              <option value={month}>{formatMonth(month)}</option>
            )}
            {months.map((m) => (
              <option key={m} value={m}>
                {formatMonth(m)}
              </option>
            ))}
          </select>
        </Field>
        <div className="min-w-0">
          <label className="label" htmlFor="category-filter">
            Category
          </label>
          <CategoryFilter
            id="category-filter"
            categories={categories}
            value={category}
          />
        </div>
        <Field label="Account">
          <select className="field" name="account" defaultValue={account}>
            <option value="">All accounts</option>
            {accounts.map((a) => (
              <option key={a.id}>{a.name}</option>
            ))}
          </select>
        </Field>
        <div className="flex items-end gap-2">
          <button className="button flex-1">Apply</button>
          {filters.length > 0 && (
            <Link className="button-quiet" href="/transactions">
              Clear
            </Link>
          )}
        </div>
      </form>

      <TxnList
        key={`${page}:${JSON.stringify(filters)}`}
        txns={found.slice((page - 1) * PAGE, page * PAGE)}
        total={found.length}
        categories={categories}
      />

      {pages > 1 && (
        <nav
          aria-label="Pages"
          className="mt-6 flex items-center justify-between"
        >
          {page > 1 ? (
            <Link className="button-quiet" href={link(page - 1)}>
              Newer
            </Link>
          ) : (
            <span />
          )}
          <span className="text-soft">
            Page {page} of {pages}
          </span>
          {page < pages ? (
            <Link className="button-quiet" href={link(page + 1)}>
              Older
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}

function Field(props: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={props.className}>
      <span className="label">{props.label}</span>
      {props.children}
    </label>
  );
}

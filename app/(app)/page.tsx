import Link from "next/link";
import { Breakdown } from "@/components/breakdown";
import { LineChart } from "@/components/line-chart";
import { pageOf, Pages } from "@/components/pages";
import { Slides } from "@/components/slides";
import { TxnFilters } from "@/components/txn-filters";
import { TxnList } from "@/components/txn-list";
import { addMonths, formatMonth, formatMonthShort, isMonth } from "@/lib/dates";
import { formatCents, formatWhole } from "@/lib/money";
import { requireUser } from "@/lib/server/auth";
import {
  currentDay,
  latestMonth,
  loadAccounts,
  loadCategories,
  loadShell,
  loadSpending,
  loadTxns,
} from "@/lib/server/queries";

export default async function SpendingPage({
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
  const asked = get("month");
  const newest = await latestMonth();
  if (!newest)
    return (
      <div className="page">
        <h1>Nothing here yet</h1>
        <p className="mt-2 mb-6 max-w-prose">
          Upload a CSV file from your bank. The app sorts what it can, then asks
          you about the rest.
        </p>
        <Link className="button" href="/import">
          Upload a CSV
        </Link>
      </div>
    );

  const now = currentDay().slice(0, 7);
  // Before this month's first upload, last month is the useful one to see.
  const month = isMonth(asked) ? asked : newest < now ? newest : now;
  // An old link to Transactions has an empty month for all of them.
  const every = asked === "all" || raw.month === "";
  const [q, category, account] = [get("q"), get("category"), get("account")];
  const [spending, everything, categories, accounts, { review }] =
    await Promise.all([
      loadSpending(month),
      every ? loadTxns() : null,
      loadCategories(),
      loadAccounts(),
      loadShell(),
    ]);
  const { summary: s, invested, inMonth } = spending;
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const peak = Math.max(...s.trend.map((t) => t.spent), 1);
  const before = addMonths(month, -1);
  const gap = s.difference;

  const text = q.toLowerCase();
  const found = (everything ?? spending.txns).filter(
    (t) =>
      (!category ||
        (t.splits.length
          ? t.splits.some((p) => p.categoryId === category)
          : t.categoryId === category)) &&
      (!account || t.account === account) &&
      (!text ||
        `${t.label} ${t.description} ${t.note ?? ""} ${formatCents(Math.abs(t.amountCents))}`
          .toLowerCase()
          .includes(text)),
  );
  const { page, pages, items } = pageOf(found, get("page"));
  const filters = { q, month: every ? "all" : month, category, account };
  const link = (change: Partial<typeof filters> & { page?: string }) =>
    `/?${new URLSearchParams(
      Object.entries({ ...filters, ...change }).filter(([, v]) => v),
    )}`;
  const list = (change: Parameters<typeof link>[0]) =>
    `${link(change)}#transactions`;

  const total = (
    <div className="grid gap-6 sm:grid-cols-[2fr_3fr] sm:gap-10">
      <div>
        <p className="text-5xl font-bold tracking-tight tabular-nums">
          {formatWhole(s.spent)}
        </p>
        <p className="mt-1">
          spent
          {gap !== null &&
            (gap === 0
              ? `, the same as ${formatMonthShort(before)}`
              : `, ${formatWhole(Math.abs(gap))} ${gap > 0 ? "more" : "less"} than ${inMonth ? "this point in " : ""}${formatMonthShort(before)}`)}
        </p>
        <p className="mt-4 font-semibold tabular-nums">
          <Link
            href={`/income?month=${month}`}
            className="underline underline-offset-4"
          >
            {formatWhole(s.earned)} income
          </Link>
        </p>
        {invested.added !== 0 && (
          <p className="mt-1 tabular-nums">
            <Link
              href={`/investments?year=${month.slice(0, 4)}`}
              className="underline underline-offset-4"
            >
              {formatWhole(Math.abs(invested.added))}{" "}
              {invested.added > 0
                ? "moved into investments"
                : "taken out of investments"}
            </Link>
          </p>
        )}
        {invested.earned >= 100 && (
          <p className="mt-1 tabular-nums">
            {formatWhole(invested.earned)} investment income
          </p>
        )}
      </div>
      <LineChart
        line={s.line}
        previous={s.previousLine}
        names={[formatMonthShort(month), formatMonthShort(before)]}
      />
    </div>
  );

  const breakdown = (
    <Breakdown
      spent={s.spent}
      categories={s.categories.map((c) => ({
        ...c,
        name: names.get(c.key) ?? "Other",
        current: c.key === category && !every,
        href: list({ month, category: c.key, q: "", account: "" }),
      }))}
    />
  );

  const months = (
    <div className="grid gap-8 sm:grid-cols-2 sm:gap-10">
      <ol className="flex h-44 gap-2" aria-label="Spent in each month">
        {s.trend.map((t) => (
          <li key={t.month} className="flex-1">
            <Link
              href={link({ month: t.month })}
              aria-label={`${formatMonth(t.month)}: ${formatWhole(t.spent)}`}
              className="flex h-full flex-col items-center justify-end gap-1 rounded-lg text-xs tabular-nums hover:bg-black/5"
            >
              {formatWhole(t.spent)}
              <span
                className={`w-full max-w-10 rounded-t ${t.month === month ? "bg-fill" : "bg-bar"}`}
                style={{ height: `${Math.max((t.spent / peak) * 70, 1)}%` }}
              />
              <span className="text-sm">{formatMonthShort(t.month)}</span>
            </Link>
          </li>
        ))}
      </ol>
      <section>
        <h2 className="!text-base">Top merchants</h2>
        <ol className="mt-1">
          {s.merchants.map((m) => (
            <li key={m.key}>
              <Link
                href={list({ month, q: m.key, category: "", account: "" })}
                className="-mx-2 flex min-h-9 items-center justify-between gap-4 rounded-lg px-2 text-sm hover:bg-black/5"
              >
                <span className="truncate">{m.key}</span>
                <span className="font-semibold tabular-nums">
                  {formatCents(m.cents)}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );

  return (
    <>
      <section className="hero">
        <div className="flex items-center justify-between gap-2 px-4 pt-3 sm:px-6">
          <h1 className="!text-xl">{formatMonth(month)}</h1>
          <div className="flex gap-1">
            <MonthLink
              href={link({ month: before })}
              label="Previous month"
              sign="←"
            />
            {month < now && (
              <MonthLink
                href={link({ month: addMonths(month, 1) })}
                label="Next month"
                sign="→"
              />
            )}
          </div>
        </div>
        <Slides
          slides={[
            { name: "Total", content: total },
            { name: "By category", content: breakdown },
            { name: "Six months", content: months },
          ]}
        />
      </section>

      <div className="page">
        {review > 0 && (
          <Link
            href="/review"
            className="mb-8 flex min-h-14 items-center justify-between gap-4 rounded-xl bg-ask-ground px-4 py-3 font-semibold text-ask"
          >
            <span>
              {review}{" "}
              {review === 1 ? "transaction needs" : "transactions need"} your
              answer
            </span>
            <span aria-hidden>→</span>
          </Link>
        )}

        <section id="transactions" className="scroll-mt-4">
          <h2>Transactions</h2>
          <TxnFilters
            filters={filters}
            now={now}
            categories={categories}
            accounts={accounts}
            clear={
              q || category || account || every
                ? `/?month=${month}#transactions`
                : null
            }
          />
          <TxnList
            key={`${page}:${JSON.stringify(filters)}`}
            txns={items}
            total={found.length}
            categories={categories}
          />
          <Pages
            page={page}
            pages={pages}
            link={(n) => list({ page: String(n) })}
          />
        </section>
      </div>
    </>
  );
}

function MonthLink(props: { href: string; label: string; sign: string }) {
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

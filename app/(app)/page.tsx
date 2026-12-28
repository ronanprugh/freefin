import Link from "next/link";
import { CategoryIcon } from "@/components/category-icon";
import { LineChart } from "@/components/line-chart";
import { categoryColor } from "@/lib/category-color";
import { addMonths, formatMonth, formatMonthShort, isMonth } from "@/lib/dates";
import { formatCents, formatWhole } from "@/lib/money";
import { requireUser } from "@/lib/server/auth";
import {
  currentDay,
  latestMonth,
  loadCategories,
  loadShell,
  loadSpending,
} from "@/lib/server/queries";

export default async function SpendingPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  await requireUser();
  const { month: asked } = await searchParams;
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
  const [{ summary: s, invested, inMonth }, categories, { review }] =
    await Promise.all([loadSpending(month), loadCategories(), loadShell()]);
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const largest = Math.max(...s.categories.map((c) => c.cents), 1);
  const peak = Math.max(...s.trend.map((t) => t.spent), 1);
  const before = addMonths(month, -1);
  const gap = s.difference;

  return (
    <>
      <section className="bg-band text-band-ink">
        <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8">
          <div className="flex items-center justify-between gap-2">
            <h1 className="!text-xl">{formatMonth(month)}</h1>
            <div className="flex gap-1">
              <MonthLink month={before} label="Previous month" sign="←" />
              {month < now && (
                <MonthLink
                  month={addMonths(month, 1)}
                  label="Next month"
                  sign="→"
                />
              )}
            </div>
          </div>
          <div className="mt-2 grid gap-6 sm:grid-cols-[2fr_3fr] sm:gap-10">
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
                  href={`/income?year=${month.slice(0, 4)}`}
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
        </div>
      </section>

      <div className="page grid gap-10">
        {review > 0 && (
          <Link
            href="/review"
            className="flex min-h-14 items-center justify-between gap-4 rounded-xl bg-ask-ground px-4 py-3 font-semibold text-ask"
          >
            <span>
              {review}{" "}
              {review === 1 ? "transaction needs" : "transactions need"} your
              answer
            </span>
            <span aria-hidden>→</span>
          </Link>
        )}

        <section>
          <h2>Where it went</h2>
          {s.categories.length === 0 && (
            <p className="mt-3 text-soft">No spending this month.</p>
          )}
          <ul className="mt-2">
            {s.categories.map((c) => (
              <li key={c.key}>
                <Link
                  href={`/transactions?month=${month}&category=${c.key}`}
                  className="-mx-2 block rounded-lg px-2 py-2.5 hover:bg-raised"
                >
                  <span className="flex justify-between gap-4 font-semibold">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <CategoryIcon id={c.key} />
                      <span className="min-w-0 break-words">
                        {names.get(c.key)}
                      </span>
                    </span>
                    <span className="tabular-nums">
                      {c.cents < 0
                        ? `${formatCents(-c.cents)} back`
                        : formatCents(c.cents)}
                    </span>
                  </span>
                  <span
                    className="mt-1.5 block h-2 rounded-r"
                    style={{
                      width: `${Math.max((c.cents / largest) * 100, 0.5)}%`,
                      background: categoryColor(c.key),
                    }}
                  />
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <div className="grid gap-10 sm:grid-cols-2">
          <section>
            <h2>Six months</h2>
            <ol className="mt-4 flex h-44 gap-2">
              {s.trend.map((t) => (
                <li key={t.month} className="flex-1">
                  <Link
                    href={`/?month=${t.month}`}
                    aria-label={`${formatMonth(t.month)}: ${formatWhole(t.spent)}`}
                    className="flex h-full flex-col items-center justify-end gap-1 rounded-lg text-xs tabular-nums hover:bg-raised"
                  >
                    {formatWhole(t.spent)}
                    <span
                      className={`w-full max-w-10 rounded-t ${t.month === month ? "bg-fill" : "bg-bar"}`}
                      style={{
                        height: `${Math.max((t.spent / peak) * 70, 1)}%`,
                      }}
                    />
                    <span className="text-sm">{formatMonthShort(t.month)}</span>
                  </Link>
                </li>
              ))}
            </ol>
          </section>
          <section>
            <h2>Top merchants</h2>
            <ol className="mt-3">
              {s.merchants.map((m) => (
                <li key={m.key}>
                  <Link
                    href={`/transactions?month=${month}&q=${encodeURIComponent(m.key)}`}
                    className="-mx-2 flex min-h-11 items-center justify-between gap-4 rounded-lg px-2 hover:bg-raised"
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
      </div>
    </>
  );
}

function MonthLink(props: { month: string; label: string; sign: string }) {
  return (
    <Link
      href={`/?month=${props.month}`}
      aria-label={props.label}
      className="grid size-11 place-items-center rounded-lg text-xl hover:bg-black/10"
    >
      {props.sign}
    </Link>
  );
}

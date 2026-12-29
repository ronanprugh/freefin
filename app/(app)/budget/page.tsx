import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CategoryIcon } from "@/components/category-icon";
import { LineChart } from "@/components/line-chart";
import type { BudgetState } from "@/lib/budget";
import { categoryColor } from "@/lib/category-color";
import { addMonths, formatMonth, formatMonthShort, isMonth } from "@/lib/dates";
import { formatCents, formatWhole } from "@/lib/money";
import { requireUser } from "@/lib/server/auth";
import { currentDay, loadBudget, loadCategories } from "@/lib/server/queries";

export const metadata: Metadata = { title: "Budget" };

const TONE: Record<BudgetState, string> = {
  over: "text-out",
  ahead: "text-ask",
  on: "",
  under: "",
};

export default async function BudgetPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser();
  const now = currentDay().slice(0, 7);
  const asked = (await searchParams).month;
  const month = isMonth(asked) && asked <= now ? asked : now;
  const [{ budget: b, inMonth }, categories] = await Promise.all([
    loadBudget(month),
    loadCategories(),
  ]);
  if (!b.lines.length) redirect("/budget/edit");
  const names = new Map(categories.map((c) => [c.id, c.name]));

  const left = b.target - b.spent;
  const pace = (l: { state: BudgetState; spent: number; pace: number }) => {
    const gap = formatWhole(Math.abs(l.spent - l.pace));
    if (l.state === "ahead") return `${gap} ahead of pace`;
    if (l.state === "under") return `${gap} under pace`;
    return "on pace";
  };
  const leftText = (cents: number) =>
    cents < 0
      ? `${formatWhole(-cents)} over`
      : `${formatWhole(cents)} ${inMonth ? "left" : "unspent"}`;
  const link = (id: string) =>
    `/?${new URLSearchParams({ month, category: id })}#transactions`;

  return (
    <>
      <section className="hero">
        <div className="flex items-center justify-between gap-2 px-4 pt-3 sm:px-6">
          <h1 className="!text-xl">{formatMonth(month)}</h1>
          <div className="flex items-center gap-1">
            <Link
              href="/budget/edit"
              className="mr-2 flex min-h-11 items-center text-sm font-semibold underline underline-offset-4"
            >
              Edit budget
            </Link>
            <MonthLink
              month={addMonths(month, -1)}
              label="Previous month"
              sign="←"
            />
            {month < now && (
              <MonthLink
                month={addMonths(month, 1)}
                label="Next month"
                sign="→"
              />
            )}
          </div>
        </div>
        <div className="grid gap-6 px-4 pt-3 pb-5 sm:grid-cols-[2fr_3fr] sm:gap-10 sm:px-6">
          <div>
            <p className="text-5xl font-bold tracking-tight tabular-nums">
              {b.percent}%
            </p>
            <p className="mt-1 tabular-nums">
              {formatWhole(b.spent)} of {formatWhole(b.target)} spent
            </p>
            <p className="mt-4 text-lg font-semibold tabular-nums">
              {leftText(left)}
              {inMonth && b.state !== "over" && `, ${pace(b)}`}
            </p>
            {inMonth && left > 0 && (
              <p className="mt-1 tabular-nums">
                {b.daysLeft === 1
                  ? "Today is the last day"
                  : `${formatWhole(left / b.daysLeft)} a day for ${b.daysLeft} days, counting today`}
              </p>
            )}
          </div>
          <LineChart
            line={b.line}
            previous={b.paceLine}
            names={[formatMonthShort(month), "Pace"]}
          />
        </div>
      </section>

      <div className="page grid gap-6">
        <section
          className="card"
          style={{ "--tint": "var(--bar)" } as React.CSSProperties}
        >
          <h2 className="card-head !text-base">
            Categories
            {inMonth && (
              <span className="flex items-center gap-2 text-sm font-normal">
                <i aria-hidden className="h-3.5 w-0.5 bg-ink" /> pace for today
              </span>
            )}
          </h2>
          <ul className="divide-y divide-line">
            {b.lines.map((l) => {
              const name = names.get(l.categoryId) ?? "Other";
              const color =
                l.state === "over" ? "var(--out)" : categoryColor(l.categoryId);
              const at = Math.min((l.pace / l.target) * 100, 100);
              return (
                <li key={l.categoryId}>
                  <Link
                    href={link(l.categoryId)}
                    className="block px-3 py-2.5 hover:bg-raised"
                  >
                    <span className="flex items-center gap-2.5 font-semibold">
                      <CategoryIcon id={l.categoryId} />
                      <span className="min-w-0 flex-1 truncate">{name}</span>
                      <span
                        className={`tabular-nums ${l.state === "over" ? "text-out" : ""}`}
                      >
                        {l.percent}%
                      </span>
                    </span>
                    <span
                      className="relative my-2 block h-2.5 rounded-full"
                      style={{
                        background: `color-mix(in srgb, ${color} 20%, var(--ground))`,
                      }}
                    >
                      <span
                        className="block h-full rounded-full"
                        style={{
                          width: `${Math.min(l.percent, 100)}%`,
                          background: color,
                        }}
                      />
                      {inMonth && (
                        <i
                          aria-hidden
                          className="absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-ink ring-1 ring-ground"
                          style={{ left: `${at}%` }}
                        />
                      )}
                    </span>
                    <span className="flex flex-wrap justify-between gap-x-4 text-sm tabular-nums">
                      <span className="text-soft">
                        {formatWhole(l.spent)} of {formatWhole(l.target)}
                      </span>
                      <span className={TONE[l.state]}>
                        {leftText(l.target - l.spent)}
                        {inMonth && l.state !== "over" && `, ${pace(l)}`}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        {b.rest.length > 0 && (
          <section className="card">
            <h2 className="card-head !text-base">
              No target
              <span className="tabular-nums">
                {formatWhole(b.rest.reduce((n, r) => n + r.spent, 0))}
              </span>
            </h2>
            <ul className="divide-y divide-line">
              {b.rest.map((r) => (
                <li key={r.categoryId}>
                  <Link
                    href={link(r.categoryId)}
                    className="flex min-h-11 items-center gap-2.5 px-3 text-sm hover:bg-raised"
                  >
                    <CategoryIcon id={r.categoryId} />
                    <span className="min-w-0 flex-1 truncate">
                      {names.get(r.categoryId) ?? "Other"}
                    </span>
                    <span className="font-semibold tabular-nums">
                      {r.spent < 0
                        ? `${formatCents(-r.spent)} back`
                        : formatCents(r.spent)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {inMonth && (
          <p className="max-w-prose text-sm text-soft">
            Pace is how much of a target you&apos;d usually have spent by today,
            judging by your last six months. Rent on the 1st counts as on pace.
          </p>
        )}
      </div>
    </>
  );
}

function MonthLink(props: { month: string; label: string; sign: string }) {
  return (
    <Link
      href={`/budget?month=${props.month}`}
      aria-label={props.label}
      className="grid size-11 place-items-center rounded-lg text-xl hover:bg-black/10"
    >
      {props.sign}
    </Link>
  );
}

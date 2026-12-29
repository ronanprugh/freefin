import type { Metadata } from "next";
import { RecurringRow } from "@/components/recurring-row";
import { daysApart, formatDate, formatDay, formatMonth } from "@/lib/dates";
import { formatWhole } from "@/lib/money";
import type { Recurring } from "@/lib/recurring";
import { requireUser } from "@/lib/server/auth";
import { loadRecurring } from "@/lib/server/queries";

export const metadata: Metadata = { title: "Recurring" };
/** How far ahead "Coming up" looks. */
const SOON = 14;

const sum = (list: Recurring[]) => list.reduce((n, r) => n + r.cents, 0);

export default async function RecurringPage() {
  await requireUser();
  const { active, stopped, hidden, today } = await loadRecurring();
  const monthly = active.filter((r) => r.period === "month");
  const yearly = active.filter((r) => r.period === "year");
  const month = today.slice(0, 7);
  const due = active.filter((r) => r.next.startsWith(month) || r.next < today);

  const when = (r: Recurring) => {
    if (r.next < today) return `Expected ${formatDay(r.next)}`;
    const days = daysApart(today, r.next);
    if (days === 0) return "Due today";
    if (days === 1) return "Due tomorrow";
    return days <= SOON
      ? `Due ${formatDay(r.next)}, in ${days} days`
      : `Due ${r.period === "year" ? formatDate(r.next) : formatDay(r.next)}`;
  };

  return (
    <>
      <section className="hero">
        <div className="px-4 py-5 sm:px-6 sm:py-6">
          <h1 className="!text-xl">Recurring</h1>
          <div className="mt-2 flex flex-wrap items-end gap-x-12 gap-y-5">
            <div className="grow">
              <p className="text-5xl font-bold tracking-tight tabular-nums">
                {formatWhole(sum(monthly))}
              </p>
              <p className="mt-1">a month</p>
            </div>
            {yearly.length > 0 && (
              <Stat cents={sum(yearly)}>in yearly charges</Stat>
            )}
            <Stat cents={sum(monthly) * 12 + sum(yearly)}>a year in all</Stat>
            <Stat cents={sum(due)}>still due in {formatMonth(month)}</Stat>
          </div>
        </div>
      </section>

      <div className="page grid gap-6">
        {active.length === 0 && (
          <p className="max-w-prose">
            Nothing yet. A charge shows here once it repeats at about the same
            price: three times for monthly ones, or two years in a row.
          </p>
        )}
        <Group title="Monthly" list={monthly} detail={when} />
        <Group title="Yearly" list={yearly} detail={when} />
        {stopped.length > 0 && (
          <details>
            <summary className="flex min-h-11 items-center font-semibold underline underline-offset-4">
              Stopped in the last year ({stopped.length})
            </summary>
            <ul className="card mt-2 divide-y divide-line">
              {stopped.map((r) => (
                <RecurringRow
                  key={r.id}
                  item={r}
                  detail={`${r.period === "year" ? "Yearly" : "Monthly"}, last charged ${formatDate(r.charges[0].date)}`}
                />
              ))}
            </ul>
          </details>
        )}
        {hidden.length > 0 && (
          <details>
            <summary className="flex min-h-11 items-center font-semibold underline underline-offset-4">
              Marked as not recurring ({hidden.length})
            </summary>
            <ul className="card mt-2 divide-y divide-line">
              {hidden.map((r) => (
                <RecurringRow
                  key={r.id}
                  item={r}
                  hidden
                  detail={r.period === "year" ? "Yearly" : "Monthly"}
                />
              ))}
            </ul>
          </details>
        )}
      </div>
    </>
  );
}

function Stat(props: { cents: number; children: React.ReactNode }) {
  return (
    <p>
      <span className="block text-2xl font-bold tabular-nums">
        {formatWhole(props.cents)}
      </span>
      {props.children}
    </p>
  );
}

function Group(props: {
  title: string;
  list: Recurring[];
  detail: (r: Recurring) => string;
}) {
  if (!props.list.length) return null;
  return (
    <section
      className="card"
      style={{ "--tint": "var(--bar)" } as React.CSSProperties}
    >
      <h2 className="card-head !text-base">
        {props.title}
        <span className="tabular-nums">{formatWhole(sum(props.list))}</span>
      </h2>
      <ul className="divide-y divide-line">
        {props.list.map((r) => (
          <RecurringRow key={r.id} item={r} detail={props.detail(r)} />
        ))}
      </ul>
    </section>
  );
}

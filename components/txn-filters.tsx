import Link from "next/link";
import { addMonths, formatMonth } from "@/lib/dates";
import type { CategoryView } from "@/lib/server/queries";
import { CategoryFilter } from "./category-select";

export interface Filters {
  q: string;
  /** A month, or "all". */
  month: string;
  category: string;
  account: string;
}

export function TxnFilters({
  filters: { q, month, category, account },
  now,
  categories,
  accounts,
  clear,
}: {
  filters: Filters;
  now: string;
  categories: CategoryView[];
  accounts: { id: string; name: string }[];
  /** Where Clear goes, when there is something to clear. */
  clear: string | null;
}) {
  const months = Array.from({ length: 24 }, (_, i) => addMonths(now, -i));
  return (
    <form
      key={[q, month, category, account].join("|")}
      action="/#transactions"
      className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-5"
    >
      <Field label="Search" className="col-span-2 sm:col-span-1">
        <input
          className="field"
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Name or amount"
        />
      </Field>
      <Field label="Month">
        <select className="field" name="month" defaultValue={month}>
          <option value="all">All months</option>
          {month !== "all" && !months.includes(month) && (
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
        {clear && (
          <Link className="button-quiet" href={clear}>
            Clear
          </Link>
        )}
      </div>
    </form>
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

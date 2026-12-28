"use client";

import { useState } from "react";
import { setCategoryAction } from "@/app/actions";
import { formatTxnDate } from "@/lib/dates";
import type { CategoryView, TxnView } from "@/lib/server/queries";
import { Amount } from "./amount";
import { CategoryIcon } from "./category-icon";
import { CategorySelect } from "./category-select";
import { useSave } from "./toast";
import { TxnEditor } from "./txn-editor";

export function TxnList({
  txns,
  total,
  categories,
}: {
  txns: TxnView[];
  total: number;
  categories: CategoryView[];
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const [last, setLast] = useState<number | null>(null);
  const [busy, save] = useSave();
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const open = txns.find((t) => t.id === editing);
  const days = Map.groupBy(txns, (t) => t.date);

  const pick = (id: string, range: boolean) => {
    const at = txns.findIndex((t) => t.id === id);
    const next = new Set(picked);
    const on = !next.has(id);
    const from = range && last !== null ? last : at;
    for (let i = Math.min(from, at); i <= Math.max(from, at); i++)
      if (on) next.add(txns[i].id);
      else next.delete(txns[i].id);
    setPicked(next);
    setLast(at);
  };

  return (
    <section className="mt-3">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <p className="text-soft">
          {total} {total === 1 ? "transaction" : "transactions"}
        </p>
        <div className="flex gap-2">
          {picked && (
            <button
              className="button-quiet"
              onClick={() =>
                setPicked(
                  picked.size === txns.length
                    ? new Set()
                    : new Set(txns.map((t) => t.id)),
                )
              }
            >
              {picked.size === txns.length ? "Clear all" : "Select page"}
            </button>
          )}
          {txns.length > 0 && (
            <button
              className="button-quiet"
              onClick={() => setPicked(picked ? null : new Set())}
            >
              {picked ? "Done" : "Select"}
            </button>
          )}
        </div>
      </div>

      {txns.length === 0 && (
        <p className="py-10 text-center text-soft">
          Nothing matches. Try clearing a filter.
        </p>
      )}

      {[...days].map(([date, list]) => (
        <section key={date} className="card mt-3">
          <h2 className="card-head !text-xs">{formatTxnDate(date)}</h2>
          <ul className="divide-y divide-line">
            {list.map((t) => {
              const row = (
                <>
                  <CategoryIcon
                    id={t.splits.length ? "split" : t.categoryId}
                    className="size-4"
                  />
                  <span className="min-w-0 flex-1 text-left sm:flex sm:items-baseline sm:gap-4">
                    <span className="block truncate font-semibold sm:flex-1">
                      {t.label}
                    </span>
                    <span className="block truncate text-xs text-soft sm:flex-1 sm:text-sm">
                      {t.splits.length
                        ? `Split: ${t.splits.map((s) => names.get(s.categoryId)).join(", ")}`
                        : names.get(t.categoryId)}
                      {t.pending && " · Pending"}
                      {t.note && ` · ${t.note}`}
                    </span>
                  </span>
                  {t.reviewReason && (
                    <span className="rounded bg-ask-ground px-1.5 py-0.5 text-xs font-semibold text-ask">
                      Review
                    </span>
                  )}
                  <Amount
                    cents={t.amountCents}
                    className="text-right font-semibold sm:min-w-24"
                  />
                </>
              );
              const style =
                "flex min-h-11 w-full items-center gap-3 px-3 py-0.5 text-sm leading-tight hover:bg-raised sm:min-h-9 sm:text-base";
              return (
                <li key={t.id}>
                  {picked ? (
                    <label className={style}>
                      <input
                        type="checkbox"
                        checked={picked.has(t.id)}
                        onChange={() => {}}
                        onClick={(e) => pick(t.id, e.shiftKey)}
                      />
                      {row}
                    </label>
                  ) : (
                    <button className={style} onClick={() => setEditing(t.id)}>
                      {row}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {picked && picked.size > 0 && (
        <div className="sticky bottom-16 z-10 mt-4 flex items-center gap-3 rounded-xl border border-line bg-raised p-3 shadow-lg sm:bottom-4">
          <span className="shrink-0 font-semibold">{picked.size} selected</span>
          <CategorySelect
            label="Category for the selected transactions"
            categories={categories}
            value=""
            onChange={(categoryId) =>
              !busy &&
              save(
                () => setCategoryAction({ ids: [...picked], categoryId }),
                () => setPicked(null),
              )
            }
          />
        </div>
      )}

      {open && (
        <TxnEditor
          key={open.id}
          txn={open}
          categories={categories}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

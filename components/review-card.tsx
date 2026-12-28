"use client";

import { useState } from "react";
import { reviewAction, setCategoryAction } from "@/app/actions";
import { formatTxnDate } from "@/lib/dates";
import { formatSigned } from "@/lib/money";
import type { CategoryView, TxnView } from "@/lib/server/queries";
import { Amount } from "./amount";
import { CategoryIcon } from "./category-icon";
import { CategorySelect } from "./category-select";
import { useSave } from "./toast";
import { TxnEditor } from "./txn-editor";

export function ReviewCard({
  txn: t,
  categories,
}: {
  txn: TxnView;
  categories: CategoryView[];
}) {
  const [busy, save] = useSave();
  const [open, setOpen] = useState(false);
  const name = (id: string) =>
    categories.find((c) => c.id === id)?.name ?? "a removed category";
  const choose = (choice: "accept" | "restore" | "delete") =>
    save(() => reviewAction({ id: t.id, choice }));
  const old = t.previous;
  const missing = t.reviewReason === "missing";
  const suggested =
    t.reviewReason === "changed" &&
    t.source !== "none" &&
    t.source !== "personal" &&
    // "Restore old" already offers this one.
    (old === null || old.splits.length > 0 || old.categoryId !== t.categoryId);

  return (
    <li className="rounded-xl border border-line p-4" aria-busy={busy}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-semibold break-words">{t.label}</p>
          <p className="text-sm break-words text-soft">
            {formatTxnDate(t.date)} · {t.account}
            {t.description !== t.label && ` · ${t.description}`}
          </p>
        </div>
        <Amount cents={t.amountCents} className="text-lg font-bold" />
      </div>

      {old && !missing && (
        <dl className="mt-3 rounded-lg bg-raised p-3 text-sm">
          {old.amountCents !== t.amountCents && (
            <Change
              label="Amount"
              from={formatSigned(old.amountCents)}
              to={formatSigned(t.amountCents)}
            />
          )}
          {old.label !== t.label && old.label !== t.description && (
            <Change label="Merchant" from={old.label} to={t.label} />
          )}
          {old.account !== t.account && (
            <Change label="Account" from={old.account} to={t.account} />
          )}
          <div>
            <dt className="inline font-semibold">Category was: </dt>
            <dd className="inline">
              {old.splits.length ? "split" : name(old.categoryId)}
            </dd>
          </div>
        </dl>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {missing ? (
          <>
            <button
              className="button-quiet"
              disabled={busy}
              onClick={() => choose("accept")}
            >
              Keep it
            </button>
            <button
              className="button-quiet"
              disabled={busy}
              onClick={() => choose("delete")}
            >
              Delete it
            </button>
          </>
        ) : (
          <>
            <div className="min-w-52 flex-1">
              <CategorySelect
                label={`Category for ${t.label}, ${formatSigned(t.amountCents)}`}
                categories={categories}
                value=""
                onChange={(categoryId) =>
                  !busy &&
                  save(() => setCategoryAction({ ids: [t.id], categoryId }))
                }
              />
            </div>
            {suggested && (
              <button
                className="button-quiet"
                disabled={busy}
                onClick={() => choose("accept")}
              >
                <CategoryIcon id={t.categoryId} />
                Use {name(t.categoryId)}
              </button>
            )}
            {old && old.categorySource !== "none" && (
              <button
                className="button-quiet"
                disabled={busy}
                onClick={() => choose("restore")}
              >
                Restore old
              </button>
            )}
            <button className="button-quiet" onClick={() => setOpen(true)}>
              Split or more
            </button>
          </>
        )}
      </div>
      {open && (
        <TxnEditor
          txn={t}
          categories={categories}
          onClose={() => setOpen(false)}
        />
      )}
    </li>
  );
}

function Change(props: { label: string; from: string; to: string }) {
  return (
    <div>
      <dt className="inline font-semibold">{props.label}: </dt>
      <dd className="inline">
        <s>{props.from}</s> now {props.to}
      </dd>
    </div>
  );
}

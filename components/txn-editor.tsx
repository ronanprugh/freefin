"use client";

import { useState } from "react";
import {
  previewRuleAction,
  renameMerchantAction,
  saveNoteAction,
  saveRuleAction,
  saveSplitsAction,
  setCategoryAction,
  setMerchantCategoryAction,
} from "@/app/actions";
import { formatDate } from "@/lib/dates";
import { formatCents, formatSigned, parseAmount } from "@/lib/money";
import type { CategoryView, TxnView } from "@/lib/server/queries";
import { CategorySelect } from "./category-select";
import { Modal } from "./modal";
import { useSave } from "./toast";

const SOURCES = {
  manual: "You chose this",
  personal: "Waiting for your answer",
  rule: "Set by a rule",
  investment: "Activity in an investment account",
  transfer: "Matched with another of your accounts",
  bank: "From the bank's category",
  none: "Not sorted yet",
};

export function TxnEditor({
  txn: t,
  categories,
  onClose,
}: {
  txn: TxnView;
  categories: CategoryView[];
  onClose: () => void;
}) {
  const [busy, save] = useSave();
  const personal = /\b(venmo|zelle)/i.test(`${t.label} ${t.description}`);
  const [category, setCategory] = useState(
    t.source === "personal" || t.source === "none" ? "" : t.categoryId,
  );
  const [scope, setScope] = useState<"one" | "merchant" | "rule">("one");
  const [matches, setMatches] = useState<string | null>(null);
  const [name, setName] = useState(t.label);
  const [note, setNote] = useState(t.note ?? "");

  const conditions = { merchantKey: t.merchantKey };
  const chooseScope = (next: typeof scope) => {
    setScope(next);
    setMatches(null);
    if (next === "rule")
      save(
        () => previewRuleAction(conditions),
        (r) =>
          setMatches(
            `Updates ${r.matches} now${r.manual ? `, leaves ${r.manual} you set by hand` : ""}, and sorts future uploads.`,
          ),
      );
  };
  const apply = () =>
    save(
      () =>
        scope === "one"
          ? setCategoryAction({ ids: [t.id], categoryId: category })
          : scope === "merchant"
            ? setMerchantCategoryAction({ id: t.id, categoryId: category })
            : saveRuleAction({ conditions, categoryId: category }),
      onClose,
    );

  return (
    <Modal title={t.label} onClose={onClose}>
      <p className="text-3xl font-bold tabular-nums">
        {formatSigned(t.amountCents)}
      </p>
      <p className="mt-1 text-soft">
        {formatDate(t.date)} · {t.account}
        {t.pending && " · Pending"}
      </p>
      <p className="mt-1 text-sm break-words text-soft">
        Bank text: {t.description}
        {t.bankCategory && ` (${t.bankCategory})`}
      </p>

      <form
        className="mt-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (category) apply();
        }}
      >
        <label className="label" htmlFor="category">
          Category
        </label>
        <CategorySelect
          id="category"
          categories={categories}
          value={category}
          onChange={setCategory}
        />
        <p className="mt-1 text-sm text-soft">
          {t.source === "personal" && !t.reviewReason
            ? SOURCES.none
            : SOURCES[t.source]}
        </p>
        {personal ? (
          <p className="mt-3 text-sm">
            This answers only this payment. To sort regular ones automatically,
            add a rule under Rules with the person&apos;s name.
          </p>
        ) : (
          <fieldset className="mt-3">
            <legend className="label">Apply to</legend>
            {(
              [
                ["one", "Just this one"],
                ["merchant", `Everything so far from ${t.label}`],
                ["rule", "Make a rule for this merchant"],
              ] as const
            ).map(([value, text]) => (
              <label key={value} className="flex min-h-11 items-center gap-3">
                <input
                  type="radio"
                  name="scope"
                  checked={scope === value}
                  onChange={() => chooseScope(value)}
                />
                {text}
              </label>
            ))}
            {matches && <p className="text-sm text-soft">{matches}</p>}
          </fieldset>
        )}
        <button className="button mt-4 w-full" disabled={busy || !category}>
          Save category
        </button>
      </form>

      <div className="mt-5 divide-y divide-line border-y border-line">
        <Section title="Split across categories">
          <SplitForm txn={t} categories={categories} onDone={onClose} />
        </Section>
        <Section title="Rename merchant">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save(() => renameMerchantAction({ id: t.id, name }), onClose);
            }}
          >
            <input
              className="field"
              aria-label="Merchant name"
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <p className="mt-1 text-sm text-soft">
              Used for this merchant from now on. Clear it to use the
              bank&apos;s name.
            </p>
            <button className="button-quiet mt-3" disabled={busy}>
              Save name
            </button>
          </form>
        </Section>
        <Section title={t.note ? "Edit note" : "Add a note"}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save(() => saveNoteAction({ id: t.id, note }), onClose);
            }}
          >
            <textarea
              className="field py-2"
              aria-label="Note"
              rows={2}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <button className="button-quiet mt-2" disabled={busy}>
              Save note
            </button>
          </form>
        </Section>
      </div>
    </Modal>
  );
}

function Section(props: { title: string; children: React.ReactNode }) {
  return (
    <details>
      <summary className="min-h-12 py-3 font-semibold">{props.title}</summary>
      <div className="pb-4">{props.children}</div>
    </details>
  );
}

function SplitForm({
  txn,
  categories,
  onDone,
}: {
  txn: TxnView;
  categories: CategoryView[];
  onDone: () => void;
}) {
  const [busy, save] = useSave();
  const total = Math.abs(txn.amountCents);
  const text = (cents: number) => (cents / 100).toFixed(2);
  const [parts, setParts] = useState(() =>
    txn.splits.length
      ? txn.splits.map((s) => ({
          categoryId: s.categoryId,
          amount: text(Math.abs(s.amountCents)),
        }))
      : [
          { categoryId: "", amount: text(total) },
          { categoryId: "", amount: "" },
        ],
  );
  const cents = parts.map((p) => parseAmount(p.amount) ?? 0);
  const left = total - cents.reduce((a, b) => a + b, 0);
  const edit = (i: number, change: Partial<(typeof parts)[number]>) =>
    setParts(parts.map((p, j) => (j === i ? { ...p, ...change } : p)));
  const ready =
    left === 0 && cents.every((c) => c > 0) && parts.every((p) => p.categoryId);

  return (
    <div>
      <ul className="grid gap-2">
        {parts.map((p, i) => (
          <li key={i} className="flex gap-2">
            <CategorySelect
              label={`Category for part ${i + 1}`}
              categories={categories}
              value={p.categoryId}
              onChange={(categoryId) => edit(i, { categoryId })}
            />
            <input
              className="field !w-28 text-right tabular-nums"
              inputMode="decimal"
              aria-label={`Amount for part ${i + 1}`}
              value={p.amount}
              onChange={(e) => edit(i, { amount: e.target.value })}
            />
            {parts.length > 2 && (
              <button
                type="button"
                className="min-h-11 px-1 text-sm underline"
                aria-label={`Remove part ${i + 1}`}
                onClick={() => setParts(parts.filter((_, j) => j !== i))}
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm" role="status">
        {left === 0
          ? "Adds up to the full amount."
          : left > 0
            ? `${formatCents(left)} left to assign.`
            : `${formatCents(-left)} too much.`}
      </p>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          className="button-quiet"
          onClick={() =>
            setParts([
              ...parts,
              { categoryId: "", amount: left > 0 ? text(left) : "" },
            ])
          }
        >
          Add part
        </button>
        <button
          type="button"
          className="button"
          disabled={busy || !ready}
          onClick={() =>
            save(
              () =>
                saveSplitsAction({
                  id: txn.id,
                  parts: parts.map((p, i) => ({
                    categoryId: p.categoryId,
                    amountCents: txn.amountCents < 0 ? -cents[i] : cents[i],
                  })),
                }),
              onDone,
            )
          }
        >
          Save split
        </button>
      </div>
    </div>
  );
}

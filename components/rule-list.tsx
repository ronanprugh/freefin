"use client";

import { useState } from "react";
import {
  changeRuleAction,
  previewRuleAction,
  saveRuleAction,
} from "@/app/actions";
import { formatTxnDate } from "@/lib/dates";
import { formatCents, formatSigned, parseAmount } from "@/lib/money";
import type { CategoryView } from "@/lib/server/queries";
import type { RuleConditions } from "@/lib/types";
import { CategoryIcon } from "./category-icon";
import { CategorySelect } from "./category-select";
import { Modal } from "./modal";
import { useSave } from "./toast";

interface RuleView {
  id: string;
  enabled: boolean;
  conditions: RuleConditions;
  categoryId: string;
}
interface Account {
  id: string;
  name: string;
}

type RulePreview = Extract<
  Awaited<ReturnType<typeof previewRuleAction>>,
  { ok: true }
>["data"];

function describe(c: RuleConditions, accounts: Account[]): string {
  const parts: string[] = [];
  if (c.merchantKey) parts.push(`merchant is ${c.merchantKey}`);
  if (c.text) parts.push(`text contains "${c.text}"`);
  if (c.minCents !== undefined && c.minCents === c.maxCents)
    parts.push(`amount is ${formatCents(c.minCents)}`);
  else {
    if (c.minCents !== undefined)
      parts.push(`amount is at least ${formatCents(c.minCents)}`);
    if (c.maxCents !== undefined)
      parts.push(`amount is at most ${formatCents(c.maxCents)}`);
  }
  if (c.direction)
    parts.push(c.direction === "out" ? "money goes out" : "money comes in");
  if (c.accountId)
    parts.push(
      `account is ${accounts.find((a) => a.id === c.accountId)?.name ?? "removed"}`,
    );
  return `If ${parts.join(" and ")}`;
}

export function RuleList({
  rules,
  categories,
  accounts,
}: {
  rules: RuleView[];
  categories: CategoryView[];
  accounts: Account[];
}) {
  const [busy, save] = useSave();
  const [editing, setEditing] = useState<RuleView | "new" | null>(null);
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const change = (id: string, to: "on" | "off" | "up" | "down" | "delete") =>
    save(() => changeRuleAction({ id, change: to }));

  return (
    <>
      <button className="button mt-5" onClick={() => setEditing("new")}>
        New rule
      </button>
      {rules.length === 0 && (
        <p className="mt-6 text-soft">
          No rules yet. You can also make one while changing a
          transaction&apos;s category.
        </p>
      )}
      <ol className="mt-5 divide-y divide-line border-y border-line">
        {rules.map((r, i) => (
          <li key={r.id} className="py-4">
            <p className={r.enabled ? "" : "text-soft"}>
              <span className="break-words">
                {describe(r.conditions, accounts)}
              </span>
              , use{" "}
              <CategoryIcon
                id={r.categoryId}
                className="inline size-4.5 align-[-0.2em]"
              />{" "}
              <strong>{names.get(r.categoryId)}</strong>
              {!r.enabled && " (off)"}
            </p>
            <div className="mt-1 flex flex-wrap gap-x-4 text-sm font-semibold">
              {(
                [
                  ["Edit", () => setEditing(r), true],
                  [
                    r.enabled ? "Turn off" : "Turn on",
                    () => change(r.id, r.enabled ? "off" : "on"),
                    true,
                  ],
                  ["Move up", () => change(r.id, "up"), i > 0],
                  [
                    "Move down",
                    () => change(r.id, "down"),
                    i < rules.length - 1,
                  ],
                  ["Delete", () => change(r.id, "delete"), true],
                ] as const
              ).map(
                ([label, act, shown]) =>
                  shown && (
                    <button
                      key={label}
                      className="min-h-11 underline underline-offset-4"
                      disabled={busy}
                      onClick={act}
                    >
                      {label}
                    </button>
                  ),
              )}
            </div>
          </li>
        ))}
      </ol>
      {editing && (
        <RuleEditor
          rule={editing === "new" ? null : editing}
          categories={categories}
          accounts={accounts}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

function RuleEditor({
  rule,
  categories,
  accounts,
  onClose,
}: {
  rule: RuleView | null;
  categories: CategoryView[];
  accounts: Account[];
  onClose: () => void;
}) {
  const [busy, save] = useSave();
  const c = rule?.conditions ?? {};
  const money = (n?: number) => (n === undefined ? "" : (n / 100).toFixed(2));
  const [text, setText] = useState(c.text ?? "");
  const [min, setMin] = useState(money(c.minCents));
  const [max, setMax] = useState(money(c.maxCents));
  const [direction, setDirection] = useState<string>(c.direction ?? "");
  const [accountId, setAccount] = useState(c.accountId ?? "");
  const [merchantKey, setMerchant] = useState(c.merchantKey);
  const [category, setCategory] = useState(rule?.categoryId ?? "");
  const [preview, setPreview] = useState<RulePreview | null>(null);

  const badAmount = [min, max].some((v) => v.trim() && parseAmount(v) === null);
  const conditions: RuleConditions = {
    ...(text.trim() && { text: text.trim() }),
    ...(merchantKey && { merchantKey }),
    ...(min.trim() && { minCents: Math.abs(parseAmount(min) ?? 0) }),
    ...(max.trim() && { maxCents: Math.abs(parseAmount(max) ?? 0) }),
    ...((direction === "out" || direction === "in") && { direction }),
    ...(accountId && { accountId }),
  };
  const edit = (set: (v: string) => void) => (v: string) => {
    set(v);
    setPreview(null);
  };

  return (
    <Modal title={rule ? "Edit rule" : "New rule"} onClose={onClose}>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (preview)
            save(
              () =>
                saveRuleAction({
                  id: rule?.id,
                  conditions,
                  categoryId: category,
                }),
              onClose,
            );
          else save(() => previewRuleAction(conditions), setPreview);
        }}
      >
        {merchantKey && (
          <p className="flex items-center justify-between gap-3 rounded-lg bg-raised px-3">
            <span className="break-words">Merchant is {merchantKey}</span>
            <button
              type="button"
              className="min-h-11 text-sm font-semibold underline"
              onClick={() => {
                setMerchant(undefined);
                setPreview(null);
              }}
            >
              Remove
            </button>
          </p>
        )}
        <label>
          <span className="label">Merchant or bank text contains</span>
          <input
            className="field"
            maxLength={200}
            value={text}
            onChange={(e) => edit(setText)(e.target.value)}
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label>
            <span className="label">Lowest amount</span>
            <input
              className="field"
              inputMode="decimal"
              value={min}
              onChange={(e) => edit(setMin)(e.target.value)}
            />
          </label>
          <label>
            <span className="label">Highest amount</span>
            <input
              className="field"
              inputMode="decimal"
              value={max}
              onChange={(e) => edit(setMax)(e.target.value)}
            />
          </label>
          <label>
            <span className="label">Direction</span>
            <select
              className="field"
              value={direction}
              onChange={(e) => edit(setDirection)(e.target.value)}
            >
              <option value="">Either</option>
              <option value="out">Money out</option>
              <option value="in">Money in</option>
            </select>
          </label>
          <label>
            <span className="label">Account</span>
            <select
              className="field"
              value={accountId}
              onChange={(e) => edit(setAccount)(e.target.value)}
            >
              <option value="">Any</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {badAmount && (
          <p className="font-semibold text-ask">
            Enter amounts like 12 or 12.50.
          </p>
        )}
        <div>
          <label className="label" htmlFor="rule-category">
            Use this category
          </label>
          <CategorySelect
            id="rule-category"
            categories={categories}
            value={category}
            onChange={setCategory}
          />
        </div>
        {preview && (
          <div className="rounded-lg bg-raised p-3" role="status">
            <p className="font-semibold">
              Fits {preview.matches} existing{" "}
              {preview.matches === 1 ? "transaction" : "transactions"}
            </p>
            <ul className="mt-1 text-sm">
              {preview.examples.map((e) => (
                <li key={e.id} className="flex justify-between gap-3">
                  <span className="truncate">
                    {formatTxnDate(e.date)} · {e.label}
                  </span>
                  <span className="tabular-nums">
                    {formatSigned(e.amountCents)}
                  </span>
                </li>
              ))}
            </ul>
            {preview.manual > 0 && (
              <p className="mt-2 text-sm text-soft">
                Also matches {preview.manual} you set by hand, which won&apos;t
                change.
              </p>
            )}
            {/* A new rule goes to the top, so nothing can outrank it. */}
            {rule && (
              <p className="mt-2 text-sm text-soft">
                A rule higher in the list still wins.
              </p>
            )}
          </div>
        )}
        <button className="button" disabled={busy || badAmount || !category}>
          {preview ? "Save rule" : "Check what it fits"}
        </button>
      </form>
    </Modal>
  );
}

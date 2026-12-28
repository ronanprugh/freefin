"use client";

import { useState } from "react";
import {
  createCategoryAction,
  deleteEverythingAction,
  deleteTransactionsAction,
  mergeCategoryAction,
  renameCategoryAction,
  setAccountKindAction,
  setThemeAction,
  type Result,
} from "@/app/actions";
import type { CategoryView } from "@/lib/server/queries";
import { THEMES, type AccountKind, type Theme } from "@/lib/types";
import { CategoryIcon } from "./category-icon";
import { CategorySelect } from "./category-select";
import { Modal } from "./modal";
import { useSave } from "./toast";

const KINDS = {
  expense: "Spending",
  income: "Income",
  transfer: "Not counted",
};
type Counted = CategoryView & { count: number };

export function CategoryManager({ categories }: { categories: Counted[] }) {
  const [busy, save] = useSave();
  const [editing, setEditing] = useState<Counted | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState("expense");
  return (
    <>
      <ul className="mt-2 divide-y divide-line">
        {categories.map((c) => (
          <li key={c.id}>
            <button
              className="flex min-h-12 w-full items-center justify-between gap-4 text-left hover:bg-raised"
              onClick={() => setEditing(c)}
            >
              <span className="flex min-w-0 items-center gap-3">
                <CategoryIcon id={c.id} />
                <span className="min-w-0 break-words">
                  <span className="font-semibold">{c.name}</span>{" "}
                  <span className="text-sm text-soft">{KINDS[c.kind]}</span>
                </span>
              </span>
              <span className="text-soft tabular-nums">{c.count}</span>
            </button>
          </li>
        ))}
      </ul>
      <form
        className="mt-4 grid gap-3 sm:grid-cols-[2fr_1fr_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          save(
            () => createCategoryAction({ name, kind }),
            () => setName(""),
          );
        }}
      >
        <label>
          <span className="label">New category</span>
          <input
            className="field"
            required
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          <span className="label">Counts as</span>
          <select
            className="field"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            {Object.entries(KINDS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button className="button" disabled={busy}>
          Add
        </button>
      </form>
      {editing && (
        <EditCategory
          category={editing}
          categories={categories}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

function EditCategory({
  category: c,
  categories,
  onClose,
}: {
  category: Counted;
  categories: Counted[];
  onClose: () => void;
}) {
  const [busy, save] = useSave();
  const [name, setName] = useState(c.name);
  const [into, setInto] = useState("");
  return (
    <Modal title={c.name} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save(() => renameCategoryAction({ id: c.id, name }), onClose);
        }}
      >
        <label>
          <span className="label">Name</span>
          <input
            className="field"
            required
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <button className="button mt-3" disabled={busy}>
          Save name
        </button>
      </form>
      {c.system ? (
        <p className="mt-6 text-soft">
          The app relies on this category, so it can be renamed but not removed.
        </p>
      ) : (
        <form
          className="mt-6 border-t border-line pt-5"
          onSubmit={(e) => {
            e.preventDefault();
            save(() => mergeCategoryAction({ from: c.id, into }), onClose);
          }}
        >
          <label className="label" htmlFor="into">
            Merge into another category
          </label>
          <CategorySelect
            id="into"
            categories={categories.filter((x) => x.id !== c.id && !x.system)}
            value={into}
            onChange={setInto}
          />
          <p className="mt-2 text-sm text-soft">
            Moves its transactions and rules, then removes {c.name}. This
            can&apos;t be undone.
          </p>
          <button className="button-quiet mt-3" disabled={busy || !into}>
            Merge and remove
          </button>
        </form>
      )}
    </Modal>
  );
}

const THEME_NAMES: Record<Theme, string> = {
  system: "Match my device",
  light: "Light",
  dark: "Dark",
};

export function ThemePicker({ theme }: { theme: Theme }) {
  const [busy, save] = useSave();
  return (
    <fieldset className="mt-2" disabled={busy}>
      <legend className="sr-only">Appearance</legend>
      <div className="flex flex-wrap gap-x-6">
        {THEMES.map((t) => (
          <label key={t} className="flex min-h-11 items-center gap-2">
            <input
              type="radio"
              name="theme"
              checked={t === theme}
              onChange={() => save(() => setThemeAction(t))}
            />
            {THEME_NAMES[t]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function AccountKinds({
  accounts,
}: {
  accounts: { id: string; name: string; kind: AccountKind }[];
}) {
  const [busy, save] = useSave();
  return (
    <ul className="mt-2 divide-y divide-line">
      {accounts.map((a) => (
        <li key={a.id}>
          <label className="flex min-h-14 items-center justify-between gap-4 py-1.5">
            <span className="min-w-0 font-semibold break-words">{a.name}</span>
            <select
              className="field !w-44 shrink-0"
              disabled={busy}
              value={a.kind}
              onChange={(e) =>
                save(() =>
                  setAccountKindAction({ id: a.id, kind: e.target.value }),
                )
              }
            >
              <option value="bank">Bank or card</option>
              <option value="investment">Investment</option>
            </select>
          </label>
        </li>
      ))}
    </ul>
  );
}

export function DeleteData({ linked }: { linked: boolean }) {
  return (
    <>
      <p className="mt-6 mb-3 text-soft">
        Delete every transaction. Rules, accounts and linked banks stay.
      </p>
      <DeleteButton
        label="Delete transactions"
        phrase="delete transactions"
        action={deleteTransactionsAction}
      >
        {linked &&
          " Linked banks will bring theirs back from each account's start date at the next sync, without your category changes."}
      </DeleteButton>
      <p className="mt-6 mb-3 text-soft">
        Delete every transaction, rule and account, and end access to linked
        banks. Categories stay.
      </p>
      <DeleteButton
        label="Delete all data"
        phrase="delete everything"
        action={deleteEverythingAction}
      >
        {linked && " Linking a bank again uses another Plaid connection."}
      </DeleteButton>
    </>
  );
}

function DeleteButton({
  label,
  phrase,
  action,
  children,
}: {
  label: string;
  phrase: string;
  action: (typed: string) => Promise<Result>;
  children: React.ReactNode;
}) {
  const [busy, save] = useSave();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const typed = text.trim().toLowerCase();
  const close = () => {
    setOpen(false);
    setText("");
  };
  return (
    <>
      <button className="button-quiet" onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && (
        <Modal title={`${label}?`} onClose={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save(() => action(typed), close);
            }}
          >
            <p>
              This can&apos;t be undone. Export a CSV first if you want a copy.
              {children}
            </p>
            <label className="mt-4 block">
              <span className="label">Type “{phrase}” to confirm</span>
              <input
                className="field"
                autoComplete="off"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </label>
            <button className="button mt-4" disabled={busy || typed !== phrase}>
              {label}
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}

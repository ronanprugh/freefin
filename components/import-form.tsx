"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  commitImportAction,
  findMappingAction,
  previewImportAction,
} from "@/app/actions";
import { formatTxnDate } from "@/lib/dates";
import {
  findAccount,
  shownName,
  type NamedAccount,
} from "@/lib/import/accounts";
import {
  guessMapping,
  headerSignature,
  readCsv,
  toRows,
  type CsvTable,
} from "@/lib/import/csv";
import { formatSigned } from "@/lib/money";
import type { ImportPreview, PreviewPair } from "@/lib/server/imports";
import type { ColumnMapping, IncomingRow } from "@/lib/types";
import { useSave, useToast } from "./toast";

const MAX_BYTES = 5_000_000;

interface Loaded {
  fileName: string;
  table: CsvTable;
}

export function ImportForm({ accounts }: { accounts: NamedAccount[] }) {
  const [busy, save] = useSave();
  const toast = useToast();
  const [file, setFile] = useState<Loaded | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [account, setAccount] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [different, setDifferent] = useState<ReadonlySet<number>>(new Set());
  const [saved, setSaved] = useState<Record<
    "added" | "changed" | "unchanged" | "missing",
    number
  > | null>(null);

  const result = useMemo(() => {
    if (!file || !mapping) return null;
    const read = toRows(file.table, mapping, account);
    // Synced accounts only take transactions from Plaid.
    const isSynced = (r: IncomingRow) =>
      findAccount(accounts, r.account)?.synced ?? false;
    const left = read.rows.filter(isSynced);
    return {
      ...read,
      rows: read.rows.filter((r) => !isSynced(r)),
      synced: {
        count: left.length,
        names: [...new Set(left.map((r) => r.account))],
      },
    };
  }, [file, mapping, account, accounts]);

  const open = async (picked: File | undefined) => {
    if (!picked) return;
    setSaved(null);
    setPreview(null);
    setFile(null);
    if (picked.size > MAX_BYTES)
      return toast("That file is over 5 MB. Export a shorter range.", true);
    const table = readCsv(await picked.text());
    if (!table.rows.length)
      return toast(
        "No transactions found. Choose a CSV with a header row that includes a date.",
        true,
      );
    const guess = guessMapping(table);
    save(
      () => findMappingAction(headerSignature(table.headers)),
      (remembered) => {
        setMapping(remembered ?? guess);
        setFile({ fileName: picked.name, table });
      },
    );
  };
  const edit = (change: Partial<ColumnMapping>) => {
    if (mapping) setMapping({ ...mapping, ...change });
    setPreview(null);
  };

  if (saved)
    return (
      <section className="mt-6 rounded-xl bg-band p-5 text-band-ink">
        <h2>Upload saved</h2>
        <p className="mt-1">
          {saved.added} new, {saved.changed} changed, {saved.unchanged}{" "}
          unchanged, {saved.missing} missing.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link className="button" href="/review">
            Go to Review
          </Link>
          <button
            className="button-quiet"
            onClick={() => {
              setSaved(null);
              setFile(null);
            }}
          >
            Upload another
          </button>
        </div>
      </section>
    );

  return (
    <>
      <label className="mt-6 block rounded-xl border-2 border-dashed border-line p-5">
        <span className="label">CSV file</span>
        <input
          type="file"
          accept=".csv,text/csv"
          className="min-h-11 w-full text-base file:mr-3 file:min-h-11 file:rounded-lg file:border-0 file:bg-fill file:px-4 file:font-semibold file:text-on-fill"
          onChange={(e) => void open(e.target.files?.[0])}
        />
      </label>

      {file && mapping && result && !preview && (
        <Columns
          file={file}
          mapping={mapping}
          edit={edit}
          account={account}
          setAccount={setAccount}
          accounts={accounts}
          result={result}
          busy={busy}
          onCheck={() =>
            save(
              () => previewImportAction(result.rows),
              (p) => {
                setDifferent(new Set());
                setPreview(p);
              },
            )
          }
        />
      )}

      {file && mapping && result && preview && (
        <Preview
          preview={preview}
          rows={result.rows}
          skipped={result.problems.length}
          different={different}
          setDifferent={setDifferent}
          busy={busy}
          onBack={() => setPreview(null)}
          onSave={() =>
            save(
              () =>
                commitImportAction({
                  fileName: file.fileName,
                  rows: result.rows,
                  digest: preview.digest,
                  differentRows: [...different],
                  flagMissing: result.problems.length === 0,
                  signature: headerSignature(file.table.headers),
                  mapping,
                }),
              setSaved,
            )
          }
        />
      )}
    </>
  );
}

function Columns({
  file,
  mapping,
  edit,
  account,
  setAccount,
  accounts,
  result,
  busy,
  onCheck,
}: {
  file: Loaded;
  mapping: ColumnMapping;
  edit: (change: Partial<ColumnMapping>) => void;
  account: string;
  setAccount: (name: string) => void;
  accounts: NamedAccount[];
  result: ReturnType<typeof toRows> & {
    synced: { count: number; names: string[] };
  };
  busy: boolean;
  onCheck: () => void;
}) {
  const split = mapping.amount === null;
  const pick = (
    label: string,
    key: Exclude<keyof ColumnMapping, "spendingIsPositive">,
    required = false,
  ) => (
    <label key={key}>
      <span className="label">{label}</span>
      <select
        className="field"
        value={mapping[key] ?? ""}
        onChange={(e) =>
          edit({ [key]: e.target.value || (required ? "" : null) })
        }
      >
        <option value="">{required ? "Choose a column" : "None"}</option>
        {file.table.headers.map((h) => (
          <option key={h}>{h}</option>
        ))}
      </select>
    </label>
  );
  const { rows, problems, synced } = result;
  return (
    <section className="mt-8">
      <h2>Match the columns</h2>
      <p className="mt-1 text-soft">
        Remembered for next time. Columns you don&apos;t match stay on this
        device.
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        {pick("Date", "date", true)}
        {pick("Description", "description", true)}
        {pick("Merchant", "merchant")}
        <label>
          <span className="label">Amounts are in</span>
          <select
            className="field"
            value={split ? "two" : "one"}
            onChange={(e) =>
              edit(
                e.target.value === "two"
                  ? { amount: null }
                  : { amount: "", moneyOut: null, moneyIn: null },
              )
            }
          >
            <option value="one">One column</option>
            <option value="two">Money out and money in</option>
          </select>
        </label>
        {split ? (
          <>
            {pick("Money out", "moneyOut")}
            {pick("Money in", "moneyIn")}
          </>
        ) : (
          <>
            {pick("Amount", "amount", true)}
            <label>
              <span className="label">Purchases appear as</span>
              <select
                className="field"
                value={mapping.spendingIsPositive ? "plus" : "minus"}
                onChange={(e) =>
                  edit({ spendingIsPositive: e.target.value === "plus" })
                }
              >
                <option value="minus">Negative numbers</option>
                <option value="plus">Positive numbers</option>
              </select>
            </label>
          </>
        )}
        {pick("Bank category", "category")}
        {pick("Transaction ID", "externalId")}
        {pick("Pending status", "status")}
        {pick("Account", "account")}
        {!mapping.account && (
          <label>
            <span className="label">Account name</span>
            <input
              className="field"
              list="accounts"
              maxLength={100}
              placeholder="For example, Checking"
              value={account}
              onChange={(e) => setAccount(e.target.value)}
            />
            <datalist id="accounts">
              {accounts
                .filter((a) => !a.synced)
                .map((a) => (
                  <option key={a.name} value={shownName(a)} />
                ))}
            </datalist>
          </label>
        )}
      </div>
      {!mapping.externalId && (
        <p className="mt-3 text-sm text-soft">
          This file has no transaction ID, so changes are found by comparing
          date, amount and description.
        </p>
      )}

      {rows.length > 0 && (
        <>
          <h3 className="mt-6 font-semibold">Check that these look right</h3>
          <ul className="mt-1 divide-y divide-line">
            {rows.slice(0, 4).map((r, i) => (
              <RowLine key={i} row={r} />
            ))}
          </ul>
        </>
      )}
      {synced.count > 0 && (
        <p className="mt-4 rounded-lg bg-raised p-4">
          {synced.count} {synced.count === 1 ? "row is" : "rows are"} left out,
          because {synced.names.join(", ")}{" "}
          {synced.names.length === 1 ? "syncs" : "sync"} through Plaid.
        </p>
      )}
      {problems.length > 0 && (
        <details className="mt-4 rounded-lg bg-ask-ground p-4 text-ask">
          <summary className="font-semibold">
            {problems.length} of {file.table.rows.length} rows can&apos;t be
            read and will be skipped
          </summary>
          <ul className="mt-2 text-sm">
            {problems.slice(0, 20).map((p) => (
              <li key={p.line}>
                Row {p.line}: {p.message}
              </li>
            ))}
          </ul>
        </details>
      )}
      <button
        className="button mt-5"
        disabled={busy || rows.length === 0}
        onClick={onCheck}
      >
        {busy ? "Checking…" : `Check ${rows.length} transactions`}
      </button>
    </section>
  );
}

function RowLine({ row }: { row: IncomingRow }) {
  return (
    <li className="flex items-center justify-between gap-4 py-2">
      <span className="min-w-0">
        <span className="block truncate font-semibold">
          {row.merchant || row.description}
        </span>
        <span className="block truncate text-sm text-soft">
          {formatTxnDate(row.date)} · {row.account}
        </span>
      </span>
      <span className="font-semibold tabular-nums">
        {formatSigned(row.amountCents)}
      </span>
    </li>
  );
}

function Preview({
  preview: p,
  rows,
  skipped,
  different,
  setDifferent,
  busy,
  onBack,
  onSave,
}: {
  preview: ImportPreview;
  rows: IncomingRow[];
  skipped: number;
  different: ReadonlySet<number>;
  setDifferent: (rows: ReadonlySet<number>) => void;
  busy: boolean;
  onBack: () => void;
  onSave: () => void;
}) {
  const counts = [
    ["New", p.added],
    ["Changed", p.changed.length],
    ["Unchanged", p.unchanged],
    ["Missing", skipped ? 0 : p.missing.length],
  ] as const;
  return (
    <section className="mt-8">
      <h2>What this upload does</h2>
      <dl className="mt-3 grid grid-cols-4 gap-2 rounded-xl bg-band p-4 text-band-ink">
        {counts.map(([label, n]) => (
          <div key={label}>
            <dd className="text-2xl font-bold tabular-nums sm:text-3xl">{n}</dd>
            <dt className="text-xs sm:text-base">{label}</dt>
          </div>
        ))}
      </dl>
      {skipped > 0 && (
        <p className="mt-3 font-semibold text-ask">
          {skipped} unreadable rows will be skipped, so missing transactions
          won&apos;t be flagged this time.
        </p>
      )}

      {p.possible.length > 0 && (
        <div className="mt-6">
          <h3 className="font-semibold">Are these the same transaction?</h3>
          <p className="text-soft">
            If so, the old category is cleared and it goes to Review.
          </p>
          <ul className="mt-2 grid gap-3">
            {p.possible.map((m) => (
              <li key={m.row} className="rounded-xl border border-line p-4">
                <Pair pair={m} row={rows[m.row]} />
                <div className="mt-2 flex flex-wrap gap-x-6">
                  {(
                    [
                      [false, "Same, it changed"],
                      [true, "Two different ones"],
                    ] as const
                  ).map(([value, text]) => (
                    <label
                      key={text}
                      className="flex min-h-11 items-center gap-2"
                    >
                      <input
                        type="radio"
                        name={`pair-${m.row}`}
                        checked={different.has(m.row) === value}
                        onChange={() => {
                          const next = new Set(different);
                          if (value) next.add(m.row);
                          else next.delete(m.row);
                          setDifferent(next);
                        }}
                      />
                      {text}
                    </label>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {p.changed.length > 0 && (
        <div className="mt-6">
          <h3 className="font-semibold">Changed, so their category resets</h3>
          <ul className="mt-2 grid gap-3">
            {p.changed.map((m) => (
              <li key={m.row} className="rounded-xl border border-line p-4">
                <Pair pair={m} row={rows[m.row]} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {!skipped && p.missing.length > 0 && (
        <div className="mt-6">
          <h3 className="font-semibold">Missing from this file</h3>
          <p className="text-soft">
            Kept, and flagged in Review for you to decide.
          </p>
          <ul className="mt-1 divide-y divide-line">
            {p.missing.map((m) => (
              <li key={m.id} className="flex justify-between gap-4 py-2">
                <span className="truncate">
                  {formatTxnDate(m.date)} · {m.label}
                </span>
                <span className="font-semibold tabular-nums">
                  {formatSigned(m.amountCents)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-6 flex gap-2">
        <button className="button" disabled={busy} onClick={onSave}>
          {busy ? "Saving…" : "Save upload"}
        </button>
        <button className="button-quiet" disabled={busy} onClick={onBack}>
          Back
        </button>
      </div>
    </section>
  );
}

function Pair({ pair, row }: { pair: PreviewPair; row: IncomingRow }) {
  const line = (
    label: string,
    t: { date: string; amountCents: number; account: string },
    text: string,
  ) => (
    <div className="flex justify-between gap-4">
      <span className="min-w-0 break-words">
        <span className="font-semibold">{label}</span> {formatTxnDate(t.date)} ·{" "}
        {text} · {t.account}
      </span>
      <span className="font-semibold tabular-nums">
        {formatSigned(t.amountCents)}
      </span>
    </div>
  );
  return (
    <>
      {line("Was", pair.before, pair.before.label)}
      {line("Now", row, row.merchant || row.description)}
    </>
  );
}

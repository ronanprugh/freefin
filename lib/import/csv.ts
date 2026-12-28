import Papa from "papaparse";
import { parseDate } from "@/lib/dates";
import { parseAmount } from "@/lib/money";
import type { ColumnMapping, IncomingRow } from "@/lib/types";

export interface CsvTable {
  headers: string[];
  rows: Record<string, string>[];
}

export interface RowProblem {
  line: number;
  message: string;
}

export function readCsv(text: string): CsvTable {
  // Some banks put a title or summary above the real header row.
  const lines = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), {
    skipEmptyLines: "greedy",
  }).data;
  const at = lines.findIndex(
    (l) =>
      l.filter((c) => c.trim()).length >= 3 && l.some((c) => /date/i.test(c)),
  );
  if (at < 0) return { headers: [], rows: [] };
  const seen = new Map<string, number>();
  const headers = lines[at].map((h, i) => {
    const name = h.trim() || `Column ${i + 1}`;
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return n > 1 ? `${name} (${n})` : name;
  });
  return {
    headers,
    rows: lines
      .slice(at + 1)
      .map((l) => Object.fromEntries(headers.map((h, i) => [h, l[i] ?? ""]))),
  };
}

export const headerSignature = (headers: string[]) =>
  headers.map((h) => h.toLowerCase()).join("|");

export function guessMapping({ headers, rows }: CsvTable): ColumnMapping {
  const find = (...patterns: RegExp[]) => {
    for (const p of patterns) {
      const hit = headers.find((h) => p.test(h.trim()));
      if (hit) return hit;
    }
    return null;
  };
  const amount = find(/^amount/i, /amount$/i);
  const mapping: ColumnMapping = {
    date:
      find(
        /^date$/i,
        /^transaction date$/i,
        /^(trans|posted|posting)/i,
        /date/i,
      ) ?? "",
    description:
      find(
        /^original (statement|description)$/i,
        /^description$/i,
        /^(memo|details|payee|name)$/i,
        /description/i,
        /^merchant/i,
      ) ?? "",
    amount,
    moneyOut: amount ? null : find(/^(debit|withdrawal|money out|paid out)/i),
    moneyIn: amount ? null : find(/^(credit|deposit|money in|paid in)/i),
    spendingIsPositive: false,
    merchant: find(/^merchant( name)?$/i),
    category: find(/^category$/i, /category/i),
    externalId: find(
      /^(transaction|reference|txn)[ _-]?(id|number)$/i,
      /^id$/i,
    ),
    status: find(/^(status|pending)$/i),
    account: find(/^account( name)?$/i),
  };
  if (mapping.merchant === mapping.description) mapping.merchant = null;
  if (amount) {
    // Most rows in an export are purchases, so the common sign is spending.
    const signs = rows.map((r) => Math.sign(parseAmount(r[amount]) ?? 0));
    mapping.spendingIsPositive = signs.reduce((a, b) => a + b, 0) > 0;
  }
  return mapping;
}

/** Turns table rows into transactions, listing any that can't be read. */
export function toRows(
  table: CsvTable,
  mapping: ColumnMapping,
  defaultAccount: string,
): { rows: IncomingRow[]; problems: RowProblem[] } {
  const rows: IncomingRow[] = [];
  const problems: RowProblem[] = [];
  const ids = new Set<string>();
  const cell = (r: Record<string, string>, column: string | null) =>
    column ? (r[column] ?? "").trim() : "";

  table.rows.forEach((r, i) => {
    const line = i + 1;
    const fail = (message: string) => problems.push({ line, message });

    const date = parseDate(cell(r, mapping.date));
    if (!date) return fail(`Can't read the date "${cell(r, mapping.date)}"`);

    let amountCents: number | null;
    if (mapping.amount) {
      amountCents = parseAmount(cell(r, mapping.amount));
      if (amountCents !== null && mapping.spendingIsPositive && amountCents)
        amountCents = -amountCents;
    } else {
      // Banks disagree on signs here, so the column alone sets direction.
      const out = parseAmount(cell(r, mapping.moneyOut));
      const inn = parseAmount(cell(r, mapping.moneyIn));
      amountCents =
        out === null && inn === null
          ? null
          : Math.abs(inn ?? 0) - Math.abs(out ?? 0);
    }
    if (amountCents === null) return fail("Can't read the amount");

    const description =
      cell(r, mapping.description) || cell(r, mapping.merchant);
    if (!description) return fail("No description");
    const account = cell(r, mapping.account) || defaultAccount.trim();
    if (!account) return fail("No account name");

    const externalId = cell(r, mapping.externalId) || null;
    if (externalId) {
      if (ids.has(externalId))
        return fail(`Transaction ID "${externalId}" appears more than once`);
      ids.add(externalId);
    }
    rows.push({
      account: account.slice(0, 100),
      externalId: externalId?.slice(0, 200) ?? null,
      date,
      amountCents,
      description: description.slice(0, 500),
      merchant: cell(r, mapping.merchant).slice(0, 200) || null,
      bankCategory: cell(r, mapping.category).slice(0, 100) || null,
      status: /^(pending|true|yes)$/i.test(cell(r, mapping.status))
        ? "pending"
        : "posted",
    });
  });
  return { rows, problems };
}

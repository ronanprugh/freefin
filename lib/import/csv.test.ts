import { guessMapping, readCsv, toRows } from "./csv";
import { parseDate, today } from "@/lib/dates";
import { parseAmount } from "@/lib/money";
import { csvCell } from "@/lib/export";

const load = (text: string) => {
  const table = readCsv(text);
  return toRows(table, guessMapping(table), "Card");
};

it.each([
  ["$1,234.50", 123450],
  ["-12.3", -1230],
  ["(45.00)", -4500],
  ["12.00-", -1200],
  ["-$0.07", -7],
  [".5", 50],
  ["", null],
  ["abc", null],
  ["1.234", null],
  ["-", null],
])("reads the amount %s", (text, cents) =>
  expect(parseAmount(text)).toBe(cents),
);

it.each([
  ["2026-12-03", "2026-12-03"],
  ["12/3/2026", "2026-12-03"],
  ["12/03/26", "2026-12-03"],
  ["Dec 3, 2026", "2026-12-03"],
  ["2026-02-30", null],
  ["13/01/2026", null],
])("reads the date %s", (text, date) => expect(parseDate(text)).toBe(date));

it("uses the local day, not the UTC one", () =>
  expect(today("America/Chicago", new Date("2027-01-01T03:00:00Z"))).toBe(
    "2026-12-31",
  ));

it("detects when purchases are positive", () => {
  const { rows } = load(
    "Date,Description,Amount\n12/01/2026,A,5\n12/02/2026,B,6\n12/03/2026,Refund,-2\n",
  );
  expect(rows.map((r) => r.amountCents)).toEqual([-500, -600, 200]);
});

it("reads separate debit and credit columns with any sign", () => {
  const { rows } = load(
    "Date,Description,Debit,Credit\n12/01/2026,A,5.00,\n12/02/2026,B,-6.00,\n12/03/2026,Pay,,100\n",
  );
  expect(rows.map((r) => r.amountCents)).toEqual([-500, -600, 10000]);
});

it("skips a summary above the header and a byte-order mark", () => {
  const { rows } = load(
    '\uFEFFStatement,Dec\nTotal,9\nDate,Description,Amount\n12/01/2026,"A, Inc",-5\n',
  );
  expect(rows).toMatchObject([
    { description: "A, Inc", amountCents: -500, account: "Card" },
  ]);
});

it("reports unreadable rows and repeated IDs instead of guessing", () => {
  const { rows, problems } = load(
    "Transaction ID,Date,Description,Amount\n1,12/01/2026,A,-5\n1,12/02/2026,B,-6\n2,nope,C,-7\n3,12/02/2026,D,x\n",
  );
  expect(rows).toHaveLength(1);
  expect(problems.map((p) => p.line)).toEqual([2, 3, 4]);
});

it("keeps exported text from running as a formula", () => {
  expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
  expect(csvCell('a "b", c')).toBe('"a ""b"", c"');
  expect(csvCell(-5)).toBe("-5");
});

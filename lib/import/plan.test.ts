import {
  coverage,
  planImport,
  resolvePlan,
  rowKey,
  type ExistingTxn,
} from "./plan";
import type { IncomingRow } from "@/lib/types";

const row = (over: Partial<IncomingRow> = {}): IncomingRow => ({
  account: "Card",
  externalId: null,
  date: "2026-12-10",
  amountCents: -500,
  description: "CORNER COFFEE",
  merchant: null,
  bankCategory: null,
  status: "posted",
  ...over,
});
let n = 0;
const old = (
  over: Partial<IncomingRow> & { missing?: boolean } = {},
): ExistingTxn => {
  const r = row(over);
  return { ...r, id: `t${++n}`, merchantKey: rowKey(r), missing: false };
};
const shape = (p: ReturnType<typeof planImport>) => ({
  added: p.added.length,
  same: p.same.length,
  changed: p.changed.length,
  possible: p.possible.length,
  missing: p.missing.length,
});
const none = { added: 0, same: 0, changed: 0, possible: 0, missing: 0 };

describe("with transaction IDs", () => {
  const a = old({ externalId: "A" });
  it("keeps an identical row", () =>
    expect(shape(planImport([a], [row({ externalId: "A" })]))).toEqual({
      ...none,
      same: 1,
    }));
  it("ignores a new date and status", () =>
    expect(
      shape(
        planImport(
          [a],
          [row({ externalId: "A", date: "2026-12-14", status: "pending" })],
        ),
      ),
    ).toEqual({ ...none, same: 1 }));
  it.each([
    ["amount", { amountCents: -600 }],
    ["merchant", { description: "TEA HOUSE" }],
    ["account", { account: "Checking" }],
  ])("treats a new %s as changed", (_label, change) => {
    const p = planImport([a], [row({ externalId: "A", ...change })]);
    expect(p.changed).toEqual([{ id: a.id, row: 0 }]);
  });
  it("matches by content when a pending ID is replaced on posting", () =>
    expect(
      shape(
        planImport(
          [old({ externalId: "P1", status: "pending" })],
          [row({ externalId: "X9", date: "2026-12-12" })],
        ),
      ),
    ).toEqual({ ...none, same: 1 }));
});

describe("without transaction IDs", () => {
  it("keeps two identical charges as two", () => {
    expect(shape(planImport([], [row(), row()]))).toEqual({
      ...none,
      added: 2,
    });
    expect(shape(planImport([old()], [row(), row()]))).toEqual({
      ...none,
      same: 1,
      added: 1,
    });
    expect(shape(planImport([old(), old()], [row(), row()]))).toEqual({
      ...none,
      same: 2,
    });
  });
  it("doesn't swap two checks with the same amount", () => {
    const x = old({ description: "CHECK 1001" });
    const y = old({ description: "CHECK 1002" });
    const p = planImport(
      [x, y],
      [row({ description: "CHECK 1002" }), row({ description: "CHECK 1001" })],
    );
    expect(p.same).toEqual([
      { id: y.id, row: 0 },
      { id: x.id, row: 1 },
    ]);
  });
  it("asks about a new amount or a similar merchant", () => {
    const filler = row({
      date: "2026-12-01",
      description: "RENT",
      amountCents: -9,
    });
    for (const change of [
      { amountCents: -620 },
      { description: "CORNER COFFEE CHICAGO IL" },
    ]) {
      const p = planImport(
        [old()],
        [filler, row({ date: "2026-12-11", ...change })],
      );
      expect(shape(p)).toEqual({ ...none, added: 1, possible: 1 });
    }
  });
  it("doesn't pair a refund with a purchase", () =>
    expect(shape(planImport([old()], [row({ amountCents: 500 })]))).toEqual({
      ...none,
      added: 1,
      missing: 1,
    }));
  it("doesn't take a charge from before the file for a new one", () =>
    expect(shape(planImport([old({ date: "2026-12-08" })], [row()]))).toEqual({
      ...none,
      added: 1,
    }));
  it("still follows a pending charge from before the file", () =>
    expect(
      shape(
        planImport([old({ date: "2026-12-08", status: "pending" })], [row()]),
      ),
    ).toEqual({ ...none, same: 1 }));
  it("doesn't pair charges more than five days apart", () =>
    expect(
      shape(
        planImport(
          [old({ date: "2026-12-02" })],
          [row({ date: "2026-12-01", description: "RENT" }), row()],
        ),
      ),
    ).toEqual({ ...none, added: 2, missing: 1 }));
});

describe("missing", () => {
  const rows = [row({ date: "2026-12-05" }), row({ date: "2026-12-20" })];
  it("only looks inside the file's dates, per account", () => {
    const inside = old({ date: "2026-12-12", description: "BOOKS" });
    const p = planImport(
      [
        inside,
        old({ date: "2026-12-21", description: "BOOKS" }),
        old({ date: "2026-12-12", account: "Other" }),
      ],
      rows,
    );
    expect(p.missing).toEqual([inside.id]);
  });
});

it("applies the owner's answers to possible changes", () => {
  const t = old();
  const rows = [row({ amountCents: -700 })];
  const p = planImport([t], rows);
  const covers = () => coverage(rows)(t);
  expect(shape(resolvePlan(p, new Set(), covers))).toEqual({
    ...none,
    changed: 1,
  });
  expect(shape(resolvePlan(p, new Set([0]), covers))).toEqual({
    ...none,
    added: 1,
    missing: 1,
  });
});

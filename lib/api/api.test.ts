/** The API as a caller sees it, with two users in one database. */
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { openEmbedded, type DB } from "@/db";
import * as t from "@/db/schema";
import { guessMapping, readCsv, toRows } from "@/lib/import/csv";
import { createApiKey, loadApiKeys, removeApiKey } from "@/lib/server/api-keys";
import { OWNER_ID } from "@/lib/server/credentials";
import { commitImport, previewImport } from "@/lib/server/imports";
import type { Scope } from "@/lib/server/scope";
import { STARTER_CATEGORIES } from "@/lib/starter-categories";
import { ACTIONS, respond } from ".";

const file = readCsv(readFileSync("samples/1-first-upload.csv", "utf8"));
const { rows } = toRows(file, guessMapping(file), "");

let db: DB;
let a: Scope;
let b: Scope;
const keys: Record<string, string> = {};

/** The answer's shape differs by action, so tests read it loosely. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
async function call(
  name: string | null,
  body: object | string = {},
  key = keys.change,
): Promise<{ status: number; body: Loose }> {
  const r = await respond(
    db,
    new Request("http://x/api", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    name,
  );
  return { status: r.status, body: await r.json() };
}
const ok = async (name: string, body = {}, key?: string) => {
  const r = await call(name, body, key);
  expect(r.body.error).toBeUndefined();
  expect(r.status).toBe(200);
  return r.body;
};
const find = async (text: string, key?: string) =>
  (await ok("search_transactions", { text }, key)).transactions[0];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T18:00:00Z") });
  db = await openEmbedded();
  a = { db, userId: OWNER_ID };
  b = { db, userId: "other" };
  await db.insert(t.users).values({ id: b.userId, username: "alex" });
  await db
    .insert(t.categories)
    .values(STARTER_CATEGORIES.map((c) => ({ ...c, userId: b.userId })));
  await commitImport(a, {
    fileName: "x.csv",
    rows,
    digest: (await previewImport(a, rows)).digest,
    differentRows: [],
    flagMissing: true,
  });
  keys.read = await createApiKey(a, "Reader", "read");
  keys.change = await createApiKey(a, "Editor", "change");
  keys.other = await createApiKey(b, "Theirs", "change");
}, 60_000);
afterAll(() => {
  vi.useRealTimers();
});

it("refuses missing, wrong and removed keys, and stores only hashes", async () => {
  const gone = await createApiKey(a, "Gone", "change");
  const { id } = (await loadApiKeys(a)).find((k) => k.name === "Gone")!;
  await removeApiKey(b, id);
  expect((await call("list_rules", {}, gone)).status).toBe(200);
  await removeApiKey(a, id);
  for (const key of ["", "ff_x", gone, keys.read.slice(0, -1)])
    expect((await call("list_rules", {}, key)).status).toBe(401);
  const stored = JSON.stringify(await db.select().from(t.apiKeys));
  for (const key of Object.values(keys)) expect(stored).not.toContain(key);
});

it("lists only what a key can do", async () => {
  const names = async (key: string) =>
    (await call(null, {}, key)).body.actions.map((x: Loose) => x.name);
  expect(await names(keys.change)).toEqual(ACTIONS.map((x) => x.name));
  expect(ACTIONS).toHaveLength(23);
  expect(await names(keys.read)).toHaveLength(11);
  for (const x of ACTIONS.filter((x) => x.access === "change"))
    expect((await call(x.name, {}, keys.read)).status).toBe(403);
});

it("answers every read, and never with another user's data", async () => {
  for (const x of ACTIONS.filter((x) => x.access === "read")) {
    const mine = JSON.stringify(await ok(x.name, {}, keys.read));
    const theirs = JSON.stringify(await ok(x.name, {}, keys.other));
    if (x.name === "search_transactions") expect(mine).toContain("Noodle");
    expect(theirs).not.toMatch(/Noodle|Rewards Card/);
  }
});

it("searches with filters, in dollars", async () => {
  const all = await ok("search_transactions", { limit: 200 });
  expect(all.matches).toBe(rows.length);
  const r = await ok("search_transactions", {
    text: "noodle",
    category: "dining AND bars",
    account: "rewards card",
    direction: "out",
    from: "2026-12-26",
    to: "2026-12-26",
    min_amount: 31.4,
    max_amount: 31.4,
  });
  expect(r).toMatchObject({ matches: 1, money_out: -31.4, next_offset: null });
  expect(r.transactions[0]).toMatchObject({ amount: -31.4, pending: true });
  const page = await ok("search_transactions", { limit: 2, offset: 2 });
  expect(page.next_offset).toBe(4);
  expect(page.transactions[0].id).toBe(all.transactions[2].id);
});

it("agrees with itself about a month's spending", async () => {
  const s = await ok("get_spending", { month: "2026-12" });
  const sum = s.categories.reduce((n: number, c: Loose) => n + c.spent, 0);
  expect(sum).toBeCloseTo(s.spent, 2);
  expect(s.months.at(-1)).toEqual({ month: "2026-12", spent: s.spent });
});

it("makes each change, and undoes it", async () => {
  const before = await find("noodle");
  const one = { transaction_id: before.id };
  await ok("set_category", {
    transaction_ids: [before.id],
    category: "Travel",
  });
  expect((await find("noodle")).category).toBe("Travel");
  await ok("split_transaction", {
    ...one,
    parts: [
      { category: "Gifts and donations", amount: 1.4 },
      { category: "groceries", amount: 30 },
    ],
  });
  const { split } = await find("noodle");
  expect(split).toHaveLength(2);
  expect(split).toContainEqual({ category: "Groceries", amount: -30 });
  expect(split).toContainEqual({
    category: "Gifts and donations",
    amount: -1.4,
  });
  await ok("set_note", { ...one, note: "with Kim" });
  expect((await find("with kim")).id).toBe(before.id);
  await ok("rename_merchant", { ...one, name: "Soup Place" });
  expect((await find("soup")).merchant).toBe("Soup Place");
  for (let i = 0; i < 4; i++) await ok("undo_last");
  expect(await find("noodle")).toEqual(before);
});

it("previews, saves and changes a rule", async () => {
  const rule = { text: "noodle", category: "Travel" };
  const p = await ok("save_rule", { ...rule, preview: true });
  expect(p.saved).toBe(false);
  expect(p.matches).toBeGreaterThan(0);
  expect((await ok("list_rules")).rules).toHaveLength(0);
  await ok("save_rule", rule);
  const [saved] = (await ok("list_rules")).rules;
  expect(saved).toMatchObject({ on: true, when: { text: "noodle" } });
  await ok("change_rule", { rule_id: saved.id, change: "off" });
  expect((await ok("list_rules")).rules[0].on).toBe(false);
});

it("settles a review and marks recurring charges", async () => {
  const first = (await ok("list_review")).transactions[0];
  await ok("resolve_review", { transaction_id: first.id, choice: "accept" });
  const left = (await ok("list_review")).transactions;
  expect(left.map((x: Loose) => x.id)).not.toContain(first.id);

  const [charge] = (await ok("list_recurring")).active;
  await ok("mark_recurring", { id: charge.id, recurring: false });
  const hidden = await ok("list_recurring");
  expect(hidden.marked_not_recurring[0].id).toBe(charge.id);
  await ok("mark_recurring", { id: charge.id, recurring: true });
  expect((await ok("list_recurring")).marked_not_recurring).toEqual([]);
});

it("sets budget targets and reports against them", async () => {
  const targets = [
    { category: "groceries", target: 400 },
    { category: "Travel", target: 0.5 },
  ];
  await ok("set_budget", { targets });
  const s = await ok("get_spending", { month: "2026-12" });
  const spent = s.categories.find((c: Loose) => c.category === "Groceries");
  const b = await ok("get_budget");
  expect(b.categories[0]).toMatchObject({
    category: "Groceries",
    target: 400,
    spent: spent.spent,
  });
  expect(b.total.target).toBe(400.5);
  const rest = b.without_target.reduce((n: number, c: Loose) => n + c.spent, 0);
  expect(b.total.spent + rest).toBeCloseTo(s.spent, 2);
  const undone = await ok("set_budget", {
    targets: [{ category: "Travel", target: null }],
  });
  expect(undone.saved[0]).toMatchObject({ target: null, previous_target: 0.5 });
  expect((await ok("get_budget")).categories).toHaveLength(1);
  const income = { targets: [{ category: "Income", target: 5 }] };
  expect((await call("set_budget", income)).status).toBe(400);
  expect((await call("get_budget", { month: "2027-02" })).status).toBe(400);
});

it("creates and renames a category", async () => {
  await ok("save_category", { name: "Pets", kind: "expense" });
  const { id } = (await ok("list_categories")).categories.find(
    (c: Loose) => c.name === "Pets",
  );
  await ok("save_category", { category_id: id, name: "Animals" });
  const twice = await call("save_category", {
    name: "Animals",
    kind: "income",
  });
  expect(twice).toMatchObject({ status: 400 });
});

it("explains what was wrong, and changes nothing", async () => {
  const { id } = await find("noodle");
  const cases: [string, object | string, number, RegExp][] = [
    ["nothing", {}, 404, /no action/],
    ["set_note", "{", 400, /JSON/],
    ["set_note", { note: "x" }, 400, /transaction_id/],
    [
      "set_category",
      { transaction_ids: [id], category: "Nope" },
      400,
      /Travel/,
    ],
    [
      "set_category",
      { transaction_ids: ["x"], category: "Travel" },
      400,
      /exist/,
    ],
    ["save_rule", { category: "Travel" }, 400, /condition/],
    ["save_category", { name: "New" }, 400, /kind/],
    ["search_transactions", { min_amount: 1.234 }, 400, /decimals/],
    ["sync_banks", {}, 400, /No banks/],
    ["set_note", "x".repeat(100_001), 413, /too much/],
  ];
  for (const [name, body, status, error] of cases) {
    const r = await call(name, body);
    expect([name, r.status]).toEqual([name, status]);
    expect(r.body.error).toMatch(error);
  }
});

it("can't touch another user's rows by id", async () => {
  const mine = async () =>
    JSON.stringify([
      await db.select().from(t.transactions).orderBy(t.transactions.id),
      await db.select().from(t.rules).where(eq(t.rules.userId, a.userId)),
    ]);
  const before = await mine();
  const { id } = await find("noodle");
  const [rule] = (await ok("list_rules")).rules;
  const one = { transaction_id: id };
  const parts = [
    { category: "Travel", amount: 1.4 },
    { category: "Other", amount: 30 },
  ];
  for (const [name, body] of [
    ["set_category", { transaction_ids: [id], category: "Travel" }],
    [
      "set_category",
      { transaction_ids: [id], category: "Travel", whole_merchant: true },
    ],
    ["split_transaction", { ...one, parts }],
    ["set_note", { ...one, note: "x" }],
    ["rename_merchant", { ...one, name: "x" }],
    ["resolve_review", { ...one, choice: "accept" }],
    ["save_rule", { category: "Travel", same_merchant_as: id }],
    ["save_rule", { category: "Travel", text: "x", rule_id: rule.id }],
    ["change_rule", { rule_id: rule.id, change: "on" }],
  ] as const)
    expect((await call(name, body, keys.other)).status).toBe(400);
  expect(await ok("undo_last", {}, keys.other)).toEqual({ undone: null });
  expect(await mine()).toBe(before);
});

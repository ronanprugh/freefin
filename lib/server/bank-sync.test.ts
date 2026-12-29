/** Bank sync against a stand-in for Plaid. */
import { and, eq } from "drizzle-orm";
import { openEmbedded, type DB } from "@/db";
import * as t from "@/db/schema";
import * as banks from "./bank-sync";
import { OWNER_ID } from "./credentials";
import type { SyncRange } from "@/lib/sync-range";
import type { IncomingRow } from "@/lib/types";
import { commitImport, previewImport } from "./imports";
import type { Scope } from "./scope";
import * as store from "./transactions";

vi.stubEnv("ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"));

const SECRET = "secret0123456789";
const keys = {
  clientId: "client0123456789",
  secret: SECRET,
  environment: "production" as const,
};

interface Row {
  id: string;
  date: string;
  amount: number;
  name: string;
  account?: string;
  pending?: boolean;
  was?: string;
  authorized?: string;
}
let feed: Row[];
let trades: object[];
let holdings: object[];
let closes: Record<string, number> | null;
let shared: object[];
let logo: string | null;
let failWith: Record<string, string>;
let calls: { path: string; body: Record<string, never> }[];

const answers: Record<string, (body: never) => object> = {
  "/institutions/get": () => ({ institutions: [] }),
  "/link/token/create": () => ({ link_token: "link-1" }),
  "/item/public_token/exchange": () => ({
    access_token: "access-token-1",
    item_id: "item-1",
  }),
  "/item/remove": () => ({}),
  "/item/get": () => ({ item: { institution_id: "ins_1" } }),
  "/institutions/get_by_id": () => ({ institution: { logo } }),
  "/accounts/get": () => ({ accounts: shared }),
  "/transactions/get": (body: {
    start_date: string;
    options: { offset: number; account_ids: string[] };
  }) => {
    const all = feed.filter((r) => r.date >= body.start_date);
    return {
      total_transactions: all.length,
      // Two at a time, so reading page by page is always tested.
      transactions: all
        .slice(body.options.offset, body.options.offset + 2)
        .map((r) => ({
          transaction_id: r.id,
          pending_transaction_id: r.was ?? null,
          account_id: r.account ?? "chk",
          amount: r.amount,
          date: r.date,
          authorized_date: r.authorized ?? null,
          name: r.name,
          original_description: r.name.toUpperCase(),
          merchant_name: r.name,
          personal_finance_category: { primary: "GENERAL_MERCHANDISE" },
          pending: r.pending ?? false,
        })),
    };
  },
  "/investments/transactions/get": () => ({
    total_investment_transactions: trades.length,
    investment_transactions: trades,
    securities: [{ security_id: "fund", ticker_symbol: "FUND", type: "etf" }],
  }),
  "/investments/holdings/get": () => ({
    holdings,
    securities: [{ security_id: "fund", ticker_symbol: "FUND", type: "etf" }],
  }),
};

let db: DB;
let q: Scope;
const all = () =>
  db.select().from(t.transactions).where(eq(t.transactions.userId, q.userId));
const named = async (merchant: string) =>
  (await all()).filter((r) => r.merchant === merchant);
const linked = async (
  target: "new" | "skip" = "new",
  since = "2026-12-01",
  investments: "new" | "skip" = "skip",
) => {
  await banks.saveKeys(q, keys);
  const id = await banks.finishLink(q, "public-1", "Sample Bank");
  const found = await db.select().from(t.bankAccounts);
  const of = (plaidId: string) => found.find((a) => a.plaidId === plaidId)!.id;
  await banks.chooseAccounts(q, id, [
    { id: of("chk"), include: target === "new", since },
    { id: of("inv"), include: investments === "new", since },
  ]);
  return id;
};

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T18:00:00Z") });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const { pathname, host } = new URL(url);
    if (host.includes("yahoo")) {
      calls.push({ path: pathname, body: {} });
      if (!closes) return new Response("Busy", { status: 429 });
      const quote = [{ close: Object.values(closes) }];
      const timestamp = Object.keys(closes).map(
        (day) => Date.parse(`${day}T14:30:00Z`) / 1000,
      );
      const meta = { currency: "USD", gmtoffset: -18000 };
      return Response.json({
        chart: { result: [{ meta, timestamp, indicators: { quote } }] },
      });
    }
    const body = JSON.parse(init.body as string);
    calls.push({ path: pathname, body });
    const code = failWith[pathname];
    return code
      ? Response.json({ error_code: code }, { status: 400 })
      : Response.json(answers[pathname](body as never));
  });
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
beforeEach(async () => {
  vi.setSystemTime(new Date("2026-12-28T18:00:00Z"));
  db = await openEmbedded();
  q = { db, userId: OWNER_ID };
  failWith = {};
  calls = [];
  trades = [];
  holdings = [];
  closes = null;
  logo = null;
  shared = [
    { account_id: "chk", name: "Checking", mask: "1111", type: "depository" },
    { account_id: "inv", name: "Brokerage", mask: null, type: "investment" },
  ];
  feed = [
    { id: "a", date: "2026-12-20", amount: 12.5, name: "Harbor Books" },
    { id: "b", date: "2026-12-22", amount: -900, name: "Sample Payroll" },
    {
      id: "c",
      date: "2026-12-27",
      amount: 40,
      name: "Blue Door Bistro",
      pending: true,
    },
  ];
}, 30_000);

it("stores keys and bank access only in encrypted form", async () => {
  await linked();
  const [key] = await db.select().from(t.plaidKeys);
  const [link] = await db.select().from(t.bankLinks);
  expect(JSON.stringify([key, link])).not.toMatch(/secret0123|access-token/);
  // A value copied to another user can't be read there.
  await db.insert(t.users).values({ id: "other", username: "alex" });
  await db.insert(t.plaidKeys).values({ ...key, userId: "other" });
  await expect(
    banks.startLink({ db, userId: "other" }, { kind: "bank" }),
  ).rejects.toThrow();
  expect(JSON.stringify(await banks.loadBanks(q))).not.toMatch(
    /secret0123|access-token|v1\./,
  );
});

it("refuses keys that Plaid refuses", async () => {
  failWith["/institutions/get"] = "INVALID_API_KEYS";
  await expect(banks.saveKeys(q, keys)).rejects.toThrow(/didn't accept/);
  expect(await db.select().from(t.plaidKeys)).toEqual([]);
});

it("adds each transaction once, page by page", async () => {
  const id = await linked();
  expect(await banks.syncLink(q, id)).toEqual({
    added: 3,
    changed: 0,
    missing: 0,
  });
  expect(await named("Harbor Books")).toMatchObject([{ amountCents: -1250 }]);
  expect(await named("Sample Payroll")).toMatchObject([{ amountCents: 90000 }]);
  expect(await banks.syncLink(q, id)).toMatchObject({ added: 0, changed: 0 });
  expect(await all()).toHaveLength(3);
  // A sync that found nothing isn't recorded as an upload.
  expect(await db.select().from(t.uploads)).toHaveLength(1);
});

it("keeps a correction when a pending charge posts under a new ID", async () => {
  const id = await linked();
  await banks.syncLink(q, id);
  const [meal] = await named("Blue Door Bistro");
  await store.setCategory(q, [meal.id], "gifts");
  feed[2] = {
    id: "c2",
    was: "c",
    date: "2026-12-28",
    amount: 40,
    name: "Blue Door Bistro",
  };
  expect(await banks.syncLink(q, id)).toMatchObject({ added: 0, changed: 0 });
  expect(await named("Blue Door Bistro")).toMatchObject([
    { id: meal.id, categoryId: "gifts", externalId: "c2", status: "posted" },
  ]);
});

it("resets a charge whose amount changed when it posted", async () => {
  const id = await linked();
  await banks.syncLink(q, id);
  const [meal] = await named("Blue Door Bistro");
  await store.setCategory(q, [meal.id], "gifts");
  feed[2] = {
    id: "c2",
    was: "c",
    date: "2026-12-28",
    amount: 48,
    name: "Blue Door Bistro",
  };
  expect(await banks.syncLink(q, id)).toMatchObject({ added: 0, changed: 1 });
  expect(await named("Blue Door Bistro")).toMatchObject([
    { id: meal.id, amountCents: -4800, reviewReason: "changed" },
  ]);
});

it("asks once about a charge the bank removed", async () => {
  const id = await linked();
  feed.unshift({ id: "z", date: "2026-12-05", amount: 1, name: "Early" });
  await banks.syncLink(q, id);
  feed = feed.filter((r) => r.id !== "a");
  expect(await banks.syncLink(q, id)).toMatchObject({ missing: 1 });
  expect(await banks.syncLink(q, id)).toMatchObject({ missing: 0 });
  const [books] = await named("Harbor Books");
  expect(books.reviewReason).toBe("missing");
  await store.acceptReview(q, books.id);
  expect(await banks.syncLink(q, id)).toMatchObject({ missing: 0 });
  expect((await named("Harbor Books"))[0].reviewReason).not.toBe("missing");
});

const upload = async (rows: Partial<IncomingRow>[]) => {
  const full = rows.map((r) => ({
    account: "Checking",
    externalId: "a",
    date: "2026-12-20",
    amountCents: -1250,
    description: "HARBOR BOOKS",
    merchant: "Harbor Books",
    bankCategory: null,
    status: "posted" as const,
    ...r,
  }));
  const { digest } = await previewImport(q, full);
  return commitImport(q, {
    fileName: "x.csv",
    rows: full,
    digest,
    differentRows: [],
    flagMissing: true,
  });
};

it("keeps uploaded and synced accounts apart", async () => {
  // The same name, the same charge and even the same bank ID.
  await upload([{}]);
  const id = await linked();
  expect(await banks.syncLink(q, id)).toMatchObject({ added: 3, missing: 0 });
  const list = await db.select().from(t.accounts);
  expect(list).toHaveLength(2);
  const synced = list.find((a) => a.bank)!;
  expect(synced).toMatchObject({
    name: "Checking 1111",
    bank: "Sample Bank",
    mask: "1111",
  });
  expect(await named("Harbor Books")).toHaveLength(2);

  // Each only ever updates its own.
  expect(await upload([{}])).toMatchObject({ added: 0, unchanged: 1 });
  expect(await banks.syncLink(q, id)).toMatchObject({ added: 0, missing: 0 });
  await expect(upload([{ account: "Checking 1111" }])).rejects.toThrow(/Plaid/);
  await store.setNickname(q, synced.id, "Bills");
  await expect(upload([{ account: "bills" }])).rejects.toThrow(/Plaid/);
  expect(await all()).toHaveLength(4);
});

it("carries on in the same account when a bank is linked again", async () => {
  const id = await linked();
  await banks.syncLink(q, id);
  const [before] = await db.select().from(t.accounts);
  await store.setNickname(q, before.id, "Bills");
  const [books] = await named("Harbor Books");
  await store.setCategory(q, [books.id], "gifts");
  await banks.unlink(q, id);
  await expect(upload([{ account: "Checking" }])).rejects.toThrow(/Plaid/);

  // Plaid gives everything new ids.
  shared = shared.map((a) => ({ ...a, account_id: "chk2" })).slice(0, 1);
  feed = feed.map((r) => ({ ...r, id: `${r.id}2`, account: "chk2" }));
  const again = await banks.finishLink(q, "public-2", "Sample Bank");
  const [found] = (await banks.loadBanks(q)).links[0].accounts;
  // A week before the newest one here.
  expect(found).toMatchObject({
    state: "new",
    nickname: "Bills",
    since: "2026-12-20",
  });
  await banks.chooseAccounts(q, again, [
    { id: found.id, include: true, since: found.since },
  ]);
  expect(await banks.syncLink(q, again)).toMatchObject({
    added: 0,
    missing: 0,
  });
  expect(await db.select().from(t.accounts)).toHaveLength(1);
  expect(await named("Harbor Books")).toMatchObject([
    { id: books.id, categoryId: "gifts", externalId: "a2" },
  ]);
});

it("finds the same account after leaving it out for a while", async () => {
  const id = await linked();
  await banks.syncLink(q, id);
  const [a] = (await banks.loadBanks(q)).links[0].accounts.filter(
    (x) => x.state === "in",
  );
  for (const include of [false, true])
    await banks.chooseAccounts(q, id, [{ id: a.id, include, since: a.since }]);
  expect(await db.select().from(t.accounts)).toHaveLength(1);
  expect(await banks.syncLink(q, id)).toMatchObject({ added: 0 });
});

it("nicknames an account without breaking uploads", async () => {
  await upload([{}, { account: "Card", externalId: "z" }]);
  const list = await db.select().from(t.accounts);
  const checking = list.find((a) => a.name === "Checking")!;
  const nickname = async () =>
    (
      await db.select().from(t.accounts).where(eq(t.accounts.id, checking.id))
    )[0].nickname;
  await store.setNickname(q, checking.id, "Everyday");
  expect(await upload([{}])).toMatchObject({ added: 0, unchanged: 1 });
  expect(await upload([{ account: "everyday" }])).toMatchObject({ added: 0 });
  await expect(store.setNickname(q, checking.id, "card")).rejects.toThrow(
    /already/,
  );
  expect(await nickname()).toBe("Everyday");
  await store.setNickname(q, checking.id, "");
  expect(await nickname()).toBeNull();
});

it("imports nothing from before the start date", async () => {
  // Bought before the start, processed after it.
  feed[1] = { ...feed[1], authorized: "2026-12-19" };
  const id = await linked("new", "2026-12-21");
  expect(await banks.syncLink(q, id)).toMatchObject({ added: 1 });
});

it("goes back to the start at first, then only a month", async () => {
  const id = await linked("new", "2026-06-01");
  const from = () =>
    calls.filter((c) => c.path === "/transactions/get").at(-1)!.body.start_date;
  await banks.syncLink(q, id);
  expect(from()).toBe("2026-06-01");
  vi.setSystemTime(new Date("2026-12-30T18:00:00Z"));
  await banks.syncLink(q, id);
  expect(from()).toBe("2026-06-01");
  vi.setSystemTime(new Date("2027-01-10T18:00:00Z"));
  await banks.syncLink(q, id);
  expect(from()).toBe("2026-11-30");
});

it("reads as far back as asked, without leaving a gap", async () => {
  feed.push({ id: "old", date: "2025-03-05", amount: 7, name: "Old Shop" });
  const id = await linked("new", "2026-06-01");
  const from = async (range?: SyncRange) => {
    await banks.syncLink(q, id, range);
    return calls.filter((c) => c.path === "/transactions/get").at(-1)!.body
      .start_date;
  };
  // Nothing has been read yet, so the choice doesn't matter.
  expect(await from("month")).toBe("2026-06-01");
  expect(await from("month")).toBe("2026-11-27");
  expect(await from("quarter")).toBe("2026-09-27");
  // Never past the start date, except for all time.
  expect(await from("year")).toBe("2026-06-01");
  expect(await named("Old Shop")).toEqual([]);

  failWith["/transactions/get"] = "INTERNAL_SERVER_ERROR";
  await expect(banks.syncLink(q, id, "all")).rejects.toThrow();
  const start = async () =>
    (await db.select().from(t.bankAccounts)).find((a) => a.plaidId === "chk")!
      .since;
  expect(await start()).toBe("2026-06-01");
  failWith = {};
  expect(await from("all")).toBe("2024-12-28");
  expect(await start()).toBe("2024-12-28");
  expect(await named("Old Shop")).toHaveLength(1);

  // Two months without a sync.
  vi.setSystemTime(new Date("2027-03-01T18:00:00Z"));
  expect(await from("month")).toBe("2026-11-28");
});

it("extends the net worth history when it reads further back", async () => {
  const [chk] = shared;
  shared = [{ ...chk, balances: { current: 1000 } }];
  feed.push({ id: "old", date: "2026-08-05", amount: 7, name: "Old Shop" });
  await banks.saveKeys(q, keys);
  const id = await banks.finishLink(q, "public-1", "Sample Bank");
  const [a] = await db.select().from(t.bankAccounts);
  await banks.chooseAccounts(q, id, [
    { id: a.id, include: true, since: "2026-12-01" },
  ]);
  const months = async () =>
    (await db.select().from(t.balances).orderBy(t.balances.day))
      .filter((b) => b.estimated)
      .map((b) => b.day.slice(0, 7));
  await banks.syncLink(q, id);
  expect(await months()).toEqual(["2026-12"]);
  vi.setSystemTime(new Date("2027-01-20T18:00:00Z"));
  await banks.syncLink(q, id, "all");
  // From the oldest transaction, not from two years ago.
  expect(await months()).toEqual([
    "2026-08",
    "2026-09",
    "2026-10",
    "2026-11",
    "2026-12",
  ]);
});

it("syncs investment activity into an investment account", async () => {
  trades = [
    {
      investment_transaction_id: "i1",
      account_id: "inv",
      amount: -6.4,
      date: "2026-12-10",
      name: "ACORN GROWTH FUND",
      type: "cash",
      subtype: "dividend",
    },
  ];
  const id = await linked("skip", "2026-12-01", "new");
  await banks.syncLink(q, id);
  expect(await all()).toMatchObject([
    { amountCents: 640, categoryId: "investment-income" },
  ]);
  expect(calls.some((c) => c.path === "/transactions/get")).toBe(false);
});

it("notes an expired sign-in, and saves what the other half returned", async () => {
  const id = await linked("new", "2026-12-01", "new");
  failWith["/investments/transactions/get"] = "ITEM_LOGIN_REQUIRED";
  await expect(banks.syncLink(q, id)).rejects.toThrow(/sign in again/);
  expect(await all()).toHaveLength(3);
  const state = async () => (await banks.loadBanks(q)).links[0];
  expect(await state()).toMatchObject({ needsSignIn: true, synced: null });
  failWith = {};
  await banks.reconnect(q, id);
  await banks.syncLink(q, id);
  expect(await state()).toMatchObject({ needsSignIn: false, problem: null });
});

it("keeps bank access if looking up the accounts fails", async () => {
  await banks.saveKeys(q, keys);
  failWith["/accounts/get"] = "INTERNAL_SERVER_ERROR";
  await expect(banks.finishLink(q, "p", "Sample Bank")).rejects.toThrow();
  failWith = {};
  const [link] = await db.select().from(t.bankLinks);
  await banks.reconnect(q, link.id);
  expect(await db.select().from(t.bankAccounts)).toHaveLength(2);
});

it("ends access at Plaid before forgetting a bank", async () => {
  const id = await linked();
  await banks.syncLink(q, id);
  await expect(banks.removeKeys(q)).rejects.toThrow(/Unlink/);
  await expect(
    banks.saveKeys(q, { ...keys, clientId: "another0123456" }),
  ).rejects.toThrow(/Unlink/);
  failWith["/item/remove"] = "INTERNAL_SERVER_ERROR";
  await expect(banks.unlink(q, id)).rejects.toThrow();
  expect(await db.select().from(t.bankLinks)).toHaveLength(1);
  failWith = {};
  await banks.unlink(q, id);
  expect(await db.select().from(t.bankLinks)).toEqual([]);
  expect(await all()).toHaveLength(3);
});

it("deletes links and keys with everything else", async () => {
  await banks.syncLink(q, await linked());
  expect(await banks.endAllAccess(q)).toEqual([]);
  await store.deleteEverything(q);
  for (const table of [t.plaidKeys, t.bankLinks, t.bankAccounts, t.accounts])
    expect(await db.select().from(table)).toEqual([]);
});

it("keeps users apart, and one failure doesn't stop the rest", async () => {
  const mineId = await linked();
  const other: Scope = { db, userId: "other" };
  await db.insert(t.users).values({ id: "other", username: "alex" });
  for (const work of [
    () => banks.syncLink(other, mineId),
    () => banks.unlink(other, mineId),
    () => banks.reconnect(other, mineId),
    () => banks.startLink(other, { linkId: mineId }),
  ])
    await expect(work()).rejects.toThrow();
  const [account] = await db
    .select()
    .from(t.bankAccounts)
    .where(and(eq(t.bankAccounts.plaidId, "chk")));
  await expect(
    banks.chooseAccounts(other, mineId, [
      { id: account.id, include: true, since: "2026-12-01" },
    ]),
  ).rejects.toThrow();
  expect((await banks.loadBanks(other)).links).toEqual([]);

  // The other user's link is broken: its access can't even be decrypted.
  const [link] = await db.select().from(t.bankLinks);
  await db
    .insert(t.bankLinks)
    .values({ ...link, id: "broken", userId: "other" });
  await db.insert(t.accounts).values({ id: "x", userId: "other", name: "X" });
  await db.insert(t.bankAccounts).values({
    ...account,
    id: "y",
    userId: "other",
    linkId: "broken",
    accountId: "x",
  });
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await banks.syncEveryone(db)).toEqual({ synced: 1, failed: 1 });
  log.mockRestore();
  expect(await all()).toHaveLength(3);
});

it("doesn't call new wording for the same charge a change", async () => {
  const id = await linked();
  await banks.syncLink(q, id);
  const [books] = await named("Harbor Books");
  await store.setCategory(q, [books.id], "gifts");
  // Once under the same ID, and once under a new one.
  feed[0] = { ...feed[0], name: "HARBOR BOOKS LLC STORE" };
  expect(await banks.syncLink(q, id)).toMatchObject({ added: 0, changed: 0 });
  feed[0] = { ...feed[0], id: "a2", name: "Harbor Bookstore" };
  expect(await banks.syncLink(q, id)).toMatchObject({ added: 0, changed: 0 });
  expect(await named("Harbor Bookstore")).toMatchObject([
    { id: books.id, categoryId: "gifts", reviewReason: null },
  ]);
});

it("offers accounts that are shared later, and drops ones that aren't", async () => {
  const id = await linked();
  await banks.syncLink(q, id);
  shared.push({
    account_id: "new",
    name: "Card",
    mask: "2222",
    type: "credit",
  });
  expect(await banks.reconnect(q, id)).toBe(true);
  const names = async () =>
    (await banks.loadBanks(q)).links[0].accounts.map((a) => a.name);
  expect(await names()).toEqual(["Brokerage", "Card", "Checking"]);
  const update = await banks.startLink(q, { linkId: id });
  expect(update).toBe("link-1");
  expect(calls.at(-1)!.body).toMatchObject({
    access_token: "access-token-1",
    update: { account_selection_enabled: true },
  });

  // The bank stopped sharing one that is in use.
  shared = shared.slice(1);
  await expect(banks.syncLink(q, id)).rejects.toThrow(/sign in again/);
  await banks.reconnect(q, id);
  expect(await names()).toEqual(["Brokerage", "Card"]);
  expect(await all()).toHaveLength(3);
});

it("deletes only transactions, and the next sync starts over", async () => {
  const id = await linked("new", "2026-12-21");
  await banks.syncLink(q, id);
  await store.saveRule(q, {
    conditions: { text: "bistro" },
    categoryId: "gifts",
  });
  vi.setSystemTime(new Date("2027-02-20T18:00:00Z"));
  expect(await store.deleteTransactions(q)).toBe(2);
  expect(await all()).toEqual([]);
  expect(await db.select().from(t.rules)).toHaveLength(1);
  expect(await db.select().from(t.bankLinks)).toHaveLength(1);
  expect(await banks.syncLink(q, id)).toMatchObject({ added: 2 });
  expect(await named("Blue Door Bistro")).toMatchObject([
    { categoryId: "gifts" },
  ]);
});

it("can delete a bank's accounts and transactions when unlinking", async () => {
  const id = await linked();
  await banks.syncLink(q, id);
  await upload([{ account: "Other bank" }]);
  // Left out since, but its history is still here.
  const [chk] = (await banks.loadBanks(q)).links[0].accounts.filter(
    (a) => a.state === "in",
  );
  await banks.chooseAccounts(q, id, [
    { id: chk.id, include: false, since: chk.since },
  ]);

  failWith["/item/remove"] = "INTERNAL_SERVER_ERROR";
  await expect(banks.unlink(q, id, true)).rejects.toThrow();
  expect(await all()).toHaveLength(4);
  failWith = {};
  expect(await banks.unlink(q, id, true)).toBe(3);
  expect(await db.select().from(t.accounts)).toMatchObject([
    { name: "Other bank" },
  ]);
  expect(await all()).toHaveLength(1);
});

it("keeps one balance a day, with cards as money owed", async () => {
  const [chk] = shared;
  const card = {
    account_id: "inv",
    name: "Card",
    mask: "2222",
    type: "credit",
    subtype: "credit card",
  };
  const now = (checking: number | null, owed: number, code = "USD") => {
    shared = [
      { ...chk, balances: { current: checking, iso_currency_code: "USD" } },
      { ...card, balances: { current: owed, iso_currency_code: code } },
    ];
  };
  const saved = async () =>
    (await db.select().from(t.balances))
      .filter((b) => !b.estimated)
      .map((b) => [b.day, b.cents])
      .sort((x, y) => (`${x}` < `${y}` ? -1 : 1));

  now(100.1, 40.25);
  const id = await linked("new", "2026-12-01", "new");
  await banks.syncLink(q, id);
  now(90, 0);
  await banks.syncLink(q, id);
  expect(await saved()).toEqual([
    ["2026-12-28", 0],
    ["2026-12-28", 9000],
  ]);
  const list = await db.select().from(t.accounts);
  expect(list.find((a) => a.name === "Card")).toMatchObject({
    owed: true,
    subtype: "credit card",
  });
  expect(list.find((a) => a.name === "Checking")).toMatchObject({
    owed: false,
  });

  // Saved even when transactions can't be read. Unknown amounts are left out.
  vi.setSystemTime(new Date("2026-12-29T18:00:00Z"));
  now(null, 12.5);
  failWith["/transactions/get"] = "INTERNAL_SERVER_ERROR";
  await expect(banks.syncLink(q, id)).rejects.toThrow();
  now(null, 99, "EUR");
  await expect(banks.syncLink(q, id)).rejects.toThrow();
  expect(await saved()).toHaveLength(3);
  expect(await saved()).toContainEqual(["2026-12-29", -1250]);

  await banks.unlink(q, id, true);
  expect(await saved()).toEqual([]);
});

it("saves the bank's logo once, and never fails because of it", async () => {
  const saved = async () => (await db.select().from(t.bankLinks))[0].logo;
  const asked = () => calls.filter((c) => c.path === "/item/get").length;
  failWith["/item/get"] = "INTERNAL_SERVER_ERROR";
  const id = await linked();
  await banks.syncLink(q, id);
  expect(await saved()).toBeNull();
  failWith = {};
  logo = "PHN2Zz4=";
  await banks.syncLink(q, id);
  expect(await saved()).toBeNull();
  logo = "iVBORw0KGgoAAA==";
  await banks.syncLink(q, id);
  expect(await saved()).toBe(logo);
  const before = asked();
  await banks.syncLink(q, id);
  expect(asked()).toBe(before);
});

it("works out earlier months once, when it syncs", async () => {
  const [chk] = shared;
  shared = [{ ...chk, balances: { current: 1000 } }];
  feed = [
    { id: "a", date: "2026-10-15", amount: 40, name: "Harbor Books" },
    { id: "b", date: "2026-12-20", amount: -300, name: "Sample Payroll" },
    { id: "c", date: "2026-12-27", amount: 9, name: "Cafe", pending: true },
  ];
  await banks.saveKeys(q, keys);
  const id = await banks.finishLink(q, "public-1", "Sample Bank");
  const [a] = await db.select().from(t.bankAccounts);
  await banks.chooseAccounts(q, id, [
    { id: a.id, include: true, since: "2026-10-01" },
  ]);
  await banks.syncLink(q, id);
  const saved = async () =>
    (await db.select().from(t.balances).orderBy(t.balances.day)).map((b) => [
      b.day,
      b.cents,
      b.estimated,
    ]);
  const today = ["2026-12-28", 100000, false];
  expect(await saved()).toEqual([
    ["2026-10-01", 74000, true],
    ["2026-11-01", 70000, true],
    ["2026-12-01", 70000, true],
    today,
  ]);

  // Older transactions still arrive in the first week.
  feed.push({ id: "d", date: "2026-10-20", amount: 10, name: "Late" });
  await banks.syncLink(q, id);
  expect((await saved())[0]).toEqual(["2026-10-01", 75000, true]);

  // After that, what was saved stays.
  const before = await saved();
  vi.setSystemTime(new Date("2027-01-10T18:00:00Z"));
  feed.push({ id: "e", date: "2026-12-29", amount: 500, name: "Later" });
  await banks.syncLink(q, id);
  expect(await saved()).toEqual([...before, ["2027-01-10", 100000, false]]);
});

it("values past investments with that day's shares and prices", async () => {
  shared = [
    { account_id: "chk", name: "Checking", mask: "1111", type: "depository" },
    {
      account_id: "inv",
      name: "Brokerage",
      type: "investment",
      balances: { current: 1000 },
    },
  ];
  holdings = [
    {
      security_id: "fund",
      quantity: 10,
      institution_price: 100,
      institution_value: 1000,
    },
  ];
  trades = [
    {
      investment_transaction_id: "i1",
      account_id: "inv",
      security_id: "fund",
      amount: 360,
      date: "2026-11-16",
      name: "Buy Fund",
      type: "buy",
      subtype: "buy",
      quantity: 4,
      price: 90,
    },
    {
      investment_transaction_id: "i2",
      account_id: "inv",
      amount: -360,
      date: "2026-11-16",
      name: "Deposit",
      type: "cash",
      subtype: "deposit",
    },
  ];
  const id = await linked("skip", "2026-11-01", "new");
  const saved = async () =>
    (await db.select().from(t.balances).orderBy(t.balances.day))
      .filter((b) => b.estimated)
      .map((b) => [b.day, b.cents, b.priced]);

  // Without prices it follows the money moved in.
  await banks.syncLink(q, id);
  expect(await saved()).toEqual([
    ["2026-11-01", 64000, false],
    ["2026-12-01", 100000, false],
  ]);

  // It tries again, even after the first week.
  vi.setSystemTime(new Date("2027-01-10T18:00:00Z"));
  closes = { "2026-10-30": 80, "2026-12-01": 95, "2027-01-08": 100 };
  await banks.syncLink(q, id);
  const priced = [
    ["2026-11-01", 48000, true],
    ["2026-12-01", 95000, true],
  ];
  expect(await saved()).toEqual(priced);

  // Then it's done.
  calls = [];
  await banks.syncLink(q, id);
  expect(await saved()).toEqual(priced);
  expect(
    calls.filter((c) => c.path === "/investments/holdings/get"),
  ).toHaveLength(1);
  expect(calls.filter((c) => c.path.includes("FUND"))).toEqual([]);
});

it("replaces holdings on each sync, and keeps them if the bank can't say", async () => {
  const held = async () =>
    (
      await db.select().from(t.holdings).where(eq(t.holdings.userId, q.userId))
    ).map(({ name, ticker, quantity, cents, costCents, day }) => ({
      name,
      ticker,
      quantity,
      cents,
      costCents,
      day,
    }));
  const lot = {
    account_id: "inv",
    security_id: "fund",
    institution_price: 10,
  };
  holdings = [
    { ...lot, quantity: 2, institution_value: 20, cost_basis: 15 },
    { ...lot, quantity: 1, institution_value: 10, cost_basis: 5 },
    { ...lot, account_id: "stranger", quantity: 9, institution_value: 90 },
  ];
  const id = await linked("skip", "2026-12-01", "new");
  await banks.syncLink(q, id);
  const first = {
    name: "FUND",
    ticker: "FUND",
    quantity: 3,
    cents: 3000,
    costCents: 2000,
    day: "2026-12-28",
  };
  expect(await held()).toEqual([first]);

  failWith["/investments/holdings/get"] = "PRODUCTS_NOT_SUPPORTED";
  const log = vi.spyOn(console, "warn").mockImplementation(() => {});
  await banks.syncLink(q, id);
  log.mockRestore();
  expect(await held()).toEqual([first]);

  failWith = {};
  holdings = [];
  await banks.syncLink(q, id);
  expect(await held()).toEqual([]);
});

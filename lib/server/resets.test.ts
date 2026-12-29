import { eq } from "drizzle-orm";
import { openEmbedded, type DB } from "@/db";
import { passwordResets, sessions, users } from "@/db/schema";
import { credentialById, OWNER_ID } from "./credentials";
import { createReset, isResetOpen, loadPeople, redeemReset } from "./resets";
import type { Scope } from "./scope";

let db: DB;
let admin: Scope;
beforeAll(async () => {
  db = await openEmbedded();
  admin = { db, userId: OWNER_ID };
  await db.insert(users).values([
    { id: "a", username: "Alex", passwordHash: "old-a" },
    { id: "b", username: "Kim", passwordHash: "old-b" },
  ]);
}, 30_000);
const hashOf = async (id: string) => (await credentialById(db, id, ""))?.hash;

it("changes one person's password, once, and signs them out", async () => {
  for (const userId of ["a", "b"])
    await db.insert(sessions).values({
      tokenHash: userId,
      userId,
      expiresAt: new Date(Date.now() + 60_000),
    });
  const token = await createReset(admin, "a");
  expect(JSON.stringify(await db.select().from(passwordResets))).not.toContain(
    token,
  );
  expect(await hashOf("a")).toBe("old-a");

  const used = await Promise.all([
    redeemReset(db, token, "new"),
    redeemReset(db, token, "newer"),
  ]);
  expect(used.filter((u) => u === "a")).toHaveLength(1);
  expect(used.filter((u) => u === null)).toHaveLength(1);
  expect(await hashOf("a")).toMatch(/^new/);
  expect(await hashOf("b")).toBe("old-b");
  expect((await db.select().from(sessions)).map((s) => s.userId)).toEqual([
    "b",
  ]);
});

it("refuses replaced, expired and made-up links", async () => {
  const first = await createReset(admin, "b");
  const second = await createReset(admin, "b");
  expect(await isResetOpen(db, first)).toBe(false);
  expect(await isResetOpen(db, second)).toBe(true);
  await db
    .update(passwordResets)
    .set({ expiresAt: new Date(Date.now() - 1000) })
    .where(eq(passwordResets.userId, "b"));
  for (const token of [first, second, ""])
    expect(await redeemReset(db, token, "new")).toBeNull();
  expect(await hashOf("b")).toBe("old-b");
});

it("keeps resets to the admin, for other people only", async () => {
  await expect(createReset({ db, userId: "a" }, "b")).rejects.toThrow(/admin/);
  await expect(loadPeople({ db, userId: "a" })).rejects.toThrow(/admin/);
  for (const id of [OWNER_ID, "nobody"])
    await expect(createReset(admin, id)).rejects.toThrow(/account/);
  expect((await loadPeople(admin)).map((p) => p.username)).toEqual([
    "Alex",
    "Kim",
  ]);
});

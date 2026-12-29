import { eq } from "drizzle-orm";
import { openEmbedded, type DB } from "@/db";
import { categories, signupKeys, users } from "@/db/schema";
import { credentialByUsername, OWNER_ID } from "./credentials";
import type { Scope } from "./scope";
import {
  cancelSignupKey,
  createSignupKey,
  createUser,
  isKeyOpen,
  loadSignupKeys,
} from "./signup";

let db: DB;
let admin: Scope;
beforeAll(async () => {
  db = await openEmbedded();
  admin = { db, userId: OWNER_ID };
}, 30_000);
const count = async () => (await db.select().from(users)).length;

it("lets one key create one user, with the owner's starter categories", async () => {
  const key = await createSignupKey(admin, "Alex");
  expect(key).toMatch(/^([2-9A-HJKMNP-TV-Z]{4}-){4}[2-9A-HJKMNP-TV-Z]{4}$/);
  const [stored] = await db.select().from(signupKeys);
  expect(JSON.stringify(stored)).not.toContain(key);

  // Typed in lower case, without dashes.
  const typed = ` ${key.toLowerCase().replaceAll("-", " ")} `;
  expect(await isKeyOpen(db, typed)).toBe(true);
  const made = await createUser(db, {
    key: typed,
    username: "Alex",
    hash: "h",
  });
  if (typeof made === "string") throw new Error(made);
  expect(await credentialByUsername(db, "alex", "scrypt:x")).toMatchObject({
    userId: made.userId,
    temporary: false,
  });
  const of = async (id: string) =>
    (await db.select().from(categories).where(eq(categories.userId, id)))
      .map(({ id, name, kind, sort, system }) => [id, name, kind, sort, system])
      .sort();
  expect(await of(made.userId)).toEqual(await of(OWNER_ID));

  expect(await isKeyOpen(db, key)).toBe(false);
  const before = await count();
  expect(await createUser(db, { key, username: "sam", hash: "h" })).toBe("key");
  expect(await count()).toBe(before);
  expect(await loadSignupKeys(admin)).toMatchObject([
    { note: "Alex", usedBy: "Alex" },
  ]);
});

it("creates only one user when a key is used twice at once", async () => {
  const key = await createSignupKey(admin, "");
  const made = await Promise.all(
    ["one", "two"].map((username) =>
      createUser(db, { key, username, hash: "h" }),
    ),
  );
  expect(made.filter((m) => m === "key")).toHaveLength(1);
});

it("doesn't use up the key when the username is taken", async () => {
  const key = await createSignupKey(admin, "");
  expect(await createUser(db, { key, username: "ALEX", hash: "h" })).toBe(
    "username",
  );
  expect(await isKeyOpen(db, key)).toBe(true);
});

it("refuses canceled and made-up keys", async () => {
  const key = await createSignupKey(admin, "gone");
  const { id } = (await loadSignupKeys(admin)).find((k) => k.note === "gone")!;
  await cancelSignupKey(admin, id);
  for (const bad of [key, "", "AAAA"])
    expect(await createUser(db, { key: bad, username: "kim", hash: "h" })).toBe(
      "key",
    );
  const used = (await loadSignupKeys(admin)).find((k) => k.usedAt)!;
  await expect(cancelSignupKey(admin, used.id)).rejects.toThrow(/already used/);
});

it("keeps keys to the admin", async () => {
  const other = { db, userId: "someone" };
  await expect(createSignupKey(other, "")).rejects.toThrow(/admin/);
  await expect(loadSignupKeys(other)).rejects.toThrow(/admin/);
  await expect(cancelSignupKey(other, "x")).rejects.toThrow(/admin/);
});

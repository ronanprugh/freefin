import { openEmbedded, type DB } from "@/db";
import { users } from "@/db/schema";
import { passwordProblem, usernameProblem } from "@/lib/password-rules";
import {
  credentialById,
  credentialByUsername,
  needsSetup,
  OWNER_ID,
  saveCredential,
} from "./credentials";

const temporary = "temporary:scrypt:a";
let db: DB;
beforeAll(async () => {
  db = await openEmbedded();
  await db.insert(users).values({
    id: "other",
    username: "Alex",
    passwordHash: "scrypt:alex",
  });
}, 30_000);

it("uses the owner's saved details until a new password is configured", async () => {
  expect(await credentialById(db, OWNER_ID, "")).toBeNull();
  const start = (await credentialByUsername(db, "anything", temporary))!;
  expect(start).toMatchObject({
    userId: OWNER_ID,
    hash: "scrypt:a",
    temporary: true,
  });
  expect(needsSetup(start)).toBe(true);

  expect(
    await saveCredential(db, OWNER_ID, "alex", "scrypt:new", temporary),
  ).toBe(false);
  expect(
    await saveCredential(db, OWNER_ID, "Sam", "scrypt:new", temporary),
  ).toBe(true);
  const saved = (await credentialByUsername(db, " sam ", temporary))!;
  expect(saved).toMatchObject({ username: "Sam", hash: "scrypt:new" });
  expect(needsSetup(saved)).toBe(false);
  expect(saved.version).not.toBe(start.version);
  expect(await credentialByUsername(db, "nobody", temporary)).toBeNull();

  expect(await credentialByUsername(db, "nobody", "scrypt:b")).toMatchObject({
    userId: OWNER_ID,
    username: null,
    hash: "scrypt:b",
  });
});

it("never lets the configured password open another user", async () => {
  expect(await credentialByUsername(db, "ALEX", "scrypt:b")).toMatchObject({
    userId: "other",
    hash: "scrypt:alex",
    temporary: false,
  });
});

it("checks new usernames and passwords", () => {
  expect(passwordProblem("changeme", "changeme")).toMatch(/at least 12/);
  expect(passwordProblem("long enough phrase", "different")).toMatch(/match/);
  expect(passwordProblem("long enough phrase", "long enough phrase")).toBe(
    null,
  );
  expect(usernameProblem("ab")).toMatch(/3 to 60/);
  expect(usernameProblem("two words")).toMatch(/3 to 60/);
  expect(usernameProblem("sam_1")).toBeNull();
});

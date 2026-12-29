import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { and, count, eq, gt, lt } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb, type DB } from "@/db";
import { loginFailures, sessions } from "@/db/schema";
import { hashPassword, verifyPassword } from "@/lib/password";
import {
  credentialById,
  credentialByUsername,
  needsSetup,
  OWNER_ID,
  saveCredential,
  sha256,
  type Credential,
} from "./credentials";
import type { Scope } from "./scope";
import { isResetOpen, redeemReset } from "./resets";
import { createUser, isKeyOpen } from "./signup";

const production = process.env.NODE_ENV === "production";
// The __Host- prefix makes browsers insist on HTTPS and this exact host.
const COOKIE = production ? "__Host-spend_session" : "spend_session";
const SESSION_DAYS = 30;
const WINDOW_MS = 15 * 60_000;
const MAX_PER_ADDRESS = 5;
const MAX_TOTAL = 30;
const TOO_MANY = "Too many attempts. Wait 15 minutes, then try again.";
const WRONG = "That username or password isn't right.";

/** Only on a developer's machine, and only until a password is set. */
export const signInSkipped = () =>
  !production && !process.env.APP_PASSWORD_HASH;

type SignedIn =
  | { state: "out" }
  /** Setup: only the page for choosing sign-in details is open. */
  | { state: "setup" | "in"; credential: Credential };

/** Who this request's session belongs to. */
export const currentSession = cache(async (): Promise<SignedIn> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return { state: "out" };
  const db = await getDb();
  const [session] = await db
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.tokenHash, sha256(token)),
        gt(sessions.expiresAt, new Date()),
      ),
    );
  if (!session) return { state: "out" };
  const credential = await credentialById(db, session.userId);
  if (credential?.version !== session.passwordVersion) return { state: "out" };
  return { state: needsSetup(credential) ? "setup" : "in", credential };
});

/** False until setup is finished, so a temporary password reaches no data. */
export const isSignedIn = async () =>
  signInSkipped() || (await currentSession()).state === "in";

const acting = new AsyncLocalStorage<Scope>();

/**
 * Runs work as a user whose API key was checked, in place of a session. Only
 * lib/api uses this.
 */
export const asUser = <T>(q: Scope, work: () => Promise<T>): Promise<T> =>
  acting.run(q, work);

/**
 * Call first in every page, action and route that touches data, and use what it
 * returns for every query.
 */
export async function requireUser(): Promise<Scope> {
  const caller = acting.getStore();
  if (caller) return caller;
  if (signInSkipped()) return { db: await getDb(), userId: OWNER_ID };
  const session = await currentSession();
  if (session.state === "out") redirect("/login");
  if (session.state === "setup") redirect("/password");
  return { db: await getDb(), userId: session.credential.userId };
}

/** Checked when nobody has that username, so both answers take as long. */
const nobody = hashPassword(randomBytes(16).toString("hex"));

/** Counts an attempt to get in. Null when there have been too many. */
async function startAttempt(db: DB): Promise<number | null> {
  const address =
    (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown";
  const since = new Date(Date.now() - WINDOW_MS);
  await db.delete(loginFailures).where(lt(loginFailures.at, since));

  // The attempt is recorded before checking, so parallel guesses all count.
  const [attempt] = await db
    .insert(loginFailures)
    .values({ address })
    .returning({ id: loginFailures.id });
  const [here] = await db
    .select({ n: count() })
    .from(loginFailures)
    .where(eq(loginFailures.address, address));
  const [all] = await db.select({ n: count() }).from(loginFailures);
  return here.n > MAX_PER_ADDRESS || all.n > MAX_TOTAL ? null : attempt.id;
}
const forgive = (db: DB, attempt: number) =>
  db.delete(loginFailures).where(eq(loginFailures.id, attempt));

/** Checks a password under the attempt limits. Returns what went wrong. */
async function checkPassword(
  db: DB,
  password: string,
  credential: Credential | null,
): Promise<string | null> {
  const attempt = await startAttempt(db);
  if (attempt === null) return TOO_MANY;
  const right = await verifyPassword(
    password,
    credential?.hash ?? (await nobody),
  );
  if (!credential || !right) return WRONG;
  await forgive(db, attempt);
  return null;
}

async function openSession(
  db: DB,
  { userId, version }: Credential,
): Promise<void> {
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.insert(sessions).values({
    tokenHash: sha256(token),
    userId,
    expiresAt,
    passwordVersion: version,
  });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: production,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function signIn(
  username: string,
  password: string,
): Promise<string | null> {
  const db = await getDb();
  const credential = await credentialByUsername(db, username);
  if (!credential && !(await credentialById(db, OWNER_ID)))
    return "No password is set up for this app yet.";
  const problem = await checkPassword(db, password, credential);
  if (problem || !credential) return problem;
  await openSession(db, credential);
  return null;
}

/**
 * Saves the username, and the password unless `next` is empty. The current
 * password is needed except during setup, right after signing in.
 */
export async function changeSignIn(
  username: string,
  current: string,
  next: string,
): Promise<string | null> {
  const session = await currentSession();
  if (session.state === "out") redirect("/login");
  const db = await getDb();
  const { credential } = session;
  if (credential.temporary && !next) return "Choose a new password.";
  if (session.state === "in") {
    const problem = await checkPassword(db, current, credential);
    if (problem === WRONG) return "Your current password isn't right.";
    if (problem) return problem;
  }
  if (next && (await verifyPassword(next, credential.hash)))
    return "Choose a password you aren't already using.";
  const hash = next ? await hashPassword(next) : credential.hash;
  if (!(await saveCredential(db, credential.userId, username, hash)))
    return "That username is taken.";
  await db.delete(sessions).where(eq(sessions.userId, credential.userId));
  const changed = await credentialById(db, credential.userId);
  if (changed) await openSession(db, changed);
  return null;
}

/** Creates a user with a sign-up key and signs them in. */
export async function signUp(
  key: string,
  username: string,
  password: string,
): Promise<string | null> {
  const badKey = "That sign-up key isn't right, or it was already used.";
  const db = await getDb();
  const attempt = await startAttempt(db);
  if (attempt === null) return TOO_MANY;
  // First, so that only someone with a key learns which usernames exist.
  if (!(await isKeyOpen(db, key))) return badKey;
  const hash = await hashPassword(password);
  const made = await createUser(db, { key, username, hash });
  if (made === "key") return badKey;
  await forgive(db, attempt);
  if (made === "username") return "That username is taken.";
  const credential = await credentialById(db, made.userId);
  if (credential) await openSession(db, credential);
  return null;
}

/** Sets a new password with a link from the admin and signs the user in. */
export async function resetPassword(
  token: string,
  password: string,
): Promise<string | null> {
  const badLink =
    "That link was already used or has expired. Ask for a new one.";
  const db = await getDb();
  const attempt = await startAttempt(db);
  if (attempt === null) return TOO_MANY;
  if (!(await isResetOpen(db, token))) return badLink;
  const userId = await redeemReset(db, token, await hashPassword(password));
  if (!userId) return badLink;
  await forgive(db, attempt);
  const credential = await credentialById(db, userId);
  if (credential) await openSession(db, credential);
  return null;
}

export async function signOut(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) {
    const db = await getDb();
    await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
  }
  jar.delete({ name: COOKIE, path: "/", secure: production });
}

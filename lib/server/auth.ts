import "server-only";
import { randomBytes } from "node:crypto";
import { and, count, eq, gt, lt } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb, type DB } from "@/db";
import { loginFailures, sessions } from "@/db/schema";
import { hashPassword, verifyPassword } from "@/lib/password";
import {
  currentCredential,
  saveChosenPassword,
  sha256,
  type Credential,
} from "./credentials";

const production = process.env.NODE_ENV === "production";
// The __Host- prefix makes browsers insist on HTTPS and this exact host.
const COOKIE = production ? "__Host-spend_session" : "spend_session";
const SESSION_DAYS = 30;
const WINDOW_MS = 15 * 60_000;
const MAX_PER_ADDRESS = 5;
const MAX_TOTAL = 30;

/** Only on a developer's machine, and only until a password is set. */
export const signInSkipped = () =>
  !production && !process.env.APP_PASSWORD_HASH;

export type SignInState = "out" | "temporary" | "in";

export const signInState = cache(async (): Promise<SignInState> => {
  if (signInSkipped()) return "in";
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return "out";
  const db = await getDb();
  const credential = await currentCredential(db);
  if (!credential) return "out";
  const [row] = await db
    .select({ hash: sessions.tokenHash })
    .from(sessions)
    .where(
      and(
        eq(sessions.tokenHash, sha256(token)),
        eq(sessions.passwordVersion, credential.version),
        gt(sessions.expiresAt, new Date()),
      ),
    );
  if (!row) return "out";
  return credential.temporary ? "temporary" : "in";
});

/** False for a temporary password, which must not reach any data. */
export const isSignedIn = async () => (await signInState()) === "in";

/** Call first in every page, action and route that touches data. */
export async function requireOwner(): Promise<void> {
  const state = await signInState();
  if (state === "out") redirect("/login");
  if (state === "temporary") redirect("/password");
}

/** Checks a password under the attempt limits. Returns what went wrong. */
async function checkPassword(
  db: DB,
  password: string,
  credential: Credential,
): Promise<string | null> {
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
  const [mine] = await db
    .select({ n: count() })
    .from(loginFailures)
    .where(eq(loginFailures.address, address));
  const [all] = await db.select({ n: count() }).from(loginFailures);
  if (mine.n > MAX_PER_ADDRESS || all.n > MAX_TOTAL)
    return "Too many attempts. Wait 15 minutes, then try again.";

  if (!(await verifyPassword(password, credential.hash)))
    return "That password isn't right.";
  await db.delete(loginFailures).where(eq(loginFailures.id, attempt.id));
  return null;
}

async function openSession(db: DB, passwordVersion: string): Promise<void> {
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db
    .insert(sessions)
    .values({ tokenHash: sha256(token), expiresAt, passwordVersion });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: production,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function signIn(password: string): Promise<string | null> {
  const db = await getDb();
  const credential = await currentCredential(db);
  if (!credential) return "No password is set up for this app yet.";
  const problem = await checkPassword(db, password, credential);
  if (problem) return problem;
  await openSession(db, credential.version);
  return null;
}

/** The current password is needed unless a temporary one was just used. */
export async function changePassword(
  current: string,
  next: string,
): Promise<string | null> {
  const state = await signInState();
  if (signInSkipped() || state === "out") redirect("/login");
  const db = await getDb();
  const credential = await currentCredential(db);
  if (!credential) redirect("/login");
  if (!credential.temporary) {
    const problem = await checkPassword(db, current, credential);
    if (problem) return problem;
  }
  if (await verifyPassword(next, credential.hash))
    return "Choose a password you aren't already using.";
  await saveChosenPassword(db, await hashPassword(next));
  await db.delete(sessions);
  const changed = await currentCredential(db);
  if (changed) await openSession(db, changed.version);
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

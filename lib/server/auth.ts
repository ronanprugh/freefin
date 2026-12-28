import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, count, eq, gt, lt } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/db";
import { loginFailures, sessions } from "@/db/schema";
import { verifyPassword } from "@/lib/password";

const production = process.env.NODE_ENV === "production";
// The __Host- prefix makes browsers insist on HTTPS and this exact host.
const COOKIE = production ? "__Host-spend_session" : "spend_session";
const SESSION_DAYS = 30;
const WINDOW_MS = 15 * 60_000;
const MAX_PER_ADDRESS = 5;
const MAX_TOTAL = 30;

const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");

/** Only on a developer's machine, and only until a password is set. */
export const signInSkipped = () =>
  !production && !process.env.APP_PASSWORD_HASH;

export const isSignedIn = cache(async (): Promise<boolean> => {
  if (signInSkipped()) return true;
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return false;
  const db = await getDb();
  const [row] = await db
    .select({ hash: sessions.tokenHash })
    .from(sessions)
    .where(
      and(
        eq(sessions.tokenHash, hash(token)),
        gt(sessions.expiresAt, new Date()),
      ),
    );
  return Boolean(row);
});

/** Call first in every page, action and route that touches data. */
export async function requireOwner(): Promise<void> {
  if (!(await isSignedIn())) redirect("/login");
}

export async function signIn(password: string): Promise<string | null> {
  const stored = process.env.APP_PASSWORD_HASH;
  if (!stored) return "No password is set up for this app yet.";
  const db = await getDb();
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

  if (!(await verifyPassword(password, stored)))
    return "That password isn't right.";

  await db.delete(loginFailures).where(eq(loginFailures.id, attempt.id));
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db
    .insert(sessions)
    .values({ tokenHash: hash(token), expiresAt: expires });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: production,
    sameSite: "lax",
    path: "/",
    expires,
  });
  return null;
}

export async function signOut(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) {
    const db = await getDb();
    await db.delete(sessions).where(eq(sessions.tokenHash, hash(token)));
  }
  jar.delete({ name: COOKIE, path: "/", secure: production });
}

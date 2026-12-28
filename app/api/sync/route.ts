import { timingSafeEqual } from "node:crypto";
import { getDb } from "@/db";
import { syncEveryone } from "@/lib/server/bank-sync";
import { sha256 } from "@/lib/server/credentials";

export const maxDuration = 300;

/** Called once a day by Vercel, which sends CRON_SECRET. See vercel.json. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  const sent = request.headers.get("authorization") ?? "";
  // Hashed so that both sides have the same length.
  const matches = timingSafeEqual(
    Buffer.from(sha256(sent)),
    Buffer.from(sha256(`Bearer ${secret}`)),
  );
  if (!secret || !matches) return new Response("Not allowed.", { status: 401 });
  return Response.json(await syncEveryone(await getDb()), {
    headers: { "Cache-Control": "no-store" },
  });
}

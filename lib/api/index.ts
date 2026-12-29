import "server-only";
import { z } from "zod";
import type { DB } from "@/db";
import { readApiKey } from "@/lib/server/api-keys";
import { asUser } from "@/lib/server/auth";
import type { Scope } from "@/lib/server/scope";
import { UserError } from "@/lib/server/transactions";
import { CHANGES } from "./changes";
import type { ApiAction } from "./define";
import { READS } from "./reads";

export const ACTIONS: ApiAction[] = [...READS, ...CHANGES];

export type Outcome =
  { ok: true; data: object } | { ok: false; status: number; error: string };

/** Runs one action for the user a key belongs to. */
export async function perform(
  q: Scope,
  access: "read" | "change",
  name: string,
  input: unknown,
): Promise<Outcome> {
  const found = ACTIONS.find((a) => a.name === name);
  if (!found)
    return { ok: false, status: 404, error: `There's no action "${name}".` };
  if (found.access === "change" && access !== "change")
    return { ok: false, status: 403, error: "This key can only read." };
  try {
    return { ok: true, data: await asUser(q, () => found.run(q, input)) };
  } catch (e) {
    if (e instanceof UserError)
      return { ok: false, status: 400, error: e.message };
    // Database errors can quote bank data, so only the type is logged.
    console.error("API failed:", e instanceof Error ? e.name : "unknown");
    return { ok: false, status: 500, error: "That didn't work. Try again." };
  }
}

/** The list of actions, with a JSON schema for what each one takes. */
export const describeActions = (access: "read" | "change") =>
  ACTIONS.filter((a) => access === "change" || a.access === "read").map(
    ({ name, title, description, access, input }) => ({
      name,
      title,
      description,
      access,
      input: z.toJSONSchema(input, { io: "input" }),
    }),
  );

const MOST = 100_000;
const json = (body: object, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });

/** POST /api/v1/{action} with a JSON body, or GET /api/v1 for the list. */
export async function respond(
  db: DB,
  request: Request,
  name: string | null,
): Promise<Response> {
  const key = await readApiKey(db, request.headers.get("authorization"));
  if (!key)
    return json(
      { error: "Send a key from Settings as: Authorization: Bearer ff_..." },
      401,
    );
  if (name === null) return json({ actions: describeActions(key.access) });
  const text = await request.text();
  if (text.length > MOST) return json({ error: "That's too much input." }, 413);
  let input: unknown = {};
  try {
    if (text.trim()) input = JSON.parse(text);
  } catch {
    return json({ error: "The body isn't valid JSON." }, 400);
  }
  const r = await perform({ db, userId: key.userId }, key.access, name, input);
  return r.ok ? json(r.data) : json({ error: r.error }, r.status);
}

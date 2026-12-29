import "server-only";
import { z } from "zod";
import { loadCategories } from "@/lib/server/queries";
import type { Scope } from "@/lib/server/scope";
import { UserError } from "@/lib/server/transactions";

/** One thing the API and the MCP server can do. */
export interface ApiAction {
  name: string;
  title: string;
  /** Written for whoever calls it, often an AI model. */
  description: string;
  /** A key that is read-only can't use the ones that change something. */
  access: "read" | "change";
  /** False when undo_last can't take it back. */
  undoable?: boolean;
  input: z.ZodObject;
  run: (q: Scope, input: unknown) => Promise<object>;
}

/** Input is checked here, so an action can't run on anything unchecked. */
export function action<S extends z.ZodObject>(a: {
  name: string;
  title: string;
  description: string;
  access: "read" | "change";
  undoable?: boolean;
  input: S;
  work: (q: Scope, value: z.output<S>) => Promise<object>;
}): ApiAction {
  const { work, ...rest } = a;
  return {
    ...rest,
    run: async (q, input) => {
      const parsed = a.input.safeParse(input ?? {});
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const where = issue.path.join(".");
        throw new UserError((where ? `${where}: ` : "") + issue.message);
      }
      return work(q, parsed.data);
    },
  };
}

// Outside the app, money is dollars: people and models misread cents.
export const usd = (cents: number) => cents / 100;
export const dollars = z
  .number()
  .min(-20_000_000)
  .max(20_000_000)
  .refine(
    (n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6,
    "Use dollars with at most two decimals.",
  );
export const toCents = (n: number) => Math.round(n * 100) || 0;

export const id = z.string().min(1).max(100);
export const day = z.iso.date();
export const month = z
  .string()
  .regex(/^20\d{2}-(0[1-9]|1[0-2])$/, "Use a month like 2026-11.");
export const category = z
  .string()
  .min(1)
  .max(100)
  .describe("A category's name or id, from list_categories.");

/** Finds a category by id or by name, whatever the case. */
export async function findCategory(typed: string) {
  const list = await loadCategories();
  const text = typed.trim().toLowerCase();
  const found =
    list.find((c) => c.id === typed) ??
    list.find((c) => c.name.toLowerCase() === text);
  if (!found)
    throw new UserError(
      `There's no category called "${typed}". Use one of: ${list.map((c) => c.name).join(", ")}.`,
    );
  return found;
}

export async function categoryNames() {
  const names = new Map((await loadCategories()).map((c) => [c.id, c.name]));
  return (id: string) => names.get(id) ?? id;
}

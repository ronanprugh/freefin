"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb, type DB } from "@/db";
import {
  accounts,
  csvProfiles,
  merchantNames,
  rules,
  splits,
  transactions,
  undoLog,
  uploads,
} from "@/db/schema";
import { hasCondition } from "@/lib/classify";
import { passwordProblem } from "@/lib/password-rules";
import {
  changePassword,
  requireOwner,
  signIn,
  signOut,
} from "@/lib/server/auth";
import {
  commitImport,
  previewImport,
  StalePreviewError,
  type ImportPreview,
} from "@/lib/server/imports";
import * as store from "@/lib/server/transactions";
import type { ColumnMapping } from "@/lib/types";

export type Result<T = null> =
  { ok: true; message: string; data: T } | { ok: false; message: string };

const id = z.string().min(1).max(100);
const cents = z.number().int().min(-2_000_000_000).max(2_000_000_000);
const day = z.iso.date();
const name = z.string().trim().min(1, "Enter a name.").max(60);
const plural = (n: number, word = "transaction") =>
  `${n} ${word}${n === 1 ? "" : "s"}`;

/** Every action goes through here: session, then validation, then work. */
async function run<S extends z.ZodType, T>(
  schema: S,
  input: unknown,
  work: (db: DB, value: z.output<S>) => Promise<{ message: string; data: T }>,
  refresh = true,
): Promise<Result<T>> {
  await requireOwner();
  const parsed = schema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "That input isn't valid.",
    };
  try {
    const result = await work(await getDb(), parsed.data);
    if (refresh) revalidatePath("/", "layout");
    return { ok: true, ...result };
  } catch (e) {
    if (e instanceof store.UserError) return { ok: false, message: e.message };
    // Database errors can quote bank data, so only the type is logged.
    console.error("Action failed:", e instanceof Error ? e.name : "unknown");
    return { ok: false, message: "That didn't save. Try again." };
  }
}
const done = (message: string) => ({ message, data: null });

// Signing in

export async function signInAction(
  _previous: string | null,
  form: FormData,
): Promise<string | null> {
  const password = form.get("password");
  if (typeof password !== "string" || !password || password.length > 500)
    return "Enter your password.";
  const problem = await signIn(password);
  if (problem) return problem;
  redirect("/");
}

/** Checks its own session, because a temporary password may call this. */
export async function changePasswordAction(
  _previous: string | null,
  form: FormData,
): Promise<string | null> {
  const read = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value : "";
  };
  const next = read("next");
  const problem =
    passwordProblem(next, read("again")) ??
    (await changePassword(read("current").slice(0, 500), next));
  if (problem) return problem;
  redirect("/");
}

export async function signOutAction() {
  await signOut();
  redirect("/login");
}

// Uploads

const incoming = z.object({
  account: z.string().min(1).max(100),
  externalId: z.string().min(1).max(200).nullable(),
  date: day,
  amountCents: cents,
  description: z.string().min(1).max(500),
  merchant: z.string().max(200).nullable(),
  bankCategory: z.string().max(100).nullable(),
  status: z.enum(["posted", "pending"]),
});
const incomingRows = z
  .array(incoming)
  .min(1, "There are no transactions to upload.")
  .max(10_000, "Upload at most 10,000 transactions at a time.")
  .refine((rows) => {
    const ids = rows.flatMap((r) => (r.externalId ? [r.externalId] : []));
    return new Set(ids).size === ids.length;
  }, "A transaction ID appears more than once.");

export async function previewImportAction(
  rows: unknown,
): Promise<Result<ImportPreview>> {
  return run(
    incomingRows,
    rows,
    async (db, value) => ({
      message: "",
      data: await previewImport(db, value),
    }),
    false,
  );
}

const column = z.string().max(200).nullable();
const mapping = z.object({
  date: z.string().max(200),
  description: z.string().max(200),
  amount: column,
  moneyOut: column,
  moneyIn: column,
  spendingIsPositive: z.boolean(),
  merchant: column,
  category: column,
  externalId: column,
  status: column,
  account: column,
});

export async function commitImportAction(input: unknown) {
  return run(
    z.object({
      fileName: z.string().max(300),
      rows: incomingRows,
      digest: z.string().length(64),
      differentRows: z.array(z.number().int().min(0)).max(10_000),
      flagMissing: z.boolean(),
      signature: z.string().min(1).max(5000),
      mapping,
    }),
    input,
    async (db, value) => {
      try {
        const data = await commitImport(db, value);
        const profile = { signature: value.signature, mapping: value.mapping };
        await db
          .insert(csvProfiles)
          .values(profile)
          .onConflictDoUpdate({
            target: csvProfiles.signature,
            set: { mapping: value.mapping },
          });
        return { message: "Upload saved", data };
      } catch (e) {
        if (e instanceof StalePreviewError)
          throw new store.UserError(
            "Something changed since this preview. Check the file again.",
          );
        throw e;
      }
    },
  );
}

export async function findMappingAction(
  signature: unknown,
): Promise<Result<ColumnMapping | null>> {
  return run(
    z.string().min(1).max(5000),
    signature,
    async (db, value) => {
      const [row] = await db
        .select()
        .from(csvProfiles)
        .where(eq(csvProfiles.signature, value));
      return { message: "", data: row?.mapping ?? null };
    },
    false,
  );
}

// Classifying

export async function setCategoryAction(input: unknown) {
  return run(
    z.object({ ids: z.array(id).min(1).max(10_000), categoryId: id }),
    input,
    async (db, v) => {
      const r = await store.setCategory(db, v.ids, v.categoryId);
      const skipped = r.skipped
        ? ` ${plural(r.skipped, "personal payment")} left for you to answer in Review.`
        : "";
      return done(`${plural(r.updated)} updated.${skipped}`);
    },
  );
}

export async function setMerchantCategoryAction(input: unknown) {
  return run(z.object({ id, categoryId: id }), input, async (db, v) => {
    const r = await store.setCategoryForMerchant(db, v.id, v.categoryId);
    return done(`${plural(r.updated)} updated.`);
  });
}

export async function saveSplitsAction(input: unknown) {
  return run(
    z.object({
      id,
      parts: z
        .array(z.object({ categoryId: id, amountCents: cents }))
        .min(2)
        .max(20),
    }),
    input,
    async (db, v) => {
      await store.saveSplits(db, v.id, v.parts);
      return done("Split saved.");
    },
  );
}

export async function saveNoteAction(input: unknown) {
  return run(
    z.object({ id, note: z.string().max(500) }),
    input,
    async (db, v) => {
      await store.saveNote(db, v.id, v.note);
      return done("Note saved.");
    },
  );
}

export async function renameMerchantAction(input: unknown) {
  return run(
    z.object({ id, name: z.string().max(100) }),
    input,
    async (db, v) => {
      await store.renameMerchant(db, v.id, v.name);
      return done("Merchant name saved.");
    },
  );
}

export async function reviewAction(input: unknown) {
  return run(
    z.object({ id, choice: z.enum(["accept", "restore", "delete"]) }),
    input,
    async (db, v) => {
      if (v.choice === "accept") await store.acceptReview(db, v.id);
      else if (v.choice === "restore") await store.restorePrevious(db, v.id);
      else await store.deleteMissing(db, v.id);
      return done(
        {
          accept: "Kept.",
          restore: "Old category restored.",
          delete: "Deleted.",
        }[v.choice],
      );
    },
  );
}

export async function undoAction() {
  return run(z.undefined(), undefined, async (db) => {
    const label = await store.undoLast(db);
    return done(label ? `Undone: ${label.toLowerCase()}.` : "Nothing to undo.");
  });
}

// Rules

const conditions = z
  .object({
    text: z.string().trim().min(1).max(200).optional(),
    merchantKey: z.string().min(1).max(500).optional(),
    minCents: cents.min(0).optional(),
    maxCents: cents.min(0).optional(),
    direction: z.enum(["out", "in"]).optional(),
    accountId: id.optional(),
  })
  .refine(hasCondition, "Add at least one condition.")
  .refine(
    (c) => (c.minCents ?? 0) <= (c.maxCents ?? Infinity),
    "The lowest amount is above the highest.",
  );

export async function previewRuleAction(input: unknown) {
  return run(
    conditions,
    input,
    async (db, v) => ({ message: "", data: await store.previewRule(db, v) }),
    false,
  );
}

export async function saveRuleAction(input: unknown) {
  return run(
    z.object({ id: id.optional(), conditions, categoryId: id }),
    input,
    async (db, v) => {
      const r = await store.saveRule(db, v);
      return done(`Rule saved. ${plural(r.updated)} updated.`);
    },
  );
}

export async function changeRuleAction(input: unknown) {
  return run(
    z.object({ id, change: z.enum(["on", "off", "up", "down", "delete"]) }),
    input,
    async (db, v) => {
      if (v.change === "delete") await store.deleteRule(db, v.id);
      else if (v.change === "up" || v.change === "down")
        await store.moveRule(db, v.id, v.change === "up" ? -1 : 1);
      else await store.setRuleEnabled(db, v.id, v.change === "on");
      return done(v.change === "delete" ? "Rule deleted." : "Rules updated.");
    },
  );
}

// Settings

export async function createCategoryAction(input: unknown) {
  return run(
    z.object({ name, kind: z.enum(["expense", "income", "transfer"]) }),
    input,
    async (db, v) => {
      await store.createCategory(db, v.name, v.kind);
      return done(`${v.name} added.`);
    },
  );
}

export async function renameCategoryAction(input: unknown) {
  return run(z.object({ id, name }), input, async (db, v) => {
    await store.renameCategory(db, v.id, v.name);
    return done("Category renamed.");
  });
}

export async function mergeCategoryAction(input: unknown) {
  return run(z.object({ from: id, into: id }), input, async (db, v) => {
    await store.mergeCategory(db, v.from, v.into);
    return done("Categories merged.");
  });
}

export async function deleteEverythingAction(input: unknown) {
  return run(
    z.literal("delete everything", 'Type "delete everything" to confirm.'),
    input,
    async (db) => {
      await db.transaction(async (tx) => {
        await tx.delete(splits);
        await tx.delete(transactions);
        await tx.delete(rules);
        await tx.delete(merchantNames);
        await tx.delete(csvProfiles);
        await tx.delete(undoLog);
        await tx.delete(uploads);
        await tx.delete(accounts);
      });
      return done("All transactions, rules and accounts were deleted.");
    },
  );
}

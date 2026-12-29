"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { csvProfiles, users } from "@/db/schema";
import { addDays } from "@/lib/dates";
import { hasCondition } from "@/lib/classify";
import { passwordProblem, usernameProblem } from "@/lib/password-rules";
import {
  changeSignIn,
  requireUser,
  resetPassword,
  signIn,
  signOut,
  signUp,
} from "@/lib/server/auth";
import { createApiKey, removeApiKey } from "@/lib/server/api-keys";
import * as banks from "@/lib/server/bank-sync";
import {
  commitImport,
  previewImport,
  StalePreviewError,
  type ImportPreview,
} from "@/lib/server/imports";
import { loadCategories } from "@/lib/server/queries";
import { createReset } from "@/lib/server/resets";
import { currentDay } from "@/lib/server/review";
import { mine, type Scope } from "@/lib/server/scope";
import { cancelSignupKey, createSignupKey } from "@/lib/server/signup";
import * as store from "@/lib/server/transactions";
import { HISTORY_DAYS, SYNC_RANGES, type SyncRange } from "@/lib/sync-range";
import { fromFile, PRESET_IDS } from "@/lib/themes";
import { THEMES, type ColumnMapping } from "@/lib/types";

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
  work: (q: Scope, value: z.output<S>) => Promise<{ message: string; data: T }>,
  refresh = true,
): Promise<Result<T>> {
  const q = await requireUser();
  const parsed = schema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "That input isn't valid.",
    };
  try {
    const result = await work(q, parsed.data);
    if (refresh) revalidatePath("/", "layout");
    return { ok: true, ...result };
  } catch (e) {
    if (e instanceof store.UserError) {
      // A failed sync leaves a note on the bank.
      if (refresh) revalidatePath("/", "layout");
      return { ok: false, message: e.message };
    }
    // Database errors can quote bank data, so only the type is logged.
    console.error("Action failed:", e instanceof Error ? e.name : "unknown");
    return { ok: false, message: "That didn't save. Try again." };
  }
}
const done = (message: string) => ({ message, data: null });

// Signing in

const textField = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
};

export async function signInAction(
  _previous: string | null,
  form: FormData,
): Promise<string | null> {
  const username = textField(form, "username");
  const password = textField(form, "password");
  if (!password || password.length > 500) return "Enter your password.";
  const problem = await signIn(username, password);
  if (problem) return problem;
  redirect("/");
}

export async function signUpAction(
  _previous: string | null,
  form: FormData,
): Promise<string | null> {
  const username = textField(form, "username").trim();
  const next = textField(form, "next");
  const problem =
    usernameProblem(username) ??
    passwordProblem(next, textField(form, "again")) ??
    (await signUp(textField(form, "key").slice(0, 60), username, next));
  if (problem) return problem;
  redirect("/");
}

export async function resetPasswordAction(
  _previous: string | null,
  form: FormData,
): Promise<string | null> {
  const next = textField(form, "next");
  const problem =
    passwordProblem(next, textField(form, "again")) ??
    (await resetPassword(textField(form, "token").slice(0, 100), next));
  if (problem) return problem;
  redirect("/");
}

/** Checks its own session, because it also finishes setup. */
export async function changeSignInAction(
  _previous: string | null,
  form: FormData,
): Promise<string | null> {
  const username = textField(form, "username").trim();
  const next = textField(form, "next");
  const again = textField(form, "again");
  const problem =
    usernameProblem(username) ??
    (next || again ? passwordProblem(next, again) : null) ??
    (await changeSignIn(
      username,
      textField(form, "current").slice(0, 500),
      next,
    ));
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
    async (q, value) => ({
      message: "",
      data: await previewImport(q, value),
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
    async (q, value) => {
      try {
        const data = await commitImport(q, value);
        const profile = {
          userId: q.userId,
          signature: value.signature,
          mapping: value.mapping,
        };
        await q.db
          .insert(csvProfiles)
          .values(profile)
          .onConflictDoUpdate({
            target: [csvProfiles.userId, csvProfiles.signature],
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
    async (q, value) => {
      const [row] = await q.db
        .select()
        .from(csvProfiles)
        .where(mine(q, csvProfiles, eq(csvProfiles.signature, value)));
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
    async (q, v) => {
      const r = await store.setCategory(q, v.ids, v.categoryId);
      const skipped = r.skipped
        ? ` ${plural(r.skipped, "personal payment")} left for you to answer in Review.`
        : "";
      return done(`${plural(r.updated)} updated.${skipped}`);
    },
  );
}

export async function setMerchantCategoryAction(input: unknown) {
  return run(z.object({ id, categoryId: id }), input, async (q, v) => {
    const r = await store.setCategoryForMerchant(q, v.id, v.categoryId);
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
    async (q, v) => {
      await store.saveSplits(q, v.id, v.parts);
      return done("Split saved.");
    },
  );
}

export async function saveNoteAction(input: unknown) {
  return run(
    z.object({ id, note: z.string().max(500) }),
    input,
    async (q, v) => {
      await store.saveNote(q, v.id, v.note);
      return done("Note saved.");
    },
  );
}

export async function renameMerchantAction(input: unknown) {
  return run(
    z.object({ id, name: z.string().max(100) }),
    input,
    async (q, v) => {
      await store.renameMerchant(q, v.id, v.name);
      return done("Merchant name saved.");
    },
  );
}

export async function reviewAction(input: unknown) {
  return run(
    z.object({ id, choice: z.enum(["accept", "restore", "delete"]) }),
    input,
    async (q, v) => {
      if (v.choice === "accept") await store.acceptReview(q, v.id);
      else if (v.choice === "restore") await store.restorePrevious(q, v.id);
      else await store.deleteMissing(q, v.id);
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
  return run(z.undefined(), undefined, async (q) => {
    const label = await store.undoLast(q);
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
    async (q, v) => ({ message: "", data: await store.previewRule(q, v) }),
    false,
  );
}

export async function saveRuleAction(input: unknown) {
  return run(
    z.object({ id: id.optional(), conditions, categoryId: id }),
    input,
    async (q, v) => {
      const r = await store.saveRule(q, v);
      return done(`Rule saved. ${plural(r.updated)} updated.`);
    },
  );
}

export async function changeRuleAction(input: unknown) {
  return run(
    z.object({ id, change: z.enum(["on", "off", "up", "down", "delete"]) }),
    input,
    async (q, v) => {
      if (v.change === "delete") await store.deleteRule(q, v.id);
      else if (v.change === "up" || v.change === "down")
        await store.moveRule(q, v.id, v.change === "up" ? -1 : 1);
      else await store.setRuleEnabled(q, v.id, v.change === "on");
      return done(v.change === "delete" ? "Rule deleted." : "Rules updated.");
    },
  );
}

// Sign-up keys, which only the admin can make

export async function createSignupKeyAction(input: unknown) {
  return run(
    z.object({ note: z.string().trim().max(60) }),
    input,
    async (q, v) => ({
      message: "Key created.",
      data: await createSignupKey(q, v.note),
    }),
  );
}

export async function cancelSignupKeyAction(input: unknown) {
  return run(z.object({ id }), input, async (q, v) => {
    await cancelSignupKey(q, v.id);
    return done("Key canceled.");
  });
}

export async function createResetAction(input: unknown) {
  return run(z.object({ id }), input, async (q, v) => ({
    message: "Reset link created.",
    data: await createReset(q, v.id),
  }));
}

// API keys

export async function createApiKeyAction(input: unknown) {
  return run(
    z.object({ name, access: z.enum(["read", "change"]) }),
    input,
    async (q, v) => ({
      message: "Key created.",
      data: await createApiKey(q, v.name, v.access),
    }),
  );
}

export async function removeApiKeyAction(input: unknown) {
  return run(z.object({ id }), input, async (q, v) => {
    await removeApiKey(q, v.id);
    return done("Key removed. It no longer works.");
  });
}

// Budget

export async function saveBudgetAction(input: unknown) {
  return run(
    z
      .array(z.object({ categoryId: id, cents: cents.positive().nullable() }))
      .max(500),
    input,
    async (q, targets) => {
      await store.saveBudget(q, targets);
      return done("Budget saved.");
    },
  );
}

// Recurring charges

const recurring = z.object({
  merchantKey: z.string().min(1).max(500),
  period: z.enum(["month", "year"]),
});

export async function hideRecurringAction(input: unknown) {
  return run(
    recurring.extend({ cents: cents.positive() }),
    input,
    async (q, v) => {
      await store.hideRecurring(q, v);
      return done("Marked as not recurring.");
    },
  );
}

export async function showRecurringAction(input: unknown) {
  return run(recurring, input, async (q, v) => {
    await store.showRecurring(q, v);
    return done("Back on the list.");
  });
}

// Settings

export async function setThemeAction(input: unknown) {
  return run(z.enum(THEMES), input, async (q, theme) => {
    await q.db.update(users).set({ theme }).where(eq(users.id, q.userId));
    return done("Appearance saved.");
  });
}

export async function setPaletteAction(input: unknown) {
  return run(z.enum([...PRESET_IDS, "custom"]), input, async (q, palette) => {
    await q.db.update(users).set({ palette }).where(eq(users.id, q.userId));
    return done("Theme saved.");
  });
}

/** Takes the text of an edited theme file, and starts using it. */
export async function uploadThemeAction(input: unknown) {
  return run(
    z.string().max(100_000, "That file is too big to be a theme."),
    input,
    async (q, text) => {
      let file: unknown;
      try {
        file = JSON.parse(text);
      } catch {
        throw new store.UserError(
          "That file isn't valid JSON. Look for a missing comma or quote.",
        );
      }
      const read = fromFile(file, await loadCategories());
      if ("problem" in read) throw new store.UserError(read.problem);
      await q.db
        .update(users)
        .set({ palette: "custom", customTheme: read.theme })
        .where(eq(users.id, q.userId));
      const { skipped } = read;
      return done(
        `Using ${read.theme.name}.${skipped.length ? ` Skipped names it doesn't know: ${skipped.slice(0, 3).join(", ")}${skipped.length > 3 ? " and more" : ""}.` : ""}`,
      );
    },
  );
}

export async function setAccountKindAction(input: unknown) {
  return run(
    z.object({ id, kind: z.enum(["bank", "investment"]) }),
    input,
    async (q, v) => {
      const r = await store.setAccountKind(q, v.id, v.kind);
      return done(`Account updated. ${plural(r.updated)} re-sorted.`);
    },
  );
}

export async function setNicknameAction(input: unknown) {
  return run(
    z.object({ id, nickname: z.string().trim().max(60) }),
    input,
    async (q, v) => {
      await store.setNickname(q, v.id, v.nickname);
      return done("Account renamed.");
    },
  );
}

export async function createCategoryAction(input: unknown) {
  return run(
    z.object({ name, kind: z.enum(["expense", "income", "transfer"]) }),
    input,
    async (q, v) => {
      await store.createCategory(q, v.name, v.kind);
      return done(`${v.name} added.`);
    },
  );
}

export async function renameCategoryAction(input: unknown) {
  return run(z.object({ id, name }), input, async (q, v) => {
    await store.renameCategory(q, v.id, v.name);
    return done("Category renamed.");
  });
}

export async function mergeCategoryAction(input: unknown) {
  return run(z.object({ from: id, into: id }), input, async (q, v) => {
    await store.mergeCategory(q, v.from, v.into);
    return done("Categories merged.");
  });
}

export async function deleteTransactionsAction(input: unknown) {
  return run(
    z.literal("delete transactions", 'Type "delete transactions" to confirm.'),
    input,
    async (q) => done(`${plural(await store.deleteTransactions(q))} deleted.`),
  );
}

export async function deleteEverythingAction(input: unknown) {
  return run(
    z.literal("delete everything", 'Type "delete everything" to confirm.'),
    input,
    async (q) => {
      const open = await banks.endAllAccess(q);
      await store.deleteEverything(q);
      return done(
        open.length
          ? `Everything here was deleted, but Plaid didn't confirm ending access to ${open.join(", ")}. Remove it in your Plaid dashboard.`
          : "All transactions, rules, accounts and bank links were deleted.",
      );
    },
  );
}

// Bank sync

const outcome = (r: banks.SyncResult) => {
  const review = r.changed + r.missing;
  return (
    (r.added ? `${plural(r.added)} added.` : "No new transactions.") +
    (review ? ` ${review} to check in Review.` : "")
  );
};

export async function savePlaidKeysAction(input: unknown) {
  return run(
    z.object({
      clientId: z
        .string()
        .trim()
        .regex(/^[a-z0-9]{10,64}$/i, "That client ID doesn't look right."),
      secret: z
        .string()
        .trim()
        .regex(/^[a-z0-9]{10,128}$/i, "That secret doesn't look right."),
      environment: z.enum(["production", "sandbox"]),
    }),
    input,
    async (q, v) => {
      await banks.saveKeys(q, v);
      return done("Plaid keys saved.");
    },
  );
}

export async function removePlaidKeysAction() {
  return run(z.undefined(), undefined, async (q) => {
    await banks.removeKeys(q);
    return done("Plaid keys removed.");
  });
}

export async function startBankLinkAction(input: unknown) {
  return run(
    z.union([
      z.object({ kind: z.enum(["bank", "investment"]) }),
      z.object({ linkId: id }),
    ]),
    input,
    async (q, v) => ({ message: "", data: await banks.startLink(q, v) }),
    false,
  );
}

export async function finishBankLinkAction(input: unknown) {
  return run(
    z.object({
      publicToken: z.string().min(1).max(500),
      name: z.string().trim().min(1).max(80).catch("Bank"),
    }),
    input,
    async (q, v) => ({
      message: `${v.name} linked.`,
      data: await banks.finishLink(q, v.publicToken, v.name),
    }),
  );
}

export async function reconnectBankAction(input: unknown) {
  return run(id, input, async (q, linkId) => {
    const undecided = await banks.reconnect(q, linkId);
    const r = await banks.syncLink(q, linkId);
    return { message: undecided ? "" : outcome(r), data: undecided };
  });
}

export async function chooseBankAccountsAction(input: unknown) {
  return run(
    z.object({
      linkId: id,
      choices: z
        .array(z.object({ id, include: z.boolean(), since: day }))
        .min(1)
        .max(100),
    }),
    input,
    async (q, v) => {
      const oldest = addDays(currentDay(), -HISTORY_DAYS);
      if (v.choices.some((c) => c.since < oldest || c.since > currentDay()))
        throw new store.UserError("Choose a start date in the last two years.");
      await banks.chooseAccounts(q, v.linkId, v.choices);
      return done("Accounts saved.");
    },
  );
}

export async function syncBankAction(input: unknown) {
  const ranges = Object.keys(SYNC_RANGES) as SyncRange[];
  return run(
    z.object({ id, range: z.enum(ranges).optional() }),
    input,
    async (q, v) => done(outcome(await banks.syncLink(q, v.id, v.range))),
  );
}

export async function unlinkBankAction(input: unknown) {
  return run(z.object({ id, erase: z.boolean() }), input, async (q, v) => {
    const gone = await banks.unlink(q, v.id, v.erase);
    return done(
      v.erase
        ? `Bank unlinked. ${plural(gone)} deleted.`
        : "Bank unlinked. Its transactions stay here.",
    );
  });
}

import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type {
  CategoryKind,
  CategorySource,
  ColumnMapping,
  PreviousState,
  ReviewReason,
  RuleConditions,
  TxnStatus,
  UndoPayload,
} from "@/lib/types";

const createdAt = timestamp("created_at", { withTimezone: true })
  .notNull()
  .defaultNow();

export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    createdAt,
  },
  (t) => [uniqueIndex("accounts_name_idx").on(t.name)],
);

export const categories = pgTable(
  "categories",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    kind: text("kind").$type<CategoryKind>().notNull(),
    sort: integer("sort").notNull().default(100),
    /** System categories can be renamed but not merged away. */
    system: boolean("system").notNull().default(false),
  },
  (t) => [uniqueIndex("categories_name_idx").on(t.name)],
);

export const rules = pgTable("rules", {
  id: text("id").primaryKey(),
  priority: integer("priority").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  conditions: jsonb("conditions").$type<RuleConditions>().notNull(),
  categoryId: text("category_id")
    .notNull()
    .references(() => categories.id),
  createdAt,
});

export const transactions = pgTable(
  "transactions",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id")
      .notNull()
      .references(() => accounts.id),
    externalId: text("external_id"),
    date: date("date", { mode: "string" }).notNull(),
    /** Signed cents. Negative is money out. */
    amountCents: integer("amount_cents").notNull(),
    description: text("description").notNull(),
    merchant: text("merchant"),
    /** Normalized merchant or description; groups a merchant's charges. */
    merchantKey: text("merchant_key").notNull(),
    bankCategory: text("bank_category"),
    status: text("status").$type<TxnStatus>().notNull().default("posted"),

    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id),
    categorySource: text("category_source").$type<CategorySource>().notNull(),
    ruleId: text("rule_id"),
    reviewReason: text("review_reason").$type<ReviewReason>(),
    /** What a changed transaction looked like before the change. */
    previous: jsonb("previous").$type<PreviousState>(),
    note: text("note"),
    createdAt,
  },
  (t) => [
    uniqueIndex("transactions_external_idx").on(t.externalId),
    index("transactions_date_idx").on(t.date),
    index("transactions_account_idx").on(t.accountId, t.date),
    index("transactions_merchant_idx").on(t.merchantKey),
  ],
);

export const splits = pgTable(
  "splits",
  {
    id: text("id").primaryKey(),
    transactionId: text("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id),
    amountCents: integer("amount_cents").notNull(),
  },
  (t) => [index("splits_transaction_idx").on(t.transactionId)],
);

/** Owner's display name for a merchant, applied to past and future rows. */
export const merchantNames = pgTable("merchant_names", {
  merchantKey: text("merchant_key").primaryKey(),
  name: text("name").notNull(),
});

/** Remembered column match, keyed by the file's header row. */
export const csvProfiles = pgTable("csv_profiles", {
  signature: text("signature").primaryKey(),
  mapping: jsonb("mapping").$type<ColumnMapping>().notNull(),
});

export const uploads = pgTable("uploads", {
  id: text("id").primaryKey(),
  fileName: text("file_name").notNull(),
  added: integer("added").notNull(),
  changed: integer("changed").notNull(),
  unchanged: integer("unchanged").notNull(),
  missing: integer("missing").notNull(),
  createdAt,
});

export const undoLog = pgTable("undo_log", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  label: text("label").notNull(),
  payload: jsonb("payload").$type<UndoPayload>().notNull(),
  createdAt,
});

export const sessions = pgTable("sessions", {
  /** SHA-256 of the cookie token. The token itself is never stored. */
  tokenHash: text("token_hash").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  /** Which password it was opened with. A new password ends it. */
  passwordVersion: text("password_version").notNull().default(""),
});

/** The password chosen in the app. At most one row. */
export const ownerPassword = pgTable("owner_password", {
  id: text("id").primaryKey(),
  hash: text("hash").notNull(),
  /** Fingerprint of the APP_PASSWORD_HASH this took over from. */
  replaces: text("replaces").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const loginFailures = pgTable(
  "login_failures",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    address: text("address").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("login_failures_at_idx").on(t.at)],
);

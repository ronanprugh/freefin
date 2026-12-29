import {
  bigint,
  boolean,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { Period } from "@/lib/recurring";
import type { CustomTheme, PaletteId } from "@/lib/themes";
import type {
  AccountKind,
  BankProblem,
  CategoryKind,
  CategorySource,
  ColumnMapping,
  PlaidEnvironment,
  PreviousState,
  ReviewReason,
  RuleConditions,
  Theme,
  TxnStatus,
  UndoPayload,
} from "@/lib/types";

const createdAt = timestamp("created_at", { withTimezone: true })
  .notNull()
  .defaultNow();

export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    /** Null until one is chosen. */
    username: text("username"),
    /** Null until a password is chosen in the app. */
    passwordHash: text("password_hash"),
    /** Fingerprint of the APP_PASSWORD_HASH this password took over from. */
    replaces: text("replaces"),
    /** Light, dark or the device's choice. */
    theme: text("theme").$type<Theme>().notNull().default("system"),
    palette: text("palette").$type<PaletteId>().notNull().default("retro"),
    /** Kept while another palette is in use. */
    customTheme: jsonb("custom_theme").$type<CustomTheme>(),
    createdAt,
  },
  (t) => [uniqueIndex("users_username_idx").on(sql`lower(${t.username})`)],
);

/**
 * On every table that holds someone's data. Links between those tables include
 * it too, so the database refuses to connect two users' rows.
 */
const userId = () =>
  text("user_id")
    .notNull()
    .references(() => users.id);

export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    /** The bank's or the file's name for it. Uploads are matched by this. */
    name: text("name").notNull(),
    /** The user's own name for it, shown instead. */
    nickname: text("nickname"),
    /**
     * The bank that fills it through Plaid. Null for an uploaded account. It
     * stays after unlinking, so that linking again finds the same account.
     */
    bank: text("bank"),
    /** The last digits of a synced account's number. */
    mask: text("mask"),
    /** Trades inside an investment account are not spending. */
    kind: text("kind").$type<AccountKind>().notNull().default("bank"),
    /** A card or loan: its balance is money owed. */
    owed: boolean("owed").notNull().default(false),
    /** Plaid's word for it, such as "checking". Null until a sync says. */
    subtype: text("subtype"),
    createdAt,
  },
  (t) => [
    unique("accounts_user_id_key").on(t.userId, t.id),
    uniqueIndex("accounts_name_idx").on(t.userId, t.name),
  ],
);

/** What an account held, at most once a day. */
export const balances = pgTable(
  "balances",
  {
    userId: userId(),
    accountId: text("account_id").notNull(),
    day: date("day", { mode: "string" }).notNull(),
    /** Negative when owed. */
    cents: bigint("cents", { mode: "number" }).notNull(),
    /** Worked out from transactions, for a month before syncing began. */
    estimated: boolean("estimated").notNull().default(false),
    /** An estimate for investments that used the prices of that day. */
    priced: boolean("priced").notNull().default(false),
  },
  (t) => [
    primaryKey({
      name: "balances_pk",
      columns: [t.userId, t.accountId, t.day],
    }),
    foreignKey({
      name: "balances_account_fk",
      columns: [t.userId, t.accountId],
      foreignColumns: [accounts.userId, accounts.id],
    }).onDelete("cascade"),
  ],
);

/** What an investment account held at the last sync. */
export const holdings = pgTable(
  "holdings",
  {
    userId: userId(),
    accountId: text("account_id").notNull(),
    /** Plaid's id for the stock or fund. */
    securityId: text("security_id").notNull(),
    name: text("name").notNull(),
    ticker: text("ticker"),
    cash: boolean("cash").notNull().default(false),
    quantity: doublePrecision("quantity").notNull(),
    price: doublePrecision("price").notNull(),
    cents: bigint("cents", { mode: "number" }).notNull(),
    /** What it cost in all, if the bank says. */
    costCents: bigint("cost_cents", { mode: "number" }),
    day: date("day", { mode: "string" }).notNull(),
  },
  (t) => [
    primaryKey({
      name: "holdings_pk",
      columns: [t.userId, t.accountId, t.securityId],
    }),
    foreignKey({
      name: "holdings_account_fk",
      columns: [t.userId, t.accountId],
      foreignColumns: [accounts.userId, accounts.id],
    }).onDelete("cascade"),
  ],
);

export const categories = pgTable(
  "categories",
  {
    /** Starter categories have the same id for everyone. */
    id: text("id").notNull(),
    userId: userId(),
    name: text("name").notNull(),
    kind: text("kind").$type<CategoryKind>().notNull(),
    sort: integer("sort").notNull().default(100),
    /** System categories can be renamed but not merged away. */
    system: boolean("system").notNull().default(false),
  },
  (t) => [
    primaryKey({ name: "categories_user_id_pk", columns: [t.userId, t.id] }),
    uniqueIndex("categories_name_idx").on(t.userId, t.name),
  ],
);

/** What someone means to spend in a category each month. */
export const budgets = pgTable(
  "budgets",
  {
    userId: userId(),
    categoryId: text("category_id").notNull(),
    cents: integer("cents").notNull(),
  },
  (t) => [
    primaryKey({ name: "budgets_pk", columns: [t.userId, t.categoryId] }),
    foreignKey({
      name: "budgets_category_fk",
      columns: [t.userId, t.categoryId],
      foreignColumns: [categories.userId, categories.id],
    }).onDelete("cascade"),
  ],
);

export const rules = pgTable(
  "rules",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    priority: integer("priority").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    conditions: jsonb("conditions").$type<RuleConditions>().notNull(),
    categoryId: text("category_id").notNull(),
    createdAt,
  },
  (t) => [
    foreignKey({
      name: "rules_category_fk",
      columns: [t.userId, t.categoryId],
      foreignColumns: [categories.userId, categories.id],
    }),
  ],
);

export const transactions = pgTable(
  "transactions",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    accountId: text("account_id").notNull(),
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

    categoryId: text("category_id").notNull(),
    categorySource: text("category_source").$type<CategorySource>().notNull(),
    ruleId: text("rule_id"),
    reviewReason: text("review_reason").$type<ReviewReason>(),
    /** What a changed transaction looked like before the change. */
    previous: jsonb("previous").$type<PreviousState>(),
    note: text("note"),
    createdAt,
  },
  (t) => [
    unique("transactions_user_id_key").on(t.userId, t.id),
    foreignKey({
      name: "transactions_account_fk",
      columns: [t.userId, t.accountId],
      foreignColumns: [accounts.userId, accounts.id],
    }),
    foreignKey({
      name: "transactions_category_fk",
      columns: [t.userId, t.categoryId],
      foreignColumns: [categories.userId, categories.id],
    }),
    uniqueIndex("transactions_external_idx").on(
      t.userId,
      t.accountId,
      t.externalId,
    ),
    index("transactions_date_idx").on(t.userId, t.date),
    index("transactions_account_idx").on(t.accountId, t.date),
    index("transactions_merchant_idx").on(t.userId, t.merchantKey),
  ],
);

export const splits = pgTable(
  "splits",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    transactionId: text("transaction_id").notNull(),
    categoryId: text("category_id").notNull(),
    amountCents: integer("amount_cents").notNull(),
  },
  (t) => [
    foreignKey({
      name: "splits_transaction_fk",
      columns: [t.userId, t.transactionId],
      foreignColumns: [transactions.userId, transactions.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "splits_category_fk",
      columns: [t.userId, t.categoryId],
      foreignColumns: [categories.userId, categories.id],
    }),
    index("splits_transaction_idx").on(t.transactionId),
  ],
);

/** A user's own name for a merchant, applied to past and future rows. */
export const merchantNames = pgTable(
  "merchant_names",
  {
    userId: userId(),
    merchantKey: text("merchant_key").notNull(),
    name: text("name").notNull(),
  },
  (t) => [
    primaryKey({
      name: "merchant_names_user_id_pk",
      columns: [t.userId, t.merchantKey],
    }),
  ],
);

/** Repeating charges that a user said aren't recurring. */
export const recurringHidden = pgTable(
  "recurring_hidden",
  {
    userId: userId(),
    merchantKey: text("merchant_key").notNull(),
    period: text("period").$type<Period>().notNull(),
    /** About what it cost, to tell a merchant's subscriptions apart. */
    cents: integer("cents").notNull(),
  },
  (t) => [
    primaryKey({
      name: "recurring_hidden_pk",
      columns: [t.userId, t.merchantKey, t.period, t.cents],
    }),
  ],
);

/** Remembered column match, keyed by the file's header row. */
export const csvProfiles = pgTable(
  "csv_profiles",
  {
    userId: userId(),
    signature: text("signature").notNull(),
    mapping: jsonb("mapping").$type<ColumnMapping>().notNull(),
  },
  (t) => [
    primaryKey({
      name: "csv_profiles_user_id_pk",
      columns: [t.userId, t.signature],
    }),
  ],
);

export const uploads = pgTable("uploads", {
  id: text("id").primaryKey(),
  userId: userId(),
  fileName: text("file_name").notNull(),
  added: integer("added").notNull(),
  changed: integer("changed").notNull(),
  unchanged: integer("unchanged").notNull(),
  missing: integer("missing").notNull(),
  createdAt,
});

/** A user's own Plaid account. Its secret is encrypted by lib/server/secrets. */
export const plaidKeys = pgTable("plaid_keys", {
  userId: userId().primaryKey(),
  clientId: text("client_id").notNull(),
  secret: text("secret").notNull(),
  environment: text("environment").$type<PlaidEnvironment>().notNull(),
  createdAt,
});

/** One sign-in at one institution. Plaid calls it an Item. */
export const bankLinks = pgTable(
  "bank_links",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    itemId: text("item_id").notNull(),
    name: text("name").notNull(),
    /** Encrypted. */
    accessToken: text("access_token").notNull(),
    /** A PNG in base64. Null when Plaid has none, or hasn't been asked. */
    logo: text("logo"),
    problem: text("problem").$type<BankProblem>(),
    syncedAt: timestamp("synced_at", { withTimezone: true }),
    createdAt,
  },
  (t) => [
    unique("bank_links_user_id_key").on(t.userId, t.id),
    uniqueIndex("bank_links_item_idx").on(t.userId, t.itemId),
  ],
);

/** An account at a linked bank, and its own account here. */
export const bankAccounts = pgTable(
  "bank_accounts",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    linkId: text("link_id").notNull(),
    plaidId: text("plaid_id").notNull(),
    name: text("name").notNull(),
    mask: text("mask"),
    investment: boolean("investment").notNull(),
    /** Null until the user chooses, and when they skip the account. */
    accountId: text("account_id"),
    skipped: boolean("skipped").notNull().default(false),
    /** Nothing dated earlier is imported. */
    since: date("since", { mode: "string" }),
    /** Older history can arrive for a while after this. */
    chosenAt: timestamp("chosen_at", { withTimezone: true }),
  },
  (t) => [
    foreignKey({
      name: "bank_accounts_link_fk",
      columns: [t.userId, t.linkId],
      foreignColumns: [bankLinks.userId, bankLinks.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "bank_accounts_account_fk",
      columns: [t.userId, t.accountId],
      foreignColumns: [accounts.userId, accounts.id],
    }),
    uniqueIndex("bank_accounts_plaid_idx").on(t.linkId, t.plaidId),
    uniqueIndex("bank_accounts_account_idx").on(t.userId, t.accountId),
  ],
);

export const undoLog = pgTable("undo_log", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: userId(),
  label: text("label").notNull(),
  payload: jsonb("payload").$type<UndoPayload>().notNull(),
  createdAt,
});

export const sessions = pgTable("sessions", {
  /** SHA-256 of the cookie token. The token itself is never stored. */
  tokenHash: text("token_hash").primaryKey(),
  userId: userId(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  /** Which password it was opened with. A new password ends it. */
  passwordVersion: text("password_version").notNull().default(""),
});

/** Lets a program use the API as one user. The key itself is never stored. */
export const apiKeys = pgTable("api_keys", {
  id: text("id").primaryKey(),
  userId: userId(),
  keyHash: text("key_hash").notNull().unique(),
  name: text("name").notNull(),
  access: text("access").$type<"read" | "change">().notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt,
});

/** Each lets one person sign up. The key itself is never stored. */
export const signupKeys = pgTable("signup_keys", {
  id: text("id").primaryKey(),
  keyHash: text("key_hash").notNull().unique(),
  /** Who the admin made it for. */
  note: text("note").notNull().default(""),
  usedAt: timestamp("used_at", { withTimezone: true }),
  usedBy: text("used_by").references(() => users.id),
  createdAt,
});

/** A link from the admin that sets a new password. One per user at a time. */
export const passwordResets = pgTable("password_resets", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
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

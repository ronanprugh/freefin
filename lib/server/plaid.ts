import "server-only";
import { z } from "zod";
import { plaidInvestment, plaidTransaction } from "@/lib/import/plaid";
import type { Holding, Security, Trade } from "@/lib/holdings";
import type { BankProblem, PlaidEnvironment } from "@/lib/types";

export interface PlaidLogin {
  clientId: string;
  secret: string;
  environment: PlaidEnvironment;
}

export class PlaidError extends Error {
  constructor(readonly code: string) {
    super(`Plaid: ${code}`);
    this.name = `PlaidError ${code}`;
  }
}

const SIGN_IN = new Set([
  "ITEM_LOGIN_REQUIRED",
  "PENDING_EXPIRATION",
  "PENDING_DISCONNECT",
  "ACCESS_NOT_GRANTED",
  "NO_ACCOUNTS",
  "INVALID_CREDENTIALS",
  "INVALID_MFA",
  "ITEM_LOCKED",
  "USER_SETUP_REQUIRED",
  "USER_PERMISSION_REVOKED",
]);
const KEYS = new Set([
  "INVALID_API_KEYS",
  "UNAUTHORIZED_ENVIRONMENT",
  "MISSING_FIELDS",
]);

export function problemOf(e: unknown): BankProblem {
  if (!(e instanceof PlaidError)) return "error";
  if (SIGN_IN.has(e.code)) return "sign-in";
  if (KEYS.has(e.code)) return "keys";
  return e.code === "PRODUCT_NOT_READY" ? "waiting" : "error";
}

const baseUrl = (environment: PlaidEnvironment) =>
  (process.env.NODE_ENV !== "production" && process.env.PLAID_URL) ||
  `https://${environment}.plaid.com`;

/** One call to Plaid. Errors carry Plaid's code and never the request. */
async function call<S extends z.ZodType>(
  login: PlaidLogin,
  path: string,
  body: object,
  answer: S,
): Promise<z.output<S>> {
  let response: Response;
  let json: unknown;
  try {
    response = await fetch(baseUrl(login.environment) + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "PLAID-CLIENT-ID": login.clientId,
        "PLAID-SECRET": login.secret,
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(45_000),
    });
    json = await response.json();
  } catch {
    throw new PlaidError("UNREACHABLE");
  }
  if (!response.ok) {
    const code = z.object({ error_code: z.string() }).safeParse(json);
    throw new PlaidError(code.success ? code.data.error_code : "UNKNOWN");
  }
  const parsed = answer.safeParse(json);
  if (!parsed.success) throw new PlaidError("UNREADABLE");
  return parsed.data;
}

/** Throws unless Plaid accepts these keys. */
export const checkLogin = (login: PlaidLogin) =>
  call(
    login,
    "/institutions/get",
    { count: 1, offset: 0, country_codes: ["US"] },
    z.object({}),
  );

export type LinkKind = "bank" | "investment";

/** Starts Plaid's own window, for a new bank or to sign in again to one. */
export async function createLinkToken(
  login: PlaidLogin,
  clientUserId: string,
  target: { kind: LinkKind } | { accessToken: string },
): Promise<string> {
  const products =
    "kind" in target
      ? {
          products: [target.kind === "bank" ? "transactions" : "investments"],
          optional_products: [
            target.kind === "bank" ? "investments" : "transactions",
          ],
          // It can't be raised later without linking again.
          transactions: { days_requested: 730 },
        }
      : {
          access_token: target.accessToken,
          // Lets the user share more accounts, not just sign in again.
          update: { account_selection_enabled: true },
        };
  const { link_token } = await call(
    login,
    "/link/token/create",
    {
      client_name: "FreeFin",
      language: "en",
      country_codes: ["US"],
      user: { client_user_id: clientUserId },
      ...products,
    },
    z.object({ link_token: z.string() }),
  );
  return link_token;
}

export const exchangePublicToken = (login: PlaidLogin, publicToken: string) =>
  call(
    login,
    "/item/public_token/exchange",
    { public_token: publicToken },
    z.object({ access_token: z.string(), item_id: z.string() }),
  );

export const getAccounts = async (login: PlaidLogin, accessToken: string) =>
  (
    await call(
      login,
      "/accounts/get",
      { access_token: accessToken },
      z.object({
        accounts: z.array(
          z.object({
            account_id: z.string(),
            name: z.string(),
            mask: z.string().nullish(),
            type: z.string(),
            subtype: z.string().nullish(),
            balances: z
              .object({
                current: z.number().nullish(),
                iso_currency_code: z.string().nullish(),
              })
              .nullish(),
          }),
        ),
      }),
    )
  ).accounts;

/** The bank's logo as a PNG in base64, if Plaid has one. */
export async function getLogo(
  login: PlaidLogin,
  accessToken: string,
): Promise<string | null> {
  const { item } = await call(
    login,
    "/item/get",
    { access_token: accessToken },
    z.object({ item: z.object({ institution_id: z.string().nullish() }) }),
  );
  if (!item.institution_id) return null;
  const { institution } = await call(
    login,
    "/institutions/get_by_id",
    {
      institution_id: item.institution_id,
      country_codes: ["US"],
      options: { include_optional_metadata: true },
    },
    z.object({ institution: z.object({ logo: z.string().nullish() }) }),
  );
  const { logo } = institution;
  // Every PNG starts this way.
  return logo?.startsWith("iVBORw0KGgo") && logo.length < 300_000 ? logo : null;
}

/** Ends Plaid's access to the bank. */
export async function removeItem(login: PlaidLogin, accessToken: string) {
  try {
    await call(
      login,
      "/item/remove",
      { access_token: accessToken },
      z.object({}),
    );
  } catch (e) {
    const gone = ["ITEM_NOT_FOUND", "INVALID_ACCESS_TOKEN"];
    if (!(e instanceof PlaidError && gone.includes(e.code))) throw e;
  }
}

const PAGE = 500;

/** Every row in a date range. Starts over if the total moves while reading. */
async function readAll<T>(
  page: (offset: number) => Promise<{ total: number; rows: T[] }>,
): Promise<T[]> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const first = await page(0);
    const rows = first.rows;
    let steady = true;
    while (steady && rows.length < first.total) {
      const next = await page(rows.length);
      steady = next.total === first.total && next.rows.length > 0;
      rows.push(...next.rows);
    }
    if (steady && rows.length === first.total) return rows;
  }
  throw new PlaidError("CHANGED_WHILE_READING");
}

interface Range {
  accessToken: string;
  accountIds: string[];
  from: string;
  to: string;
}
const rangeBody = (r: Range, offset: number, options = {}) => ({
  access_token: r.accessToken,
  start_date: r.from,
  end_date: r.to,
  options: { account_ids: r.accountIds, count: PAGE, offset, ...options },
});

export const getTransactions = (login: PlaidLogin, range: Range) =>
  readAll(async (offset) => {
    const r = await call(
      login,
      "/transactions/get",
      rangeBody(range, offset, { include_original_description: true }),
      z.object({
        total_transactions: z.number(),
        transactions: z.array(plaidTransaction),
      }),
    );
    return { total: r.total_transactions, rows: r.transactions };
  });

export const getInvestments = (login: PlaidLogin, range: Range) =>
  readAll(async (offset) => {
    const r = await call(
      login,
      "/investments/transactions/get",
      rangeBody(range, offset),
      z.object({
        total_investment_transactions: z.number(),
        investment_transactions: z.array(plaidInvestment),
      }),
    );
    return {
      total: r.total_investment_transactions,
      rows: r.investment_transactions,
    };
  });

const security = z.object({
  security_id: z.string(),
  ticker_symbol: z.string().nullish(),
  type: z.string().nullish(),
  is_cash_equivalent: z.boolean().nullish(),
});
const toSecurity = (s: z.output<typeof security>): Security => ({
  id: s.security_id,
  ticker: s.ticker_symbol ?? null,
  cash: s.type === "cash" || s.is_cash_equivalent === true,
});

/** What investment accounts hold now, in US dollars. */
export async function getHoldings(
  login: PlaidLogin,
  accessToken: string,
  accountIds: string[],
) {
  const r = await call(
    login,
    "/investments/holdings/get",
    { access_token: accessToken, options: { account_ids: accountIds } },
    z.object({
      holdings: z.array(
        z.object({
          account_id: z.string(),
          security_id: z.string(),
          quantity: z.number(),
          institution_price: z.number(),
          institution_value: z.number(),
          cost_basis: z.number().nullish(),
          iso_currency_code: z.string().nullish(),
        }),
      ),
      securities: z.array(security.extend({ name: z.string().nullish() })),
    }),
  );
  const byId = new Map(r.securities.map((s) => [s.security_id, s]));
  return r.holdings
    .filter((h) => (h.iso_currency_code ?? "USD") === "USD")
    .map((h) => {
      const s = byId.get(h.security_id);
      const cash = s ? toSecurity(s).cash : false;
      return {
        plaidId: h.account_id,
        securityId: h.security_id,
        name:
          s?.name || s?.ticker_symbol || (cash ? "Cash" : "Unnamed holding"),
        ticker: s?.ticker_symbol ?? null,
        cash,
        quantity: h.quantity,
        price: h.institution_price,
        cents: Math.round(h.institution_value * 100),
        // Some banks send zero when they don't know.
        costCents:
          !cash && h.cost_basis && h.cost_basis > 0
            ? Math.round(h.cost_basis * 100)
            : null,
      };
    });
}

/** What an investment account holds, and every trade in a date range. */
export async function getShares(login: PlaidLogin, range: Range) {
  const now = await call(
    login,
    "/investments/holdings/get",
    {
      access_token: range.accessToken,
      options: { account_ids: range.accountIds },
    },
    z.object({
      holdings: z.array(
        z.object({
          security_id: z.string(),
          quantity: z.number(),
          institution_price: z.number(),
          institution_value: z.number(),
        }),
      ),
      securities: z.array(security),
    }),
  );
  const securities = new Map(
    now.securities.map((s) => [s.security_id, toSecurity(s)]),
  );
  const rows = await readAll(async (offset) => {
    const r = await call(
      login,
      "/investments/transactions/get",
      rangeBody(range, offset),
      z.object({
        total_investment_transactions: z.number(),
        investment_transactions: z.array(
          plaidInvestment.extend({
            security_id: z.string().nullish(),
            quantity: z.number().nullish(),
            price: z.number().nullish(),
          }),
        ),
        securities: z.array(security),
      }),
    );
    for (const s of r.securities) securities.set(s.security_id, toSecurity(s));
    return {
      total: r.total_investment_transactions,
      rows: r.investment_transactions,
    };
  });
  return {
    securities: [...securities.values()],
    holdings: now.holdings.map((h): Holding => ({
      security: h.security_id,
      quantity: h.quantity,
      price: h.institution_price,
      cents: Math.round(h.institution_value * 100),
    })),
    trades: rows.map((t): Trade => ({
      date: t.date,
      security: t.security_id ?? null,
      type: t.type,
      subtype: t.subtype ?? "",
      name: t.name,
      quantity: t.quantity ?? null,
      price: t.price ?? null,
      cents: Math.round(-t.amount * 100) || 0,
    })),
  };
}

import type { Metadata } from "next";
import Link from "next/link";
import { signOutAction } from "@/app/actions";
import { BankSync } from "@/components/bank-sync";
import {
  AccountList,
  CategoryManager,
  DeleteData,
} from "@/components/settings";
import { ApiKeys } from "@/components/api-keys";
import { People } from "@/components/people";
import { SignupKeys } from "@/components/signup-keys";
import { ThemePicker } from "@/components/theme-picker";
import { requireUser, signInSkipped } from "@/lib/server/auth";
import { loadBanks } from "@/lib/server/bank-sync";
import { loadApiKeys } from "@/lib/server/api-keys";
import { loadPeople } from "@/lib/server/resets";
import { isAdmin, loadSignupKeys } from "@/lib/server/signup";
import {
  countByCategory,
  loadAccounts,
  loadCategories,
  loadTheme,
} from "@/lib/server/queries";

export const metadata: Metadata = { title: "Settings" };
// A first sync can bring in two years of history.
export const maxDuration = 300;

export default async function SettingsPage() {
  const q = await requireUser();
  const [categories, counts, accounts, banks, theme, keys, people, apiKeys] =
    await Promise.all([
      loadCategories(),
      countByCategory(),
      loadAccounts(),
      loadBanks(q),
      loadTheme(),
      isAdmin(q) ? loadSignupKeys(q) : null,
      isAdmin(q) ? loadPeople(q) : null,
      loadApiKeys(q),
    ]);
  return (
    <div className="page grid gap-10">
      <div>
        <h1>Settings</h1>
        <div className="mt-4 flex gap-3 lg:hidden">
          <Link className="button-quiet" href="/income">
            Income
          </Link>
          <Link className="button-quiet" href="/rules">
            Rules
          </Link>
          <Link className="button-quiet" href="/import">
            Upload
          </Link>
        </div>
      </div>
      <section>
        <h2>Appearance</h2>
        <ThemePicker
          mode={theme.mode}
          palette={theme.palette}
          custom={theme.custom}
        />
      </section>
      <section id="banks">
        <h2>Bank sync</h2>
        <BankSync banks={banks} />
      </section>
      <section>
        <h2>Categories</h2>
        <CategoryManager
          categories={categories.map((c) => ({
            ...c,
            count: counts.get(c.id) ?? 0,
          }))}
        />
      </section>
      {accounts.length > 0 && (
        <section>
          <h2>Accounts</h2>
          <p className="mt-1 text-soft">
            Synced accounts fill through Plaid, the rest from CSV uploads.
            Trades in an investment account don&apos;t count as spending.
          </p>
          <AccountList accounts={accounts} />
        </section>
      )}
      <section>
        <h2>Your data</h2>
        <p className="mt-1 mb-3 text-soft">
          Download every transaction with your corrections.
        </p>
        <a className="button-quiet" href="/export" download>
          Export CSV
        </a>
        <DeleteData linked={banks.links.length > 0} />
      </section>
      <section>
        <h2>API access</h2>
        <p className="mt-1 text-soft">
          An API key lets another program use your data here. It can&apos;t
          delete anything, link banks or change your sign-in. An AI app that
          uses it sends what it reads to that AI company.
        </p>
        <ApiKeys keys={apiKeys} />
      </section>
      {keys && (
        <section>
          <h2>Invite people</h2>
          <p className="mt-1 text-soft">
            Each key lets one person sign up, once. They get their own space and
            can&apos;t see your data.
          </p>
          <SignupKeys keys={keys} />
          {people && people.length > 0 && <People people={people} />}
        </section>
      )}
      {signInSkipped() ? (
        <p className="text-soft">
          Sign-in is off because this is a local copy with no password set.
        </p>
      ) : (
        <section>
          <h2>Sign-in</h2>
          <div className="mt-3 flex flex-wrap gap-3">
            <Link className="button-quiet" href="/password">
              Change username or password
            </Link>
            <form action={signOutAction}>
              <button className="button-quiet">Sign out</button>
            </form>
          </div>
        </section>
      )}
    </div>
  );
}

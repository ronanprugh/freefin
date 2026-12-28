import type { Metadata } from "next";
import Link from "next/link";
import { signOutAction } from "@/app/actions";
import { CategoryManager, DeleteEverything } from "@/components/settings";
import { requireUser, signInSkipped } from "@/lib/server/auth";
import { countByCategory, loadCategories } from "@/lib/server/queries";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  await requireUser();
  const [categories, counts] = await Promise.all([
    loadCategories(),
    countByCategory(),
  ]);
  return (
    <div className="page grid gap-10">
      <h1>Settings</h1>
      <section>
        <h2>Categories</h2>
        <CategoryManager
          categories={categories.map((c) => ({
            ...c,
            count: counts.get(c.id) ?? 0,
          }))}
        />
      </section>
      <section>
        <h2>Your data</h2>
        <p className="mt-1 mb-3 text-soft">
          Download every transaction with your corrections.
        </p>
        <a className="button-quiet" href="/export" download>
          Export CSV
        </a>
        <DeleteEverything />
      </section>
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

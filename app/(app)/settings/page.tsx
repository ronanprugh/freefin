import type { Metadata } from "next";
import { signOutAction } from "@/app/actions";
import { CategoryManager, DeleteEverything } from "@/components/settings";
import { requireOwner, signInSkipped } from "@/lib/server/auth";
import { countByCategory, loadCategories } from "@/lib/server/queries";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  await requireOwner();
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
        <form action={signOutAction}>
          <button className="button-quiet">Sign out</button>
        </form>
      )}
    </div>
  );
}

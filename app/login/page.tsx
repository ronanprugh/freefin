import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentSession, signInSkipped } from "@/lib/server/auth";
import { LoginForm } from "./form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (signInSkipped() || (await currentSession()).state !== "out")
    redirect("/");
  return (
    <main className="grid min-h-dvh place-items-center bg-band p-6 text-band-ink">
      <div className="w-full max-w-sm">
        <h1>Spend Sorter</h1>
        <p className="mt-2 mb-6">
          This is a private budget. Sign in to open it.
        </p>
        <LoginForm />
        <p className="mt-4 text-sm">
          Forgot it? Run <code>pnpm password:set</code> in the project folder.
        </p>
      </div>
    </main>
  );
}

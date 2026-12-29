import type { Metadata } from "next";
import Link from "next/link";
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
        <h1>FreeFin</h1>
        <p className="mt-2 mb-6">
          This is a private budget. Sign in to open it.
        </p>
        <LoginForm />
        <Link className="button-quiet mt-3 w-full" href="/signup">
          Sign up with a key
        </Link>
        <p className="mt-4 text-sm">
          Forgot it? Ask the person who runs this app for a reset link. If
          that&apos;s you, use <code>pnpm password:set</code> in the project
          folder.
        </p>
      </div>
    </main>
  );
}

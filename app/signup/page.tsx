import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentSession, signInSkipped } from "@/lib/server/auth";
import { SignUpForm } from "./form";

export const metadata: Metadata = { title: "Sign up" };

export default async function SignUpPage() {
  if (signInSkipped() || (await currentSession()).state !== "out")
    redirect("/");
  return (
    <main className="grid min-h-dvh place-items-center bg-band p-6 text-band-ink">
      <div className="w-full max-w-sm">
        <h1>Sign up for FreeFin</h1>
        <p className="mt-2 mb-6">
          You need a sign-up key from the person who runs this app. Each key
          works once.
        </p>
        <SignUpForm />
        <p className="mt-4">
          Already signed up?{" "}
          <Link className="font-semibold underline" href="/login">
            Sign in
          </Link>
        </p>
      </div>
    </main>
  );
}

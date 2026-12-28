"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { undoAction } from "@/app/actions";
import { useSave } from "./toast";

/** Five links fit on a phone. Income opens from Spending, the rest from Settings. */
const NOT_ON_PHONES = ["/income", "/rules", "/import"];
const LINKS = [
  ["/", "Spending"],
  ["/income", "Income"],
  ["/accounts", "Accounts"],
  ["/transactions", "Transactions"],
  ["/investments", "Investments"],
  ["/review", "Review"],
  ["/rules", "Rules"],
  ["/import", "Upload"],
] as const;

export function Nav({ review, undo }: { review: number; undo: string | null }) {
  const path = usePathname();
  const [busy, save] = useSave();
  return (
    <header className="border-b border-line">
      <div className="mx-auto flex max-w-4xl items-center gap-2 px-4 sm:px-6">
        <Link
          href="/"
          className="mr-auto flex items-center gap-2 py-3 text-lg font-bold"
        >
          <Image unoptimized src="/icon.svg" alt="" width={32} height={32} />
          FreeFin
        </Link>
        {undo && (
          <button
            className="min-h-11 px-2 text-sm font-semibold underline underline-offset-4"
            disabled={busy}
            title={`Undo: ${undo}`}
            onClick={() => save(undoAction)}
          >
            Undo
          </button>
        )}
        <Link
          href="/settings"
          aria-current={path === "/settings" ? "page" : undefined}
          className="flex min-h-11 items-center px-2 text-sm font-semibold underline-offset-4 aria-[current=page]:underline"
        >
          Settings
        </Link>
      </div>
      <nav
        aria-label="Main"
        className="border-line bg-ground max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:z-20 max-sm:border-t max-sm:pb-[env(safe-area-inset-bottom)]"
      >
        <ul className="mx-auto flex max-w-4xl max-sm:px-1 sm:gap-4 sm:px-6 md:gap-6">
          {LINKS.map(([href, label]) => (
            <li
              key={href}
              className={
                NOT_ON_PHONES.includes(href)
                  ? "max-sm:hidden"
                  : "max-sm:flex-auto"
              }
            >
              <Link
                href={href}
                aria-current={
                  path === href || path.startsWith(`${href}/`)
                    ? "page"
                    : undefined
                }
                className="relative flex min-h-12 items-center justify-center gap-1 border-b-3 border-transparent text-xs font-semibold text-soft aria-[current=page]:border-bar aria-[current=page]:text-ink max-sm:min-h-14 sm:text-sm md:text-base"
              >
                {label}
                {href === "/review" && review > 0 && (
                  <span className="rounded-full bg-ask-ground px-1.5 text-xs text-ask max-sm:absolute max-sm:top-1 max-sm:right-1 sm:text-sm">
                    {review}
                    <span className="sr-only"> to review</span>
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}

"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useTransition,
} from "react";
import type { Result } from "@/app/actions";

const ToastContext = createContext<(message: string, bad?: boolean) => void>(
  () => {},
);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<{ text: string; bad: boolean } | null>(
    null,
  );
  const show = useCallback(
    (text: string, bad = false) => setToast({ text, bad }),
    [],
  );
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.bad ? 9000 : 5000);
    return () => clearTimeout(timer);
  }, [toast]);
  return (
    <ToastContext value={show}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 bottom-24 z-30 flex justify-center sm:bottom-6"
      >
        {toast && (
          <p
            className={`rounded-lg px-4 py-3 font-semibold shadow-lg ${toast.bad ? "bg-ask-ground text-ask" : "bg-fill text-on-fill"}`}
          >
            {toast.text}
          </p>
        )}
      </div>
    </ToastContext>
  );
}

export const useToast = () => useContext(ToastContext);

/** Runs a server action, reports the outcome, and tracks when it's busy. */
export function useSave() {
  const show = useToast();
  const [busy, start] = useTransition();
  const save = <T,>(
    action: () => Promise<Result<T>>,
    then?: (data: T) => void,
  ) =>
    start(async () => {
      try {
        const r = await action();
        if (r.message) show(r.message, !r.ok);
        if (r.ok) then?.(r.data);
      } catch {
        show(
          "Couldn't reach the app. Check your connection and try again.",
          true,
        );
      }
    });
  return [busy, save] as const;
}

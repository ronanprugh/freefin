"use client";

import { useEffect, useEffectEvent } from "react";

/**
 * Reads a secret that a link carries after "#", which browsers never send to a
 * server, and takes it out of the address bar. Empty when there isn't one.
 */
export function useLinkSecret(name: string, then: (value: string) => void) {
  const report = useEffectEvent(then);
  useEffect(() => {
    // Deferred and canceled, because development runs effects twice.
    const timer = setTimeout(() => {
      const value = new URLSearchParams(location.hash.slice(1)).get(name) ?? "";
      if (value) history.replaceState(null, "", location.pathname);
      report(value.slice(0, 100));
    });
    return () => clearTimeout(timer);
  }, [name]);
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const EVERY = 4000;

/** Keeps `url`'s JSON fresh while the page is visible, with optimistic changes. */
export function useLive<T>(url: string, initial: T, key?: string) {
  const [data, setData] = useState(initial);
  const [offline, setOffline] = useState(false);
  const version = useRef(0);
  const loading = useRef(false);
  const acting = useRef(0);

  const refresh = useCallback(async () => {
    // One at a time: on slow venue wifi, overlapping polls would starve each other.
    if (loading.current || acting.current) return;
    loading.current = true;
    const started = version.current;
    try {
      const response = await fetch(url, {
        cache: "no-store",
        headers: key ? { Authorization: `Bearer ${key}` } : undefined,
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error(String(response.status));
      const next = (await response.json()) as T;
      // Ignore an answer that predates something the person just did.
      if (started === version.current) setData(next);
      setOffline(false);
    } catch {
      setOffline(true);
    } finally {
      loading.current = false;
    }
  }, [url, key]);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = setInterval(tick, EVERY);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("online", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("online", tick);
    };
  }, [refresh]);

  /** Shows `change` at once, runs `work`, then catches up with the server. */
  const act = useCallback(
    async <R,>(change: ((now: T) => T) | null, work: () => Promise<R>): Promise<R | null> => {
      version.current++;
      acting.current++;
      if (change) setData(change);
      try {
        return await work();
      } catch {
        return null;
      } finally {
        version.current++;
        acting.current--;
        void refresh();
      }
    },
    [refresh],
  );

  return { data, offline, act };
}

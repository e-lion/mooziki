"use client";

import { useSyncExternalStore } from "react";

const changed = "mooziki:stored";

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(changed, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(changed, listener);
  };
}

// Storage can be blocked in private windows; the app works without it.
function read(name: string) {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}

export function store(name: string, value: string) {
  try {
    localStorage.setItem(name, value);
    window.dispatchEvent(new Event(changed));
  } catch {}
}

/** null when nothing is stored, undefined until the browser has been asked. */
export function useStored(name: string) {
  return useSyncExternalStore<string | null | undefined>(subscribe, () => read(name), () => undefined);
}

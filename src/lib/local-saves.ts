"use client";

import { useSyncExternalStore } from "react";

/**
 * Things kept silently in this browser's localStorage (no download, no
 * question): download counters and the payment in progress.
 * Every access is wrapped: private mode or a full storage just skips saving.
 */

const listeners = new Set<() => void>();

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    return; // private mode / quota: not saved, nothing else breaks
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener); // other tabs
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** Raw stored string for a key, kept in sync across components and tabs (null on the server). */
function useStored(key: string): string | null {
  return useSyncExternalStore(
    subscribe,
    () => read(key),
    () => null,
  );
}

// ---- Download file names ------------------------------------------------

/**
 * Next file name for a download from this phone: "dormpay-qr" the first time,
 * then "dormpay-qr_1", "dormpay-qr_2", … so a new download never has the same
 * name as one already saved.
 */
export function nextDownloadName(base: string): string {
  const key = `dormpay:downloads:${base}`;
  const count = Number(read(key)) || 0;
  write(key, String(count + 1));
  return count === 0 ? base : `${base}_${count}`;
}

// ---- Old receipt list ------------------------------------------------

// Phones that used the old "My receipts on this phone" list still hold it: clear it once.
if (typeof window !== "undefined") {
  try {
    localStorage.removeItem("dormpay:receipts");
  } catch {
    // private mode: nothing stored anyway
  }
}

// ---- Payment in progress -----------------------------------------------

/**
 * The QR being paid, or the payment just confirmed, kept until the student
 * taps "Done". Switching to a banking app often makes the phone reload this
 * tab; without this the student would come back to an empty form.
 */
const ACTIVE_KEY = "dormpay:active";

export type ActivePayment<Qr, Paid> = { kind: "qr"; qr: Qr } | { kind: "paid"; paid: Paid };

export function useActivePayment<Qr, Paid>(): ActivePayment<Qr, Paid> | null {
  const raw = useStored(ACTIVE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ActivePayment<Qr, Paid>;
  } catch {
    return null;
  }
}

export function saveActivePayment<Qr, Paid>(active: ActivePayment<Qr, Paid> | null) {
  write(ACTIVE_KEY, active ? JSON.stringify(active) : null);
}

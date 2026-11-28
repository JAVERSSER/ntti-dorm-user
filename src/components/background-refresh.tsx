"use client";

import { useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";

/** How often the open page re-fetches its server data while the tab is visible. */
const INTERVAL_MS = 30_000;
/** Coming back to the tab refreshes at once, unless the last refresh was this recent. */
const MIN_GAP_MS = 10_000;

/**
 * Keeps the page up to date in the background (rooms, schools, residents, fee, month)
 * by calling router.refresh() on a timer and when the tab is shown again.
 * router.refresh() keeps client state, but it is skipped while the student is busy:
 * typing in a field, a modal open, or a screen marked [data-no-refresh] showing
 * (the QR being paid, the payment result), so nothing changes under their hands.
 */
export function BackgroundRefresh() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const pendingRef = useRef(false);
  const lastRef = useRef(0);

  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);

  useEffect(() => {
    // The page was just rendered with fresh data.
    lastRef.current = Date.now();
    const busy = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine || pendingRef.current) return true;
      if (document.querySelector("dialog[open], [data-no-refresh]")) return true;
      const el = document.activeElement as HTMLElement | null;
      return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
    };

    const refresh = (minGap: number) => {
      if (busy() || Date.now() - lastRef.current < minGap) return;
      lastRef.current = Date.now();
      startTransition(() => router.refresh());
    };

    const timer = setInterval(() => refresh(INTERVAL_MS - 1000), 5_000);
    const onShow = () => document.visibilityState === "visible" && refresh(MIN_GAP_MS);
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", onShow);
    window.addEventListener("online", onShow);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("focus", onShow);
      window.removeEventListener("online", onShow);
    };
  }, [router]);

  return null;
}

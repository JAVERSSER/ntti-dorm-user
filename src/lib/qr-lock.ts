import "server-only";
import { db } from "./supabase";
import { nameKey, type StudentMonth } from "./payments";

/**
 * One QR being made at a time per student and month.
 *
 * On a slow connection a student taps "Get payment QR" again, reloads the page
 * and taps once more, or has the form open in two tabs. Each request checks for
 * an open QR first, but two requests that arrive together both find none and
 * would each ask PayWay for a QR. The request that claims the lock makes the
 * QR. The others wait for it and are given the same QR.
 *
 * The lock is a row in qr_create_locks (migration 20261206200000), so it holds
 * across every server instance. A row older than STALE_MS was left by a request
 * that crashed and is taken over.
 */

const STALE_MS = 60_000;

/** Locks held by this server instance: also covers a database where the migration has not run yet. */
const held = new Set<string>();
let tableMissingWarned = false;

export type QrLock = { release: () => Promise<void> };

export function qrLockKey(who: StudentMonth): string {
  return `${who.room.trim().toLowerCase()}|${nameKey(who.studentName)}|${who.forMonth}`.slice(0, 300);
}

function isMissingTable(error: { code?: string; message?: string }): boolean {
  const message = error.message ?? "";
  return error.code === "42P01" || error.code === "PGRST205" || (/qr_create_locks/.test(message) && /does not exist|schema cache/i.test(message));
}

/** Claims the lock for `key`, or returns null when another request holds it. */
export async function tryQrLock(key: string): Promise<QrLock | null> {
  if (held.has(key)) return null;
  held.add(key);

  const supabase = db();
  const createdAt = new Date().toISOString();
  const release = async () => {
    held.delete(key);
    // Only our own row: a stale one we left may have been taken over since.
    const { error } = await supabase.from("qr_create_locks").delete().eq("key", key).eq("created_at", createdAt);
    if (error && !isMissingTable(error)) console.error("[qr-lock] release", error.message);
  };

  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const { error } = await supabase.from("qr_create_locks").insert({ key, created_at: createdAt });
      if (!error) return { release };

      if (isMissingTable(error)) {
        // Migration not run yet: this instance's lock still works, as before.
        if (!tableMissingWarned) console.warn("[qr-lock] table qr_create_locks is missing: run migration 20261206200000_qr_create_locks.sql");
        tableMissingWarned = true;
        return { release: async () => void held.delete(key) };
      }
      if (error.code !== "23505") throw error;

      // Taken. Left behind by a crashed request? Take it over (only one request can delete it).
      if (attempt > 0) break;
      const { data, error: staleError } = await supabase
        .from("qr_create_locks")
        .delete()
        .eq("key", key)
        .lt("created_at", new Date(Date.now() - STALE_MS).toISOString())
        .select("key");
      if (staleError) throw staleError;
      if (!data?.length) break;
    }
  } catch (error) {
    held.delete(key);
    throw error;
  }
  held.delete(key);
  return null;
}

import { sql } from "drizzle-orm";
import journal from "./migrations/meta/_journal.json" with { type: "json" };
import type { Db } from "./client.js";

export type JournalEntry = { tag: string; when: number };
export type SchemaStatus = {
  status: "ok" | "behind" | "ahead" | "unknown";
  expected: number;
  applied: number | null;
  missing: string[];
  reason?: string;
};

/**
 * drizzle's migrator stores no tags: drizzle.__drizzle_migrations(id, hash, created_at) where created_at = the journal entry's `when`
 * (verified in drizzle-orm 0.45 pg-core/dialect.js). So applied rows are matched to journal entries by `when`.
 * behind = a journal entry has no row (the 0005 incident); ahead = rows the bundled journal doesn't know (older build deployed over a newer DB).
 */
export function compareSchema(entries: readonly JournalEntry[], appliedWhen: readonly number[]): SchemaStatus {
  const applied = new Set(appliedWhen);
  const known = new Set(entries.map((e) => e.when));
  const missing = entries.filter((e) => !applied.has(e.when)).map((e) => e.tag);
  const hasExtra = appliedWhen.some((w) => !known.has(w));
  const status = missing.length > 0 ? "behind" : hasExtra ? "ahead" : "ok";
  return { status, expected: entries.length, applied: appliedWhen.length, missing };
}

export function unknownStatus(reason: string): SchemaStatus {
  return { status: "unknown", expected: journal.entries.length, applied: null, missing: [], reason };
}

/** Read-only. Needs SELECT on drizzle.__drizzle_migrations (docs/security/db-least-privilege.sql revokes it from the app role by default). */
export async function readSchemaStatus(db: Db): Promise<SchemaStatus> {
  try {
    const rows = await db.execute<{ created_at: string | number }>(sql`select created_at from drizzle.__drizzle_migrations`);
    return compareSchema(journal.entries, Array.from(rows, (r) => Number(r.created_at)));
  } catch (err) {
    // Only a short code: never the message (may carry host/user) or the connection string.
    const code = (err as { cause?: { code?: unknown }; code?: unknown }).cause?.code ?? (err as { code?: unknown }).code;
    return unknownStatus(typeof code === "string" ? code : "db_error");
  }
}

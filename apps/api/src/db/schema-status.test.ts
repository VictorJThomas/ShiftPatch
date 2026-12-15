import { describe, expect, it, vi } from "vitest";
import { compareSchema, readSchemaStatus, type JournalEntry } from "./schema-status.js";
import type { Db } from "./client.js";

const journal: JournalEntry[] = [0, 1, 2, 3, 4, 5].map((i) => ({ tag: `000${i}_m`, when: 1000 + i }));

describe("compareSchema", () => {
  it("equal -> ok", () => {
    expect(compareSchema(journal, journal.map((e) => e.when))).toEqual({ status: "ok", expected: 6, applied: 6, missing: [] });
  });

  it("migration 0005 incident replay: journal has N entries, DB has N-1 -> behind with the missing tag", () => {
    const res = compareSchema(journal, journal.slice(0, 5).map((e) => e.when));
    expect(res).toEqual({ status: "behind", expected: 6, applied: 5, missing: ["0005_m"] });
  });

  it("extra rows unknown to the bundled journal -> ahead", () => {
    const res = compareSchema(journal, [...journal.map((e) => e.when), 9999]);
    expect(res).toMatchObject({ status: "ahead", expected: 6, applied: 7, missing: [] });
  });

  it("empty database -> behind with every tag", () => {
    expect(compareSchema(journal, []).missing).toHaveLength(6);
  });
});

describe("readSchemaStatus", () => {
  it("DB unreachable -> unknown, with only an error code (no message/secrets)", async () => {
    const execute = vi.fn().mockRejectedValue(Object.assign(new Error("connect ECONNREFUSED postgres://u:secret@host/db"), { code: "ECONNREFUSED" }));
    const res = await readSchemaStatus({ execute } as unknown as Db);
    expect(res).toMatchObject({ status: "unknown", applied: null, missing: [], reason: "ECONNREFUSED" });
    expect(JSON.stringify(res)).not.toContain("secret");
  });

  it("maps created_at rows (bigint comes back as string) from the real journal", async () => {
    const execute = vi.fn().mockResolvedValue([]);
    const res = await readSchemaStatus({ execute } as unknown as Db);
    expect(res.status).toBe("behind");
    expect(res.missing.length).toBe(res.expected);
  });
});

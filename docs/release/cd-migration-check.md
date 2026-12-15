# CD migration gate (FR-09)

Context: on 2026-11-10 prod missed migration 0005 (Railway pre-deploy did not apply it), every mail-enqueuing write failed with Postgres 42703, and CD stayed green because the smoke test only hits `/api/health`, which deliberately skips the DB.

## The endpoint

`GET /api/health/schema` (apps/api/src/app.ts, logic in apps/api/src/db/schema-status.ts). Read-only.

- 200 `{"status":"ok","expected":7,"applied":7,"missing":[]}`
- 503 `{"status":"behind","expected":7,"applied":6,"missing":["0006_timesheets_inspection_packages"]}` (the 0005 incident shape)
- 503 `status:"ahead"` (DB has migrations the deployed build does not know: an old build was deployed over a newer DB)
- 503 `status:"unknown"`, `applied:null`, `reason:"<pg/node error code>"` (DB unreachable or not readable). Never a message or connection string.

drizzle stores no tags: `drizzle.__drizzle_migrations(id, hash, created_at)` with `created_at` = the journal entry's `when`. Rows are matched to `meta/_journal.json` by `when`; the journal is imported as JSON (`resolveJsonModule`), so it ships in `dist/`. `/api/health` is unchanged.

### Prerequisite: grant (owner action, not done here)

`docs/security/db-least-privilege.sql` runs `REVOKE ALL ON ALL TABLES IN SCHEMA drizzle FROM shiftpatch_app`, so with the least-privilege runtime role the check returns `unknown` / `reason:"42501"` (permission denied) and would fail CD forever. Before enabling the CD step, as the owner role:

```sql
GRANT USAGE ON SCHEMA drizzle TO shiftpatch_app;
GRANT SELECT ON drizzle.__drizzle_migrations TO shiftpatch_app;
```

and add the same two lines to `docs/security/db-least-privilege.sql` (replacing the blanket revoke for this one table). Read-only; no DDL rights are added.

## Proposed workflow step (.github/ is protected; apply by hand)

Add to the `deploy` job in `.github/workflows/ci.yml`, after the web deploy and next to the existing "Smoke test". It must target the API origin so it checks the freshly deployed Railway API, not a stale one. `PROD_URL` goes through the Vercel `/api` rewrite, which is also fine. Railway can still be rolling over when Vercel finishes, so it retries (about 3 min).

```yaml
      # FR-09: fail CD when prod's migrations are behind the deployed build (the 0005 incident). Health skips the DB; this does not.
      - name: Schema migration check
        run: |
          for i in $(seq 1 18); do
            code=$(curl -sS --max-time 10 -o schema.json -w '%{http_code}' "$PROD_URL/api/health/schema" || echo 000)
            echo "attempt $i: HTTP $code $(cat schema.json 2>/dev/null)"
            if [ "$code" = "200" ]; then exit 0; fi
            sleep 10
          done
          echo "schema check failed: prod DB migrations do not match the deployed build" >&2
          exit 1
```

Notes: a genuinely behind DB returns 503 on every attempt, so the job fails after ~3 min (acceptable cost; shorten the loop if preferred). Because the `ahead` status also fails, a rollback of the API without a DB rollback fails this step too; that is intended (it flags drift), but re-run or skip by hand if a rollback is deliberate. Output contains no secrets.

## Replay the 0005 incident locally

Unit (no DB, runs anywhere): `pnpm --filter api exec vitest run src/db/schema-status.test.ts` ("migration 0005 incident replay": journal of 6 vs 5 applied rows gives `behind` with `0005_m`).

Against a real DB (needs Docker Postgres):

1. `pnpm --filter api db:migrate` (all migrations applied).
2. Simulate prod missing the latest migration: `DELETE FROM drizzle.__drizzle_migrations WHERE id = (SELECT max(id) FROM drizzle.__drizzle_migrations);` (psql as the owner).
3. Start the API (`pnpm --filter api dev`) and `curl -i localhost:<port>/api/health/schema` -> 503 `behind`, `missing` lists the last tag. `/api/health` still 200.
4. Re-run `pnpm --filter api db:migrate` -> check returns 200 `ok`.

Not yet exercised: the DB-backed path against real Postgres (Docker was down when this was written) and the CD step itself.

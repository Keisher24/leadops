import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { createDb } from "./client";
import { createTestDb, testDatabaseUrl } from "./testing";

it("survives the server dropping idle connections and reconnects", async () => {
  const admin = createTestDb();
  const app = createDb(testDatabaseUrl(), { max: 3, applicationName: "drop-me" });
  await Promise.all([1, 2, 3].map(() => app.db.execute(sql`select pg_sleep(0.05)`)));
  expect(app.pool.idleCount).toBe(3);
  await admin.db.execute(
    sql`select pg_terminate_backend(pid) from pg_stat_activity where application_name = 'drop-me'`,
  );
  // Without a pool error handler this window ends the process with an unhandled error.
  await expect.poll(() => app.pool.totalCount).toBe(0);
  expect((await app.db.execute(sql`select 1 as ok`)).rows).toEqual([{ ok: 1 }]);
  await app.close();
  await admin.close();
});

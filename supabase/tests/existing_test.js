// Runs the two SQL test files that can also be run against a hosted database.
import { assertMatch } from "jsr:@std/assert@1";
import { openDb } from "./local-db.js";

const db = await openDb();

for (const file of ["tests_scan.sql", "tests_rls.sql"]) {
  Deno.test(`${file} has no failures`, async () => {
    // The file ends by raising its summary, so that everything it wrote is rolled back.
    assertMatch(await db.runSqlTest(file), /no failures/);
  });
}

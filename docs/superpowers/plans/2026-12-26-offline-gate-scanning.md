# Offline Gate Scanning Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** Guards can check passes with no connection, everything they decide reaches the command
center, and "Inside now" starts empty each day.

**Architecture:** `scan_vehicle` stays the only place that records movements; it gains the guard's
direction and offline decision. A staff-only function gives each guard's phone a reduced pass list,
kept in IndexedDB and consulted only when the server cannot answer. Offline incidents and gate
contact are new tables that administrators read.

**Tech Stack:** Supabase Postgres (RPC, RLS, Realtime), plain JavaScript modules in `web/`,
IndexedDB, Deno tests, PGlite 0.6.4 for local database tests.

**Spec:** `docs/superpowers/specs/2026-12-26-offline-gate-scanning-design.md`

## Global Constraints

- **Database first.** A website that sends the new parameters to the old database fails every scan.
  All work is on `main` in the one project folder. **A migration pushed to `main` goes live by
  itself:** the Supabase GitHub integration applies it. Do not commit a migration before the owner
  approves it, and push website code only after its migration is live.
- **Never touch the live database without the owner's approval for that stage.** Local tests use
  PGlite.
- Phones that have not updated keep working: every new `scan_vehicle` parameter has a default, and
  its result never contains a new `result` value unless the caller sent a new parameter.
- New tables follow migration 2: ULID text key, `created_at`, `updated_at`, `deleted_at`,
  `created_by`, RLS on, nothing for `anon`.
- "Today" is the calendar date in the `timezone` setting (default `Asia/Manila`) at the time of the
  scan.
- The pass list never holds a phone number, ID number, photo path or QR token.
- List age: warn after 24 hours, unusable after `offline_max_age_hours` (default 72).
- Gate contact: report every 30 seconds; no contact after 90 seconds.
- New files under `web/` go into `SHELL` in `web/sw.js`. `deno task check` must pass before every
  commit.
- Interface text is English, like the rest of the app.
- Another tool edits this repository. Commit named files only, and fetch before merging.

## Review Focus

1. The phone reloads or locks while a choice is on screen: nothing is recorded and the same QR can
   be scanned again. (Task 4)
2. A second guard signs in on a shared phone: the first guard's list is gone and their unsent scans
   stay theirs. (Task 6)
3. The scanner stays open offline past midnight: a pass that ended yesterday turns red without a
   reload. (Task 6)
4. Fifty passes are approved at once: the phone makes one or two list requests, not fifty. (Task 7)
5. The browser refuses storage: the list still works until the page closes, and the guard is told.
   (Task 6)

## File Structure

| File                                                             | Responsibility                                                      |
| ---------------------------------------------------------------- | ------------------------------------------------------------------- |
| `supabase/tests/local-db.js`                                     | Starts PGlite with all migrations; helpers to act as a user         |
| `supabase/tests/*_test.js`                                       | Database tests, one file per stage, plus the two existing SQL files |
| `supabase/migrations/20261226000017_daily_movements.sql`         | Day helpers, direction rules, inside view, missing-exit mark        |
| `supabase/migrations/20261226000018_offline_passes.sql`          | Pass list, offline decisions, incidents                             |
| `supabase/migrations/20261226000019_gate_contact.sql`            | Gate contact                                                        |
| `web/js/pass-list.js`                                            | The list on the phone: store, look up, age. No DOM, no network      |
| `web/js/pass-sync.js`                                            | When to download the list. No DOM                                   |
| `web/js/gate-contact.js`                                         | When to report contact. No DOM                                      |
| `web/js/scan-ui.js`, `web/js/scan.js`, `web/js/offline-queue.js` | Existing: screen descriptions, wiring, unsent scans                 |
| `web/js/admin/incidents.js`                                      | Offline incidents list                                              |

Incidents are recorded in stage 2, not stage 3 as the spec's order says, so that no offline decision
made between the two stages is lost. Stage 3 makes them visible.

---

## Stage 1: daily movements

### Task 1: Local database tests

**Files:**

- Create: `supabase/tests/local-db.js`, `supabase/tests/existing_test.js`
- Modify: `deno.json` (add `supabase/tests/` to `fmt.include` and `lint.include`),
  `supabase/tests_scan.sql`, `supabase/tests_rls.sql:52,69,96`, `docs/README.md`

**Interfaces:**

- Produces: `openDb(): Promise<Db>`. `Db` has:
  - `inTransaction(fn)`: runs `fn(t)` and always rolls back.
  - `t.owner(sql, params?)`, `t.as(userId, sql, params?)`, `t.anon(sql, params?)`: return rows.
  - `t.fixtures(): Promise<{ admin, guard, gateIn, gateOut, gateBoth, gateBoth2, vehicle }>`: ids;
    the guard is assigned to all four gates. `vehicle(overrides?)` inserts an approved vehicle and
    resolves to `{ id, token }`.
  - `t.scan(userId, args)`: calls `scan_vehicle` with named arguments and returns the JSON.
  - `close()`.

- [ ] **Step 1: Write `existing_test.js`**

```js
for (const file of ["tests_scan.sql", "tests_rls.sql"]) {
  Deno.test(`${file} has no failures`, async () => {
    const message = await db.runSqlTest(file); // the file ends by raising its summary
    assertMatch(message, /no failures/);
  });
}
```

- [ ] **Step 2: Run it.** `deno test --allow-env --allow-net --allow-read supabase/tests/` Expected:
      FAIL, `local-db.js` not found.
- [ ] **Step 3: Implement `local-db.js`,** including `runSqlTest(file): Promise<string>`. Import
      `npm:@electric-sql/pglite@0.6.4` and its `/contrib/pgcrypto`. Before the migrations create
      what Supabase provides:
  - roles `anon`, `authenticated`, `service_role`; schemas `auth`, `extensions`, `storage`; pgcrypto
    in `extensions`; `search_path = public, extensions`;
  - `auth.users(id, email, aud, role)`; `auth.uid()` read from the setting `request.jwt.claim.sub`;
  - `storage.buckets`, `storage.objects` with RLS on; the publication `supabase_realtime`;
  - schema usage, and default privileges on tables and functions in `public`, for the three roles.

  Then insert one admin and run `seed.sql`. This was tried on 2026-12-26: all 16 migrations load and
  `tests_scan.sql` reports 49 passes.
- [ ] **Step 4: Run it.** Expected: `tests_scan.sql` passes; `tests_rls.sql` fails on exactly three
      outdated expectations.
- [ ] **Step 5: Correct those three.** Guard sees `5` settings, admin sees `7`, normalized phone is
      `SMP3003/9170000003`. In `tests_scan.sql` set `base` to the start of yesterday in the site's
      timezone, so its scans never cross midnight. Expected: PASS, twice in a row.
- [ ] **Step 6: Document** the local command in `docs/README.md`, run `deno task check`, commit
      `Run the database tests locally`.

### Task 2: Daily direction rules in the database

**Files:**

- Create: `supabase/migrations/20261226000017_daily_movements.sql`,
  `supabase/tests/movements_test.js`

**Interfaces:**

- Produces, in SQL:
  - `site_day(p_at timestamptz) returns date`; `site_day_start() returns timestamptz` (today's
    midnight). Both callable by `authenticated`.
  - `_movement_warning(p_direction text, p_prev_direction text, p_prev_same_day boolean) returns text`
  - `_other_gate_out_of_contact(p_gate_id text) returns boolean`: returns `false` until Task 9.
  - `missing_exit(public.gate_logs) returns boolean`: a computed column that the Logs page can
    select.
  - `scan_vehicle(p_token, p_gate_id, p_idempotency_key, p_scanned_at default null, p_offline default false, p_direction text default null, p_can_ask boolean default false)`.
    Drop the five-argument version in the same migration.
  - New answer, only when `p_can_ask` is true:
    `{ result: "choose", code: "choose_direction", direction: null, vehicle, gate }`.

Warning rules, for every gate type:

| Direction | Previous movement | Same day | Warning           |
| --------- | ----------------- | -------- | ----------------- |
| IN        | IN                | yes      | `double_in`       |
| OUT       | none              | -        | `no_entry_record` |
| OUT       | OUT               | yes      | `double_out`      |
| OUT       | OUT               | no       | `no_entry_record` |
| any other | -                 | -        | none              |

Direction at an entrance + exit gate, first match wins:

1. `p_direction`, if given (`IN` or `OUT`; anything else raises `invalid direction`).
2. `choose`, if `p_can_ask`, not `p_offline`, and either the previous movement is an IN from an
   earlier day or `_other_gate_out_of_contact` is true.
3. OUT if the last movement today is IN, otherwise IN.

Entrance-only and exit-only gates ignore `p_direction`.

- [ ] **Step 1: Write the failing tests.** `midnight` is the start of yesterday at the site, so that
      all times are in the past and inside the 72-hour limit.

```js
// scan(minutes from midnight, gate, extra args) -> `${direction}/${result}/${code}`
Deno.test("the first scan of a new day at a two-way gate is IN again", ...);
//   IN at -5 (day before), scan at +5 without p_can_ask -> "IN/ok/ok"
Deno.test("an unclosed entry from an earlier day makes the server ask", ...);
//   IN at -5, scan at +5 with p_can_ask -> "null/choose/choose_direction"; gate_logs count unchanged;
//   same key with p_direction "OUT" -> "OUT/ok/ok"; same key again -> replayed, one new row in total
Deno.test("yesterday's entry does not warn at the exit or the entrance", ...);
//   IN -5, exit gate +5 -> "OUT/ok/ok";  other vehicle: IN -5, entrance gate +5 -> "IN/ok/ok"
Deno.test("the guard's direction is used at a two-way gate and ignored at a one-way gate", ...);
//   two-way "OUT" with no entry -> "OUT/warning/no_entry_record"; entrance gate with "OUT" -> IN
Deno.test("a late scan corrects the next warning but no direction", ...);
//   exit gate at +60 -> no_entry_record; then entrance gate at +30 arrives -> the +60 row is OUT, result ok, warning null
Deno.test("block mode never refuses a two-way gate", ...);
Deno.test("inside now holds only today's entries", ...);
//   IN before today's midnight -> not in v_vehicles_inside, not in admin_stats.inside; IN now -> in both
Deno.test("missing_exit marks only the last IN of a finished day", ...);
//   IN, IN yesterday -> false, true;  IN, OUT yesterday -> false, false;  IN today -> false
```

- [ ] **Step 2: Run them.**
      `deno test --allow-env --allow-net --allow-read supabase/tests/movements_test.js` Expected:
      FAIL.
- [ ] **Step 3: Write the migration.** Start `scan_vehicle` from migration 13. After inserting a
      movement, recalculate `warning` and `result` of that vehicle's **next** movement only; a
      warning depends on nothing but the previous movement. `v_vehicles_inside` adds
      `scanned_at >= site_day_start()` and stays `security_invoker`.
- [ ] **Step 4: Run all database tests.** Expected: PASS, including the two existing SQL files.
- [ ] **Step 5: Commit** `Start each day with nobody inside and ask when the direction is unknown`.

### Task 3: The command center shows the new day

**Files:**

- Modify: `web/js/admin/logs.js`, `web/js/admin/inside.js`, `web/js/admin/dashboard-calc.js`
- Test: `web/js/admin/dashboard-calc_test.js`

**Interfaces:**

- Consumes: computed column `missing_exit`.
- Produces: `movementResult(row): { cls: "warning" | "ok", label: string }` in `dashboard-calc.js`.

- [ ] **Step 1: Write the failing test**

```js
assertEquals(movementResult({ missing_exit: true }), { cls: "warning", label: "No exit scan" });
assertEquals(movementResult({ warning: "double_in" }), { cls: "warning", label: "double in" });
assertEquals(
  movementResult({ warning: "double_in", missing_exit: true }).label,
  "double in, No exit scan",
);
assertEquals(movementResult({}), { cls: "ok", label: "ok" });
```

- [ ] **Step 2: Run it.** Expected: FAIL, not exported.
- [ ] **Step 3: Implement it.** Use it for the Result cell in Logs. Add `missing_exit` to `SELECT`,
      a "No exit scan" choice to the Result filter (`missing_exit=is.true`), and a "Missing exit"
      CSV column. "Inside now" says: "Vehicles that entered today and have not left. The list starts
      empty at midnight."
- [ ] **Step 4:** `deno task check` Expected: PASS. Commit `Show entries that have no exit scan`.

### Task 4: IN and OUT buttons on the scanner

**Files:**

- Modify: `web/js/scan-ui.js`, `web/js/scan.js`, `web/js/offline-queue.js`, `web/scan/index.html`,
  `web/css/scanner-workspace.css`
- Test: `web/js/scan-ui_test.js`, `web/js/offline-queue_test.js`

**Interfaces:**

- Consumes: `result: "choose"`, `p_direction`, `p_can_ask`.
- Produces:
  - `directionFor(mode: "in" | "out" | "both"): "IN" | "OUT" | null`
  - `directionChoices(): [{ value: "IN", label: "IN" }, { value: "OUT", label: "OUT" }, { value: null, label: "Cancel, do not record" }]`
  - in `scan.js`, `askGuard(result, choices): Promise<value>`: shows the overlay with buttons in
    `#ov-choices` and hides "Continue scanning".
  - queue items carry `direction` (`"IN"`, `"OUT"` or `null`).

- [ ] **Step 1: Write the failing tests**

```js
assertEquals(["in", "out", "both"].map(directionFor), ["IN", "OUT", null]);
assertEquals(describeResult({ result: "choose" }), {
  tone: "warn",
  title: "IN OR OUT?",
  hold: 0,
  sound: "warn",
});
// queue: add({ ..., direction: "OUT" }) then pending() returns direction "OUT"; an old item without it returns null
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Keep each gate's `direction_mode` in the option's dataset, so it is known offline.
  - Online scans send `p_can_ask: true`. On `choose`, ask, then send the **same key** with
    `p_direction`.
  - If the connection fails after the choice, queue the scan with that direction.
  - Offline at a two-way gate, ask before queuing. Replays send `p_direction`.
  - While a choice is open, Escape, a tap outside and the timer do nothing, and Tab moves between
    the buttons. Buttons are at least 56px high.
- [ ] **Step 4: Check in a browser** with the network calls answered by the test: choose OUT,
      exactly one more call, same key. Reload while the choice is open: nothing queued, and the QR
      scans again. Expected: both hold at 390px width in Chromium and WebKit.
- [ ] **Step 5:** `deno task check`, commit
      `Let the guard choose IN or OUT when the system cannot know`.

### Release of stage 1

Follow **Release steps** at the end of this plan with migration 17.

---

## Stage 2: checking passes offline

### Task 5: Pass list, offline decisions and incidents in the database

**Files:**

- Create: `supabase/migrations/20261226000018_offline_passes.sql`,
  `supabase/tests/offline_passes_test.js`

**Interfaces:**

- Produces, in SQL:
  - `token_hash(text) returns text`: immutable, SHA-256 in lowercase hex, with an index on
    `vehicles`.
  - Table `pass_list_version`: one row, `version bigint`; staff may read it; published to realtime.
  - Table `pass_list_changes`: one row per vehicle with the version of its last change; nobody reads
    it directly.
  - `pass_list(p_since bigint default null) returns jsonb`, staff only:
    `{ version, full, server_time, timezone, max_age_hours, passes: [{ id, h, plate, owner, category, type, color, status, from, to }], removed: [id] }`.
    `full` is true when `p_since` is null or higher than the current version.
  - Table `gate_incidents`: `kind` (`let_through_invalid` | `turned_away`), `code`, `vehicle_id`,
    `gate_id`, `direction`, `reported_by`, `happened_at`, unique `idempotency_key`; administrators
    read; published to realtime.
  - `scan_vehicle(..., p_decision text default null)`: `let_through` or `turned_away`, allowed only
    with `p_offline`, otherwise `invalid decision`.
  - `p_token` may also be `sha256:<hash>`, so an unsent scan on a phone holds no working QR code.

Behaviour of a decision:

| Decision      | Pass at the time of the scan | Written                                            | Answer                                        |
| ------------- | ---------------------------- | -------------------------------------------------- | --------------------------------------------- |
| `let_through` | valid                        | movement; in block mode a warning, never a refusal | as today                                      |
| `let_through` | not valid                    | incident with the denial code                      | `denied`, as today                            |
| `turned_away` | valid                        | incident, code `valid`                             | `{ result: "recorded", code: "turned_away" }` |
| `turned_away` | not valid                    | incident with the denial code                      | `{ result: "recorded", code: "turned_away" }` |

- [ ] **Step 1: Write the failing tests**

```js
Deno.test("a guard gets the list, but cannot read vehicles, and anon gets neither", ...);
Deno.test("the list holds approved and blocked passes and only the agreed fields", ...);
//   Object.keys(pass).sort() equals ["category","color","from","h","id","owner","plate","status","to","type"]
//   the JSON text contains neither the token nor the phone number; h equals token_hash(token)
Deno.test("changes since a version: approve, block, replace the QR, delete", ...);
//   delete -> removed [id]; replaced QR -> same id with a new h; nothing new -> passes [] and removed []
Deno.test("a public registration waiting for approval does not change the version", ...);
Deno.test("each row of the decision table", ...);
Deno.test("the same key twice gives one incident and the same answer", ...);
Deno.test("another guard cannot replay an incident key", ...);        // idempotency_conflict
Deno.test("a decision without p_offline is refused", ...);            // invalid decision
Deno.test("a scan by hash records the same movement as the token", ...);
Deno.test("guards cannot read gate_incidents, and nobody can insert into it", ...);
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Write the migration.** Take a new version by updating the single `pass_list_version`
      row, not from a sequence: the row lock makes changes visible in version order, so a phone
      cannot skip one. The trigger acts only when the vehicle is in the list before or after the
      change and a listed field changed. Drop the previous `scan_vehicle` signature.
- [ ] **Step 4: Run all database tests.** Expected: PASS.
- [ ] **Step 5: Commit** `Give guards a reduced pass list and record offline decisions`.

### Task 6: The list on the phone

**Files:**

- Create: `web/js/pass-list.js`, `web/js/pass-list_test.js`
- Modify: `web/js/auth.js` (erase the list in `signOut` and in the `noaccess` branch), `web/sw.js`

**Interfaces:**

- Consumes: the `pass_list` JSON from Task 5.
- Produces:
  - `openPassStore(): Promise<Store>` with `read()`, `write(state)`, `clear()`, and `degraded` when
    only memory is available. IndexedDB name `skpass-passes`.
  - `memoryPassStore(): Store`; `erasePassList(): Promise<void>`
  - `hashToken(token: string): Promise<string>`
  - `createPassList(store, { userId, now? })`, with `load()`, `apply(payload): Promise<boolean>`,
    `clear()`, `version(): number | null`,
    `status(): { count, checkedAt, usable, stale, clockOff, degraded }`
  - `check(token): Promise<{ state, pass, checkedAt }>`, `state` being `valid`, `blocked`,
    `expired`, `not_yet_valid`, `unknown` or `no_list`

- [ ] **Step 1: Write the failing tests**

```js
Deno.test("hashToken gives the server's hash", ...);
//   "abc" -> "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
Deno.test("each state of a pass", ...);                       // six states; blocked wins over expired
Deno.test("the last valid day counts, in the site's timezone", ...);
//   to "2026-12-31": 2026-12-31T15:59Z valid, 2026-12-31T16:00Z expired, without load() in between
Deno.test("a change updates, removes and replaces by vehicle id", ...);
//   after a QR is replaced the old token is "unknown" and the new one "valid"
Deno.test("a damaged or older answer leaves the list as it was", ...);  // apply() -> false
Deno.test("stale after 24 hours, unusable after max_age_hours, then erased by load()", ...);
Deno.test("an unchanged answer still renews checkedAt", ...);
Deno.test("a list saved by another guard is erased by load()", ...);
Deno.test("without storage the list works in memory and says degraded", ...);
Deno.test("clockOff is true when the phone and server differ by more than 2 minutes", ...);
```

- [ ] **Step 2: Run them.** `deno test --allow-read web/js/pass-list_test.js` Expected: FAIL.
- [ ] **Step 3: Implement.** The whole list is one record written in one transaction. Look-ups use a
      `Map` by hash. Erasing never touches `skpass-offline`, where unsent scans live.
- [ ] **Step 4:** `deno task check` Expected: PASS. Commit
      `Keep a reduced pass list on the guard's phone`.

### Task 7: Keeping the list current

**Files:**

- Create: `web/js/pass-sync.js`, `web/js/pass-sync_test.js`
- Modify: `web/js/scan-ui.js`, `web/js/scan-ui_test.js`, `web/js/scan.js`, `web/scan/index.html`,
  `web/css/scanner-workspace.css`, `web/sw.js`

**Interfaces:**

- Consumes: `createPassList` from Task 6.
- Produces:
  - `createPassSync({ list, fetchList(since), subscribe(onChange), onUpdate, everyMs = 60000 })`
    with `start()`, `refresh({ full = false })`, `stop()`
  - `readiness(status, timeText): { tone: "ok" | "warn", text }`

- [ ] **Step 1: Write the failing tests**

```js
Deno.test("start asks for the full list, later checks only for changes", ...);   // since: null, then version
Deno.test("fifty change signals during one request make one more request", ...); // fetchList called 2 times
Deno.test("a failed request keeps the list and the next check tries again", ...);
Deno.test("a refused account erases the list", ...);
Deno.test("nothing runs after stop()", ...);
// readiness texts
// ok:       "Ready for offline · 1,240 passes · updated 1:40 PM"
// stale:    "Pass list is old · updated Dec 25, 1:40 PM. Connect to update it."
// no list:  "Not ready for offline. Connect once to download the pass list."
// degraded: "Pass list is kept only until this page closes."
// clockOff: "This phone's clock is wrong. Offline dates may be wrong."
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement and wire it.** Subscribe to `pass_list_version` updates. Also refresh on
      `online` and when the page becomes visible. Call `navigator.storage?.persist?.()` once. Show
      the readiness line under the gate choice. The download must not delay the camera: start it
      after the scanner is ready.
- [ ] **Step 4:** `deno task check` Expected: PASS. Commit
      `Update the pass list while the scanner is online`.

### Task 8: Offline result screens

**Files:**

- Modify: `web/js/scan-ui.js`, `web/js/scan.js`, `web/js/offline-queue.js`,
  `web/css/scanner-workspace.css`, `docs/runbook.md`
- Test: `web/js/scan-ui_test.js`, `web/js/offline-queue_test.js`

**Interfaces:**

- Consumes: `check()` from Task 6, `askGuard` and `directionFor` from Task 4, `p_decision` from
  Task 5.
- Produces:
  - `offlineResult(checked, gate, direction, timeText)`: a result object that `showResult` accepts.
  - `decisionChoices(direction): [{ value: "let_through", label: "LET IN" | "LET OUT" }, { value: "turned_away", label: "TURN AWAY" }]`
  - queue items carry `decision`; `queue.holds(userId, token): Promise<boolean>`

| State                                 | Screen                                                                             | Decision saved     |
| ------------------------------------- | ---------------------------------------------------------------------------------- | ------------------ |
| `valid`                               | green, details, "Saved on this phone. It will be sent when you reconnect."         | `let_through`      |
| `blocked`, `expired`, `not_yet_valid` | red, the server's existing wording, no choice                                      | `turned_away`      |
| `unknown`                             | amber "NOT ON THE LIST", "List updated 1:40 PM. Check the ID and the vehicle."     | the guard's choice |
| `no_list`                             | amber "NOT CHECKED", "There is no usable pass list. Check the ID and the vehicle." | the guard's choice |

- [ ] **Step 1: Write the failing tests:** one per table row (tone, title, message, decision), and:

```js
// direction is asked first at a two-way gate, except for red results, which are saved with direction null
// syncQueue: result "recorded" counts as sent and needs no attention
// holds(): true for this guard's pending scan of the same QR, false for another guard's
// the queued token starts with "sha256:"; an item saved by an older version still sends its raw token
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** This path is used when the server gives no answer within the existing 5
      seconds, when `navigator.onLine` is false, or when `holds()` is true; in the last case start a
      sync straight after saving. A server answer always wins over the list. At a two-way gate the
      IN / OUT question already shows the pass details or the amber message, so the guard decides
      with them in view. In the runbook, replace the "nothing is checked" text and tell guards with
      an iPhone to add SKPass to the Home Screen, because Safari can clear a site that is not used
      for some days.
- [ ] **Step 4: Check in a browser** at 390px in Chromium and WebKit with the network off: valid,
      blocked, expired, unknown, no list; then reconnect. Expected: one `scan_vehicle` call per
      scan, oldest first, with the right `p_decision`.
- [ ] **Step 5:** `deno task check`, commit
      `Check passes against the saved list when there is no connection`.

### Release of stage 2

Follow **Release steps** with migration 18.

---

## Stage 3: command center

### Task 9: Gate contact

**Files:**

- Create: `supabase/migrations/20261226000019_gate_contact.sql`,
  `supabase/tests/gate_contact_test.js`, `web/js/gate-contact.js`, `web/js/gate-contact_test.js`
- Modify: `web/js/scan.js`, `web/sw.js`

**Interfaces:**

- Produces:
  - Table `gate_contacts`: one row per gate and device, `last_seen`, `closed_at`; only
    administrators read it.
  - `report_gate_contact(p_gate_id text, p_device_id text, p_closed boolean default false)`: guards
    only for their own gates. It closes the same device's rows at other gates.
  - `gate_states() returns table (gate_id text, state text, since timestamptz)`: administrators
    only, active gates only.
  - `createGateContact({ send(gateId, closed), pending(), everyMs = 30000 })` with `open(gateId)`,
    `close()`

State of a gate, from today's reports only, first match wins: `connected`, some device not closed
and seen in the last 90 seconds; `no_contact`, some device not closed, `since` its latest report;
`closed`.

- [ ] **Step 1: Write the failing tests**

```js
// SQL: connected at 89 s, no_contact at 91 s with since = last_seen; two devices, one silent -> connected;
//      closed after p_closed; yesterday's silent device -> closed; device moved to another gate -> old gate closed;
//      guard at an unassigned gate refused; guard cannot call gate_states
// SQL: with another gate in no_contact, a two-way scan with p_can_ask -> "choose"; without p_can_ask -> unchanged
// JS:  reports at once and every 30 s; nothing while pending() > 0; closes on page hide, reopens on return
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Replace the body of `_other_gate_out_of_contact`. The scanner reports
      while it is visible and a gate is chosen; it reports closed when hidden, at sign-out and when
      the gate changes, so a locked phone is not mistaken for a lost connection. It reports contact
      only when no scans are waiting, because until then the server does not know everything.
- [ ] **Step 4:** `deno task check` Expected: PASS. Commit `Report which gates are in contact`.

### Task 10: Gates and incidents in the dashboard

**Files:**

- Create: `web/js/admin/incidents.js`
- Modify: `web/js/admin/dashboard.js`, `web/js/admin/dashboard-calc.js`, `web/js/admin/inside.js`,
  `web/js/admin/logs.js`, `web/js/admin/alerts.js`, `web/js/admin/skeleton.js`,
  `web/css/dashboard.css`, `web/sw.js`, `docs/runbook.md`
- Test: `web/js/admin/dashboard-calc_test.js`

**Interfaces:**

- Consumes: `gate_states()`, `gate_incidents`.
- Produces, in `dashboard-calc.js`: `gateState({ state, since }, timeText): { tone, text }`,
  `insideNote(states): string | null`, `incidentLabel(row): string`; `attentionItems` accepts
  `incidents`.

- [ ] **Step 1: Write the failing tests**

```js
assertEquals(gateState({ state: "connected" }).text, "Connected");
assertEquals(gateState({ state: "closed" }).text, "Closed");
assertEquals(gateState({ state: "no_contact", since }, () => "2:15 PM"), {
  tone: "warn",
  text: "No contact since 2:15 PM",
});
assertEquals(insideNote([{ state: "no_contact" }]), "May be incomplete: 1 gate has no contact.");
assertEquals(insideNote([{ state: "closed" }]), null);
assertEquals(
  incidentLabel({ kind: "let_through_invalid", code: "expired" }),
  "Let through offline, not valid: Pass expired",
);
assertEquals(
  incidentLabel({ kind: "turned_away", code: "valid" }),
  "Turned away offline: pass was valid",
);
// attentionItems({ ..., incidents: 2 }) includes "2 offline incidents today", tone "warn", href "#/logs"
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Show each gate's state in "Today by gate", and the note beside both
      inside counts. Logs gets two tabs, Movements and Offline incidents; incidents show time, plate
      or "Unknown QR", gate, direction, guard and label. `alerts.js` listens for new
      `gate_incidents`, shows a toast and refreshes. Gate states refresh every 30 seconds. If
      `gate_states` fails, the page works and shows no state.
- [ ] **Step 4: Check in a browser** with filled-in and empty data at 390px and 1366px. Expected: no
      page errors, no sideways scrolling.
- [ ] **Step 5:** `deno task check`, commit
      `Show gate contact and offline incidents to administrators`.

### Release of stage 3

Follow **Release steps** with migration 19.

---

## Release steps

- [ ] `deno task check` passes with the migration still uncommitted.
- [ ] Run `npx supabase migration list --remote=<ref>`. Show the owner exactly which migrations are
      not live yet.
- [ ] **Ask the owner for approval to change the live database.** Stop until it is given.
- [ ] Commit and push the migration with its tests. Wait for the "Supabase Preview" check on that
      commit, then list the migrations again. Expected: the new one is applied.
- [ ] Before the website changes, scan one pass with the current live scanner. Expected: it works as
      before.
- [ ] Push the website commits and confirm the deploy succeeded and `sw.js` carries the new commit.
- [ ] **With the owner, on a real iPhone and a real Android phone:** open the scanner twice so it
      updates, then:
  - Stage 1: a scan at each gate type; the IN/OUT question for a vehicle left inside the day before.
  - Stage 2: airplane mode; a valid, a blocked, an expired and an unknown QR; close and reopen the
    scanner; reconnect; compare Logs with what was done.
  - Stage 3: airplane mode for two minutes; the gate shows "No contact since"; reconnect; it shows
    "Connected" and incidents appear.
- [ ] Do not start the next stage until the owner says this one works.

**If a stage goes wrong:** revert its website commits and push. The database change can stay,
because older scanners work with it.

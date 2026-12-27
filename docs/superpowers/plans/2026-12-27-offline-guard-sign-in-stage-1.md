# Offline Guard Sign-in, Stage 1: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this
> plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Signing out always ends the session on that phone, and the unsent scans of a guard who
signed out are still sent, under that guard.

**Architecture:** `signOut()` of the Supabase client keeps the session when the server cannot be
reached. Our sign-out therefore moves the stored session out of `skpass.auth` to a key of its own. A
second Supabase client that reads that key sends the guard's scans, then ends the session on the
server and erases the key. This runs on the scanner and on the sign-in page.

**Tech Stack:** Browser modules, the bundled `vendor/supabase.js`, Deno tests, Playwright (outside
the repository).

**Spec:** `docs/superpowers/specs/2026-12-27-offline-guard-sign-in-design.md`

## Global Constraints

- Website only: no migration, no edge function.
- Unsent scans are never erased.
- No password, or anything made from one, is stored on the phone.
- Online sign-in and scanning do not become slower: the sign-in page loads the new code only when a
  session was left behind.
- Every new file is on the `SHELL` list of `web/sw.js`.

## Review Focus

- The signed-out guard signs in again on the same phone before the scans are sent: each scan is sent
  once and the new session keeps working.
- A weak signal while the kept session is renewed: nothing is lost and it is tried again soon.
- The account was disabled: the scans stay and are tried again, but not every 20 seconds.
- Phone storage that hangs at sign-out: the session still ends.
- Two guards sign out one after the other with no connection: both sets of scans are sent.

---

### Task 1: Keep a session aside

**Files:** Create `web/js/left-sessions.js`, test `web/js/left-sessions_test.js`

**Interfaces:** Produces `AUTH_KEY = "skpass.auth"`, `leaveSession(storage, now = Date.now())` and
`leftSessions(storage): { key, userId }[]`, oldest first.

- [x] Tests: the session moves to a new key and `skpass.auth`, `-user` and `-code-verifier` are
      gone; two sessions are both kept, oldest first; no session, damaged data and a full storage do
      not throw and still leave `skpass.auth` empty.
- [x] See them fail, write the module, see them pass.

### Task 2: One way to send a saved scan

**Files:** Create `web/js/send-saved.js`, test `web/js/send-saved_test.js`. Modify `web/js/scan.js`.

**Interfaces:** Produces `callRpc(client, name, params, ms)` and `createSender(client)`, which
returns `send(item)` with the answers `syncQueue` expects. Moved out of `scan.js` without a change.

- [x] Tests: the parameters sent; a session that ended is renewed once; the kinds `network`, `auth`,
      `forbidden` and `error`.
- [x] See them fail, move the code, see them pass.

### Task 3: Send what a signed-out guard left

**Files:** Create `web/js/left-sync.js`, test `web/js/left-sync_test.js` (with the real bundled
client and a fake server). Modify `web/js/offline-queue.js` (`counts`).

**Interfaces:** Produces `createLeftSync({ queue, storage, connect, now })` with
`run(activeUserId = null)`, and `sendLeftScans()` for the sign-in page.
`queue.counts(userId, leftIds)` adds `leaving`: scans of other guards that need no sign-in; `others`
no longer counts those.

- [x] Tests: scans are sent under their own guard, then the session is ended on the server (only
      this one, not the guard's other phones) and erased; an expired session is renewed and the new
      tokens are saved; no connection keeps everything; a refused session is erased and the scans
      stay; a disabled account is tried again after an hour; the guard who is signed in again sends
      the scans themself; two guards; a run already going is not started twice.
- [x] See them fail, write the module, see them pass.

### Task 4: Sign-out and the pages

**Files:** Modify `web/js/auth.js`, `web/js/login.js`, `web/js/scan.js`, `web/js/scan-ui.js`,
`web/sw.js`, `docs/runbook.md`; tests `web/js/scan-ui_test.js`.

- [x] `endSession()` in `auth.js`: with a connection and nothing unsent, the server is told first
      (at most 3 s); whatever is still stored is then moved aside. Used by `signOut()`, by a refused
      account in `requireStaff` and by `login.js`.
- [x] Scanner: signed-out guards' scans go first, being older, then the guard's own. The sync line
      and the sign-out question say that saved scans are sent automatically. Another tab that is
      still open goes to the sign-in page.
- [x] Sign-in page: sends what was left at load, when the connection returns, and every 20 seconds.
- [x] Browser check in Chromium and WebKit: sign out offline, reload with a connection, no way in
      without a password, scans sent under the right guard, session ended on the server.
- [x] Full suite, fresh review, commit, push, check the live files.

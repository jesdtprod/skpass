# SKPass operations runbook

For the people running the system day to day. Backups and disaster recovery are in
[backup-plan.md](backup-plan.md).

## Everyday tasks

| Task                                                                 | Where                                                                          |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Approve or reject a registration                                     | Admin → **Approvals** (a QR exists only after approval)                        |
| Issue a pass for a visitor, event or official                        | Admin → **Vehicles** → **+ Add pass**                                          |
| Block a vehicle / issue a new QR / delete                            | Admin → **Vehicles** → click the row                                           |
| Add a gate (any number)                                              | Admin → **Gates**. Use _Entry only_ / _Exit only_ for one-way lanes            |
| Add a guard or administrator                                         | Admin → **Staff** → **+ Add staff**                                            |
| Reset a staff password                                               | Admin → **Staff** → **Set password**, or the login page's **Forgot password?** |
| See who is inside right now                                          | Admin → **Inside now**                                                         |
| Export movements                                                     | Admin → **Logs** → set dates → **Export CSV** (up to 10,000 rows)              |
| Change rules (cooldown, double-entry, visitor length, offline limit) | Admin → **Settings**                                                           |
| Check for problems                                                   | Admin → **System health**                                                      |

## IN, OUT and the new day

- **Inside now** starts empty at midnight, site time. A vehicle with no exit scan leaves the list,
  and its entry is marked **No exit scan** in **Logs** (also a filter and a CSV column).
- Double-entry and double-exit warnings look at the same day only.
- An entrance-only gate always records IN and an exit-only gate always records OUT.
- At an entrance + exit gate the scanner works out IN or OUT from the vehicle's last scan that day.
  It asks the guard when it cannot know: when the vehicle came in on an earlier day and never
  scanned out, and always when there is no connection. **Cancel, do not record** saves nothing.
- On a weak signal the server may record a scan while its answer gets lost. The question then says
  that the scan **may already be recorded**. If the server had worked out the other direction, its
  record stays, and the guard sees "Recorded as IN, but the guard chose OUT" after the sync.

## How the guard scanner behaves offline

- The scanner **opens and keeps working with no signal** once it has been opened online on that
  phone at least once (the app files, the gate list, the pass list and the guard's profile are saved
  on the phone).
- The line under the gate choice says whether the phone is ready, for example **Ready for offline ·
  1,240 passes · updated 1:40 PM**. When it is amber, connect the phone before relying on it.
- With a connection, a full-screen **Syncing data…** shows what is being downloaded and sent when
  the scanner is opened, when the phone comes back after 10 minutes or more, and when the connection
  returns with saved scans to send. It closes by itself, after 12 seconds at the latest. On a slow
  signal the guard can tap **Continue without waiting**; the rest goes on in the background.
- While there is a connection, approved, changed and blocked passes reach the phone by themselves,
  usually within seconds. The list holds the plate, owner, category, vehicle type, color, status and
  dates. It holds no phone number, ID number, photo or usable QR code.
- The list is erased at sign-out, when the account may no longer scan, and after **72 hours**
  without a connection. Unsent scans are kept.
- **iPhone:** add SKPass to the Home Screen (Safari → Share → _Add to Home Screen_), sign in there
  and always open the scanner from that icon. Safari can erase what a website saved when the site is
  not used for some days.
- The scanner shows **CHECKING…** while it asks the server. With no answer in about 5 seconds it
  checks the pass against the saved list and saves the scan on the phone instead (it is still never
  recorded twice).
- What the guard sees without an answer from the server. At an entrance + exit gate, the first and
  last rows ask IN or OUT first:

  | Pass                              | Screen                                                      | What is saved      |
  | --------------------------------- | ----------------------------------------------------------- | ------------------ |
  | Valid                             | **IN** or **OUT**, with the plate, owner and vehicle        | Movement           |
  | Blocked, expired or not valid yet | Red **DENIED** with the reason, no way to let it in         | Turned away        |
  | Not on the list, or no list       | Amber **NOT ON THE LIST** or **NOT CHECKED**; guard chooses | The guard's choice |

- A pass that was approved, blocked or given a new QR **after the last list update** is not known to
  the phone. The amber screen shows the time of that update. The guard checks the ID and the
  vehicle.
- The dates are checked with the phone's clock. The scanner warns when that clock is wrong.
- While a phone still has an unsent scan of a vehicle, the next scan of that vehicle on that phone
  is saved behind it, so entries and exits stay in order.
- Saved scans are sent automatically, oldest first, when the connection returns. A scan is never
  recorded twice, even if the connection drops mid-send.
- If any sent scan turns out to be **not allowed** (blocked, expired, unknown…) the guard gets a red
  **CHECK OFFLINE SCANS** screen listing the plate and the reason, and must tap it. Follow up with
  the security supervisor: that vehicle already went through.
- An unsent scan is **never erased by the scanner**, also after midnight and after 72 hours. One
  that the server refuses is tried again each time the scanner opens and every hour.
- After a scan is sent, its result stays on the phone for **3 days** (_Recent offline sync results_)
  and is then erased there. The server keeps the scan.
- Scans keep their real time if they sync within **72 hours** (Settings → _Offline scan age limit_).
  Older ones are recorded with the sync time instead.
- Signing out always ends the session on that phone, with or without a connection. A guard with
  unsent scans is warned; the scans stay on the phone and are **sent automatically** when there is a
  connection and the scanner or the sign-in page is open, whoever is on duty. **Scans are tied to
  the guard who made them.**
- If the server refuses that guard's session (for example, they signed out on another phone, or
  their password was changed), the scans wait until the same guard signs in on that phone. If their
  account is switched off, they are tried again every hour.
- If a phone is lost, its unsent scans are lost with it.

## What the command center sees when a gate is offline

- **Dashboard → Today by gate** shows the state of each gate, checked every 30 seconds:

  | State                | Meaning                                                                          |
  | -------------------- | -------------------------------------------------------------------------------- |
  | **Connected**        | A scanner is open at the gate and reported in the last 90 seconds                |
  | **No contact since** | A scanner stopped reporting, or its guard has unsent scans, also after a lock    |
  | **Closed**           | No scanner reported there today, or the last one was locked, signed out or moved |

- While a gate has no contact, the dashboard and **Inside now** say **May be incomplete**: vehicles
  may have gone in or out there without the command center knowing yet. The list corrects itself
  when the phone sends its scans.
- A phone that is switched off, broken or out of battery keeps its gate at **No contact** until the
  day ends, even when another phone takes over and is then locked. If it will not come back today,
  press **Mark as closed** beside the state. If it does come back, it counts again by itself.
- What the states cannot show: a scanner opened with no connection that has not reached the server
  that day (the gate stays **Closed**), and scans that a previous guard left on a shared phone.
  Those are sent when that guard signs in again. At midnight every gate starts again as **Closed**
  until its phone reports.
- A phone that still has the scanner from before this feature shows its gate as **Closed**. Open the
  scanner twice to update it.
- **Logs → Offline incidents** lists what is not a normal movement: vehicles turned away while
  offline, and vehicles let through with a pass that was not valid. A message appears on open admin
  pages when new ones arrive, and the dashboard counts those that happened or arrived today.
- While another gate has no contact, the scanner at an entrance + exit gate asks the guard IN or
  OUT, because that gate may hold an unsent scan of the same vehicle.

## Notifications and alert sounds

**Admins** (Admin dashboard → the 🔔 bell, bottom-left):

- While the dashboard is **open**, a new registration appears **within seconds**: a toast, the
  badge, the list refreshes, and a **loud alert that plays 3 times**. It works in a background tab
  too.
- **Turn on notifications** on a device to also be told when the dashboard is **closed** (a system
  notification that stays until you act on it, with a 3-buzz vibration on Android). Use **Send a
  test notification** to check a device. Each admin can register up to 10 devices.
- The first time, tap anywhere on the page once so the browser allows sound.

**Vehicle owners** (My QR page): while a registration is pending, the page offers **Notify me when
it's decided**. When an administrator approves or rejects it, the owner's device is notified (even
if the page is closed), and an open page shows a green/red banner with a different 3× sound for
approved and rejected. Owners need no account: a device is tied to the vehicle with its claim
secret. One phone can follow several vehicles.

**Limits you should know about**

- **Sound is only custom while a SKPass page is open.** When it is closed, the phone/computer plays
  its **own** notification sound at its own volume. Web pages cannot choose, loop or boost that
  sound. Nothing can be louder than the device volume.
- **iPhone/iPad:** notifications only work after the person adds SKPass to the Home Screen (Share →
  Add to Home Screen) and opens it from there (iOS 16.4 or later).
- Browsers delete push permission if the user clears site data; the person must turn it on again.
- The owner is notified when an **admin approves/rejects in the dashboard**. A change made directly
  in the database does not notify anyone.
- A push is encrypted end to end, but passes through Google/Apple/Mozilla's push services. It
  contains only the plate and the decision.
- Notifications are not a delivery guarantee: a phone that is off or offline gets them (or not,
  depending on the push service's time limit of 24 h) later. My QR always shows the true status.

**Keys.** `VAPID_PRIVATE_KEY` (and `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT`) are Supabase secrets; the
public key is also in `web/js/config.js`. If the private key is ever replaced, every device must
turn notifications on again (old subscriptions are bound to the old key).

## Things to watch

- **System health → App errors.** A burst of errors usually means a bad deploy or a phone/browser
  problem. The detail row shows the page and stack.
- **Denied scans (24 h).** A spike can mean a revoked QR being reused, or a gate scanning the wrong
  thing.
- **Pending approvals badge** in the side panel.

## Secrets and keys

| Item                                                  | Where it lives                      | Notes                                                                                               |
| ----------------------------------------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------- |
| Supabase URL, publishable key, Turnstile **site** key | `web/js/config.js` (public)         | Safe to be public                                                                                   |
| `CLAIM_PEPPER`, `TURNSTILE_SECRET_KEY`                | Supabase → Edge Functions → Secrets | Never in Git. Changing the pepper invalidates owners' saved claim secrets (QR recovery still works) |
| Service-role / secret API keys                        | Supabase dashboard only             | Never in the browser or Git                                                                         |
| Staff passwords                                       | Supabase Auth (hashed)              | Minimum 10 characters, letters and numbers                                                          |

## Deploying a change

1. `deno task check` (format, lint and tests) must pass; the GitHub workflow runs it too.
2. Push to `main`. GitHub Pages publishes `web/`. In the repository, set **Settings > Pages >
   Source** to **GitHub Actions**. On "Deploy from a branch" GitHub publishes the whole repository
   as well, and whichever deploy ends last stays live.
3. Database changes are migrations in `supabase/migrations/`. **Pushing one to `main` changes the
   live database by itself** (Supabase GitHub integration, shown as the "Supabase Preview" check).
   Push a migration only when the live change is approved.
4. Function changes: `npx supabase functions deploy <name> --use-api`.
5. Phones keep the whole app saved. Every deploy renames that saved copy (no need to edit `CACHE` in
   `web/sw.js`), so a phone shows the update the second time it opens a page. Add every new page,
   script, style or font to `SHELL` in `web/sw.js`; `deno task check` fails if one is missing.

## Known limits (be aware, decide, or schedule)

- **Log retention is a setting only.** Nothing deletes old logs yet. Decide the policy with the
  data-protection officer; the number in Settings is a record of intent.
- **Plate + phone is weak proof** for "Find my QR". Mitigations: captcha, rate limits and an audit
  entry per recovery.
- **No Content-Security-Policy header** (GitHub Pages cannot set headers). Keep third-party scripts
  to a minimum on the public pages.
- Offline, passes are checked against the list saved on the phone, which can be older than the
  database (see above). A replayed scan belongs to the guard who made it.

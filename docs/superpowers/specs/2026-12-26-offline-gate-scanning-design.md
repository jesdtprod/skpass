# Offline gate scanning: design

Status: waiting for approval. No code has been written.

## Why

Guards must be able to keep checking vehicles when a gate loses its internet connection. With a
connection, everything stays live, so the command center knows which vehicles are inside and which
have left. Offline checking is a fallback, not a second way of working.

Today the scanner already opens offline, saves scans on the phone and sends them later. What is
missing is the check itself: offline, every pass shows "Not verified", even a blocked or expired
one.

## Goals

- Offline, the guard sees whether a pass is valid, blocked, expired or not valid yet.
- Newly approved, changed and blocked passes reach the phones by themselves while there is a
  connection, and right after it returns.
- Every offline decision reaches the command center, including vehicles that were turned away.
- "Inside now" starts empty each day at midnight, Philippine time.

## Not included

- Vehicle photos offline.
- Live view of a gate while it has no connection. This is not possible with this approach.
- Correcting or adding movements by hand in the dashboard.
- Moving existing QR codes to a new format. Current QR codes keep working.

## What would make this a failure

- A scan is lost or recorded twice.
- The system guesses IN or OUT when it cannot know.
- A guard's phone holds phone numbers, ID numbers, photos or working QR codes.
- Normal online scanning becomes slower.

## Approaches considered

| Approach                              | Trade-off                                                                                             |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **1. Pass list on the guard's phone** | Works with current QR codes and phones. An offline gate is invisible until it reconnects. **Chosen.** |
| 2. Pass details inside the QR code    | No list needed, but every QR must be replaced and a phone cannot know that a pass was blocked.        |
| 3. A small server inside the site     | Gates stay live on the local network, but it needs a computer to buy and a person to look after it.   |

The owner chose 1: nothing to buy and nothing to replace.

## Decided by the owner

- Administrators set each gate as entrance only, exit only, or entrance + exit. This exists already.
- Offline, at an entrance + exit gate, the guard chooses IN or OUT.
- Offline, a QR that is not on the list shows an amber warning and the guard decides. It is logged
  either way.
- Pass dates are checked offline too.
- A vehicle with no exit scan leaves the "inside" list when the date changes.

## How it behaves

### IN or OUT

"Today" is the calendar date in the site's timezone setting (Asia/Manila) at the time of the scan.

| Gate            | Online                                         | Offline           |
| --------------- | ---------------------------------------------- | ----------------- |
| Entrance only   | IN                                             | IN                |
| Exit only       | OUT                                            | OUT               |
| Entrance + exit | From the vehicle's last movement today (below) | The guard chooses |

Online at an entrance + exit gate:

1. If the system cannot be sure, the guard is asked for IN or OUT. This happens when the vehicle
   came in on an earlier day and never scanned out, or when another gate is out of contact.
2. Otherwise: last movement today was IN, so OUT; anything else, IN.

Double-entry warnings look at today only. A vehicle that came in yesterday and leaves today through
an exit gate is not warned about.

### Offline result screens

| Pass on the phone's list                     | Screen                                   | What is logged       |
| -------------------------------------------- | ---------------------------------------- | -------------------- |
| Approved and within its dates                | Green, plate, owner, category, vehicle   | Movement, sent later |
| Blocked, expired or not valid yet            | Red with the reason, no way to let it in | Turned away          |
| Not on the list                              | Amber, time of the last list update      | The guard's choice   |
| No usable list (never downloaded or too old) | Amber, as above, saying there is no list | The guard's choice   |

```
VALID · ABC 1234                 ! NOT ON THE LIST
Juan Dela Cruz · Employee        List updated 1:40 PM
Valid until Dec 31, 2026         Check the ID and the vehicle.
[  IN  ]      [  OUT  ]          [ LET IN ]   [ TURN AWAY ]
```

IN and OUT appear only at entrance + exit gates. On the way out the amber button reads LET OUT. At
an entrance + exit gate the amber screen asks IN or OUT first. A screen waiting for a choice does
not close by itself.

### When the connection returns

1. Saved scans are sent, oldest first, as today. The server checks each one again.
2. The phone downloads what changed in the list.

| Guard's decision | Server's check | Result                                                                 |
| ---------------- | -------------- | ---------------------------------------------------------------------- |
| Let through      | Valid          | Normal movement, marked offline                                        |
| Let through      | Not valid      | Incident "Let through offline, not valid". The guard is told, as today |
| Turned away      | Either         | Incident "Turned away offline". No movement                            |

A vehicle let through with an invalid pass is an incident, not a normal movement, so it is not
counted as inside.

If a phone still holds an unsent scan of a vehicle, the next scan of that vehicle on that phone is
saved behind it, so the order is kept. When a late scan arrives, the warnings on that vehicle's
later movements of the same day are worked out again. Their directions are never changed.

### Command center

- Movements at connected gates appear live, as today.
- Each gate shows one of: **Connected**, **Closed** (the scanner was closed or signed out), or **No
  contact since 2:15 PM**. The server cannot tell a lost connection from a dead battery, so the
  label does not claim to know.
- While a gate has no contact, the inside count says that it may be incomplete.
- Offline incidents appear live once sent, with time, gate, guard, reason, and the plate if known.
- In Logs, an entry with no exit by the end of its day is marked **No exit scan**. This is worked
  out when shown. No OUT record is invented.

### The scanner while online

A small line shows readiness, for example "Ready for offline · 1,240 passes · updated 1:40 PM". It
turns amber when the list is missing or more than 24 hours old.

## The parts

### Pass list from the server

- A staff-only database function. Guards still cannot read the vehicles table.
- Contents: vehicle id, SHA-256 of the QR token, plate, owner name, category, vehicle type, color,
  status, valid from, valid to. Only approved and blocked vehicles.
- The token itself is never sent. Tokens are 16 random bytes, so a QR cannot be rebuilt from the
  hash.
- After the first download only changes are sent, including removals and replaced QR codes. The
  phone makes a full comparison each time the scanner is opened with a connection.
- Phones learn of a change through one small "list version" row that staff may read and that is
  published to realtime. If realtime is down, the phone checks once a minute.

### Pass list on the phone

- Kept in browser storage, separate from the queue of unsent scans.
- Erased at sign-out, when the account is refused, and when older than the existing offline limit
  (72 hours). Unsent scans are kept in all three cases.
- An update replaces the list only when it arrived completely.
- The scanner asks the browser to keep its storage. On iPhone, guards should add SKPass to the Home
  Screen, because Safari can clear a site that is not used for some days.

### Scan function on the server

- Accepts the guard's direction, used only at entrance + exit gates and ignored elsewhere.
- Accepts the guard's offline decision: let through or turned away.
- Can answer "choose a direction". It records nothing until the guard has chosen, and the second
  request uses the same scan key.
- Repeating a request gives the same answer and never a second movement or incident.
- Requests in the current form keep working, so phones that have not updated yet are not broken.

### Incidents

A new table, because refused scans are kept only in the audit trail, which shows a count to
administrators and does not recognise a repeated request. It follows the database conventions in
migration 2. Only administrators can read it, and only the scan function writes to it.

### Gate contact

While open, the scanner reports its gate every 30 seconds. After 90 seconds without a report the
gate has no contact. Several phones may serve one gate: one connected phone is enough.

## Limits to accept

- A pass approved or blocked during an outage is unknown to the offline phone until it reconnects.
- A replaced QR shows as "not on the list" offline, not as invalid.
- Offline dates rely on the phone's clock. The scanner warns when the clock differs from the
  server's by more than 2 minutes at the last contact.
- The phone must have opened the scanner with a connection, signed in as that guard, at least once.
- A lost phone takes its unsent scans with it.
- A blocked or expired pass is refused on the way out too, online and offline, as today. The guard may
  let the vehicle leave, but no OUT is recorded.

## Order of work

Each step is useful alone and is tested before the next.

1. Midnight rule, IN/OUT rules and the "No exit scan" mark.
2. Pass list on the phone and the offline result screens.
3. Incidents, gate contact and the command center view.

In each step the database change goes live before the website change. Changing the live database
needs the owner's separate approval each time. Migrations that are not on the live database yet must
be checked first.

## How we know it works

- Database tests: every row of the tables above, a scan just before and just after midnight, scans
  arriving late from two gates, repeated requests, and a guard trying to read more than allowed.
- Scanner tests: list updates cut off halfway, old and missing lists, dates, and the order of saved
  scans.
- On a real iPhone and a real Android phone: load the list, turn on airplane mode, scan a valid, a
  blocked, an expired and an unknown QR, close and reopen the scanner, turn the connection back on,
  and compare the command center with what was done.

## Left to the builder

Names of tables, functions and settings, exact wording and layout within the current scanner design,
how changes are packed, and how the list is stored. `docs/runbook.md` is updated with the new
behaviour.

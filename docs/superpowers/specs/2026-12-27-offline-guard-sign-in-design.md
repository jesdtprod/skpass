# Offline guard sign-in: design

Status: approved by the owner on 2026-12-27. Stage 1 is built; stages 2 and 3 are not.

## Why

A guard who comes on duty while a gate has no internet cannot sign in, because only the server can
check a password. The scanner itself already works offline, but only for the guard who is still
signed in. The owner wants any guard to be able to start work offline, with everything sent by
itself when the connection returns.

## Goals

- Any active guard with a PIN can open the scanner offline on any gate phone.
- Each scan is recorded under the guard who made it, also after several shifts with no connection.
- When the connection returns, scans are sent and the guard stays signed in without typing anything.
- Signing out always ends the session on that phone, with or without a connection.

## Not included

- Offline sign-in for administrators, or offline use of the admin pages.
- Using the PIN while there is a connection. Online sign-in stays email and password.
- Creating or changing guards or PINs offline.

## What would make this a failure

- A scan is lost, or is recorded under the wrong guard.
- A password, or anything made from a password, is stored on a phone.
- A removed phone or a disabled guard still gets in once the server can be reached.
- Online sign-in or scanning becomes slower.

## Approaches considered

| Approach                                       | Trade-off                                                                            |
| ---------------------------------------------- | ------------------------------------------------------------------------------------ |
| **A. Guard list with a separate PIN** (chosen) | Any guard on any gate phone. Needs a database change, a server function and PINs     |
| B. The phone remembers who signed in there     | Smaller, but each guard must first sign in online on each phone. A substitute cannot |
| C. Copy the real passwords to the phones       | Refused: one stolen phone would put accounts at risk everywhere                      |

The owner described A and approved it on 2026-12-27.

## How it works

### The administrator

- **Staff** gets a **Set PIN** button for guards. A PIN has 6 digits. Simple ones, such as 123456 or
  111111, are refused. The PIN is shown to nobody afterwards; it can only be replaced or removed.
- **Staff** also gets a list of **Gate phones**: a name, who first used it, when it was last seen,
  and **Rename** and **Remove**.

### The phone, with a connection

- A phone becomes a gate phone the first time a guard or administrator opens the scanner on it
  online. The server gives it a secret of its own.
- It downloads the guard list when the scanner opens and every 30 minutes: name, assigned gates and
  a one-way form of the PIN. Administrators, disabled guards and guards with no PIN are not on it.
- The scanner's readiness line also says how many guards can sign in offline.

### The phone, without a connection

- The sign-in page shows the names on the list and asks for the PIN. It appears when the phone has
  no connection, and also when a password sign-in fails because the server does not answer.
- After 5 wrong PINs for a guard, that name must wait 1 minute, then 5, then 15. Reloading the page
  does not reset this.
- A correct PIN opens the scanner with that guard's gates.
- The guard list and the pass list stay on the phone after sign-out, so the next guard can work.
  Both become unusable 72 hours after the last update (the existing offline age limit).

### When the connection returns

- The phone sends its secret, the guard and proof of the PIN to the server. If the phone is still
  registered, the guard is active and the PIN is right, the server signs the guard in. The scanner
  keeps running.
- Scans of guards who already signed out are sent in the same way, each under its own guard.
  Whatever the phone kept to do this is erased as soon as that guard's last scan is sent.
- If the server refuses, for example because the PIN was changed, the scanner asks for the email and
  password. The scans stay on the phone until that guard signs in.

### Signing out

- The session on the phone always ends at once. If there is no connection, the server is told later.
- If the guard still has unsent scans, the phone keeps only what is needed to send them.

## Security

- The PIN is stored as a salted PBKDF2 value (SHA-256, 600,000 rounds). The phone gets a hash of
  that value, so the list alone is not the proof that the server asks for.
- **Known limit:** a PIN has only one million possibilities. Someone who takes a phone and has the
  right skills can work out the PINs on it. They would get the scanner as a guard, never the admin
  pages or a password. The answer to a lost phone is **Remove** and new PINs.
- An offline phone cannot know that a guard was disabled, a PIN changed or the phone removed. It
  learns this at its next connection. A disabled guard's scans are then refused by the server and
  stay on the phone until an administrator enables the account.
- The server limits attempts per phone and per guard. Every sign-in with a PIN, PIN change and phone
  removal is written to the audit log.
- Signed-out phones keep the pass list (plates, owner names, vehicle details) for up to 72 hours. It
  still holds no phone number, ID number, photo or working QR code.

## Building it in stages

Each stage is tested and accepted before the next one.

1. **Sign-out always ends the session**, and a signed-out guard's unsent scans still get sent.
   Website only.
2. **PINs and gate phones**: the database change, the server function and the Staff page.
3. **Offline sign-in** on the phone, and signing in by itself when the connection returns.

Stage 2 changes the live database and adds a server function. Each needs the owner's approval at
release.

## Decisions made for the owner to check

- Gate phones register by themselves. The alternative is that an administrator approves each phone
  first: safer, but a new phone does not work offline until then.
- 6 digits, set by the administrator, not chosen by the guard.
- The sign-in page shows full names, so anyone holding the phone can read who the guards are.
- Lists last 72 hours without a connection, the same as today's pass list.

## Left to the builder

- Table, function and file names, the wording on screen, and where the lists are stored on the
  phone.

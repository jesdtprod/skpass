# QR gate access

Employee / Official / Visitor remains the registration category. Regular / VIP / VVIP is a separate
QR access level.

- VVIP can use all enabled gates, including newly added gates. Staff still need their own gate
  assignments.
- VIP uses the gates configured centrally for the VIP access level.
- Regular uses the gates configured centrally for the Regular access level.
- Configure Regular and VIP under Settings > QR Access Level Configuration (also linked from Gates).
  Saving a level applies to all existing and future QR passes with that level. VVIP always uses all
  enabled gates. Both assigned levels require at least one enabled gate.
- Visitors supply host and purpose, not validity dates. Admin approval requires a start and expiry
  date/time in the configured site timezone (Asia/Manila by default), within the configured visitor
  maximum.
- Valid-from is inclusive; valid-until is exclusive. Expired, blocked and disabled-gate rules still
  apply to VVIP.
- Approve All Pending applies the reviewed policy to the entire batch in one transaction. A failure
  leaves the batch unchanged.
- Vehicle Details > Access Settings changes the QR access level and validity without replacing its
  token. Individual gate overrides are no longer offered: gate permissions follow the central level
  policy. Registration details are edited separately.

## Compatibility and offline scanning

Existing passes retain their prior permissions while access_level is NULL. They are labeled Existing
Access, not silently promoted to VVIP. An admin can assign a new policy explicitly.

The reduced offline list includes access policy, allowed gate IDs, exact validity instants and
enabled gate IDs. Access and gate changes advance its version. Updated clients discard pre-access
snapshots and must sync once before using offline validation. Offline devices cannot see a change
until they reconnect and sync; an app update is also required for devices running the old scanner
code. Normal online scans always use current server rules. Existing incident logging of guard
decisions during disconnection remains intact.

## Release

Apply migrations 20261227000021 and 20261227000022 only to the verified SK Pass backend, deploy
register-vehicle / my-status / find-my-qr, then publish the updated web shell. GitHub Pages
deployment does not deploy database migrations or Edge Functions.

Verification covers isolated PostgreSQL access rules and rollback-only hosted probes, public
registration validation, atomic batch approval, browser timezone conversion, expiry boundaries,
permissions refresh, and responsive approval dialogs.

## Central policy changes

Migration 22 introduces qr_access_policies and the admin-only set_access_level_gates RPC. It updates
matching issued QR records atomically while preserving tokens, status, and validity, and advances
the offline version. Online scanning resolves the current level policy; the reduced offline list
includes the central policies and uses them after sync. Existing NULL-level passes are not
reclassified automatically. The previous category-based Regular defaults are retained only for
backend compatibility and are no longer used by the approval UI.

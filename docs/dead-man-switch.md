# Dead Man’s Switch and Trustee Reports

The Dead Man’s Switch is an approved project extra. Its **seven consecutive days**
threshold is a design decision made for Alaala; it is not a requirement from the
CS 413 handout.

## Separate lifecycle steps

1. **Inactivity detection:** The backend records a check-in timestamp using its
   server clock. A scheduled backend job creates an inactivity event once the
   current check-in baseline reaches seven days. Opening the app does not check
   in. The event stores the exact threshold timestamp separately from the time
   the scheduled job noticed it.
2. **Trustee report:** The one Trustee assigned to that Owner may report that
   the Owner is safe, could not be contacted, or may have died. A death
   confirmation is an attestation, not verified proof. It stays `pending` until
   the Owner resolves it or the separate testing-only Death Trigger is
   activated. Reports and inactivity never activate Legacy Mode.
3. **Death Trigger:** Only the authenticated Owner can use the existing
   password-and-confirmation-protected testing control. It records the trigger
   time and audit event, freezes the saved policy, and enters Legacy Mode.
   Existing Prolog authorization and scheduled Letter of Wishes releases remain
   in force. A report resolution does not activate the trigger.

An Owner check-in recovers the open inactivity event and resets the seven-day
period. It does not automatically resolve a pending death report; the Owner
must review and resolve that report, with the action and timestamp audited.

## Trustee and access boundary

An assignment is a single Owner-scoped relationship to an existing registered,
non-Owner account. It does not change policy facts, move diary entries, or grant
diary access. Trustee endpoints return only Owner check-in status and Trustee
reports; they never return diary entries, letters, private notes, or AI
conversations. Existing Beneficiary permissions remain governed by the saved
policy and Prolog.

## In-app notifications and scheduler

The backend stores a generic notification for the Owner and assigned Trustee
when the seven-day inactivity event is created. An Owner check-in also creates
a Trustee notification that the Owner has recovered. Notification records
contain no diary content and are visible only to their recipient; each account
can list its own notices, unread count, and mark an individual notice as read.
The mobile Home badge and Notifications page use these authenticated API
routes. Released Letters of Wishes remain in the separate Inbox.

The scheduler is external by design; the app does not start a second
in-process scheduler. From `backend/`, configure an external scheduler to run
this command periodically (15 minutes is a suitable interval):

```powershell
flask --app run.py dead-man-switch-check
```

The event records the exact seven-day deadline, but notification delivery
The inactivity notifications are persisted on the first successful scheduled
run at or after that deadline. A missed scheduler run may delay the notice;
it cannot activate the Death Trigger. Notices become visible the next time
the recipient opens or refreshes the app. No remote push provider or device
token is used.

## Persistence and verification

Migration `20261209_01` adds check-in state, one-owner trustee assignments,
idempotent inactivity events, trustee reports, and legacy push-token/attempt
tables. Migration `20261215_01` adds recipient-scoped in-app notifications and
backfills existing notification attempts. The old push-token and attempt
tables are retained for non-destructive compatibility but are no longer read
or written by application behavior. Existing Owners begin a seven-day
activation window at migration time; no earlier app opening is treated as a
check-in. New Owner accounts are activated at registration time. Migrations
are forward-only.

The controlled-clock backend tests cover the exact seven-day boundary,
idempotent scheduler runs, Owner and Trustee notification recipients,
authorization, all three Trustee responses, pending reports, Owner resolution,
Owner-only Death Trigger activation, policy freezing, denial of Trustee diary
access, recipient-scoped notification reads, unread counts, and migration
backfill. Backend suite: 336 passed. Focused mobile notification, Home, Inbox,
and settings tests: 10 passed; typecheck, targeted ESLint, and Expo web export
pass.
The full mobile suite has 104 passed and 10 failed in the existing
FloatingChatWidget, Assistant, and People test suites. Full lint still reports
6 errors and 4 warnings in existing Login, FloatingChatWidget, Assistant, and
Policy files.
Native-device visual behavior was not verified.

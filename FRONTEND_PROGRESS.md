# ENNOVA (Alaala) – Front End Progress Tracker

Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
> Course: CS 413 – Programming Languages Final Project
> Scope: front end only (`frontend/mobile/`, Expo). Backend progress lives in `PROGRESS.md`. The old Vite browser prototype was removed on 2026-11-20 (branch `feature/f11-remove-vite-prototype`).

**Current feature:** F11g – Front end quality: tests and accessibility `[~]`
**Rule:** one feature at a time. Finish, test, update this file, get approval, then move on.

Status key: `[ ]` not started, `[~]` in progress, `[x]` done and tested, `[!]` blocked

---

## Required features (front end side)

### F11a – Mobile UI skeleton (Expo) `[~]`
- [x] Expo Router app with intro, sign-in, five tabs (home, journal, people, policy, more), entry create/detail, assistant, settings, beneficiary, and not-found routes
- [x] Shared components: `ActionButton`, `AppScreen`, `Brand`, `EntryRow`, `PageTitle`, `Panel`, `PreviewNotice`
- [x] Theme constants (colors, spacing) and `StyleSheet.create` styling
- [x] `AppDataProvider` (React Context) with fictional mock entries, beneficiaries, and policy text
- [x] Journal search/filter with explicit empty state
- [x] Simulated sign-in and preview disclaimers (no real credentials or diary content)
- [x] `npm run typecheck` passes (exit code 0, 2026-11-20)
- [x] Jest/React Native Testing Library setup and focused tests added during F11g (approval received)
- [x] Lint script (`AGENTS.md` requires lint before finishing; Expo ESLint and `npm run lint` are configured)
- [x] Document supported Node version and setup steps in README
- **Paradigm:** n/a (interface)
- **Files changed:** `frontend/mobile/app/`, `frontend/mobile/components/`, `frontend/mobile/constants/theme.ts`, `frontend/mobile/context/AppDataProvider.tsx`, `frontend/mobile/data/mockData.ts`, `frontend/mobile/types.ts`, `frontend/mobile/app.json`, `frontend/mobile/package.json`, `frontend/mobile/tsconfig.json`
- **Tests:** no automated tests yet. `npm run lint` and `npm run typecheck` passed (exit code 0) on 2026-11-21.
- **Open issues:** Sign-in is simulated. State is in memory and resets on restart. All data is hardcoded and fictional. No HTTP client, no persistence, no accessibility audit. Instructor approval for the mobile interface (F11) is still pending.
- **Verified by:** review pending

### F11b – API client and session `[~]`
Depends on backend F9a (REST API, bearer JWT).
- [x] Single API module (no `fetch` calls inside screens); base URL from `EXPO_PUBLIC_API_BASE_URL` in `.env.example`
- [x] Register and sign-in against the backend; replaced the simulated login
- [x] Attach bearer JWT to authenticated API requests; session rejects 401/403 responses
- [ ] Secure token storage (Expo SecureStore deferred; session is React in-memory only for now)
- [x] Loading and error states; map backend generic errors to safe user messages (never show internal detail)
- [x] Never log tokens, passwords, or diary content
- **Paradigm:** n/a (interface)
- **Files changed:** `frontend/mobile/services/api.ts`, `frontend/mobile/context/AuthProvider.tsx`, `frontend/mobile/app/login.tsx`, `frontend/mobile/app/_layout.tsx`, `frontend/mobile/.env.example`, `frontend/mobile/README.md`
- **Tests:** pending
- **Open issues:** JWT storage is intentionally in memory, resets on app restart, and is not a persistent secure-store implementation. Backend API state and rate limits are process-local. Backend added no CORS, which matters only if the Expo web target is used. Password reset and refresh tokens do not exist (out of scope).
- **Verified by:** pending

### F11c – Entries and writing modes `[~]`
Depends on F11b; backend F1, F2, F3, F6a.
- [x] Write diary entries through the API; list and detail screens use API metadata instead of mock entries after sign-in
- [x] No edit or delete UI: the vault is append-only
- [x] Hint for `[[name]]` and `#tag` entry syntax
- [x] Light Fix now previews before saving, requires explicit confirmation, and keeps the reviewed suggestion as the displayed entry version while preserving original text
- [x] Entry detail loading state now matches the updated viewing layout, showing available title/date/topic metadata and an accessible progress indicator while full content loads
- [ ] Show a clear message when tampering or an unavailable summary is reported by the backend
- **Paradigm:** n/a (interface)
- **Files changed:** `frontend/mobile/services/api.ts`, `frontend/mobile/context/AppDataProvider.tsx`, `frontend/mobile/app/(tabs)/journal.tsx`, `frontend/mobile/app/entries/new.tsx`, `frontend/mobile/app/entries/[id].tsx`, `frontend/mobile/types.ts`
- **Tests:** pending
- **Open issues:** The entry list remains metadata-only; the detail route returns original and available Light Fix content. Best-effort summaries may still be missing; the UI tolerates this.
- **Verified by:** pending

### F11d – Policy builder `[~]`
Depends on F11b; backend F4 (policy language), F5 (Prolog access), F9a.
- [x] Templates for common policies
- [x] Plain-language preview of the policy
- [x] Advanced editor for policy text
- [x] Builder generates policy text and sends it through `PUT /policy`; the front end never generates Prolog facts
- [x] Authenticated owners start with an empty source because there is no policy GET route; `initialPolicy` is shown only in signed-out preview
- [x] Reject invalid calendar dates before generating a release statement and prevent review of an empty source
- [x] Show `PolicySyntaxError` line and column as a readable message
- [x] Handle `policy_frozen` by disabling edits
- [x] Builder covers beneficiary selectors and access/deny levels; Owner and Trustee status is read-only from the existing Dead Man's Switch API
- [x] Removed the default writing mode control and default-writing statement from the Policy page
- [x] Replaced duplicate custody and Trustee controls with Owner check-in/Trustee status and a link to manage them in Settings
- [x] Added a plain-language access summary while retaining the complete policy source and full-replacement confirmation
- [x] Added safe-area-aware scroll clearance above the floating tab navigation
- **Paradigm:** Language design (UI feeds the policy language)
- **Files changed:** `frontend/mobile/app/(tabs)/policy.tsx`, `frontend/mobile/services/policySource.ts`, `frontend/mobile/services/policySource.test.ts`, `frontend/mobile/context/AppDataProvider.tsx`, `frontend/mobile/__tests__/policy.test.tsx`
- **Tests:** Focused policy/helper tests: 2 suites, 12 passed; typecheck passed; changed-file ESLint has 0 errors and the existing BOM warning. Full suite: 99 passed, 10 failed in unrelated FloatingChat, People, and Assistant tests. Full lint remains blocked by 6 existing errors in login and FloatingChatWidget. No backend or Prolog rules changed.
- **Open issues:** End-to-end verification against a running backend remains pending.
- **Verified by:** lint/typecheck pending teammate review

### F11e – Beneficiaries and invitations `[~]`
Depends on F11b; backend F6 (accounts, invitation codes).
- [x] Owner issues an invitation code and sees that it is expiring and single-use
- [x] Beneficiary registers with an invitation code
- [ ] Beneficiary view shows only permitted answers; entries never move to the heir's account
- [x] Generic failure messages for bad credentials, invalid invitations, and lockout delay
- **Paradigm:** n/a (interface)
- **Files changed:** `frontend/mobile/app/login.tsx`, `frontend/mobile/app/(tabs)/people.tsx`, `frontend/mobile/context/AuthProvider.tsx`, `frontend/mobile/services/api.ts`
- **Tests:** pending
- **Open issues:** The beneficiary answer view remains a local mock preview until F11f provides authorized backend answers.
- **Verified by:** pending

### F11f – Ask questions with cited answers `[~]`
Depends on F11b; backend F7, F7a, F7c–F7e, F8, F9a.
- [x] Question form sends to the backend `/ask` route
- [x] Display date citations returned with answers
- [x] Denied and no-record responses use the backend neutral answer and the same UI
- [x] Pre-release messages are displayed when returned by the backend
- [x] Safe AI unavailable state; slow-response timeout and retry
- [x] Client does not persist restricted content; answers exist only in screen state
- **Paradigm:** n/a (interface)
- **Files changed:** `frontend/mobile/app/assistant.tsx`, `frontend/mobile/services/api.ts`
- **Tests:** pending (cover the six Maria scenarios at UI level once the API is wired)
- **Open issues:** Backend owner `/ask` returns the neutral reply until Prolog exposes an `owner/1` fact. Groq calls use hosted inference, so UI timeouts matter. Current assistant screen is a simulated local form.
- **Verified by:** pending

### F10 – Letter of Wishes (front end) `[x]`
- [x] Letter entry screen with recipient and release date
- [x] Always-visible "not a legal will" disclaimer
- [x] Validate strict policy person IDs and real calendar dates; warn without blocking for past dates
- [x] Save the letter first, then confirm and publish the escaped release rule as a complete policy source
- [x] Keep failed release sources in shared app state; retry sends only `PUT /policy`
- [x] Show the letter-specific duplicate-title message and the server disclaimer on API letter records
- [x] Confirm full-source replacement before policy publishing; keep unauthenticated use preview-only
- [x] Share a person-ID helper between letter validation and policy templates
- [x] Connect Home Inbox to the authenticated Released Letters API with pull-to-refresh, loading/empty/error states, read/unread status, and unread badge
- [x] Display the owner's original letter wording, sender, release date, and required legal disclaimer
- **Paradigm:** n/a (interface)
- **Files changed:** Existing letter form, policy source helpers, `AppDataProvider`, API types, Home Inbox, Inbox list/detail routes, stack registration, and focused tests
- **Tests:** Focused Inbox/Home/provider/API run: 4 suites, 21 tests passed. Changed-file ESLint and `npm run typecheck` passed.
- **Open issues:** Live database migration and native-device validation remain pending.
- **Verified by:** pending

### F11g – Front end quality: tests and accessibility `[~]`
- [x] Journal API entries now include a bounded text preview, and cards display the saved entry preview while retaining the existing detail-route tap behavior
- [x] Updated the welcome route to reuse the app's light canvas, branded header, white card surfaces, navy typography, and teal action styling
- [x] Redirect authenticated users away from the welcome route so hardware/app back navigation cannot return them to the sign-in entry flow
- [x] Agree on Jest, `jest-expo`, and React Native Testing Library; approval received 2026-11-21
- [x] Focused tests cover API request/error behavior, auth/logout, journal search/filter, policy generation, login/registration, Letter of Wishes, assistant authorization/citations/retry, invitation preview/issuance, and network/timeout errors
- [~] Added accessible names/roles/states to reviewed controls, keyboard avoidance and scrolling, and 44-point navigation targets; larger system-font/device validation remains pending
- [x] Reviewed remaining theme and literal text color pairs; all measured pairs meet 4.5:1 contrast (4.70:1 minimum)
- [~] Kept the diary title outside the scrollable writing area so focusing it does not jump it to the top; regression test added, validation pending
- [~] Moved the writing-mode picker beside the people control in the diary header; regression test added, validation pending
- [~] Added safe-area padding to diary/letter actions, reduced editor bottom spacing while the keyboard is open, and replaced the unsaved-changes alert with a design-system modal; the editor test file passes (19 tests) and lint on changed editor files passes. Workspace typecheck still reports existing dependency and icon-prop errors; Android hardware-back, navigation-gesture, and device checks remain pending. Existing-entry editing remains unavailable under the append-only design.
- [~] Attempted a 320×568 viewport check across the routes; the browser DOM showed no horizontal overflow, but the web preview rendered without React Native styles. The minimum target is now 360×640 logical points; real small-phone check remains pending
- [x] `npm test -- --watch=false`, `npm run lint`, and `npm run typecheck` pass (2026-11-22)
- [x] Current full frontend validation: `npm test` (11 suites, 46 tests), `npm run lint`, and `npm run typecheck` pass (2026-11-25)
- [x] Added native pull-to-refresh for Home, Journal, People/invitations, Policy beneficiaries, Profile, and API Entry Detail; cached content is retained on failures and overlapping refresh requests are coalesced. Assistant conversation history remains local-only with no history endpoint, and static screens and unsaved-entry forms are excluded.
- **Refresh validation (2026-12-08):** 7 focused suites, 29 tests, changed-file ESLint, and `npm run typecheck` pass. Full mobile suite: 84 passed, 9 failures in the existing Assistant/FloatingChatWidget tests. Full Expo lint remains blocked by unrelated findings in `login.tsx` and `FloatingChatWidget.tsx`; native-device gesture checks remain pending.
- [x] Connected the Home Inbox icon to a Released Letters list and original-content detail route; show read state, legal disclaimer, request-time API refresh, and an unread badge
- **Paradigm:** n/a (quality)
- **Files changed:** `frontend/mobile/package.json`, `frontend/mobile/tsconfig.json`, `frontend/mobile/services/api.test.ts`, `frontend/mobile/context/AuthProvider.test.tsx`, `frontend/mobile/__tests__/assistant.test.tsx`, `frontend/mobile/__tests__/people.test.tsx`, `frontend/mobile/__tests__/journal.test.tsx`, `frontend/mobile/__tests__/policy.test.tsx`, `frontend/mobile/__tests__/entry-form.test.tsx`, `frontend/mobile/__tests__/login.test.tsx`, reviewed app screens, `frontend/mobile/app/entries/new.tsx`, `frontend/mobile/components/AppScreen.tsx`, `frontend/mobile/components/ActionButton.tsx`, `frontend/mobile/components/Brand.tsx`, `frontend/mobile/components/EntryRow.tsx`, `frontend/mobile/components/PageTitle.tsx`, `frontend/mobile/constants/theme.ts`
- **Tests:** `npm test -- --watch=false` (11 passed); `npm run lint` and `npm run typecheck` pass (2026-11-22)
- **Open issues:** This remains a focused pass, not a full-app accessibility certification. Real small-phone and larger-font checks at 360×640, teammate verification (Bart), and team confirmation of the supported Node.js range remain pending. No Android device check was performed for Inbox.
- **Verified by:** pending

### F11 – Mobile interface (Expo) overall `[~]`
- [~] F11a skeleton, F11b–F11g, and F10 front end items above
- [ ] Policy builder always generates policy text through the parser (see F11d)
- **Note:** a mobile interface is a listed extra. Confirm with the instructor first.

---

## Optional extras (front end related, instructor approval REQUIRED before building)

Each needs: paradigm stated, follows access protocol, tested, AI-code verification explained. Backend-led extras are tracked in `PROGRESS.md`.

| Extra | Paradigm | Instructor told? | Approved? | Status |
|---|---|---|---|---|
| Android app (Expo) | n/a (interface) | [ ] | [ ] | `[~]` skeleton exists, approval pending |
| Biometric app lock | n/a (platform) | [ ] | [ ] | `[ ]` |
| Dead Man's Switch mobile screens and push opt-in | Scripting | [x] | [x] | `[~]` Implemented; EAS project/push credentials and native-device verification pending |

## Out of scope (state in design report)
Device trust, recovery codes, password reset, and independent real-world death verification. Trustee status/report screens are part of the instructor-approved Dead Man's Switch extra.

---

## Browser prototype (removed)
- [x] Decision: remove the Vite browser prototype; `frontend/mobile/` is the only frontend
- [x] Removed `frontend/src/`, `frontend/public/`, and the Vite config, package, and tsconfig files (41 tracked files), plus the untracked `frontend/node_modules` and `frontend/dist`
- [x] Template assets (`react.svg`, `vite.svg`, `hero.png`) removed; the duplicate logo removed after its hash matched the mobile copy
- [x] Mobile typecheck passes after the removal; no files under `frontend/mobile/` were changed
- [ ] Commit the cleanup, fill in the verifier name in `docs/ai-use-log.md`, and open the PR
- **Recovery:** the full prototype is in commit `be7849d` on branch `feature/f11a-mobile-baseline`.

---

## Deliverables checklist (front end)
- [ ] Working mobile prototype under version control (history shows Roldan's commits and reviewed PRs)
- [ ] README setup steps for `frontend/mobile/` (Node version, install, start, typecheck)
- [ ] AI-use log entries for all AI-assisted front end code, with verifier names
- [ ] Policy builder shown generating text through the parser (supports the grammar deliverable)
- [ ] Parser-facing UI tests or demo script for valid and invalid policy input
- [ ] Screens for slides and live demo (Maria scenarios as seen in the app)
- [ ] All five names and the demonstrated paradigm on every source file
- [ ] Weekly updates from the front end member in Linear

## Git conventions (summary)
- Branch per feature: `feature/f<number>-<name>` (e.g. `feature/f11b-api-client`). Never commit to `main`.
- PR title `F<number>: <name>`, reviewed by a teammate (reviewer = verifier in AI-use log).
- Commit format: `type(scope): summary` (feat, fix, test, docs, refactor, chore).
- Full rules: `.github/copilot-instructions.md`, section 11.

## Defense questions to prepare (front end)
- How does the UI make sure policy actions go through the parser instead of writing Prolog facts?
- How does the app avoid revealing whether a restricted entry exists?
- Where are tokens stored, and what is never logged?
- Why is there no edit or delete button for entries?
- Which front end code did AI write and how did you check it?
- If you added a feature, which paradigm and why?

## Decision log
| Date | Decision | Reason |
|---|---|---|
| 2026-11-12 | UI builder generates policy text through the parser | Keeps Language Design component real (from `PROGRESS.md`) |
| 2026-11-12 | Mobile app postponed until instructor approves | Mobile is a listed extra (from `PROGRESS.md`) |
| 2026-11-20 | Primary front end is the Expo app in `frontend/mobile/`; Vite app is reference only | Repo docs state the mobile app is the intended target (recorded from audit) |
| 2026-11-20 | Skeleton state uses React Context with fictional in-memory data | Lets screens be built before the backend API is wired (recorded from audit) |
| 2026-11-20 | Vite browser prototype removed; `frontend/mobile/` is the only frontend | Reduce confusion; mobile is the intended target. Full prototype kept in commit `be7849d` |
| 2026-11-25 | Frontend Copilot guidance moved to `.github/instructions/frontend.instructions.md` with `applyTo: "frontend/**"` | Ensure frontend-specific guidance is loaded for frontend files and matches the current Expo/API/test setup |

## Weekly log
| Week | What was done | Next |
|---|---|---|
| Audit (2026-11-20) | Audited the front end: Expo skeleton with 13 routes, 8 shared components, mock data; no API, auth, persistence, or tests. Wrote front end Copilot instructions and this tracker | Get F11 approval, confirm backend contract, then F11b |
| Cleanup (2026-11-20) | Committed the mobile baseline (`be7849d`), then removed the Vite prototype (41 tracked files) on `feature/f11-remove-vite-prototype`; mobile typecheck passes | Commit, name the verifier, open PR, then confirm the F11 approval and backend contract |
| Quality setup (2026-11-21) | Added Expo ESLint configuration and fixed the two reported lint findings; documented Node/npm setup and validation in the mobile README | Automated tests remain approval-gated; confirm the test framework, then add F11g coverage |
| F11 API and policy (2026-11-21) | Added the centralized API client, in-memory auth session, API-backed entry metadata/create flow, policy submission, invitation issuance/registration, and grounded Q&A | Finish F11g screen tests and accessibility pass; retain documented backend-contract limitations |
| Web preview (2026-11-21) | Started Expo web and changed the preview configuration from server output to static output so React Native Web styles are emitted for the visible frontend preview | Verify the restarted web page visually; keep the server running on port 8081 |
| F11g quality pass (2026-11-22) | Added login/letter form tests; extended accessibility labels/roles and 44-point targets across the remaining reviewed screens; improved placeholder/footnote contrast; all 11 tests, lint, and typecheck pass | Resolve the unstyled Expo web preview or verify a styled native build at the minimum device size before deciding whether F11g can be marked complete |
| Instructions update (2026-11-25) | Moved frontend-specific guidance to a path-specific Copilot instruction with current API, policy, lint, and test guidance | Continue F11g quality/accessibility audit |

F11g quality continuation (2026-11-25): extended keyboard/scroll behavior, accessible names and navigation targets; documented the 360×640 minimum layout target and Node engine intersection. Real small-phone check and teammate verification (Bart) remain pending.

F11g editor keyboard spacing (2026-12-03): verified the keyboard-spacing regression test, the full entry-form suite (19 tests), and lint on changed editor files. Workspace typecheck remains blocked by existing dependency and icon-prop errors; Android-device verification remains pending.

F11g discard modal (2026-12-03): replaced the editor's native alert with a responsive modal matching ENNOVA's modal styles and ActionButton controls. The focused editor test file (19 tests) and changed-file lint pass; workspace typecheck and native-device navigation checks remain pending.

F11g beneficiary invitations (2026-12-08): removed access-scope controls and the separate accepted-beneficiaries listing from the People screen. Added sent/received invitation views, with beneficiaries limited to received invitations. Accepted beneficiary data is still loaded to prevent duplicate invitations, but is no longer shown in a separate section.

F11g beneficiary search modal (2026-12-08): added keyboard avoidance and safe-area inset padding; search and invite errors now render inside the modal. Relationship validation/modal regression test added. People tests: 8 passed; changed-file ESLint and TypeScript pass. Real-device keyboard behavior remains unverified.

F11g Journal category tabs (2026-12-08): updated Diary and Letter category controls to match the People page segmented-tab styling while preserving selection and filtering behavior. Journal tests: 5 passed; changed-file ESLint and TypeScript pass.

F11g global pull-to-refresh (2026-12-08): added native refresh controls to Home, Journal, People/invitations, Policy beneficiaries, Profile, and API Entry Detail, reusing existing fetchers. Entry-list/detail caches are retained on refresh failures; overlapping requests are coalesced. Seven focused suites (29 tests), changed-file ESLint, and TypeScript pass. The full suite has 9 existing assistant/chat failures; full lint has unrelated existing errors in login and FloatingChatWidget. No native-device gesture check was performed.

F10 Released Letters Inbox (2026-12-08): connected the existing Home envelope to `/inbox`, displaying only authenticated Prolog-released Letters of Wishes. The detail route serves original wording, sender/release metadata, disclaimer, read status, and a persisted unread count; Inbox refresh reuses `AppDataProvider`, and Home displays a count badge. Backend tests verify release-day boundaries, recipient/owner isolation, explicit denials, Prolog failure, and read-state idempotence. Live DB migration and Android-device validation remain pending.

F11c Light Fix review (2026-12-08): added a pre-save backend preview and a review modal with Back to Edit and Continue & Save. Confirmation sends the exact original plus the approved suggestion; the detail view defaults to the derived Light Fix and toggles the original. Focused mobile tests: 26 passed; changed-file ESLint and TypeScript passed. Backend API/writing-mode tests: 46 passed. No device check performed.

F11g performance audit (2026-12-14): Journal cards no longer fetch each entry's full detail for a list preview; they render the safe metadata summary from `/entries`, and full content remains loaded only on detail navigation. For N rendered API entries, list-time requests changed from 1+N to 1 (N fewer detail requests). A focused test verifies no `/entries/<id>` calls during list rendering. Web export completed; initial/subsequent build times were 57.93s/24.44s across different cache states and are not runtime startup measurements. Exported web assets measured ~2.60 MB total (~1.43 MB JavaScript), including a ~976 KB Material Symbols font and ~735 KB app icon; assets were not changed. No native cold-start, navigation, live API, or live database timings were available. Full mobile tests: 93 passed, 11 failed in the same three pre-existing failing suites as baseline. Full lint still reports 6 errors and 4 warnings outside the changed Journal files; typecheck and changed-file ESLint pass. Backend pagination/query counts, asset review, and small-device profiling remain follow-up work.

F11c entry detail loading UI (2026-12-14): aligned the loading state with the updated entry-detail title/date and content-panel layout, retaining list metadata while showing an accessible activity indicator until authorized detail retrieval completes. Entry-detail tests: 7 passed; typecheck passes. Targeted ESLint reports the existing `refreshDetail` callback dependency warning in the already-modified detail screen; no new lint issue was introduced. No native-device visual check was performed.

Dead Man's Switch UI (2026-12-14): added the Owner settings panel for explicit server-recorded check-in, one registered Trustee assignment, pending report review/resolution, and the password/phrase-confirmed testing-only Death Trigger; added the assigned Trustee status/report screen. Remote push registration and notification-tap handling were subsequently removed in favor of persistent in-app notifications (see the replacement entry below).

In-app notifications replacement (2026-12-15): removed Expo push registration, device permission UI, notification manager, push token API, dependency, and plugin. Backend scheduler events now persist generic Owner/Trustee alerts; authenticated list/read APIs enforce recipient scope, and existing attempts are backfilled without deleting legacy records. Added the Notifications route, Home unread badge, refresh/read state, empty/loading/error states, and navigation to the relevant DMS screen. Follow-up ensures every page focus refetches notifications. Backend suite: 336 passed; focused mobile notification/Home/Inbox/settings tests: 11 passed; typecheck, changed-file ESLint, and Expo web export passed. Full mobile suite: 105 passed/10 failed in the existing FloatingChatWidget, Assistant, and People suites; full lint reports 6 errors and 4 warnings in existing Login, FloatingChatWidget, Assistant, and Policy files. No native-device check was performed.

## Consolidated next steps

1. Continue F11g:
   - Add focused `AppDataProvider` and remaining policy/API form tests where useful; assistant, invitation, network-failure, and timeout cases now have mock-based coverage.
   - Remaining measured text-color pairs pass 4.5:1; verify every screen and larger system fonts on a real device at 360×640 logical points and obtain teammate verification (Bart).
   - Do not claim full-app accessibility certification without a complete device and screen audit.
   - Keep `npm test`, `npm run lint`, and `npm run typecheck` passing.
   - Measure native cold startup, first usable screen, and tab/detail navigation on a representative device; optimize only after collecting a repeatable baseline.
2. Continue F11c:
   - Represent derived versions and unavailable/tampered summaries only if backend routes provide those fields.
   - Keep the append-only vault with no edit/delete controls.
3. Confirm backend behavior for Letter of Wishes date storage; do not imply the entry endpoint persisted a release date.
4. Propose a separate backend task for paginating `/entries` and measuring SQL query counts/timings; frontend work must not alter Prolog authorization or protected-content ordering.
5. Review the exported web font/icon sizes and check Expo-compatible alternatives before changing branding or dependencies.
6. Before PR:
   - Run `npm run lint` and `npm run typecheck`.
   - Fill reviewer/verifier names in this tracker and `docs/ai-use-log.md`.
   - Record the verified Expo web/mobile demo and open the frontend PR.

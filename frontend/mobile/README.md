# ENNOVA mobile app

This directory contains the Expo Router and React Native frontend for ENNOVA.

## Supported setup

- Node.js matching the Expo 58 / React Native 0.88 engine intersection:
  `^22.13.0 || ^24.3.0 || >=26.0.0`. The team's certified Node range is to be
  confirmed; this dependency intersection is not a team support declaration.
- npm 10 or newer
- Expo Go or an emulator for the Android, iOS, or web preview
- Minimum supported layout target: 360 × 640 logical points. Real-device
  verification at this size remains pending.

From this directory:

```powershell
npm ci
npm start
```

Use `npm run android`, `npm run ios`, or `npm run web` to open a platform-specific
target. Native iOS builds require macOS and Xcode.

## Validation

```powershell
npm test
npm run lint
npm run typecheck
```

Run all three checks before changing progress, opening a pull request, or
declaring a frontend feature ready.

## API session preview

Copy `.env.example` to `.env.local` and set `EXPO_PUBLIC_API_BASE_URL` to the
running ENNOVA backend URL. The owner login and registration screens use the
backend `/auth/login` and `/auth/register-owner` routes. The Assistant screen
posts owner questions to `POST /owner/ask`; the backend returns grounded answers
and verified entry citations. Conversation messages remain in the active screen
session, and follow-up context is temporary server memory rather than persisted
chat history.

JWT access tokens are stored with the platform secure-storage service and
restored when the app opens. Tokens expire after seven days and are cleared on
sign out or after an unauthorized response. Permission-denied responses do not
end the session. The app does not log passwords, tokens, or diary content.

## Dead Man’s Switch notifications

The Owner settings screen requires an assigned registered Trustee before it
allows check-in. The threshold is seven consecutive days, a project design
decision rather than a handout requirement. Only the authenticated Owner can
check in or use the confirmation-protected testing-only Death Trigger.

Check-in alerts and Owner-recovery updates are saved by the backend and shown
on the in-app Notifications page. The Home screen badge reflects unread alerts;
each account sees only its own notifications. The separate Inbox remains for
released Letters of Wishes.

The backend scheduler is external. Configure a periodic job to run
`flask --app run.py dead-man-switch-check` from `backend/`; do not rely on the
mobile app being open to detect inactivity. See
[`docs/dead-man-switch.md`](../../docs/dead-man-switch.md) for the separation
between inactivity, Trustee attestations, and Death Trigger activation.

## Structure

- `app/` - Expo Router routes and layouts
- `components/` - Shared mobile UI components
- `constants/theme.ts` - App colors and spacing
- `context/AppDataProvider.tsx` - Shared API-backed notification/Inbox state and in-memory preview state
- `data/mockData.ts` - Fictional preview entries

The current frontend combines API-backed owner login, entry, and policy surfaces
with in-memory preview data for unfinished features. Tokens and preview state
reset on restart. No real credentials or diary content should be entered.

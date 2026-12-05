# CureSense Mobile (patient app)

Expo (SDK 57) app for patients: AI interview, reports, scans, appointments, payments and chat with the doctor.

## After you pull

```bash
npm install          # new packages land often (e.g. socket.io-client)
```

## Run

```bash
npx expo start       # open in Expo Go
npm test             # Jest
npx tsc --noEmit     # type check
```

Point the app at the backend with `.env.local` (never committed):

```
EXPO_PUBLIC_API_URL=https://<your-ngrok-domain>
```

Without it, the app uses the LAN address in `constants/api.ts` (update it if your Wi-Fi IP changes).
The backend must be running and reachable (ngrok) — the chat also connects to it over Socket.io.

## Things to know

- **Sign-in** uses the backend's own auth: the access token stays in memory and is refreshed from a
  refresh token kept in SecureStore (`utils/storage.ts` → `getAuthToken()`); use that for every API call.
- **Live chat** (`utils/socket.ts`) joins the appointment's conversation and receives new messages,
  image analysis results and read receipts; sends include a `client_id` so retries aren't duplicated.
- **Sharing scans**: "Share with a doctor" on a scan opens `app/(patient)/share-scan.tsx`; only the chosen
  doctor can see it, and the patient can stop sharing at any time.
- **PDFs** (reports, scans, prescriptions) open in the in-app browser via `components/PdfButton.tsx`.
- **Push notifications** (`utils/pushNotifications.ts`): after sign-in the app asks permission and sends the
  phone's Expo push token to the backend; sign-out removes it. Tapping a notification opens that appointment's chat.
  Needs a development build **and** an EAS project id (`eas init` adds `extra.eas.projectId` to app.json), plus
  FCM credentials (Android) / an APNs key (iOS, paid Apple account) via `eas credentials`. Without these it does
  nothing and patients still get emails. Not available in Expo Go on Android.
- **Unread replies** (`utils/unreadReplies.ts`): the Appointments tab badge counts consultations with a doctor
  reply the patient hasn't read; it updates live over Socket.io and clears when the chat is opened.
- Google Sign-In needs a development build — it doesn't work in Expo Go.
- Expo APIs changed in SDK 57: check the versioned docs (see `AGENTS.md`) before adding Expo modules.

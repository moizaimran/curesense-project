# CureSense Mobile (patient app)

The Expo (SDK 57) patient app. It covers the AI symptom interview, reports, scan uploads, booking and paying for appointments, and live chat with the doctor.

## Contents

- [Prerequisites](#prerequisites)
- [Setup](#setup)
- [Scripts](#scripts)
- [Configuration](#configuration)
- [Running on a device](#running-on-a-device)
- [Project structure](#project-structure)
- [How things work](#how-things-work)
- [Testing](#testing)
- [Releasing](#releasing)

## Prerequisites

| Tool | Notes |
|---|---|
| Node.js 20 LTS or newer | |
| Expo Go **for SDK 57** | Quickest way to run on an iPhone |
| EAS CLI (`npm i -g eas-cli`) | Development and release builds; the project is `@curesense/Mobile` |
| Android Studio / Xcode | Only to run local emulators or simulators |
| [Backend](../backend/README.md) | Must be running and reachable from the phone (usually through ngrok) |

> Expo APIs changed in SDK 57. Read the versioned docs (see [`AGENTS.md`](AGENTS.md)) before adding or upgrading an Expo module.

## Setup

```bash
cp .env.example .env.local     # set EXPO_PUBLIC_API_URL to your backend
npm install
npx expo start                 # then scan the QR code with Expo Go
```

## Scripts

| Command | What it does |
|---|---|
| `npx expo start` | Starts the Metro dev server (Expo Go or a development build) |
| `npm run ios` / `npm run android` | Builds and runs the native app locally |
| `npm test` | Jest unit and screen tests |
| `npx tsc --noEmit` | Type check |
| `maestro test .maestro/` | UI flows on a running simulator (see [Testing](#testing)) |

## Configuration

| Variable | Where | Purpose |
|---|---|---|
| `EXPO_PUBLIC_API_URL` | `.env.local` locally; EAS environment variables for builds | Backend base URL |
| `GOOGLE_SERVICES_JSON` | EAS file variable | Android FCM config, used for push notifications |

- If `EXPO_PUBLIC_API_URL` is missing during development, the app uses the laptop running `npx expo start` (same IP, port 5000), so phone and laptop must share a Wi-Fi network. A **release build without it stops at launch** with a clear error, so set it for every EAS environment (`constants/api.ts`).
- `EXPO_PUBLIC_*` values ship inside the app, so never put a secret in them.
- Git ignores these files, and they must stay out of the repo:
  - `.env.local`
  - `google-services.json`
  - `GoogleService-Info.plist`
  - the generated `ios/` and `android/` folders
- `app.config.js` reads `google-services.json` locally, or the `GOOGLE_SERVICES_JSON` file on EAS.

## Running on a device

| Goal | How |
|---|---|
| iPhone, quick | Expo Go (SDK 57) + `npx expo start`. Push notifications and Google Sign-In don't work in Expo Go |
| Android, full features | Install the development build (`eas build --profile development --platform android`), then `npx expo start` |
| iPhone, full features | Needs a paid Apple Developer account for an iOS development build and APNs push |

## Project structure

```
Mobile/
├── app/                       Expo Router: the file path is the route
│   ├── _layout.tsx            Root stack, font loading
│   ├── index.tsx              Landing screen
│   ├── (auth)/                login, register, verify-email, forgot-password, complete-profile
│   └── (patient)/             Signed-in area (its _layout starts push notifications + the socket)
│       ├── (tabs)/            interview, reports, scan, chat (Appointments), profile
│       └── appointment-detail, book-appointment, find-doctor, payment, body-map,
│           share-scan, report-sheet, transcript, settings
├── components/
│   ├── ui/                    Design-system primitives (buttons, cards, inputs, AuthLayout)
│   ├── interview/             Answer inputs: yes/no, MCQ, scale, number
│   ├── reports/, scans/, appointments/, filters/, settings/
│   └── ChatAttachment, PdfButton, PrescriptionCard, RateDoctorCard, ShareScanButton …
├── constants/
│   ├── api.ts                 Backend URL
│   └── theme.ts               Colours, type scale and spacing (matches the web palette)
├── utils/                     storage (tokens), socket, pushNotifications, unreadReplies, payment, filters …
├── __tests__/                 Jest tests
├── .maestro/                  Maestro UI flows
├── assets/                    Icons, splash and images
├── app.json, app.config.js    Expo config (app.config.js adds the FCM file)
└── eas.json                   Build profiles: development, preview, production
```

## How things work

- **Sign-in.** The app uses the backend's own auth.
  - The access token stays in memory and is refreshed from a refresh token kept in SecureStore.
  - Always get a token with `getAuthToken()` from `utils/storage.ts`.
- **Live chat.** `utils/socket.ts` joins the appointment's conversation and receives new messages, image analysis results and read receipts.
  - Each send includes a `client_id`, so a retry isn't duplicated.
- **Attachments.** Users can attach a camera photo, a library image or a PDF, up to 15 MB (`utils/chatAttachment.ts`).
- **Push notifications** (`utils/pushNotifications.ts`).
  - After sign-in the app asks for permission and registers the phone's Expo push token with the backend; sign-out removes it.
  - Tapping a notification opens that consultation.
  - This needs a development build and FCM (Android) or APNs (iOS) credentials. Without them it quietly does nothing, and patients still get emails.
- **Unread replies.** The Appointments tab badge counts consultations that have a doctor reply the patient hasn't read (`utils/unreadReplies.ts`).
  - It updates live and clears when the chat is opened.
- **Scans** are loaded 20 at a time, and more load as you scroll.
  - "Share with a doctor" opens `share-scan.tsx`. Only the chosen doctor can see the scan, and the patient can stop sharing at any time.
- **PDFs** (reports, scans, prescriptions) open in the in-app browser via `components/PdfButton.tsx`.
- **Payments** are card only (Visa / Mastercard).

## Testing

```bash
npm test                  # Jest (jest-expo preset)
npx tsc --noEmit          # types
maestro test .maestro/    # UI flows; needs a running simulator with the app installed
```

| Maestro flow | Checks |
|---|---|
| `01_start_screen` | Landing screen renders |
| `02_start_to_register` | Landing → Register |
| `03_forgot_password_validation` | Forgot-password form validation |
| `04_login_validation` | Empty login form errors |
| `05_explore_screen` | Explore screen |
| `06_login_wrong_password` | Wrong password error |
| `07_register_validation` | Weak password and field errors |
| `08_register_back_to_sign_in` | Register → Sign in |
| `09_patient_journey` | Sign in → start an AI consultation → answer → next question → Appointments. Needs a real backend + AI service and a verified patient: `maestro test -e EMAIL=… -e PASSWORD=… .maestro/09_patient_journey.yaml` |

**Screen tests** (`__tests__/`, Jest) cover the money and medical screens:
- **Interview:** start, text and button answers, the emergency banner, finish, an interview that expired.
- **Booking:** free and paid flows, full days, a day that fills up mid-booking, no report.
- **Payment:** a valid card, 4 kinds of invalid input caught before sending, a declined card, an already-paid appointment.
- **Appointment chat:** send, live replies over Socket.io, read receipts, the notification tab, send failures.

Coverage is measured with `npm run test:coverage`, and CI fails if it drops below the floor in `package.json`.

## Releasing

```bash
eas build --profile preview --platform android      # internal test APK
eas build --profile production --platform all      # store builds (version auto-increments)
```

- Before a production build, set `EXPO_PUBLIC_API_URL` to the production API for the `production` environment on expo.dev.
- Upload credentials with `eas credentials`: the FCM V1 key for Android, the APNs key for iOS.

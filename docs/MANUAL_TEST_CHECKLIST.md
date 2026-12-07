# Manual test checklist (before each release)

The automated tests cover the code, the API, the screens and one full consultation through the whole system. This checklist covers what only a person on a **real device** can judge:
- cameras and microphones,
- push notifications,
- real payments,
- emails,
- voice in Urdu,
- how things look and feel,
- medical sense.

**Time:** about 1½–2 hours.

**Devices:**
- **one iPhone** (development build, or Expo Go for basics),
- **one Android phone** (development build),
- **a laptop** (Chrome) for the web portal.

**Before you start**
- [ ] The backend is deployed to the environment under test (staging; never test on production data).
- [ ] The EC2 AI service is running and the SageMaker endpoint is `InService`. Stop and delete both afterwards.
- [ ] You have three accounts: a test patient (with a real inbox you can read), a test doctor, and an admin.
- [ ] Payments are in Safepay **sandbox** mode, or you have a real card and agree to a small real charge.

Mark each line ✅ / ❌ and note the device. Any ❌ blocks the release until it's understood.

---

## 1. Patient (mobile app)

**Account**
- [ ] Register with a real email. The verification email arrives within a minute and isn't in spam. The link opens on the phone and verifies the account.
- [ ] Google sign-in (development build only) signs in and asks to complete the profile.
- [ ] Forgot password: the email arrives, and the new password works. The old session on another device is signed out.

**AI interview**
- [ ] Start a consultation and answer by **typing**, by **voice in English** and by **voice in Urdu / Roman Urdu**. The transcription and the follow-up questions make sense.
- [ ] Yes/No, multiple-choice, 1–10 scale and number answers all work. The keyboard never covers the input.
- [ ] Body map: choosing a body part fills the answer.
- [ ] Describe an emergency (e.g. "crushing chest pain spreading to my left arm, sweating"). The **red emergency banner** appears and stays visible.
- [ ] Finish an interview. The transcript and report open, the patient summary reads clearly, and the PDF downloads and opens.

**Scans**
- [ ] Upload from the **camera**, from the **gallery**, a **PDF** and a **CT/MRI ZIP**. Each gets an analysis. A non-medical photo is politely rejected.
- [ ] Share a scan with a doctor, then stop sharing. The doctor sees it, then no longer does.

**Booking and payment**
- [ ] Find a doctor, see their online days and fee, and book.
- [ ] Pay by card (Safepay sandbox, or real), including **3-D Secure**. Success, failure and cancel all return to the app with a clear message.
- [ ] A day that fills up shows "fully booked" and can't be chosen.

**Chat and notifications**
- [ ] Chat with the doctor: send text, a photo and a PDF. Messages arrive on the doctor's side without refreshing. "Seen" receipts update.
- [ ] With the app in the **background** or **closed**: a doctor reply arrives as a **push notification** (Android). Tapping it opens that chat.
- [ ] A new prescription arrives as a push notification, which opens the **Details** tab. The prescription PDF opens.
- [ ] Rate the doctor after completion.
- [ ] Sign out: no more pushes arrive for this account on this phone.

**Look and feel**
- [ ] Small phone (iPhone SE size) and large phone: nothing is cut off or overlapping.
- [ ] **Large text** (system font size at max): still usable.
- [ ] **VoiceOver / TalkBack** quick pass: sign-in, start interview, send a chat message.
- [ ] **Slow network** (Network Link Conditioner / Android "slow 3G"): loaders show, nothing hangs forever, errors are readable.

## 2. Doctor (web portal)

- [ ] Sign up with a real **CNIC photo** and a **live selfie** (laptop camera). A match is reported, and the verification email arrives.
- [ ] Before admin approval, sign-in explains that the account is pending.
- [ ] Set availability: online hours with a patient limit, and a day off. The patient app shows the same days.
- [ ] Open a case: the AI report is complete (emergency banner, diagnoses, references), and the transcript opens.
- [ ] **Medical sense check:** a doctor reads 2–3 AI reports and confirms they are clinically reasonable. Note anything misleading.
- [ ] Chat with the patient, including attachments. Live updates work in both directions.
- [ ] Write a prescription. The PDF looks professional and prints on A4. The patient receives it.
- [ ] Complete the case and give feedback.
- [ ] Phone browser: the portal is usable on a phone (known to need layout work).

## 3. Admin (web portal)

- [ ] Verify a new doctor: the CNIC and selfie are visible. Approve one and reject one with a reason. Both get the right email.
- [ ] Approve a **paid** booking: before payment, approve is disabled. After payment, the card details show and approval works.
- [ ] Refund flow: a cancelled, paid booking shows "Mark as refunded". Marking it updates the patient's app.
- [ ] Dashboard numbers look right compared with what you just did.

## 4. Release and operations

- [ ] Production settings are checked (see `deploy/README.md`): `NODE_ENV=production`, a fresh `JWT_SECRET`, `CORS_ORIGINS`, restricted AWS keys, live Safepay keys.
- [ ] HTTPS works on both domains. `http://` redirects to `https://`, and the certificate is valid.
- [ ] Refreshing on a deep link (e.g. `/admin/doctors`) works.
- [ ] Backend restart (`docker compose restart backend`) is back within a minute. Signed-in users stay signed in.
- [ ] A database backup exists and a restore was tried at least once (Atlas → Backup).
- [ ] **The AI evaluation set** (`ai-service/eval`) has been run in **full mode** against this release's AI service. All emergencies are caught, and there are no false alarms.
- [ ] Mobile release builds point at the production API (`EXPO_PUBLIC_API_URL` set for the EAS environment).

## Sign-off

| Area | Tested by | Device(s) | Date | Result |
|---|---|---|---|---|
| Patient app (iPhone) | | | | |
| Patient app (Android) | | | | |
| Doctor portal | | | | |
| Admin portal | | | | |
| Medical sense check (doctor) | | | | |
| Release and operations | | | | |

# Routero on Google Play and the App Store — step-by-step guide

For the owner (Matías). Plain language. Date of this guide: Nov 21, 2026 (checklist updated on Nov 23). Target: **Dec 18, 2026**.

> Note, Nov 26, 2026: the paths in this guide (`legal/`, `js/`, `tests/`, `native-app/`, `iconos/`) are relative to `app/` (repository reorganization of Nov 26: the map is in the root `README.md`); `codemagic.yaml` is still at the root. Since Nov 27, `js/`, `css/`, `iconos/`, `sw.js` and the published `legal/*.html` pages live in `app/public/` (the app is a Next.js project; see `README.md`).

> **Honest summary (read this first)**
>
> 1. **Blocker A — Delete account:** Routero does NOT have "Delete my account" inside the app. Apple (rule 5.1.1(v)) and Google require it from every app that lets people create accounts. Without it, both stores may reject the app. Proposal in section 8.
> 2. **Blocker B — Privacy policy:** the documents in `legal/` are still **drafts** (with `[PENDIENTE: …]`, no responsible party, no time limits). Both stores ask for a public web address with the final policy.
> 3. **Blocker C — appId:** the identifier `app.routero` (file `native-app/identity.json`) is a test value. **It cannot be changed after the first upload.** Decide it now (section 3).
> 4. **Date risk on Google Play:** a new **personal** account must run a **closed test with at least 12 testers for 14 days in a row** before asking for "Production", and Google takes up to ~7 days to review that request. If the test does not start before ~Dec 1, **Android in production on Dec 18 is not guaranteed**. iOS is possible if the Apple account is approved soon.
> 5. **Rejection risk at Apple (guideline 4.2, "packaged website")**: medium. See section 7.

---

## Checklist (updated Nov 23, 2026) — in order

Who: **M** = Matías · **C** = Claude/Codex (technical). `[x]` done · `[ ]` missing.

**A. Already done in the repository (branch `revision-tiendas`)**

- [x] C — Capacitor 8.6.2 with pinned versions; unique `appId` in `identity.json`; `targetSdk`/`compileSdk` 36 (Android 16, required for new apps since Aug 31, 2026; now checked by `verify.js --nativo`); iOS minimum 15; Xcode/iOS SDK 26 (`xcode: latest` in Codemagic).
- [x] C — `codemagic.yaml`: Android workflow (AAB signed with Codemagic's keystore, variables `CM_KEYSTORE_*`) and iOS workflow (automatic signing with the App Store Connect key), no secrets in the repository, with concrete names (no more `<MARCADORES>`) and an email when Android finishes.
- [x] C — Icons and splash screen (every size) from the logo; Google Play graphics (`assets/play/icon-512.png`, `feature-1024x500.png`; `node scripts/generate-play.js`).
- [x] C — iOS camera/photos permission texts now in English + Spanish. **Bluetooth: not declared on purpose** (see section 7).
- [x] C — Made-up screenshots in English (6 screens × 5 sizes) in `native-app/screenshots/` and their generator `native-app/scripts/store_screenshots.mts`.
- [x] C — Store listings in English and Spanish, reviewer notes, privacy labels and Data safety: [`STORE_LISTING.md`](STORE_LISTING.md).
- [x] C — Delete account inside the app (Settings → My account) and public page `legal/eliminar-cuenta.html` (Apple 5.1.1(v), Google).

**B. Still to do, in this order**

1. [x] **DECIDED (Nov 23, 2026) — payments only on the website; native apps are "consumption only"** (no prices or payment buttons; the account is bought outside). Recommended; avoids IAP/Play Billing (Apple 3.1.1, 3.1.3(c); Google requires Play Billing for business productivity software). See `STORE_LISTING.md`.
2. [ ] **M — Open the Google Play account (personal, USD 25) TODAY** and **start the closed test: ≥ 12 active testers for 14 days in a row** before asking for Production (+ up to ~7 days of review). This is what takes longest (~3 weeks in total): without starting before ~Dec 1, Android does not ship on Dec 18.
3. [ ] **M — Open the Apple Developer account (individual, USD 99/year)**; identity verification can take several days.
4. [ ] **M — Decide the final `appId`** (`app.routero` is provisional; it cannot change after the first upload) and tell me so I change it in `identity.json` and `codemagic.yaml`.
5. [x] **M — Domain `routerodispatch.com`** bought (app at `app.routerodispatch.com`). The listing URLs already point there; still for M: Supabase Site URL and Redirect URLs (see `DOMAIN.md`).
6. [ ] **M — Codemagic account** and connect the repository; upload the Android keystore (sec. 5) and the App Store Connect key (`.p8` + Key ID + Issuer ID) as an integration; create the variable groups. Free plan for a personal account: ~500 min/month on a Mac M2 (every iOS build uses minutes; testing with many builds can use them up).
7. [ ] **M — Supabase Redirect URL**: add `<appId>://**` (sec. 2).
8. [ ] **C + M — First `android-aab` build** and test on a real Android phone; upload the AAB to the closed test. **C + M — first `ios-testflight`** and test on real iPhone/iPad **with a real Star printer** (not tested yet).
9. [ ] **M + C — Publish the final privacy policy and terms**: done on Nov 25, 2026 (`legal/config.json`: `publicado: true`, version and effective date 2026-11-25; recommended: review by a NJ/NY/PA lawyer). Still missing: set `ROUTERO_PRODUCCION=1` in Codemagic.
10. [ ] **C — Deploy account deletion on the server** (Edge function, secret and cron: `DELETE_ACCOUNT.md`) and test it end to end. Until then, do not declare it in the listings.
11. [x] **C — Public support page**: `https://routerodispatch.com/contact/` (shows `routero.support@gmail.com`).
12. [ ] **M — Create the reviewer's demo account** (STORE_LISTING.md, sec. 3) and write its credentials only in App Store Connect and Play Console.
13. [ ] **M — Fill in App Store Connect and Play Console** with `STORE_LISTING.md`, the screenshots and the privacy / Data safety / content rating forms.
14. [~] **C + M — Screenshots**: regenerated on Nov 23, in English, without test-data notices (done). Optional: take them from the app installed on a real phone.
15. [ ] **M — Send iOS to review ≥ 10 days before the target** (≤ Dec 8); on **Dec 15** request Production on Google Play if the 14 days are done.
16. [ ] **C — Native improvements for 4.2** (sec. 7), at least one before sending to Apple.

**Technical leftovers seen during the review (not Matías's)**

- The English screen still shows some Spanish texts: "7 presentaciones" (catalog and point of sale), "8 activos" (customers), "0 cotizaciones" (sales), "Zones for the day: ninguna" (deliveries), the "COBRAR" button of the point of sale on iPad. They appear in the screenshots. They come from `js/` (another review is working there; I did not touch them).
- The test material (`LP.datos.cargarDemo`) lives only on the device: the reviewer does not see it when signing in from another phone (see `STORE_LISTING.md`, sec. 3).

---

## 1. What was prepared in the repository

| What                                                           | Where                                                                  |
| -------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Capacitor 8.6.2 wrapper (pinned versions)                      | `native-app/package.json` + `package-lock.json`                        |
| App identifier and name (**one single place**)                 | `native-app/identity.json`                                             |
| Capacitor configuration                                        | `native-app/capacitor.config.js` (`webDir: www`)                       |
| Copy of the web to `www/` (without `sw.js`)                    | `native-app/scripts/prepare-web.js` (`npm run web`)                    |
| Icons and splash screen (every size) from `iconos/routero.svg` | `native-app/scripts/generate-resources.js` + `native-app/assets/*.png` |
| Android/iOS settings (links, permissions, signing, version)    | `native-app/scripts/prepare-native.js`                                 |
| Checks without SDKs                                            | `native-app/scripts/verify.js` and `tests/test_native.js`              |
| Cloud build                                                    | `codemagic.yaml` (root)                                                |
| Web ↔ app bridge (only acts inside the app)                    | `js/17-native.js`                                                      |

The `android/` and `ios/` folders **are not kept in the repository**: Codemagic creates them every time with `npx cap add …` and `prepare-native.js` applies the settings. That way the `appId` lives in a single file. I checked that `npx cap add android` and `npx cap add ios` work **without** Android Studio or Xcode (they only generate files); building does need the SDKs, and Codemagic does that.

Commands (from `native-app/`, with Node 22): `npm ci` → `npm run web` → `npx cap add android` / `npx cap add ios` → `node scripts/generate-resources.js --nativo` → `node scripts/prepare-native.js` → `npx cap sync`. This is exactly what `codemagic.yaml` does.

## 2. What happens inside the app (technical decisions)

**Sign-in (Supabase) and emails.** The app runs at `https://localhost` (Android) and `capacitor://localhost` (iOS). An email link cannot point there, so inside the app the "recover password" and "confirm email" links point to an **own scheme: `app.routero://auth`** (it is the `appId`). An own scheme was chosen instead of "universal links / App Links" because those need data that only exists after the first upload (Apple Team ID, SHA-256 fingerprint of the Google Play key) and a file on the website; this can be improved in a second version. Drawback of the own scheme: if the email is opened on a computer, the link opens nothing (use the phone). **Required in Supabase** (Authentication → URL Configuration → Redirect URLs): add `app.routero://**` (with your real appId) to the Supabase project the app uses. Without it, Supabase sends the user to the web.
Invitations no longer use a code or link: the invited person signs in with the invited email and the invitation shows up in the app by itself (there is no `invitacion` route in the own scheme).

**Service worker.** Inside the app the files already travel in the package; a service worker would only keep old copies after an update. That is why: `www/` does not include `sw.js`, `js/99-boot.js` does not register it inside the app, and `17-native.js` deletes any service worker and cache left over from a previous version. On the web/PWA everything stays the same (`sw.js`'s `VERSION` was bumped to `routero-v1.5.3-nativa` and `js/17-native.js` was added to its list).

**Internet.** The app needs a connection (Wi-Fi or mobile data): the screens travel in the package, but nothing of the company is stored on the phone (`docs/ARCHITECTURE.md` §4). Working offline is planned, not built.

**Star printing (PassPRNT).** Works the same as on the iPad: `js/receipt.js` opens `starpassprnt://v1/print/nopreview?…`. Star's app must be installed on the same phone (Star's Android manual uses the same `starpassprnt` scheme). Change: the `back` (return) parameter is now `app.routero://imprimir?lp_doc=…` because another app cannot open `capacitor://localhost`. `prepare-native.js` adds `LSApplicationQueriesSchemes = starpassprnt` on iOS and `<queries>` on Android. **To test with a real printer** (I could not): that the return shows "Printed ✓".
**Known limit:** the letter-size route/load sheets (`window.print()` inside an iframe) **probably do not work** inside the iOS/Android WebView. Receipts no longer depend on that: see "System printing" below. For Apple's review, the receipt preview does work without a printer.

**System printing (added 23 Nov 2026, branch `system-printing`).** Second print method next to Star PassPRNT, chosen per device in Settings → Printer → "How to print" (stored in `localStorage` key `routero:impresion`, never synced; with nothing saved the device keeps the old company setting, so PassPRNT stays the default). Paper: 58 mm or 80 mm thermal roll, or US Letter (Star PassPRNT keeps its 3″ / 4″ setting). Code: `js/12-system-printing.js` + `paginaSistema()` in `js/receipt.js`.

- **Web / PWA:** the receipt (with the company logo when "logo on receipt" is on) is injected into the page with a print stylesheet that hides the app and sizes the page to the paper, then `window.print()` opens the browser / AirPrint dialog. No iframe, no inline script (CSP `script-src 'self'` holds; checked by `tests/e2e_impresion_sistema.py` and `tests/e2e_csp.py`).
- **Native app:** plugin **`@capgo/capacitor-printer` 8.1.11** (MPL-2.0, Capacitor 8, iOS 15+ with SPM, Android minSdk 24; https://github.com/Cap-go/capacitor-printer, docs https://capgo.app/docs/plugins/printer/getting-started/). `Printer.printWebView()` prints the app's own web view with the same print stylesheet: `UIPrintInteractionController` (AirPrint) on iOS, `PrintManager` (Android print framework / print-service plugins) on Android; it resolves when the print sheet closes, then the receipt is removed. If it fails, `Printer.printHtml()` gets a standalone copy (iOS renders it with `UIMarkupTextPrintFormatter`, Android with an off-screen WebView). The plugin declares **no permissions** (no Bluetooth). Chosen over `@capawesome-team/capacitor-printer` (paid Insiders licence) and `@bcyesil/capacitor-plugin-printer` (old, not on Capacitor 8). `scripts/verify.js` checks the exact version and lock file and, with `--nativo`, that `cap sync` linked it on Android and iOS and that no Bluetooth permission slipped in.
- **To test on real devices (not done, no hardware here):** (1) iPhone/iPad: AirPrint sheet opens, preview shows only the receipt (not the app screen), the logo prints, 58/80 mm/Letter look right; iOS chooses the paper from the printer, so `@page` sizes may be ignored on thermal AirPrint printers. (2) Android: the print dialog opens with the receipt; pick the paper size in the dialog. (3) The pilot's **Woosim WSP-i350** (80 mm, Bluetooth): it is not an AirPrint printer as far as we know, so on iOS it will not appear in the AirPrint list; on Android it needs a print-service app that exposes it to the Android print framework (e.g. the manufacturer's, if any). Direct Bluetooth printing stays out of scope until Woosim answers about its SDK/MFi. (4) The Star PassPRNT flow must still print and return "Printed ✓".

**Camera and photos.** The app uses `<input type="file" accept="image/*">` (product photos and logo). iOS requires permission texts: `NSCameraUsageDescription` and `NSPhotoLibraryUsageDescription` are added (in Spanish). Android does not need to declare a camera permission with this kind of picker (the photo is chosen with the system picker; a direct camera button would need the `@capacitor/camera` plugin). Location and microphone are not requested.

**Other settings:** `allowBackup="false"` on Android (the session is not copied to Google's cloud), `ITSAppUsesNonExemptEncryption=false` on iOS (only normal HTTPS is used; avoids the export question on every upload), Android target API 36 (what Google requires from new apps since Aug 31, 2026) and iOS minimum 15.

## 3. Decide the appId (today)

Open `native-app/identity.json`. Valid examples: `app.routero`, `com.yourname.routero`. Rules: lowercase letters, numbers and dots; at least two parts; each part starts with a letter. **It does not need to be a domain you own**, but it should be yours and look serious. Also change `bundle_identifier` in `codemagic.yaml` (the `verify.js` script and the test warn if they do not match). If you change the appId, the Supabase `Redirect URL` (`<appId>://**`) must change too. After the first file is uploaded to either store, it **can no longer be changed**.

## 4. Personal (individual) accounts

**Apple Developer Program (individual)** — USD 99 per year.

1. Your own Apple ID with two-step verification.
2. Enroll at developer.apple.com/programs (or with the "Apple Developer" app on an iPhone/iPad). It asks for personal data and identity verification; **it can take several days**.
3. The seller name people will see on the App Store will be **your personal name**. Apple does not let an individual publish apps in highly regulated sectors (banks, health, crypto, etc.; guideline 5.1.1(ix)); Routero (sales and delivery) is not one of them.
4. When the account is active: in App Store Connect → Apps → **+ New app** (name, primary language, the Bundle ID = your `appId`, any SKU).

**Google Play Console (personal)** — one-time payment of USD 25.

1. Create the account at play.google.com/console as a **person**. It asks to verify identity (document) and address, and to verify phone/device.
2. **Requirement for new personal accounts** (created after Nov 13, 2023): closed test with **at least 12 testers who stay enrolled for 14 days in a row**; then "Apply for production access" (Dashboard section); Google usually answers in 7 days or less. A tester who leaves before 14 days does not count.
3. Create the app (All apps → Create app). The package name comes from the first AAB you upload (= your `appId`).

## 5. Codemagic: what it needs

1. An account at codemagic.io and connect the GitHub repository. Choose "codemagic.yaml" as the configuration (the file is already at the root). Check the plan: Mac machines use minutes with a limit/cost (I did not check the current pricing).
2. **Android upload key (keystore).** On a computer with Java (JDK) installed:
   ```
   keytool -genkeypair -v -keystore routero-upload.jks -alias routero-upload -keyalg RSA -keysize 2048 -validity 10000
   ```
   It will ask for two passwords and some details. **Keep the file and the passwords in a password manager and in a backup. NEVER in the repository.** In Codemagic: Team settings → Code signing identities → Android keystores → upload it. Use `routero_upload_keystore` as the reference name (or change the name in `codemagic.yaml`). In Play Console turn on "Play App Signing" when offered: Google keeps the final key and this one is only the upload key.
3. **App Store Connect key (API).** App Store Connect → Users and Access → Integrations → App Store Connect API → Generate key, role **App Manager**. Download the `.p8` (**it can only be downloaded once**) and note the _Key ID_ and the _Issuer ID_. In Codemagic: Team integrations → Developer Portal → Manage keys → upload it with a name; that name goes in `codemagic.yaml` under `integrations: app_store_connect:` (today `<NOMBRE_LLAVE_APP_STORE_CONNECT>`). With an individual account only the account holder may see this option; check.
4. **Variable groups** (Codemagic → Environment variables), all marked Secure; the names are in `codemagic.yaml` and can be changed:
   - `routero_android` (must define `ROUTERO_SUPABASE_URL` and `ROUTERO_SUPABASE_KEY`: the URL of Routero's Supabase project and its _publishable_ key; without them the app build fails; later `GOOGLE_PLAY_SERVICE_ACCOUNT_CREDENTIALS` with the Google service account JSON if you turn on automatic upload).
   - `routero_ios` (must also define `ROUTERO_SUPABASE_URL` and `ROUTERO_SUPABASE_KEY`).
   - Normal variable `ROUTERO_PRODUCCION`: `0` while testing; **`1` when you are about to send to review** (stops the build if the legal text is still a draft or if the seed carries real customers).
5. **Automatic iOS signing:** with the App Store Connect key, Codemagic creates the certificate and profile itself (`ios_signing: distribution_type: app_store`). First register the Bundle ID (Apple: Certificates, Identifiers & Profiles → Identifiers) or let Codemagic create it.
6. **First upload to Google Play:** the first AAB **is uploaded by hand** in Play Console (Closed testing → Create release). After that the `publishing: google_play` block can be turned on (commented out in `codemagic.yaml`; it needs a Google Cloud service account invited to Play Console with permission to publish releases; keep `submit_as_draft: true` while the app is not published).
7. Run "Start new build" → workflow `android-aab` (download the `.aab` from Artifacts) and `ios-testflight` (uploads to TestFlight by itself). Builds are **manual** (they do not start by themselves).

## 6. Store listings — what to prepare (the written text is in [`STORE_LISTING.md`](STORE_LISTING.md))

Sizes and memory limits: **check them in the form when uploading**, they change.

- **Common:** name (Routero), short and long description in Spanish (and in English if going to NJ/NY/PA: `legal/config.json` lists those markets), category _Business_, support email, **privacy policy URL** (public, final), screenshots (phone and tablet/iPad; there are already screenshots in `tests/screenshots/` after running `e2e.py`, but they are of the web version; real screenshots from the app are better), icon (already generated), age rating (business account only for people over 18).
- **Google Play extra:** 1024×500 feature graphic, content rating questionnaire, "Target audience" (18+, not for children), ads declaration (there are none), **"App access"** with the test account (section 9), **Data safety** form.
- **Apple extra:** subtitle, keywords, support URL, copyright, **"App Privacy"** (labels), review notes with the test account, iPhone and iPad screenshots (the app supports iPad).

**Suggested privacy answers** (based on what Routero really collects; confirm with your own judgment and the final legal text):

| Data                                                                                                             | Collected?                                   | Purpose                 | Notes                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Email                                                                                                            | Yes                                          | Account and sign-in     | Supabase Auth                                                                                                                     |
| Display name (optional), user ID, company and profile                                                            | Yes                                          | Account and permissions |                                                                                                                                   |
| Business data: customers (name, address, phone), orders, sales, payments, routes, delivery signatures (optional) | Yes                                          | Core function           | It is the user's business data; Routero is the service provider                                                                   |
| Photos (products, logo)                                                                                          | Yes, only the ones the user picks            | Core function           | Private Supabase Storage                                                                                                          |
| Card payments / payment financial data                                                                           | No (collections are recorded, not processed) | —                       | `pagosHabilitados: false`. If you later sell subscriptions inside the app, Apple will require its purchase system (guideline 3.1) |
| Location, contacts, microphone, health                                                                           | No                                           |                         |                                                                                                                                   |
| Ads / analytics / tracking                                                                                       | No                                           |                         | `analiticaHabilitada` and `publicidadHabilitada` false. On Apple: **does not track**                                              |
| Technical data (IP)                                                                                              | On servers (Cloudflare, Supabase)            | Security                |                                                                                                                                   |
| Encryption in transit: yes (HTTPS). Deletion: today **there is none** (Blocker A).                               |

## 7. Apple 4.2 — "packaged website": the risk and how to reduce it

**Risk: high until something native is added** (it was medium while the app worked offline; since it became online only, that argument is gone). Guideline 4.2 asks that the app be more than "a packaged website"; Apple often rejects WebView wrappers with no features of their own. In Routero's favor: it is a **work tool** with real value outside the browser. Against: almost everything is web inside a WebView and the only Capacitor plugins are `app`, `splash-screen` and `status-bar`.

**What it has today (checked in the code):**

1. The screens travel **inside the package** instead of loading from a website; the data comes from the server and needs a connection.
2. **Bluetooth thermal printing** on Star Micronics printers through the Star PassPRNT app (`starpassprnt://`), with return to the app through the own scheme `<appId>://imprimir` and detection that it is installed (`LSApplicationQueriesSchemes` / `<queries>`).
3. **Own link scheme** (`<appId>://`) to come back from Supabase's recovery/confirmation email and from Star (`js/17-native.js`).
4. System **camera / photos** picker for product photos and the logo; delivery signature on the touch screen.
5. Profiles and permissions per role with server-side security; multi-company; English/Spanish; splash screen and its own layout for phone and iPad (bottom bar on phone, side menu on iPad).

**What I propose to add (not implemented here):** ordered by value/effort.

- Small (1–2 days each, with an official Capacitor plugin): **share receipt** as PDF/image with the system share sheet (`@capacitor/share` + `@capacitor/filesystem`); **haptics** when adding to the ticket and when charging (`@capacitor/haptics`); **call / open map / WhatsApp** the customer with native actions; **Face ID / fingerprint lock** when opening the app (community biometrics plugin).
- Medium: **barcode / SKU scanner with the camera** in the point of sale and inventory (ML Kit); **local notifications** with the day's deliveries; **AirPrint / Android Print** printing of letter-size sheets (receipts already have it: "System printing", sec. 2; the route/load letter sheets still use `window.print()` in an iframe).
- Large (not recommended before Dec 18): **own Bluetooth plugin** to print without Star PassPRNT (Star SDK); widgets; driver mode with background location.
  With 2–3 of the small ones + clear review notes, the risk drops to **low-medium**. Send **early** so there is time to react to a rejection.

**About Bluetooth permissions:** on purpose, `NSBluetoothAlwaysUsageDescription` (iOS) and `BLUETOOTH_CONNECT` / `BLUETOOTH_SCAN` (Android) are **not** added: the app does not use Bluetooth, Star PassPRNT does. Declaring unused permissions leads to questions in review. If an own Bluetooth plugin is added in the future, they must be added (Android 12+: with `neverForLocation`). The reviewer notes explain this.

**Payments (Apple 3.1.1 / 3.1.3(c), Google Play Billing):** DECIDED: "consumption only" — payments only on the website, no Apple/Google commissions (see `STORE_LISTING.md`).

## 8. Delete account: implementation and activation

Prepared in the web/app: Settings → My account, reachable from My session for any profile, and a public page `legal/eliminar-cuenta.html` that needs no install. Account and company have separate confirmations and the server protects the last manager.

**The blocker stays open until the server is turned on and verified.** The schema (the "Account and company deletion" section of `supabase/migrations/20261125000500_routero_esquema.sql`) is applied through GitHub, but the Edge function, secret/cron and the approved retention policy need a deploy: read [DELETE_ACCOUNT.md](../public/js/DELETE_ACCOUNT.md). The button showing up is not enough.

For Google Play, web link: https://app.routerodispatch.com/legal/eliminar-cuenta.html . Complete the privacy policy and the backup cycle; also test the flow on a device before sending to review.

## 9. Demo account for the reviewers

Apple (guideline 2.1(a)) asks for an active test account or a full demo mode, and for the server to be on. Google asks the same in "App access". Prepare:

- A dedicated real email (for example `revision@…`) with a password **without** two-step verification, owner profile, **already confirmed**, and a demo company with data (use one of the new-company templates).
- Do not delete it or change the password while a review is open. Write the credentials **only** in App Store Connect (Review notes) and Play Console (App access), not in the repository.
- Note for Apple: "No printer is needed; the receipt preview shows the result. Printing uses the free Star PassPRNT app with Star Micronics printers over Bluetooth. The app needs an internet connection."

## 10. Calendar towards Dec 18, 2026 (today Nov 21)

| Deadline     | Task                                                                                                                                                             | Who             |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| Nov 21–24    | Decide the appId (sec. 3). Open the Apple **and** Google Play accounts (identity, payment). Create the Codemagic account                                         | Matías          |
| Nov 24–27    | Supabase Redirect URL. Android keystore. First `android-aab` build on Codemagic and test on an Android phone                                                     | Matías + Claude |
| **≤ Nov 30** | Upload the first AAB to **Closed testing**; find **12 testers** (Gmail addresses) who accept and **do not leave for 14 days**                                    | Matías          |
| Dec 1        | App Store Connect key; first `ios-testflight`; test on a real iPhone/iPad with a Star printer                                                                    | Matías          |
| **≤ Dec 3**  | Delete account (sec. 8) done and in production                                                                                                                   | Development     |
| **≤ Dec 5**  | **Final** privacy policy and terms published (`legal/config.json`: `publicado: true`, responsible party, email, time limits…) and `ROUTERO_PRODUCCION=1` passing | Matías + legal  |
| Dec 5–8      | Complete listings, real screenshots, privacy forms, demo account                                                                                                 | Matías          |
| **≤ Dec 8**  | **Send iOS to review** (margin for a rejection)                                                                                                                  | Matías          |
| Dec 8–12     | Answer Apple; release on the App Store                                                                                                                           |                 |
| **Dec 15**   | If the closed test has completed 14 days: **request production** on Google Play                                                                                  | Matías          |
| Dec 15–22    | Google review (up to ~7 days): **may go past Dec 18**                                                                                                            | Google          |
| Dec 18       | Target: iOS published; Android depends on Google                                                                                                                 |                 |

If the closed test does not start on Dec 1, move the Android target to January and tell La Popular to use the web/PWA in the meantime.

## 11. Twenty common rejections, checked on Dec 23, 2026

Against Apple's guidelines as published (last updated Oct 16, 2026). "Ready" means the code or the listing was checked; nothing here was
tried on a real iPhone, and the app has not been submitted.

| #   | Reason for rejection                    | Rule              | Routero today                                                                                                         |
| --- | --------------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------- |
| 1   | The website wrapped in an app           | 4.2               | **Open, the biggest risk.** Add 2 or 3 native features from section 7 before sending                                  |
| 2   | No demo access for the reviewer         | 2.1(a)            | **Open.** Create the demo account (section 9) with data already loaded                                                |
| 3   | Promising what the app doesn't do       | 2.3.1(a)          | **Fixed today.** The listing and the reviewer notes said it works offline; it doesn't                                 |
| 4   | Mentioning Android in the listing       | 2.3.10            | **Fixed today** in "What's new"                                                                                       |
| 5   | No account deletion in the app          | 5.1.1(v)          | Ready: Settings → My account; the server part is active in production. Repeat it on the installed app before sending  |
| 6   | Breaking on IPv6-only networks          | 2.5.5             | **To test** on a real iPhone (TestFlight)                                                                             |
| 7   | Camera or photos without a reason       | 5.1.1(ii)         | Ready: the text says when and why, in both languages                                                                  |
| 8   | Selling outside Apple's payment         | 3.1.1, 3.1.3      | Ready: plans and billing are hidden in the native app. **Check on each build**                                        |
| 9   | Hidden features                         | 2.3.1(a), 2.5.19  | Nothing hidden on purpose. The notes must say that plans are managed on the website                                   |
| 10  | Called a beta or a trial version        | 2.2               | Ready: the listing doesn't say it                                                                                     |
| 11  | Placeholder text                        | 2.1(a)            | Ready: none found                                                                                                     |
| 12  | Homemade rating prompt                  | 5.6.1             | Doesn't apply: there is none                                                                                          |
| 13  | Only Google or social sign-in           | 4.8               | Doesn't apply: email and password. If Google comes, an equivalent private option such as Sign in with Apple comes too |
| 14  | User data sent to an AI without consent | 5.1.2(i)          | Doesn't apply: Routero sends nothing to an AI                                                                         |
| 15  | Tracking without Apple's prompt         | 5.1.2(i)          | Doesn't apply: no analytics and no ads                                                                                |
| 16  | Title or sign-in screen as screenshots  | 2.3.3             | Ready: six real screens. **Retake them before sending** (they are from Nov 23)                                        |
| 17  | Downloading code that changes the app   | 2.5.2             | Ready: the files travel in the package, no `server.url`                                                               |
| 18  | No report button for user content       | 1.2               | Doesn't apply in our reading: content is private to each company, nothing is public                                   |
| 19  | Hidden contact                          | 1.5               | Ready: public contact page as Support URL                                                                             |
| 20  | Copied icon, stuffed name, fake reviews | 4.1, 2.3.7, 5.6.3 | Ready: own logo, the name is only "Routero", no reviews asked or bought                                               |

## 12. Sources consulted (Nov 2026)

- Capacitor 8: requirements — https://capacitorjs.com/docs/getting-started/environment-setup (Node 22+, Xcode 26+, Android Studio 2025.2.1+, SPM by default) · configuration — https://capacitorjs.com/docs/config (local schemes, `server.url` is not for production, `appId`). The _deep links_ page did not load; the own-scheme design is based on the `@capacitor/app` plugin (`appUrlOpen`, `getLaunchUrl`) and was tested only with Node tests, not on a phone.
- Codemagic — https://docs.codemagic.io/yaml-code-signing/signing-ios/ · https://docs.codemagic.io/yaml-quick-start/first-signed-build/ · https://docs.codemagic.io/yaml-publishing/app-store-connect/ (key with the App Manager role, `submit_to_testflight`, `android_signing`, `google_play` with `track: internal`). Codemagic's Capacitor guide did not load.
- Google Play — testing requirements for personal accounts: https://support.google.com/googleplay/android-developer/answer/14151465 · target API level: https://support.google.com/googleplay/android-developer/answer/11926878 · account deletion: https://support.google.com/googleplay/android-developer/answer/13327111
- Apple — Review Guidelines (4.2, 5.1.1(i), 5.1.1(v), 5.1.1(ix), 2.1(a), 5.1.2): https://developer.apple.com/app-store/review/guidelines/ · Xcode 26 required since Apr 28, 2026: https://developer.apple.com/news/upcoming-requirements/?id=04282026a
- Star PassPRNT (Android, `starpassprnt` scheme and `back` parameter): https://star-m.jp/products/s_print/sdk/passprnt/manual/android/en/data_specifications.html
- **Not verified in official documentation:** Apple's price/sign-up time ($99; several days), Codemagic pricing, exact screenshot sizes, that `window.print()` does not work in the WebViews, and Capacitor's exact behavior when opening `starpassprnt://` (it is expected to open the other app; test it).

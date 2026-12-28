# Routero on Google Play and the App Store — step-by-step guide

For the owner (Matías). Plain language. Guide written on Nov 21, 2026; status and calendar updated on **Dec 27, 2026**.

> Paths in this guide (`legal/`, `js/`, `tests/`, `native-app/`, `iconos/`) are relative to `app/`; `codemagic.yaml` is at the
> repository root. `js/`, `css/`, `iconos/` and the published `legal/` pages live in `app/public/`.

> **On hold since Dec 26, 2026.** Matías wants the app without store accounts for now: a signed APK on Android and the Home Screen web app
> on iPhone. This guide is for the day the stores come back.

> **Where it stands**
>
> 1. **The Android app compiles** against production (checked on Dec 27 with the Android SDK, debug and release). The iOS project
>    generates without errors, but nobody has compiled it: that needs a Mac, so the first Codemagic build is the first test.
> 2. **Sign-in inside the app** needs our page `/native/captcha` (production requires the anti-robot check). It is on `prod` since Dec 26.
> 3. **The accounts are what takes longest.** A new personal Google Play account must run a closed test with at least 12 testers for
>    14 days in a row before asking for production; Google then usually takes up to 7 days.
> 4. **The appId `app.routero` cannot be changed after the first upload** (section 3).
> 5. **Matías tried the Android APK 1.0.1 on his phone** and it works. Nothing has been tried on an iPhone.

---

## Checklist (updated Dec 27, 2026) — in order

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
2. [ ] **M — Open the Google Play account (personal, USD 25)** and **start the closed test: ≥ 12 active testers for 14 days in a row** before asking for Production (+ up to ~7 days of review). This is what takes longest (~3 weeks in total).
3. [ ] **M — Open the Apple Developer account (individual, USD 99/year)**; identity verification can take several days.
4. [ ] **M — Decide the final `appId`** (`app.routero` is provisional; it cannot change after the first upload) and tell me so I change it in `identity.json` and `codemagic.yaml`.
5. [x] **M — Domain `routerodispatch.com`** bought (app at `app.routerodispatch.com`). The listing URLs already point there; still for M: Supabase Site URL and Redirect URLs (see `DOMAIN.md`).
6. [ ] **M — Codemagic account** and connect the repository; upload the Android keystore (sec. 5) and the App Store Connect key (`.p8` + Key ID + Issuer ID) as an integration; create the variable groups. Free plan for a personal account: 250 min/month on a Mac M2 and none on Linux (docs.codemagic.io/billing/pricing, Dec 27, 2026), so both workflows use the Mac.
7. [x] **C — Supabase Redirect URL**: `app.routero://**` is in production since Dec 19 (sec. 2). Change it if the appId changes.
8. [ ] **C + M — First `android-aab` build** and test on a real Android phone; upload the AAB to the closed test. **C + M — first `ios-testflight`** and test on real iPhone/iPad **with a real Star printer** (not tested yet).
9. [ ] **M + C — Publish the final privacy policy and terms**: done on Nov 25, 2026 (`legal/config.json`: `publicado: true`, version and effective date 2026-11-25; recommended: review by a NJ/NY/PA lawyer). Still missing: set `ROUTERO_PRODUCCION=1` in Codemagic (it also requires `ROUTERO_TURNSTILE_SITEKEY`).
10. [x] **C — Account deletion on the server**: active in production. Repeat it on the installed app before sending.
11. [x] **C — Public support page**: `https://routerodispatch.com/contact/` (shows `routero.support@gmail.com`).
12. [ ] **M — Create the reviewer's demo account** (STORE_LISTING.md, sec. 3) and write its credentials only in App Store Connect and Play Console.
13. [ ] **M — Fill in App Store Connect and Play Console** with `STORE_LISTING.md`, the screenshots and the privacy / Data safety / content rating forms.
14. [~] **C + M — Screenshots**: regenerated on Nov 23, in English, without test-data notices (done). Optional: take them from the app installed on a real phone.
15. [ ] **M — Send iOS to review**; request Production on Google Play when the 14 days are done (section 10).
16. [x] **C — Native improvements for 4.2** (sec. 7): share a receipt and vibration, Dec 27; the apps also keep people signed in until they sign out.
17. [~] **Sign in from an installed build**: done on Android with APK 1.0.1 (Dec 26); still to do on an iPhone.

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
- **Native app:** plugin **`@capgo/capacitor-printer` 8.1.11** (MPL-2.0, Capacitor 8, iOS 15+ with SPM, Android minSdk 24; https://github.com/Cap-go/capacitor-printer, docs https://capgo.app/docs/plugins/printer/getting-started/). `Printer.printWebView()` prints the app's own web view with the same print stylesheet: `UIPrintInteractionController` (AirPrint) on iOS, `PrintManager` (Android print framework / print-service plugins) on Android; it resolves when the print sheet closes, then the receipt is removed. If it fails, `Printer.printHtml()` gets a standalone copy (iOS renders it with `UIMarkupTextPrintFormatter`, Android with an off-screen WebView). The plugin declares **no permissions** (no Bluetooth). Chosen over `@capawesome-team/capacitor-printer` (paid Insiders licence) and `@bcyesil/capacitor-plugin-printer` (old, not on Capacitor 8). `scripts/verify.js` checks the exact version and lock file and, with `--nativo`, that `cap sync` linked it on Android and iOS and the app's permissions.
- **To test on real devices (not done, no hardware here):** (1) iPhone/iPad: AirPrint sheet opens, preview shows only the receipt (not the app screen), the logo prints, 58/80 mm/Letter look right; iOS chooses the paper from the printer, so `@page` sizes may be ignored on thermal AirPrint printers. (2) Android: the print dialog opens with the receipt; pick the paper size in the dialog. (3) The pilot's **Woosim WSP-i350** (80 mm, Bluetooth): it is not an AirPrint printer as far as we know, so on iOS it will not appear in the AirPrint list; on Android it needs a print-service app that exposes it to the Android print framework (e.g. the manufacturer's, if any). In the Android app it prints with the direct method below. (4) The Star PassPRNT flow must still print and return "Printed ✓".

**Direct Bluetooth printing (added 27 Dec 2026, Android only).** Third method in Settings → Printer: Routero sends the receipt to the printer itself, without Star PassPRNT. `js/12-direct-printing.js` draws the receipt and builds the printer's commands; `assets/android/ReceiptPrinterPlugin.java` (copied and registered by `prepare-native.js`) sends them over the standard Bluetooth serial profile, so no maker's SDK is needed. The chosen printer is part of the person's printer preference, saved in their account.

- **Printers:** Woosim WSP-i350 and Star SM-T300 (Star's manual lists the i350 among its SM-T printers). ESC/POS by default, StarPRNT in Advanced options → Printer language.
- **Ordinary ESC/POS printers** (since 1.0.5): Bluetooth Classic with the serial profile (not LE only), the 24-dot image command (`ESC *` 33) and 72 mm / 576 dots; other widths in Advanced options. Their paper answer is told apart from Woosim's. Also not tried on a real one.
- **"Printed ✓"** only appears when the printer answers after the receipt (ESC/POS). StarPRNT asks nothing, so it says "Sent".
- **Not tried on a real printer.** The bytes are checked by drawing them back as the manuals describe (`test_direct_printing.js`, `e2e_native.mts`).
- **iPhone and iPad:** Safari cannot reach a Bluetooth printer, so it needs the native app: an Apple Developer account, a build on a Mac (Codemagic), Apple's External Accessory framework with the printer's protocol name, and, for the App Store, the maker registering the app with Apple (Star's process: https://star-m.jp/eng/products/s_print/apple_app_mfi.html). On hold with the stores.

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
   - `routero_android` (must define `ROUTERO_SUPABASE_URL`, `ROUTERO_SUPABASE_KEY` and `ROUTERO_TURNSTILE_SITEKEY`: the same three values as Cloudflare Pages' Production environment, all public; without them the app build fails; later `GOOGLE_PLAY_SERVICE_ACCOUNT_CREDENTIALS` with the Google service account JSON if you turn on automatic upload).
   - `routero_ios` (the same three variables).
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

**Risk: medium** since Dec 27 (it was high before the two native features below). Guideline 4.2 asks that the app be more than "a packaged website"; Apple often rejects WebView wrappers with no features of their own. In Routero's favor: it is a **work tool** with real value outside the browser. Against: almost everything is web inside a WebView.

**What it has today (checked in the code):**

1. The screens travel **inside the package** instead of loading from a website; the data comes from the server and needs a connection.
2. **Bluetooth thermal printing** on Star Micronics printers through the Star PassPRNT app (`starpassprnt://`), with return to the app through the own scheme `<appId>://imprimir` and detection that it is installed (`LSApplicationQueriesSchemes` / `<queries>`).
3. **Own link scheme** (`<appId>://`) to come back from Supabase's recovery/confirmation email and from Star (`js/17-native.js`).
4. System **camera / photos** picker for product photos and the logo; delivery signature on the touch screen.
5. **Share a receipt** as a picture with the phone's share sheet (WhatsApp, Messages, Mail…) and **AirPrint / Android print** for receipts.
6. **Vibration** when a product is added and when a sale or a payment is saved.
7. **Call and WhatsApp** the customer from their card.
8. Profiles and permissions per role with server-side security; multi-company; English/Spanish; splash screen and its own layout for phone and iPad (bottom bar on phone, side menu on iPad).

**What I propose to add (not implemented here):** ordered by value/effort.

- Small (1–2 days each, with an official Capacitor plugin): **Face ID / fingerprint lock** when opening the app (community biometrics plugin).
- Medium: **barcode / SKU scanner with the camera** in the point of sale and inventory (ML Kit); **local notifications** with the day's deliveries; **AirPrint / Android Print** printing of letter-size sheets (receipts already have it: "System printing", sec. 2; the route/load letter sheets still use `window.print()` in an iframe).
- Large (not for the first version): **direct printing on iPhone and iPad** (see section 2); widgets; driver mode with background location.
  Send **early** so there is time to react to a rejection.

**About Bluetooth permissions:** Android declares `BLUETOOTH_CONNECT` (and the old `BLUETOOTH` up to Android 11) for direct printing: it only connects to printers already paired in the phone's settings. `BLUETOOTH_SCAN` and location are never declared, because the app doesn't search for devices; `scripts/verify.js` checks it. iOS declares nothing: there Star PassPRNT uses Bluetooth, not the app.

**Payments (Apple 3.1.1 / 3.1.3(c), Google Play Billing):** DECIDED: "consumption only" — payments only on the website, no Apple/Google commissions (see `STORE_LISTING.md`).

## 8. Delete account: implementation and activation

Prepared in the web/app: Settings → My account, reachable from My session for any profile, and a public page `legal/eliminar-cuenta.html` that needs no install. Account and company have separate confirmations and the server protects the last manager.

**Active in production since Dec 19, 2026.** The schema (the "Account and company deletion" section of `supabase/migrations/20261125000500_routero_esquema.sql`), the Edge function, secret/cron and the retention policy are described in [DELETE_ACCOUNT.md](../public/js/DELETE_ACCOUNT.md).

For Google Play, web link: https://app.routerodispatch.com/legal/eliminar-cuenta.html . Complete the privacy policy and the backup cycle; also test the flow on a device before sending to review.

## 9. Demo account for the reviewers

Apple (guideline 2.1(a)) asks for an active test account or a full demo mode, and for the server to be on. Google asks the same in "App access". Prepare:

- A dedicated real email (for example `revision@…`) with a password **without** two-step verification, owner profile, **already confirmed**, and a demo company with data (use one of the new-company templates).
- Do not delete it or change the password while a review is open. Write the credentials **only** in App Store Connect (Review notes) and Play Console (App access), not in the repository.
- Note for Apple: "No printer is needed; the receipt preview shows the result. Printing uses the free Star PassPRNT app with Star Micronics printers over Bluetooth. The app needs an internet connection."

## 10. Calendar (from Dec 27, 2026)

Counted from the day the accounts are open ("day 0"), because everything else waits for them. With both accounts open by Jan 4:

| When               | Task                                                                                                    | Who             |
| ------------------ | ------------------------------------------------------------------------------------------------------- | --------------- |
| Before day 0       | Confirm the appId; open Google Play, Apple Developer and Codemagic; list 12 testers with Android phones | Matías          |
| Before day 0       | Publish `test` to `prod` (the app's sign-in needs `/native/captcha`)                                    | Matías          |
| Day 0–2 (Jan 4–6)  | Keystore, App Store Connect key and variables in Codemagic; first builds; sign in on a real phone       | Matías + Claude |
| Day 2 (Jan 6)      | First AAB to **Closed testing**, 12 testers accept: the 14 days start                                   | Matías          |
| Day 2–8 (Jan 6–12) | TestFlight on a real iPhone/iPad (IPv6, printing, sharing); demo account; new screenshots; listings     | Matías + Claude |
| Day 8 (Jan 12)     | **Send iOS to review**                                                                                  | Matías          |
| Day 16 (Jan 20)    | 14 days done: **request production** on Google Play (usually 7 days or less)                            | Matías          |
| About Jan 27       | Android can be public, if Google asks for nothing more                                                  | Google          |

## 11. Twenty common rejections, checked on Dec 23, 2026

Against Apple's guidelines as published (last updated Oct 16, 2026). "Ready" means the code or the listing was checked; nothing here was
tried on a real iPhone, and the app has not been submitted.

| #   | Reason for rejection                    | Rule              | Routero today                                                                                                         |
| --- | --------------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------- |
| 1   | The website wrapped in an app           | 4.2               | Reduced on Dec 27: share a receipt and vibration, besides printing (section 7). Try them on a real iPhone             |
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

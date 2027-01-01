# Routero — User Manual

> **Dec 3, 2026:** a manual derived from a step-by-step test of every screen (what the app actually does, what it tells you, and the rules it enforces) is in `docs/WALKTHROUGH_2026-12-03.md`, with the rules in `docs/OBSERVED_RULES_2026-12-03.md` and the attributes in `docs/FEATURES_AND_ATTRIBUTES_2026-12-03.md`.

Last updated: Nov 27, 2026 · Live version: [Routero — User Manual](https://claude.ai/artifact/HsQokr5NxoXCWqE7UgFRut)

## About this manual

The screenshots use made-up sample data and were taken on an iPad in English; your screens show your company's name, colors and data.

Routero is software for distributors that sell and deliver on routes: take orders, print receipts, collect payments and track deliveries, from an iPad, a phone or a web browser. This manual is for the people who use it every day at a customer company.

Every company sets Routero up its own way, so the names of some screens and things ("Customer", "Store", "Truck", "Driver") may read differently in your app. Your owner also decides what each person can see and do, so you may not see every screen described here.

**Who does what (default profiles):**

| Profile  | Typical job              | Can usually                                                     |
| -------- | ------------------------ | --------------------------------------------------------------- |
| Owner    | Runs the company account | Everything: setup, team, catalog, prices, reports, billing      |
| Dispatch | Office or warehouse      | Sell at the point of sale, plan routes; cannot edit the catalog |
| Seller   | Takes orders on the road | Sell, collect payments, see their own sales of the day          |
| Driver   | Delivers the day's route | See their route, mark stops delivered with a signature          |

Your owner can rename these profiles, copy them, or create new ones.

**Where Routero runs:** the web app at app.routerodispatch.com, and the Routero apps for iPad/iPhone and Android once they are in the stores. The same account works on all of them.

## Getting started

An owner creates the company account once; everyone else signs in with their own account and joins that company.

**Try it first, without an account**

1. Go to routerodispatch.com and tap **Make my first receipt**. The point of sale opens with made-up products.
2. Make a sale. **Add my company name** puts your company on the receipt. Test receipts say "TEST - NO VALUE".
3. Nothing is saved when you close the tab. To keep the customers, products and sales you added, tap **Save my work**, create your account and come back to the same tab to sign in.

**Create a company account (owner)**

1. Go to routerodispatch.com and tap **Start free trial**, or open app.routerodispatch.com and tap **New to Routero? Create an account** at the bottom of the sign-in screen.
2. Enter your email. Tap the link in the message Routero sends you: it confirms your email and lets you choose your password.
3. Create your company. If Routero asks for the Terms and the Privacy Policy again, accept them.
4. The setup wizard opens. It asks, in order: your type of business (beverage distributor, grocery, bakery, disposables or generic), your company name, logo and colors, which modules to turn on, and how to load your products (empty, from a CSV file, or sample data).
5. In a hurry? Tap **Skip**. Routero fills the company with made-up sample data so you can try every screen. You can clear it and load your real data later.

A new company always starts with its own name and no products, customers or sales. Each account gets one free 7-day trial of the Distribution plan; no card is needed. Sample data is marked Test, and you can remove it any time in Settings → Test data. You can still load it after the trial ends, to look around; selling stays off until you choose a plan.

**Sign in (everyone)**

Open the app or app.routerodispatch.com, choose **Sign in**, and enter your email and password. If you forgot your password, use the reset link on the same screen. The same account works on several devices at once; a seller can use up to three iPads with one account.

![Home screen with sample data](images/manual/01-home.jpg)
_The home screen after signing in (sample data, iPad)._

**Language and accessibility**

Routero is in English, with Spanish available. Change it in Settings → Language / Idioma; each person can pick their own language on their own device. Accessibility options are in Settings, and also behind the accessibility button on the sign-in screen, so they work before you sign in:

- Text size: 100%, 115%, 130% or 150%
- High contrast (overrides your company colors while on)
- Reduce motion (turns off the opening animation and transitions)
- Bigger touch targets, useful for drivers wearing gloves
- Bolder text with wider spacing
- Color-blind-safe status labels (paid, pending and overdue also show an icon and text)

Accessibility settings are saved per account on each device.

## Setting up your company

Only people with the **Configure company** permission (the owner, by default) can change these settings. Changes reach every device in the company through the server.

**Brand**

In Settings, set your company name, logo, colors and light or dark mode. Choose whether the logo prints on receipts and what text goes at the bottom of each receipt. A small Routero logo closes every sale and payment receipt.

**Vocabulary**

Rename the things Routero talks about so the app speaks your language: Customer, Store or Point; Truck, Vehicle or Route; Case, Unit or Pack; Order; Driver; Seller. The new words appear on every screen.

**Modules**

Turn on only what you use. A module you turn off disappears from menus, the home screen and the permission list. Turning a module off hides its data; it never deletes it.

| Module                 | What it adds                                               |
| ---------------------- | ---------------------------------------------------------- |
| Inventory              | Stock per product; optionally blocks selling without stock |
| Deliveries and routes  | Daily routes and the driver view                           |
| Collections and credit | Customer balances and payments                             |
| Taxes                  | Tax rules, including an optional soda tax                  |
| Minimum order          | A minimum amount per order                                 |
| Customer prices        | Special prices per customer                                |
| Printing               | Receipts on a Bluetooth or system printer                  |
| Product photos         | Photos in the catalog and point of sale                    |
| Zones and days         | Customers grouped by zone and delivery day                 |
| Trucks                 | Your vehicles and their bases                              |
| Reports                | Sales and balance reports for the owner                    |
| CSV import             | Load products and customers from a spreadsheet             |

**Views**

Choose how the point of sale shows products (list, grid with photos, or by category), the default sort, and whether it shows photo, stock, price and SKU. Choose which cards appear on the home screen and in what order, and which fields go on the receipt.

**Bases and trucks**

Add your **bases**: where trucks depart from (a warehouse) and where they park overnight. A base can be both. Each base has an address and optional notes such as a gate code or hours. Then give each truck its departure base and parking base; if you skip it, the company defaults apply. Drivers see these at the start and end of their route.

## Team and profiles

A **profile** is a set of permissions. Every person in your company has one profile, and the profile decides what they see and do. The server checks permissions on every action, so hiding a button is never the only protection.

**Add people**

Each person needs their own Routero account (their own email). In Settings → Team, tap **Invite a person**, enter their email and pick their profile. There is no code or link to send: ask them to sign up or sign in to Routero with that same email (they must have confirmed it). When they sign in, the invitation appears as a card ("<company> invited you as <profile>") with **Join the company** and **Decline**; joining takes them straight into your company. Invitations expire after 7 days; the pending ones are listed under Settings → Team with a **Cancel** button. Your plan includes a set number of people; extra people are billed at your plan's extra-person price.

**Edit profiles**

Settings → Team shows a grid of permissions grouped by area. You can rename a profile, duplicate it, create a new one, or delete one that nobody uses. Two safety rules: you cannot delete a profile that is in use, and the company always keeps at least one person who can manage the team. The person who created the company always keeps that right.

Common permissions include: create a sale, collect payment, void sales, change price at sale, edit catalog, see costs, see customer balances, see other people's sales, edit routes, configure company and manage team. Permissions for a module that is off are not offered.

**Who sees which sales**

Each profile has one of three levels:

| Level      | Sees                                                   | Default for     |
| ---------- | ------------------------------------------------------ | --------------- |
| Own, today | Sales made with their own account today, on any device | Seller          |
| Own        | All sales made with their own account                  | —               |
| All        | Every sale in the company                              | Owner, Dispatch |

Sales are matched to the person's account, not to the device, so a seller who switches iPads still sees all of their sales of the day.

## Catalog and customers

Your catalog and customer list are your company's data. Only people with **Edit catalog** can change products and prices.

![Catalog screen](images/manual/04-catalog.jpg)
_The catalog: products grouped by category, with price and stock per pack (sample data)._

![Customers screen](images/manual/03-customers.jpg)
_The customer list (sample data)._

**Products**

Each product has a name, category, SKU, list price and, if you use them, a photo, cost and stock. A product can have several presentations (for example a single unit and a case), each with its own price. Photos are stored per company and appear in the catalog and at the point of sale.

**Customers**

Each customer has a name, address, phone and, if you use them, a zone and delivery days. With Collections on, Routero keeps each customer's balance.

**Special prices**

Give a customer their own price on any product. A customer's special price always applies when you sell to them, whoever is selling. Changing a price by hand during a sale is a different thing and needs its own permission (see Selling).

**Custom fields**

Add your own simple fields (text, number or yes/no) to customers and products, and mark them visible or required. Product fields need the Edit catalog permission; customer fields are set in company settings. Custom fields show on records, forms, CSV import and CSV export.

**Import and export with CSV**

1. Download the CSV template (English or Spanish) and fill it in a spreadsheet.
2. Import the file. Routero shows a preview with any errors marked row by row, and lets you match your columns to Routero's fields.
3. Confirm. Routero skips duplicates: products with the same SKU, and customers with the same name and address.
4. Made a mistake? Undo the last import.

Large files (over 1,000 rows) import without freezing the app. You can export products, customers and sales to CSV at any time from Settings.

## Selling at the point of sale

A sale takes four steps: pick the customer, add products, collect, print.

![Point of sale](images/manual/02-point-of-sale.jpg)
_The point of sale: search and pick products on the left; the ticket, payment and total on the right (sample data)._

1. Open the **point of sale** and choose the customer. Use the walk-in customer for one-off sales.
2. Add products by tapping them or searching by name or SKU. Change quantities as needed. The customer's special prices apply automatically.
3. Check the total, including taxes and any minimum order your company set.
4. Tap **Collect** and record the payment: paid in full, partly paid, or on credit. The customer's balance updates right away.
5. Print the receipt, or skip printing and print it later from the sale.

**Changing a price during a sale**

If your profile has **Change price at sale**, you can type a different price on a line. Routero saves both the list price and the price you used. When a sale goes below list price, the owner sees a badge on the sale and it appears in the "Sales below list price" report. Without the permission, the price field is locked.

**A product with no list price.** If a presentation has no list price and the customer has no special price for it, a person without **Change price at sale** can still sell it: they type the price themselves (it cannot be 0). Routero shows a **Price alert** on that line and before confirming ("This product has no list price. You are setting the price; the owner will be able to see it."). The sale is marked with a **Price alert** badge in the sales list (there is a filter for it), in the sale detail and in the owner's panel, so the owner can check it afterwards. The receipt does not show the alert. Discounts still need **Change price at sale**, and if the product does have a list price, a different price still needs it too.

**Voiding a sale**

Only profiles with the **Void sales** permission can void. Routero asks for a reason (at least 5 letters) and keeps it in the audit log. A voided sale stays in history, marked as voided. Its payments are voided with it and stay listed on the ticket. A sale already sent to Routero cannot be edited: void it and make a new one.

**Collecting on old balances**

Open the customer and record a payment against their balance. Payment status always shows as text and an icon, not only a color.

## Printing receipts

Routero prints in two ways. Choose the print method in Settings → Printer; the choice is saved for each person, on every device where they sign in.

![Receipt preview](images/manual/06-receipt.jpg)
_Receipt preview of a sample sale._

| Method                  | Use it for                                                          | What you need                                                                                |
| ----------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Star PassPRNT (default) | Portable Bluetooth receipt printers (Star Micronics and compatible) | The free Star PassPRNT app on the iPad or phone, and the printer paired over Bluetooth       |
| System printer          | Regular or Wi-Fi printers                                           | AirPrint on iPhone/iPad, the Android print service, or the browser's print dialog on the web |

For system printing, pick the paper size: 58 mm, 80 mm or Letter. The company logo prints with both methods if you turned it on.

**First-time setup with a Bluetooth printer**

1. Turn the printer on and pair it in the device's Bluetooth settings.
2. Install Star PassPRNT from the App Store or Google Play.
3. In Routero, choose Star PassPRNT as the print method and print a test receipt.

**On an Android phone with the Routero app** you can print without Star PassPRNT. Pair the printer in the phone's Bluetooth settings, then in Settings → Printer choose **Straight from Routero, by Bluetooth**, pick your printer and print a test. It works with the Woosim WSP-i350 and the Star SM-T printers. If nothing prints, change the printer language in Advanced options.

Most portable Bluetooth receipt printers do not support AirPrint, so they will not show up under System printer. Keep those on Star PassPRNT.

**If the printer connects but nothing prints:** in **Settings → Printer → Advanced options**, set **Printer language** to StarPRNT and tap **Print test**. If no paper comes out, try ESC/POS. The test page says which one it used. If neither prints, set it back to Automatic.

## Routes and deliveries

Drivers are assigned to a **daily route**, not to customers. If your company prefers a fixed driver per customer or zone, the owner can switch that on in company settings.

![Deliveries screen](images/manual/05-deliveries.jpg)
_The day's deliveries (sample data)._

**Planning the day (office)**

People with **Edit routes** build each day's route: pick the truck, the driver and the stops, and put the stops in order.

**Driving the route (driver)**

1. Open **Deliveries** (the driver view). The header shows how many stops are delivered so far, and each stop lists the products and cases to hand over.
2. The first card is **Depart from**, with your base's address and an **Open in Maps** link. The last card is **Park at**.
3. Each stop shows what your company chose: address, phone, balance, products and notes. Tap **Open in Maps** for directions.
4. At the stop, deliver and tap **Mark delivered**. Enter who received it (Received by) and, if your company uses it, collect their signature. Tapped it by mistake? Use **Undo delivery**.
5. Move on to the next stop.

The route can show as an ordered list or grouped by zone. Marking a delivery needs a connection: it is saved on the server right away and the office sees it at once.

## Reports, connection and sync

**Reports**

With the Reports module on, the owner (or anyone with the permission) can see:

- Sales by day, by seller, by product and by customer
- Customer balances by age: 0–7 days, 8–30, 31–60, and over 60
- Sales below list price
- Sales with a **Price alert** (a seller set the price of a product that has no list price): a column and a total in the panel

Every report exports to CSV. Reports respect permissions: people without **See costs** never see costs, and people who can only see their own sales only see their own numbers.

**You need a connection**

The web app works online only: nothing is stored on the device. When you open your company, Routero loads it from the server, and every sale, payment, delivery and edit is sent to the server the moment you make it. The status at the top of the screen shows **Online · saved in Routero** when all is well.

If the signal drops, the chip turns red (**Offline**): what you try to save waits in this tab and goes out as soon as the connection returns, and the browser warns you if you try to close the tab with changes still waiting. Closing the tab anyway loses them, so wait for the signal or keep the tab open. Prices or customers changed in the office reach you as soon as you are back online.

If the button next to it says **No live updates**, you are online and what you save is saved, but changes made by other people don't appear by themselves: reload the page to see them.

**Working without signal (coming soon)**

Offline use — selling and collecting with no connection and syncing later — is planned for the iPad and Android apps. It is not available in the web app.

**Sale numbers**

Sale numbers are assigned by the server, so two devices never give the same number.

## Your plan and billing

Only the owner (or someone with **Configure company**) sees billing. Plans are bought on the website only, never inside the iPhone, iPad or Android apps.

| Plan         | Monthly  | People included |
| ------------ | -------- | --------------- |
| Essential    | $49      | 3               |
| Distribution | $99      | 7               |
| Business     | $179     | 15              |
| Extra person | $15 each | —               |

Paying yearly costs the same as 10 months. Sales tax, where it applies, is shown before you pay. If Routero gave your company a founding price, it shows as "Your price" and stays the same while your subscription stays active without a break.

**Pay for a plan**

1. In the web app, open **My plan → Compare plans**.
2. Pick a plan and Monthly or Yearly.
3. Tick the three boxes: Terms, Privacy, and the automatic renewal.
4. Tap **Continue to secure payment** and pay on Stripe's page. Routero never sees your card number.
5. Your plan turns on as soon as Stripe confirms the payment.

Plans renew automatically. You get a confirmation email, and yearly plans get a reminder at least 15 days before renewal.

**Change card, get invoices or cancel**

Open **My plan → Manage billing**. You can also cancel by emailing routero.support@gmail.com from your account email. Cancellation takes effect at the end of the period you already paid for, and you keep access until then. Refunds follow the Refund & Cancellation Policy on the website.

**If a payment fails or you cancel**

After a 7-day grace period, the company becomes **read-only**: you can see and export everything, but not create new sales. Routero never deletes your data because of non-payment.

**Export or delete your company**

Export your data to CSV from Settings at any time. To delete the company and its data, the owner uses **Delete company** in Settings; **Delete my account** removes only your own access. Both ask you to type a confirmation. Deletion is permanent once the retention period in the Privacy Policy ends; export first.

## Troubleshooting and support

| Problem                                          | Try this                                                                                                                                             |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| I can't see a screen or button                   | Your profile doesn't include it, or the module is off. Ask your owner.                                                                               |
| A price is locked at the point of sale           | Your profile lacks **Change price at sale**. You can only type a price on a product that has no list price (and no special price for that customer). |
| My sales aren't showing in the office            | Check the sync status at the top. Connect to Wi-Fi or data and wait; don't sign out.                                                                 |
| The receipt won't print                          | Check the printer is on, charged and paired. Open Star PassPRNT once. Confirm the print method in Settings → Printer.                                |
| My printer isn't listed under System printer     | Bluetooth receipt printers usually need Star PassPRNT instead.                                                                                       |
| The confirmation or password email didn't arrive | Check spam, then request it again.                                                                                                                   |
| The app says read-only                           | The plan expired or was cancelled. The owner can pay from My plan in the web app.                                                                    |
| The screen text is too small or hard to read     | Settings → Accessibility: larger text, high contrast, bigger buttons.                                                                                |

**Contact support**

Email **routero.support@gmail.com** from your account email. Include your company name, the device (iPad, phone or web), and a screenshot if you can. Never send passwords or card numbers by email.

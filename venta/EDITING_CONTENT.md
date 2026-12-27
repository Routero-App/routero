# Editing content without changing the design

The website is generated from JSON records. You don't need to change the components in `src/site/` or the stylesheets to update a feature, question, guide, solution, screenshot or announcement.

## From GitHub's interface

1. Open [venta/content](https://github.com/VBonsai7/routero/tree/test/venta/content).
2. Go into the collection and open the record. Press the pencil to edit. For a new one, use **Add file → Create new file** and copy the structure of a record from that collection.
3. Change the `en` and `es` texts, the SEO titles/descriptions and the status. Keep the quoted keys and the JSON syntax. Each file is named exactly `<slug>.json`.
4. Save with **Commit directly to the `test` branch** (no pull request). The tests check translations, statuses, images, links and accessibility; Cloudflare publishes it on the `test` preview.
5. It is published when Matías moves `test` to `prod`. Don't edit `prod` directly.

## Which file to change

| Collection    | Example                                | Result                                                         |
| ------------- | -------------------------------------- | -------------------------------------------------------------- |
| Features      | `features/pos.json`                    | Product and the home page summary                              |
| Questions     | `questions/trial.json`                 | Frequently asked questions                                     |
| Screenshots   | `demos/pos.json`                       | Demo and the home gallery; `pos` also appears on the home page |
| Guides        | `guides/first-sale.json`               | Resources index and the guide's page                           |
| Solutions     | `solutions/food-and-beverage.json`     | Solutions index and its own page                               |
| Announcements | `announcements/editorial-example.json` | Resources, when a verified announcement is published           |

Each solution carries a `slip`: two or three lines of an example ticket (`left` and `right`, in both languages) with invented data whose amounts match the screenshots. The Spanish texts speak to the reader as "tú".

The home page features the `pay`, `del`, `pos` and `off` features, each under the question somebody asks (`ask.*` in `i18n/`). Other features still appear in Product. Slugs identify links: avoid changing a published one without a redirect reviewed by the technical team.

## Publishing, scheduling or withdrawing

- `draft`: the record is validated, but it doesn't appear publicly.
- `published`: it appears if it is within its dates.
- `archived`: it is withdrawn from the public pages.
- `publishAt` / `expiresAt`: optional, UTC in the format `2026-12-01T14:00:00Z`. The dates are evaluated when the site is built/published. For content to appear or disappear at an exact time, a new build has to be run; no automatic scheduled task has been created.
- `order`: a number to sort within the collection.

Example of a new announcement:

```json
{
  "slug": "nombre-de-la-novedad",
  "status": "draft",
  "order": 1,
  "title": { "en": "Verified update title", "es": "Título de la novedad verificada" },
  "summary": { "en": "Describe the verified change.", "es": "Describe el cambio verificado." },
  "seo": {
    "en": { "title": "Update | Routero", "description": "A short description of the update." },
    "es": { "title": "Novedad | Routero", "description": "Una descripción breve de la novedad." }
  },
  "publishAt": "",
  "expiresAt": ""
}
```

## Images, SEO and security

Screenshots use local paths from `venta/public/img/`, with the image and `alt` in both languages, width and height. Use only our own material or material with verified rights, and made-up data. The texts are treated as text, not as executable HTML.

The SEO fields of guides and solutions are used on their own pages. Features, questions and screenshots are reused inside shared pages. Canonical, equivalent languages, sitemap and versioned CSS are generated automatically.

Never paste visitors' emails, support requests, customer lists, passwords or cards into these records. They are editorial content that could be published. The forms prepare private emails and write no records here.

Prices are generated from the schema in `supabase/migrations/`: **don't edit `data/planes.json` by hand**. Don't publish legal changes, final prices or billing without the project's specific process.

Editing uses GitHub's existing permissions. It is not a CMS with per-folder permissions: someone with write access to the repository can change other files. The owner manages access and review.

## Optional local check

```text
cd venta && npm ci            # once: installs Next.js
npm run dev                   # preview (next dev) while you edit content/
node build.js --salida dist   # the whole site (next build + published folder)
node venta/tests/test_web_content.js
node venta/tests/test_site_cache.js
node venta/tests/e2e_sales_site.mts --capturas
```

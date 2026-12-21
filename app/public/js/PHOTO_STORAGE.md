# Routero's private photos

The photos chosen in Catalog are shrunk with the existing mechanism (300 px,
at most 60 KB). On save, they go into the in-memory queue together with the
operation. The queue uploads the file first and stores its reference before
calling the catalog RPC. If the network fails it retries with the same path on
the next send.

The private bucket `routero-fotos` separates the files by
`<company UUID>/<productos|variantes>/<entity UUID>/<op_id UUID>.<webp|jpeg|png>`.
The catalog table stores `foto: "storage:<path>"`, never the bytes or a signed
link that can expire. `routero_cambios_desde` sends that reference to the other
devices. The product's photo and each presentation's are synced
independently; removing a photo sends the empty string.

Active members read only their company's files. Uploading requires
`catalogo:editar`. There is no overwriting or deleting from the clients, even if
another bucket has a permissive policy. The server checks that each reference
belongs to the same company and entity and that the file already exists. The
bucket limits size and types; SVG is not allowed.

The authenticated download is kept only in memory, separated by company, user
and reference; on reload it is downloaded again (the app is online only:
nothing stays on the device). A change of account or company doesn't share that
copy. No public URLs are created. If a download fails the placeholder is kept
and it is tried again on paint or when the network comes back. The catalog never
waits for the download.

Photo storage (bucket, policies and validations) is in the "Photos (Storage)"
section of `supabase/migrations/20261125000500_routero_esquema.sql`
(originally migration `20261119000200_routero_fotos_storage`), only for Routero
on the test project. It runs no operations on any Supabase. The pilot's backend
and configuration are not changed.

The local package's photos are uploaded when their product/presentation is
saved in Routero. A company's catalog is never imported into another
automatically. There are no photos by link to another site (`fotoUrl` was
removed on 2026-12-20): the CSP only shows our own photos. Removing or replacing
a reference keeps the old object: a future administrative cleanup of orphan
files is needed, with a grace period for operations still queued, without
deleting references in use.

Validation (from the repository root): `node app/tests/run.js`, `node app/build.js`,
`supabase/tests/sql.sh` on a disposable PostgreSQL and `node app/tests/e2e_photo_storage.mts`.
The last test simulates Storage and two devices; the SQL test checks RLS and the
RPCs, it doesn't run the real Storage HTTP service. The final integration
against the test service is left for after the change is reviewed and pushed.

## Company logo (20261205000700)

The logo no longer travels as bytes inside `config.marca.logo`. It uses the same
private bucket `routero-fotos`, with the path `<company UUID>/logo/<uuid>.<webp|jpeg|png>`
(the name is a new UUID on each upload: nothing is overwritten or deleted).
`empresas.marca.logo` (and `config.marca.logo` on the device) stores
`"storage:<path>"` or the empty string; never bytes or links.

- Uploading requires `config:empresa` and the company's own prefix (a
  `storage.objects` policy through `foto_acceso_sin_plan`); it doesn't depend on
  the plan's `fotos` module, only on the company not being read-only. Reading:
  any active member.
- `routero_guardar_marca` (`guardar_marca`) accepts an empty `logo` or
  `storage:<this company>/logo/<uuid>.<ext>` with the object already uploaded;
  otherwise `22023` (another company, the photos folder, a data URL, an https
  link, a missing object). A logo path doesn't work as a product photo either
  (`validar_foto_fila` requires the table's folder).
- Client: `LP.marca.uploadChosenLogo(file)` shrinks the image (PNG/JPEG, 400 x 160 px
  max., ≤ 60 KB, the bucket's limit), uploads it and returns the reference (it is
  uploaded when chosen; a logo that is chosen and not saved is left orphaned,
  like a replaced photo). `LP.fotosStorage.cargarLogo(ref)` downloads it with the
  session into the same memory as the photos (per company, user and reference;
  on reload it is downloaded again). The header, previews and receipt read it
  from there (`logoEnMemoria`, synchronous). There are no public URLs and no copy
  on the device.
- Old path removed: neither `05-brand.js`, nor `receipt.js`, nor the wizard,
  Settings or Customize accept a logo as bytes or a link; `completeBrand`
  (01-store.js) empties it on load.
- Data migration: `20261205000700_routero_logo_storage.sql` sets to `''` (and
  turns off `logoEnRecibo`) every `empresas.marca.logo` that is not a reference
  to the company's own logo. There was no real data; whoever had a logo must
  choose it again.
- Tests: `supabase/tests/test_logo_storage.sql`, `app/tests/test_logo.js` and
  `app/tests/e2e_logo.mts` (group `completo`).

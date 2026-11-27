# Next.js migration (Nov 27, 2026)

`index.original.html` is the hand-written `app/index.html` as it was before the migration (commit `e3b43a5`). It is kept for
reference only: **it is not used by anything** and its relative paths (`js/…`, `css/…`) no longer resolve here.

The page now lives in `app/src/pages/_document.jsx` (head, script order in `app/src/shell/scripts.js`, exact markup in
`app/src/shell/marcado.js`). Edit those files, not this one.

Verified at migration time: the Next-rendered page (`app/out/index.html`) has the same elements, attributes and text as this file,
the splash/app/loading markup and the splash CSS are byte-identical, and the published site (`dist/sitio`) has the same 22 files
with every JS/CSS bundle byte-identical (only `index.html` whitespace between tags and the `sw.js` build hash differ).

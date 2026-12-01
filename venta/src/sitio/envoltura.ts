/* What React cannot write or cannot be told not to write, fixed around the markup of a page:
     - adds the doctype and Cloudflare's email_off comments (Cloudflare would otherwise rewrite every e-mail address of the page into a
       script-loaded, obfuscated link). These are the only markup kept as text in the source.
     - removes the <link rel="preload" as="image"> hints React 19 writes into <head> for the first <img> of a page (it has no option to
       turn them off, and the published pages have never had them).
   Plain TypeScript: build.js uses it too. */

/** React writes no doctype. */
const DOCTYPE = "<!doctype html>\n";
/** React writes no comments. Pages with <pre>/<textarea> (the forms) keep them when minified; the rest drop them (minificar.js). */
const EMAIL_OFF_ABRE = "<!--email_off-->";
const EMAIL_OFF_CIERRA = "<!--/email_off-->";

/** The image preload hints of React's "Float" feature, exactly as it writes them (text cannot contain a raw "<link"). */
const PRECARGA_DE_IMAGEN = /<link rel="preload" as="image"[^>]*\/>/g;

/** `html` is a rendered <html>…</html>: puts the doctype before it and the comments right inside <body>…</body>. */
export function completar(renderizado: string): string {
  const html = renderizado.replace(PRECARGA_DE_IMAGEN, "");
  const abre = /<body[^>]*>/.exec(html);
  const cierra = html.lastIndexOf("</body>");
  if (!abre || cierra < 0) throw new Error("La página no tiene <body>");
  const finAbre = abre.index + abre[0].length;
  return (
    DOCTYPE +
    html.slice(0, finAbre) +
    EMAIL_OFF_ABRE +
    html.slice(finAbre, cierra) +
    EMAIL_OFF_CIERRA +
    html.slice(cierra) +
    "\n"
  );
}

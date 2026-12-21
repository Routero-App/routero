/* Legal documents: the static page of each document (public/legal/<tipo>.html).
   Rendered strictly as static React/TSX at build time with zero client-side scripts or external resources. */
import { Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NOMBRES, TIPOS, type Bloque, type DocumentoLegal, type Linea } from "./documentos";

const ESTILO =
  "*{box-sizing:border-box}" +
  "body{margin:0;background:#F4F6F9;color:#0F1E33;font:16px/1.68 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased}" +
  ".lg-cab{position:sticky;top:0;z-index:10;background:rgba(15,30,51,0.96);backdrop-filter:blur(10px);border-bottom:1px solid rgba(255,255,255,0.08);padding:0 20px}" +
  ".lg-nav{max-width:56rem;margin:0 auto;display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-height:60px;padding:8px 0}" +
  ".lg-nav a{color:#CBD5E1;text-decoration:none;font-size:14px;font-weight:600;padding:8px 12px;border-radius:8px;min-height:40px;display:inline-flex;align-items:center;transition:background .15s,color .15s}" +
  ".lg-nav a:hover{background:rgba(255,255,255,0.09);color:#FFFFFF}" +
  ".lg-nav a.lg-marca{color:#FFFFFF;font-weight:800;letter-spacing:-0.02em;font-size:16px;margin-right:auto;padding-left:0}" +
  ".lg-nav a[aria-current='page']{background:rgba(240,122,42,0.18);color:#FFAE75;box-shadow:inset 0 0 0 1px rgba(240,122,42,0.4)}" +
  ".lg-env{max-width:56rem;margin:28px auto 48px;padding:0 20px}" +
  "main{background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;padding:36px 40px;box-shadow:0 1px 3px rgba(15,30,51,0.05),0 10px 28px rgba(15,30,51,0.04)}" +
  "h1{margin:0 0 18px;font-size:clamp(1.65rem,2.5vw,2.15rem);line-height:1.18;letter-spacing:-0.025em;color:#0F1E33;border-bottom:1px solid #E2E8F0;padding-bottom:16px}" +
  "h2{margin:28px 0 10px;font-size:1.22rem;line-height:1.3;letter-spacing:-0.015em;color:#0F1E33}" +
  "h3{margin:22px 0 8px;font-size:1.04rem;color:#1E3A5F}" +
  "p{margin:0 0 14px;color:#334155;overflow-wrap:anywhere}" +
  "ul{margin:0 0 14px;padding-left:1.4em;color:#334155}" +
  "li{margin:0 0 6px;overflow-wrap:anywhere}" +
  "strong{font-weight:700;color:#0F1E33}" +
  "a{color:#165C7D}" +
  "footer{margin-top:20px;padding:14px 18px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:12px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;color:#64748B;font-size:13px}" +
  "footer small{font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:12px;color:#475569;overflow-wrap:anywhere}" +
  "@media(max-width:640px){.lg-env{margin:16px auto 32px;padding:0 12px}main{padding:22px 18px;border-radius:12px}}";

function Text({ linea: line }: { linea: Linea }) {
  return (
    <>
      {line.map((s, i) =>
        s.formato === "negrita" ? (
          <strong key={i}>{s.texto}</strong>
        ) : s.formato === "cursiva" ? (
          <em key={i}>{s.texto}</em>
        ) : (
          s.texto
        )
      )}
    </>
  );
}

/** One block of the document, drawn as elements: the text is always a child text node, never markup. */
function BloqueLegal({ bloque: block }: { bloque: Bloque }) {
  if (block.tipo === "titulo") {
    const Level = ("h" + block.nivel) as "h1" | "h2" | "h3";
    return (
      <Level>
        <Text linea={block.linea} />
      </Level>
    );
  }
  if (block.tipo === "lista")
    return (
      <ul>
        {block.items.map((item, i) => (
          <li key={i}>
            <Text linea={item} />
          </li>
        ))}
      </ul>
    );
  return (
    <p>
      {block.lineas.map((line, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          <Text linea={line} />
        </Fragment>
      ))}
    </p>
  );
}

/** Navigation bar, card body, and document SHA-256 footer rendered cleanly via JSX. */
export function PaginaLegal({ doc, publicado: published }: { doc: DocumentoLegal; publicado: boolean }) {
  return (
    <html lang="es">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        {!published && <meta name="robots" content="noindex" />}
        <title>{"Routero · " + doc.titulo}</title>
        <style dangerouslySetInnerHTML={{ __html: ESTILO }} />
      </head>
      <body>
        <header className="lg-cab">
          <nav className="lg-nav" aria-label="Legal">
            <a className="lg-marca" href="../index.html">
              Routero
            </a>
            {TIPOS.map((type) => (
              <a key={type} href={type + ".html"} aria-current={doc.id.startsWith(type + "-") ? "page" : undefined}>
                {NOMBRES[type]}
              </a>
            ))}
          </nav>
        </header>
        <div className="lg-env">
          <main>
            {doc.bloques.map((block, i) => (
              <BloqueLegal key={i} bloque={block} />
            ))}
          </main>
          <footer>
            <small>{"Documento " + doc.id + " · SHA-256 " + doc.sha256}</small>
          </footer>
        </div>
      </body>
    </html>
  );
}

/** Complete static page markup. A draft (`publicado` false) asks search engines not to index it. */
export function paginaLegal(doc: DocumentoLegal, published: boolean): string {
  return "<!doctype html>\n" + renderToStaticMarkup(<PaginaLegal doc={doc} publicado={published} />) + "\n";
}

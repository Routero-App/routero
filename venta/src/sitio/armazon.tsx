/* The frame of every page: <html>, <head>, header and footer around the <main> that cuerpo.tsx writes.
   Without JavaScript in the browser: the CSP forbids scripts and everything works with links and <details>. */
import { ProveedorPagina, usarAyudas, usarPagina } from "./contexto.tsx";
import { Cuerpo } from "./cuerpo.tsx";
import { Correo, Telefono, WhatsApp } from "./piezas.tsx";
import { IDIOMAS, ruta } from "./textos.ts";
import type { Contexto, PaginaDef } from "./tipos.ts";

function Cabeza({ pagina }: { pagina: PaginaDef }) {
  const { ctx, ayudas, clave } = usarPagina();
  const { lang, t, base } = ayudas;
  const canon = base + ruta(lang, clave);
  return (
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{pagina.titulo}</title>
      <meta name="description" content={pagina.descripcion} />
      {pagina.noindex && <meta name="robots" content="noindex" />}
      <link rel="canonical" href={canon} />
      {IDIOMAS.map((l) => (
        <link key={l} rel="alternate" hrefLang={l} href={base + ruta(l, clave)} />
      ))}
      <link rel="alternate" hrefLang="x-default" href={base + ruta("en", clave)} />
      <meta property="og:type" content="website" />
      <meta property="og:site_name" content="Routero" />
      <meta property="og:title" content={pagina.titulo} />
      <meta property="og:description" content={pagina.descripcion} />
      <meta property="og:url" content={canon} />
      <meta property="og:locale" content={lang === "es" ? "es_US" : "en_US"} />
      <meta property="og:locale:alternate" content={lang === "es" ? "en_US" : "es_US"} />
      <meta property="og:image" content={base + "/img/og.png"} />
      <meta property="og:image:width" content="1200" />
      <meta property="og:image:height" content="630" />
      <meta property="og:image:alt" content={t("site.tagline")} />
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="theme-color" content="#174cdb" />
      <meta name="referrer" content="no-referrer" />
      <link rel="icon" href="/img/routero.svg" type="image/svg+xml" />
      <link rel="icon" href="/favicon.ico" sizes="48x48" />
      <link rel="apple-touch-icon" href="/img/apple-touch-icon.png" />
      <link
        rel="preload"
        href="/fonts/bricolage-grotesque-latin-wght-normal.woff2"
        as="font"
        type="font/woff2"
        crossOrigin=""
      />
      <link rel="stylesheet" href={ctx.cssHref} />
    </head>
  );
}

function Cabecera() {
  const { ayudas, clave } = usarPagina();
  const { lang, otro, t, urlEntrar, urlAlta } = ayudas;
  const enlace = (k: string, texto: string) => (
    <li>
      <a href={ayudas.ruta(k)} aria-current={k === clave ? "page" : undefined}>
        {texto}
      </a>
    </li>
  );
  return (
    <header className="cabecera">
      <div className="cabecera__in">
        <a className="marca" href={ayudas.ruta("home")} aria-label={t("nav.home")}>
          <img src="/img/routero.svg" alt="" width={36} height={36} />
          <span className="marca__texto">Routero</span>
        </a>
        <nav className="menu" aria-label={t("nav.label")}>
          <ul>
            {enlace("product", t("nav.product"))}
            {enlace("start", t("nav.start"))}
            {enlace("pricing", t("nav.pricing"))}
            {enlace("resources", t("nav.resources"))}
            <li className="menu__entrar">
              <a href={urlEntrar()} data-cta="signin">
                {t("nav.signin")}
              </a>
            </li>
          </ul>
        </nav>
        <div className="cabecera__acc">
          <a className="idioma" href={ruta(otro, clave)} hrefLang={otro} lang={otro} aria-label={t("lang.otherLabel")}>
            {t("lang.other")}
          </a>
          <a className="enlace-entrar" href={urlEntrar()} data-cta="signin">
            {t("nav.signin")}
          </a>
          <a className="boton boton--chico" href={urlAlta()} data-cta="trial">
            {t("nav.trial")}
          </a>
        </div>
      </div>
    </header>
  );
}

function Pie() {
  const { ayudas } = usarPagina();
  const { t, urlEntrar, urlBorrar } = ayudas;
  const r = ayudas.ruta;
  return (
    <footer className="pie">
      <div className="pie__in">
        <div className="pie__marca">
          <a className="marca marca--pie" href={r("home")}>
            <img src="/img/routero.svg" alt="" width={32} height={32} />
            <span className="marca__texto">Routero</span>
          </a>
          <p>{t("site.tagline")}</p>
        </div>
        <nav className="pie__col" aria-labelledby="pie-prod">
          <h2 id="pie-prod">{t("foot.product")}</h2>
          <ul>
            <li>
              <a href={r("home") + "#funciones"}>{t("nav.features")}</a>
            </li>
            <li>
              <a href={r("pricing")}>{t("nav.pricing")}</a>
            </li>
            <li>
              <a href={r("faq")}>{t("nav.faq")}</a>
            </li>
            <li>
              <a href={urlEntrar()} data-cta="signin">
                {t("nav.signin")}
              </a>
            </li>
          </ul>
        </nav>
        <nav className="pie__col" aria-labelledby="pie-emp">
          <h2 id="pie-emp">{t("foot.company")}</h2>
          <ul>
            <li>
              <a href={r("solutions")}>{t("nav.solutions")}</a>
            </li>
            <li>
              <a href={r("resources")}>{t("nav.resources")}</a>
            </li>
            <li>
              <a href={r("demo")}>{t("nav.demo")}</a>
            </li>
            <li>
              <a href={r("contact")}>{t("nav.contact")}</a>
            </li>
            <li>
              <Correo />
            </li>
            <li>
              <Telefono />
            </li>
            <li>
              <WhatsApp />
            </li>
          </ul>
        </nav>
        <nav className="pie__col" aria-labelledby="pie-leg">
          <h2 id="pie-leg">{t("foot.legal")}</h2>
          <ul>
            <li>
              <a href={r("terms")}>{t("foot.terms")}</a>
            </li>
            <li>
              <a href={r("privacy")}>{t("foot.privacy")}</a>
            </li>
            <li>
              <a href={r("refunds")}>{t("foot.refunds")}</a>
            </li>
            <li>
              <a href={r("cookies")}>{t("foot.cookies")}</a>
            </li>
            <li>
              <a href={urlBorrar()}>{t("foot.delete")}</a>
            </li>
          </ul>
        </nav>
        <p className="pie__nota">{t("foot.operator") + " " + t("foot.nocookies")}</p>
      </div>
    </footer>
  );
}

function Estructura({ pagina }: { pagina: PaginaDef }) {
  const { t } = usarAyudas();
  return (
    <html lang={pagina.lang}>
      <Cabeza pagina={pagina} />
      <body className={"pagina-" + pagina.clave}>
        <a className="saltar" href="#contenido">
          {t("skip")}
        </a>
        <Cabecera />
        <main id="contenido">
          <Cuerpo cuerpo={pagina.cuerpo} />
        </main>
        <Pie />
      </body>
    </html>
  );
}

/** The complete page: what Next's _document renders and what the build compares it with. */
export function Documento({ ctx, pagina }: { ctx: Contexto; pagina: PaginaDef }) {
  return (
    <ProveedorPagina ctx={ctx} lang={pagina.lang} clave={pagina.clave}>
      <Estructura pagina={pagina} />
    </ProveedorPagina>
  );
}

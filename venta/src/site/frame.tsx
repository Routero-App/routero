/* The frame of every page: <html>, <head>, header and footer around the <main> that body.tsx writes.
   Without JavaScript in the browser: the CSP forbids scripts and everything works with links and <details>. */
import { PageProvider, useHelpers, usePage } from "./context.tsx";
import { PageBody } from "./body.tsx";
import { Email, Phone, WhatsApp } from "./pieces.tsx";
import { LANGUAGES, routeFor } from "./texts.ts";
import type { PageContext, PageDef } from "./types.ts";

function Head({ pagina: page }: { pagina: PageDef }) {
  const { ctx, ayudas: hints, clave: key } = usePage();
  const { lang, t, base } = hints;
  const canon = base + routeFor(lang, key);
  return (
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{page.titulo}</title>
      <meta name="description" content={page.descripcion} />
      {page.noindex && <meta name="robots" content="noindex" />}
      <link rel="canonical" href={canon} />
      {LANGUAGES.map((l) => (
        <link key={l} rel="alternate" hrefLang={l} href={base + routeFor(l, key)} />
      ))}
      <link rel="alternate" hrefLang="x-default" href={base + routeFor("en", key)} />
      <meta property="og:type" content="website" />
      <meta property="og:site_name" content="Routero" />
      <meta property="og:title" content={page.titulo} />
      <meta property="og:description" content={page.descripcion} />
      <meta property="og:url" content={canon} />
      <meta property="og:locale" content={lang === "es" ? "es_US" : "en_US"} />
      <meta property="og:locale:alternate" content={lang === "es" ? "en_US" : "es_US"} />
      <meta property="og:image" content={base + "/img/og.png"} />
      <meta property="og:image:width" content="1200" />
      <meta property="og:image:height" content="630" />
      <meta property="og:image:alt" content={t("site.tagline")} />
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="theme-color" content="#12263F" />
      <meta name="referrer" content="no-referrer" />
      <link rel="icon" href="/img/routero-small.svg" type="image/svg+xml" />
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

function Header() {
  const { ayudas: hints, clave: key } = usePage();
  const { lang, otro: other, t, urlEntrar: signInUrl, urlAlta: signupUrl } = hints;
  const link = (k: string, text: string) => (
    <li>
      <a href={hints.ruta(k)} aria-current={k === key ? "page" : undefined}>
        {text}
      </a>
    </li>
  );
  return (
    <header className="cabecera">
      <div className="cabecera__in">
        <a className="marca" href={hints.ruta("home")} aria-label={t("nav.home")}>
          <img src="/img/routero-small.svg" alt="" width={36} height={36} />
          <span className="marca__texto">Routero</span>
        </a>
        <nav className="menu" aria-label={t("nav.label")}>
          <ul>
            <li className="menu__entrar">
              <a href={signInUrl()} data-cta="signin">
                {t("nav.signin")}
              </a>
            </li>
            {link("product", t("nav.product"))}
            {link("start", t("nav.start"))}
            {link("pricing", t("nav.pricing"))}
            {link("resources", t("nav.resources"))}
          </ul>
        </nav>
        <div className="cabecera__acc">
          <a
            className="idioma"
            href={routeFor(other, key)}
            hrefLang={other}
            lang={other}
            aria-label={t("lang.otherLabel")}
          >
            {t("lang.other")}
          </a>
          <a className="enlace-entrar" href={signInUrl()} data-cta="signin">
            {t("nav.signin")}
          </a>
          <a className="boton boton--chico" href={signupUrl()} data-cta="trial">
            {t("nav.trial")}
          </a>
        </div>
      </div>
    </header>
  );
}

function Footer() {
  const { ayudas: hints } = usePage();
  const { t, urlEntrar: signInUrl, urlBorrar: deleteUrl } = hints;
  const r = hints.ruta;
  return (
    <footer className="pie">
      <div className="pie__in">
        <div className="pie__marca">
          <a className="marca marca--pie" href={r("home")}>
            <img src="/img/routero-small.svg" alt="" width={32} height={32} />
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
              <a href={signInUrl()} data-cta="signin">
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
              <Email />
            </li>
            <li>
              <Phone />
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
              <a href={deleteUrl()}>{t("foot.delete")}</a>
            </li>
          </ul>
        </nav>
        <p className="pie__nota">{t("foot.operator") + " " + t("foot.nocookies")}</p>
      </div>
    </footer>
  );
}

function Estructura({ pagina: page }: { pagina: PageDef }) {
  const { t } = useHelpers();
  return (
    <html lang={page.lang}>
      <Head pagina={page} />
      <body className={"pagina-" + page.clave}>
        <a className="saltar" href="#contenido">
          {t("skip")}
        </a>
        <Header />
        <main id="contenido">
          <PageBody cuerpo={page.cuerpo} />
        </main>
        <Footer />
      </body>
    </html>
  );
}

/** The complete page: what Next's _document renders and what the build compares it with. */
export function SiteFrame({ ctx, pagina: page }: { ctx: PageContext; pagina: PageDef }) {
  return (
    <PageProvider ctx={ctx} lang={page.lang} clave={page.clave}>
      <Estructura pagina={page} />
    </PageProvider>
  );
}

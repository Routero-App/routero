/* Pieces several pages share: support e-mail link, call-to-action band, special offer, receipt illustration, screenshot. */
import { Fragment } from "react";
import type { ReactNode } from "react";
import { usePage } from "./context.tsx";
import { splitAt } from "./texts.ts";
import type { Demo } from "./types.ts";

/** <a href="mailto:SOPORTE">SOPORTE</a> (inside the Cloudflare email_off comments the page is wrapped in: wrapper.ts) */
export function Email() {
  const { config } = usePage().ayudas;
  return <a href={"mailto:" + config.SOPORTE}>{config.SOPORTE}</a>;
}

/** config.TELEFONO (+1XXXXXXXXXX) shown as (XXX) XXX-XXXX. */
function telefonoVisible(e164: string): string {
  const d = e164.replace(/^\+1/, "");
  if (!/^\d{10}$/.test(d)) throw new Error("venta/config.json TELEFONO must be +1 and 10 digits: " + e164);
  return "(" + d.slice(0, 3) + ") " + d.slice(3, 6) + "-" + d.slice(6);
}

/** Tap-to-call link to the support phone. */
export function Phone() {
  const { config } = usePage().ayudas;
  return <a href={"tel:" + config.TELEFONO}>{telefonoVisible(config.TELEFONO)}</a>;
}

/** Link that opens a WhatsApp chat with the support phone. */
export function WhatsApp() {
  const { config, t } = usePage().ayudas;
  return <a href={"https://wa.me/" + config.TELEFONO.replace(/^\+/, "")}>{t("contact.whatsapp")}</a>;
}

export function CtaBand() {
  const { t, urlProbar: tryUrl, ruta: route } = usePage().ayudas;
  return (
    <section className="banda" aria-labelledby="banda-h">
      <div className="envoltura banda__in">
        <div>
          <h2 id="banda-h">{t("cta.h")}</h2>
          <p>{t("cta.p")}</p>
        </div>
        <div className="acciones">
          <a className="boton" href={tryUrl()} data-cta="try">
            {t("hero.cta")}
          </a>
          <a className="boton boton--claro" href={route("pricing")}>
            {t("cta.more")}
          </a>
        </div>
      </div>
    </section>
  );
}

export function Offer() {
  const { t, urlAlta: signupUrl, ruta: route, config } = usePage().ayudas;
  return (
    <section className="seccion seccion--menta" aria-labelledby="oferta-h">
      <div className="envoltura">
        <div className="oferta">
          <div className="oferta__precio">
            <p className="oferta__marca">{t("offer.badge")}</p>
            <p className="oferta__antes">
              <span className="visualmente-oculto">{t("offer.wasSr") + " "}</span>
              <s>$99</s>
            </p>
            <p className="oferta__monto">$69</p>
            <p className="oferta__periodo">{t("price.month")}</p>
          </div>
          <div className="oferta__texto">
            <h2 id="oferta-h" className="titulo-seccion">
              {t("offer.h")}
            </h2>
            <p className="oferta__lead">{t("offer.p")}</p>
            <p className="oferta__cond">{t("offer.terms")}</p>
            <p className="oferta__nota">{t(config.pagosHabilitados ? "offer.manual" : "price.buy.p")}</p>
            <div className="acciones">
              <a className="boton" href={signupUrl()} data-cta="trial">
                {t("offer.cta")}
              </a>
              <a className="oferta__enlace" href={route("refunds")}>
                {t("offer.link")}
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Made-up receipt of the home page: decorative (aria-hidden), the figure itself is announced as an image. */
export function Receipt() {
  const { t } = usePage().ayudas;
  return (
    <figure className="recibo-bloque">
      <div className="ranura" aria-hidden="true"></div>
      <div className="recibo" role="img" aria-label={t("receipt.label")}>
        <div className="recibo__papel" aria-hidden="true">
          <p className="recibo__tienda">{t("receipt.store")}</p>
          <p className="recibo__centro">
            {t("receipt.title")}
            <br />
            {t("receipt.when")}
          </p>
          <hr className="recibo__linea" />
          <p>
            {t("receipt.customer")}
            <br />
            {t("receipt.address")}
          </p>
          <hr className="recibo__linea" />
          <p className="recibo__fila">
            <span>{t("receipt.l1")}</span>
            <span>$110.88</span>
          </p>
          <p className="recibo__fila">
            <span>{t("receipt.l2")}</span>
            <span>$205.92</span>
          </p>
          <p className="recibo__fila">
            <span>{t("receipt.l3")}</span>
            <span>$65.94</span>
          </p>
          <hr className="recibo__linea" />
          <p className="recibo__fila recibo__fila--total">
            <span>{t("receipt.total")}</span>
            <span>$382.74</span>
          </p>
          <p className="recibo__fila">
            <span>{t("receipt.paid")}</span>
            <span>$200.00</span>
          </p>
          <p className="recibo__fila">
            <span>{t("receipt.due")}</span>
            <span>$182.74</span>
          </p>
          <hr className="recibo__linea" />
          <svg className="recibo__firma" viewBox="0 0 220 56" width="220" height="56" focusable="false">
            <path
              d="M6 40c14-30 22-34 24-24s-14 30-2 28 18-24 26-26c6-1-4 22 6 22s14-16 22-18c6-1 0 14 8 14s20-16 30-16c8 0 0 12 10 12 12 0 24-8 36-10"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <p className="recibo__centro">
            {t("receipt.signed")}
            <br />
            {t("receipt.thanks")}
          </p>
        </div>
      </div>
      <figcaption className="recibo__pie">{t("receipt.caption")}</figcaption>
    </figure>
  );
}

/** The handwritten note the list replaces: the same made-up customers as the collections screenshot beside it (herramientas/screenshots.mts). */
export function PaperNote() {
  const { t } = usePage().ayudas;
  return (
    <div className="nota-papel a-mano" role="img" aria-label={t("paper.label")}>
      <div aria-hidden="true">
        <p>{t("paper.l1")}</p>
        <p>
          <WithNodes texto={t("paper.l2")} nodos={[["wrong", <s>1,000</s>]]} />
        </p>
        <p>{t("paper.l3")}</p>
        <p>{t("paper.l4")}</p>
      </div>
    </div>
  );
}

/** Width in pixels of the small AVIF of the wide screenshots: one phone screen (up to 3 pixels per point). herramientas/screenshots.mts makes it. */
export const SMALL_WIDTH = 1080;

/**
 * A screenshot's image: AVIF in two widths, and the WebP for browsers without AVIF. `sizes` is how wide the page shows it. `phoneCrop`: phones
 * get their own file: the part the hero shows there, or the list as a phone shows it. `main`: the first image of the page, which is never deferred.
 */
export function DemoImage({
  demo,
  sizes,
  className,
  main = false,
  phoneCrop = false,
}: {
  demo: Demo;
  sizes: string;
  className?: string;
  main?: boolean;
  phoneCrop?: boolean;
}) {
  const { lang } = usePage().ayudas;
  const webp = demo.image[lang];
  const file = webp.replace(/\.webp$/, "");
  const full = `${file}.avif ${demo.width}w`;
  return (
    <picture>
      {phoneCrop && <source type="image/avif" media="(max-width: 39.99rem)" srcSet={`${file}-phone.avif`} />}
      <source
        type="image/avif"
        srcSet={demo.width > SMALL_WIDTH ? `${file}-${SMALL_WIDTH}.avif ${SMALL_WIDTH}w, ${full}` : full}
        sizes={sizes}
      />
      <img
        className={className}
        src={webp}
        width={demo.width}
        height={demo.height}
        alt={demo.alt[lang]}
        decoding={main ? undefined : "async"}
        loading={main ? undefined : "lazy"}
        fetchPriority={main ? "high" : undefined}
      />
    </picture>
  );
}

/** A screenshot of the demos collection (nothing when the record is not published). `slug` is the record's slug. */
export function Screenshot({
  slug,
  clase: className,
  sizes,
  phoneCrop,
}: {
  slug: string;
  clase: string;
  sizes: string;
  phoneCrop?: boolean;
}) {
  const { ctx, ayudas: hints } = usePage();
  const r = ctx.contenido.demos.find((d) => d.slug === slug);
  if (!r) return null;
  const { lang } = hints;
  return (
    <figure className={"captura " + className}>
      <DemoImage demo={r} sizes={sizes} phoneCrop={phoneCrop} />
      <figcaption>{r.title[lang]}</figcaption>
    </figure>
  );
}

/**
 * Writes a text that has {markers} in it, putting a node in place of the first occurrence of each marker (in the order given).
 * A marker the text does not have is skipped. This is how the links inside FAQ answers and the contact text are made.
 */
export function WithNodes({
  texto: text,
  nodos: nodes,
}: {
  texto: string;
  nodos: Array<[marca: string, nodo: ReactNode]>;
}) {
  let parts: ReactNode[] = [text];
  for (const [brand, node] of nodes) {
    const i = parts.findIndex((p) => typeof p === "string" && splitAt(p, brand) !== null);
    if (i < 0) continue;
    const [before, after] = splitAt(parts[i] as string, brand)!;
    parts = [...parts.slice(0, i), before, node, after, ...parts.slice(i + 1)];
  }
  return (
    <>
      {parts.map((p, i) => (
        <Fragment key={i}>{p}</Fragment>
      ))}
    </>
  );
}

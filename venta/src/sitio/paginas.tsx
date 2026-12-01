/* The pages of the site that are written here: home, pricing, FAQ, legal documents and "not found".
   (The pages of the collections, the demo and the forms are in experiencia.tsx.) Each component writes the content of <main>. */
import { Fragment } from "react";
import { usarPagina } from "./contexto.tsx";
import { BandaCTA, Captura, ConNodos, Correo, Oferta, Recibo } from "./piezas.tsx";
import { dinero, ruta as rutaDe } from "./textos.ts";
import type { Bloque, ClaveLegal, DocumentoLegal, IdPlan, Inline } from "./tipos.ts";

const ORDEN_MODULOS = [
  "inventario",
  "bloquearSinExistencias",
  "entregas",
  "cobros",
  "impuestos",
  "pedidoMinimo",
  "preciosCliente",
  "cotizaciones",
  "impresion",
  "fotos",
  "zonas",
  "camiones",
  "reportes",
  "importar",
];

const ICONOS_CAPACIDAD: Record<string, string> = { pos: "▦", del: "✓", pay: "$", off: "⇄" };

export function Home() {
  const { ctx, ayudas } = usarPagina();
  const { lang, t, urlAlta, ruta } = ayudas;
  const feats = ctx.contenido.features.filter((r) => ["pos", "del", "pay", "off"].includes(r.slug));
  const portada = ctx.contenido.demos.find((r) => r.slug === "pos");
  return (
    <>
      <section className="heroe">
        <div className="envoltura heroe__in">
          <div className="heroe__texto">
            <h1>
              <span className="heroe__l">{t("hero.h1a")}</span> <span className="heroe__l">{t("hero.h1b")}</span>
            </h1>
            <p className="heroe__sub">{t("hero.sub")}</p>
            <div className="acciones">
              <a className="boton boton--grande" href={urlAlta()} data-cta="trial">
                {t("hero.cta")}
              </a>
              <a className="boton boton--grande boton--fantasma" href={ruta("demo")}>
                {t("hero.how")}
              </a>
            </div>
            <p className="heroe__nota">{t("hero.note")}</p>
          </div>
          <div className="heroe__visual">
            {portada && (
              <div className="producto">
                <div className="producto__barra">
                  <span className="producto__puntos" aria-hidden="true">
                    <i></i>
                    <i></i>
                    <i></i>
                  </span>
                  <span>{"Routero / " + t("nav.features")}</span>
                  <span className="producto__estado">{t("hero.offline")}</span>
                </div>
                <img
                  className="producto__pantalla"
                  src={portada.image[lang]}
                  width={portada.width}
                  height={portada.height}
                  fetchPriority="high"
                  alt={portada.alt[lang]}
                />
              </div>
            )}
            <div className="heroe__recibo">
              <Recibo />
            </div>
          </div>
        </div>
      </section>
      <Oferta />
      <div className="capacidades">
        <ul className="envoltura capacidades__in">
          {["pos", "del", "pay", "off"].map((k) => (
            <li key={k}>
              <span className="capacidad__icono" aria-hidden="true">
                {ICONOS_CAPACIDAD[k]}
              </span>
              {t("feat." + k + ".h")}
            </li>
          ))}
        </ul>
      </div>
      <section className="seccion seccion--tras-recibo" id="como" aria-labelledby="como-h">
        <div className="envoltura">
          <h2 id="como-h" className="titulo-seccion">
            {t("how.h")}
          </h2>
          <ol className="pasos">
            {[1, 2, 3].map((n) => (
              <li key={n} className="paso">
                <span className="paso__n" aria-hidden="true">
                  {n}
                </span>
                <h3>{t("how.s" + n + ".h")}</h3>
                <p>{t("how.s" + n + ".p")}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <section className="seccion seccion--menta" id="funciones" aria-labelledby="fun-h">
        <div className="envoltura funciones">
          <div className="funciones__intro">
            <h2 id="fun-h" className="titulo-seccion">
              {t("feat.h")}
            </h2>
            <p>{t("feat.p")}</p>
          </div>
          <dl className="lista-func">
            {feats.map((r) => (
              <div key={r.slug}>
                <dt>{r.title[lang]}</dt>
                <dd>{r.summary[lang]}</dd>
              </div>
            ))}
          </dl>
          <p className="funciones__mas">
            <a href={ruta("product")}>{t("nav.allFeatures")}</a>
          </p>
        </div>
      </section>
      <section className="seccion" aria-labelledby="cap-h">
        <div className="envoltura">
          <h2 id="cap-h" className="titulo-seccion">
            {t("shots.h")}
          </h2>
          <p className="intro">{t("shots.p")}</p>
          <div className="galeria">
            <Captura slug="pos" clase="captura--pos" />
            <Captura slug="driver" clase="captura--movil" />
            <Captura slug="deliveries" clase="captura--med" />
            <Captura slug="payments" clase="captura--med" />
          </div>
        </div>
      </section>
      <BandaCTA />
    </>
  );
}

const NOMBRE_LARGO: Record<IdPlan, string> = {
  esencial: "essential",
  distribucion: "distribution",
  business: "business",
};

function SiNo({ si }: { si: boolean }) {
  const { t } = usarPagina().ayudas;
  if (si)
    return (
      <>
        <svg className="marca-si" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
          <path
            d="M3 8.5l3.2 3.2L13 4.6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="visualmente-oculto">{t("price.cmp.yes")}</span>
      </>
    );
  return (
    <>
      <span aria-hidden="true" className="marca-no">
        –
      </span>
      <span className="visualmente-oculto">{t("price.cmp.no")}</span>
    </>
  );
}

export function Precios() {
  const { ctx, ayudas } = usarPagina();
  const { config, t, urlAlta, urlCompra } = ayudas;
  const { planes } = ctx;
  const P = planes.planes;
  return (
    <>
      <section className="seccion seccion--cabecera">
        <div className="envoltura">
          <h1 className="titulo-pagina">{t("price.h")}</h1>
          <p className="intro">{t("price.p")}</p>
          {!planes.definitivo && (
            <div className="aviso" role="note">
              <strong>{t("price.notice.h") + "."}</strong>
              {" " + t("price.notice.p")}
            </div>
          )}
          <ul className="planes">
            {P.map((p) => {
              const destacado = p.id === "distribucion";
              return (
                <li key={p.id} className={"plan" + (destacado ? " plan--destacado" : "")}>
                  <h3 className="plan__nombre" id={"plan-" + p.id}>
                    {p.nombre}
                  </h3>
                  {destacado && <p className="plan__marca">{t("price.same")}</p>}
                  <p className="plan__desc">{t("price." + NOMBRE_LARGO[p.id] + ".p")}</p>
                  <p className="plan__precio">
                    <span className="plan__monto">{dinero(p.mensual_centavos)}</span>{" "}
                    <span className="plan__unidad">{"USD " + t("price.month")}</span>
                  </p>
                  <ul className="plan__lista">
                    <li>{t("price.upto", { n: p.usuarios })}</li>
                    {p.anual_centavos ? <li>{t("price.yearly", { amount: dinero(p.anual_centavos) })}</li> : null}
                    {p.persona_extra_centavos ? (
                      <li>{t("price.extra", { amount: dinero(p.persona_extra_centavos) })}</li>
                    ) : null}
                    {p.asistencia_centavos ? (
                      <li>{t("price.setup", { amount: dinero(p.asistencia_centavos) })}</li>
                    ) : null}
                    <li>{t("price.grace", { n: p.gracia_dias })}</li>
                    {p.soporte_prioritario ? <li>{t("price.priority")}</li> : null}
                  </ul>
                  <a
                    className={"boton " + (destacado ? "" : "boton--claro ") + "plan__cta"}
                    href={urlAlta()}
                    data-cta="trial"
                    aria-describedby={"plan-" + p.id}
                  >
                    {t("price.cta")}
                  </a>
                  {destacado && (
                    <div className="plan__oferta">
                      <p>
                        <strong>{t("offer.h")}</strong>
                        <br />
                        {t("offer.badge")}
                      </p>
                      <a className="boton boton--claro" href="#oferta-h">
                        {t("offer.see")}
                      </a>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="nota">{t("price.tax")}</p>
        </div>
      </section>
      <Oferta />
      <section className="seccion seccion--menta" aria-labelledby="cmp-h">
        <div className="envoltura">
          <h2 id="cmp-h" className="titulo-seccion">
            {t("price.cmp.h")}
          </h2>
          <div className="tabla-caja" tabIndex={0} role="region" aria-labelledby="cmp-h">
            <table className="tabla">
              <caption className="visualmente-oculto">{t("price.cmp.cap")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("price.cmp.feature")}</th>
                  {P.map((p) => (
                    <th key={p.id} scope="col">
                      {p.nombre}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">{t("price.cmp.people")}</th>
                  {P.map((p) => (
                    <td key={p.id}>{p.usuarios}</td>
                  ))}
                </tr>
                {ORDEN_MODULOS.filter((m) => P.some((p) => p.modulos.includes(m))).map((m) => (
                  <tr key={m}>
                    <th scope="row">{t("mod." + m)}</th>
                    {P.map((p) => (
                      <td key={p.id}>
                        <SiNo si={p.modulos.includes(m)} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
      <section className="seccion" aria-labelledby="buy-h">
        <div className="envoltura dos-col">
          <div>
            <h2 id="buy-h" className="titulo-seccion">
              {t("price.buy.h")}
            </h2>
            <p>{t(config.pagosHabilitados ? "price.buy.p.online" : "price.buy.p")}</p>
            <p>
              <a className="boton" href={urlCompra()} data-cta="buy">
                {t("price.buy.cta")}
              </a>
            </p>
          </div>
          <div>
            <h2 className="titulo-seccion">{t("price.read.h")}</h2>
            <p>{t("price.read.p")}</p>
          </div>
        </div>
      </section>
      <BandaCTA />
    </>
  );
}

export function Faq() {
  const { ctx, ayudas } = usarPagina();
  const { config, lang, t, ruta } = ayudas;
  const enlace = (clave: string) => <a href={ruta(clave)}>{t("legal." + clave + ".title")}</a>;
  return (
    <>
      <section className="seccion seccion--cabecera">
        <div className="envoltura envoltura--estrecha">
          <h1 className="titulo-pagina">{t("faq.h")}</h1>
          <p className="intro">
            <ConNodos texto={t("faq.p")} nodos={[["support", <Correo />]]} />
          </p>
          <div className="preguntas">
            {ctx.contenido.questions.map((r) => (
              <details key={r.slug} className="pregunta">
                <summary>{r.title[lang]}</summary>
                <p>
                  {/* With online payments on, the payment answer comes from the dictionary (faq.pay.online); off, from the content record. */}
                  <ConNodos
                    texto={r.slug === "pay" && config.pagosHabilitados ? t("faq.pay.online") : r.summary[lang]}
                    nodos={[
                      ["privacy", enlace("privacy")],
                      ["cookies", enlace("cookies")],
                      ["refunds", enlace("refunds")],
                    ]}
                  />
                </p>
              </details>
            ))}
          </div>
        </div>
      </section>
      <BandaCTA />
    </>
  );
}

/* ---------- legal documents ---------- */

/** The "[PENDIENTE: key]" placeholders of a document, written as the site's own "pending" text. */
function conPendiente(texto: string, pendiente: string): string {
  return texto.replace(/\[PENDIENTE: [^\]]*\]/g, () => pendiente);
}

function TextoLegal({ texto, pendiente }: { texto: Inline[]; pendiente: string }) {
  return (
    <>
      {texto.map((n, i) =>
        typeof n === "string" ? (
          <Fragment key={i}>{conPendiente(n, pendiente)}</Fragment>
        ) : n.tipo === "fuerte" ? (
          <strong key={i}>
            <TextoLegal texto={n.hijos} pendiente={pendiente} />
          </strong>
        ) : (
          <em key={i}>
            <TextoLegal texto={n.hijos} pendiente={pendiente} />
          </em>
        )
      )}
    </>
  );
}

function BloqueLegal({ bloque, pendiente }: { bloque: Bloque; pendiente: string }) {
  switch (bloque.tipo) {
    case "titulo":
      return (
        <h2>
          <TextoLegal texto={bloque.contenido} pendiente={pendiente} />
        </h2>
      );
    case "parrafo":
      return (
        <p>
          <TextoLegal texto={bloque.contenido} pendiente={pendiente} />
        </p>
      );
    case "lista":
      return (
        <ul>
          {bloque.items.map((item, i) => (
            <li key={i}>
              <TextoLegal texto={item} pendiente={pendiente} />
            </li>
          ))}
        </ul>
      );
  }
}

export function Legal({ clave, documento }: { clave: ClaveLegal; documento: DocumentoLegal }) {
  const { ctx, ayudas } = usarPagina();
  const { lang, otro, t } = ayudas;
  const pendiente = t("legal.pending");
  return (
    <article className="seccion seccion--cabecera">
      <div className="envoltura envoltura--legal">
        <h1 className="titulo-pagina">{documento.titulo[lang]}</h1>
        <p className="meta-legal">
          {t("legal.version") +
            ": " +
            documento.version +
            ". " +
            t("legal.effective") +
            ": " +
            (documento.vigencia || t("legal.pending")) +
            "."}
        </p>
        {!ctx.legalConfig.publicado && (
          <div className="aviso" role="note">
            <strong>{t("legal.draft.h") + "."}</strong>
            {" " + t("legal.draft.p")}
          </div>
        )}
        <p>
          <a href={rutaDe(otro, clave)} lang={otro} hrefLang={otro}>
            {t("legal.other")}
          </a>
        </p>
        <div className="legal">
          {documento.secciones[lang].map((b, i) => (
            <BloqueLegal key={i} bloque={b} pendiente={pendiente} />
          ))}
        </div>
      </div>
    </article>
  );
}

export function NoEncontrada() {
  const { t, ruta } = usarPagina().ayudas;
  return (
    <section className="seccion seccion--cabecera">
      <div className="envoltura envoltura--estrecha">
        <h1 className="titulo-pagina">{t("notfound.h")}</h1>
        <p>{t("notfound.p")}</p>
        <p>
          <a className="boton" href={ruta("home")}>
            {t("notfound.home")}
          </a>{" "}
          <a className="boton boton--claro" href={ruta("pricing")}>
            {t("nav.pricing")}
          </a>
        </p>
      </div>
    </section>
  );
}

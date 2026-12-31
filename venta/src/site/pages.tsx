/* The pages of the site that are written here: home, pricing, FAQ, legal documents and "not found".
   (The pages of the collections, the demo and the forms are in experience.tsx.) Each component writes the content of <main>. */
import { Fragment } from "react";
import { usePage } from "./context.tsx";
import { CtaBand, DemoImage, Screenshot, WithNodes, Email, Offer, PaperNote, Receipt } from "./pieces.tsx";
import { money, routeFor as rutaDe } from "./texts.ts";
import type { Block, LegalKey, LegalDocument, PlanId, Inline } from "./types.ts";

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

/** The home page's features, in the order somebody asks about them. */
const ASKED = ["pay", "del", "pos", "off"];

export function Home() {
  const { ctx, ayudas: hints } = usePage();
  const { lang, t, urlProbar: tryUrl, ruta: route } = hints;
  const feats = ASKED.flatMap((slug) => ctx.contenido.features.filter((r) => r.slug === slug));
  const cover = ctx.contenido.demos.find((r) => r.slug === "pos");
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
              <a className="boton boton--grande" href={tryUrl()} data-cta="try">
                {t("hero.cta")}
              </a>
              <a className="boton boton--grande boton--fantasma" href={route("demo")}>
                {t("hero.how")}
              </a>
            </div>
            <p className="heroe__nota">{t("hero.note")}</p>
          </div>
          <div className="heroe__visual">
            {cover && (
              <div className="producto">
                <DemoImage
                  demo={cover}
                  className="producto__pantalla"
                  main
                  phoneCrop
                  sizes="(min-width: 64rem) 60vw, 90vw"
                />
              </div>
            )}
            <div className="heroe__recibo">
              <Receipt />
            </div>
          </div>
        </div>
      </section>
      <section className="seccion" id="como" aria-labelledby="como-h">
        <div className="envoltura">
          <h2 id="como-h" className="titulo-seccion">
            {t("day.h")}
          </h2>
          <p className="intro">{t("day.p")}</p>
          <ol className="pasos">
            {[1, 2, 3].map((n) => (
              <li key={n} className="paso">
                <span className="paso__n" aria-hidden="true">
                  {n}
                </span>
                <h3>{t("day.s" + n + ".h")}</h3>
                <p>{t("day.s" + n + ".p")}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <section className="seccion seccion--menta" aria-labelledby="papel-h">
        <div className="envoltura papel">
          <div>
            <h2 id="papel-h" className="titulo-seccion">
              {t("paper.h")}
            </h2>
            <p className="intro">{t("paper.p")}</p>
            <PaperNote />
          </div>
          <Screenshot slug="payments" clase="captura--lista" phoneCrop sizes="(min-width: 64rem) 40rem, 82vw" />
        </div>
      </section>
      <section className="seccion" id="funciones" aria-labelledby="fun-h">
        <div className="envoltura">
          <h2 id="fun-h" className="titulo-seccion">
            {t("feat.h")}
          </h2>
          <dl className="preguntan">
            {feats.map((r) => (
              <div key={r.slug}>
                <dt>{t("ask." + r.slug)}</dt>
                <dd>
                  <strong>{t("ans." + r.slug)}</strong>
                  <b>{r.title[lang] + "."}</b>
                  {" " + r.summary[lang]}
                </dd>
              </div>
            ))}
          </dl>
          <p className="funciones__nota">{t("feat.p")}</p>
          <p className="funciones__mas">
            <a href={route("product")}>{t("nav.allFeatures")}</a>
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
            <Screenshot slug="pos" clase="captura--pos" phoneCrop sizes="(min-width: 64rem) 52rem, 82vw" />
            <Screenshot slug="driver" clase="captura--movil" sizes="17rem" />
            <Screenshot slug="deliveries" clase="captura--ancha" phoneCrop sizes="(min-width: 64rem) 68rem, 82vw" />
          </div>
        </div>
      </section>
      <section className="historia" aria-labelledby="historia-h">
        <div className="envoltura historia__in">
          <h2 id="historia-h" className="titulo-seccion">
            {t("why.h")}
          </h2>
          <div className="historia__texto">
            <p>{t("why.p1")}</p>
            <p>{t("why.p2")}</p>
            <p className="historia__firma">
              <span className="a-mano">{t("why.name")}</span>
              {t("why.place")}
            </p>
          </div>
        </div>
      </section>
      <Offer />
      <CtaBand />
    </>
  );
}

const LONG_NAME: Record<PlanId, string> = {
  esencial: "essential",
  distribucion: "distribution",
  business: "business",
};

function SiNo({ si: yes }: { si: boolean }) {
  const { t } = usePage().ayudas;
  if (yes)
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
      <span className="marca-no">{t("price.cmp.no")}</span>
    </>
  );
}

export function Pricing() {
  const { ctx, ayudas: hints } = usePage();
  const { config, t, urlAlta: signupUrl, urlCompra: purchaseUrl } = hints;
  const { planes: plans } = ctx;
  const P = plans.planes;
  return (
    <>
      <section className="seccion seccion--cabecera">
        <div className="envoltura">
          <h1 className="titulo-pagina">{t("price.h")}</h1>
          <p className="intro">{t("price.p")}</p>
          {!plans.definitivo && (
            <div className="aviso" role="note">
              <strong>{t("price.notice.h") + "."}</strong>
              {" " + t("price.notice.p")}
            </div>
          )}
          <ul className="planes">
            {P.map((p) => {
              const featured = p.id === "distribucion";
              return (
                <li key={p.id} className={"plan" + (featured ? " plan--destacado" : "")}>
                  <h3 className="plan__nombre" id={"plan-" + p.id}>
                    {p.nombre}
                  </h3>
                  {featured && <p className="plan__marca">{t("price.same")}</p>}
                  <p className="plan__desc">{t("price." + LONG_NAME[p.id] + ".p")}</p>
                  <p className="plan__precio">
                    <span className="plan__monto">{money(p.mensual_centavos)}</span>{" "}
                    <span className="plan__unidad">{t("price.month")}</span>
                  </p>
                  <ul className="plan__lista">
                    <li>{t("price.upto", { n: p.usuarios })}</li>
                    {p.anual_centavos ? <li>{t("price.yearly", { amount: money(p.anual_centavos) })}</li> : null}
                    {p.persona_extra_centavos ? (
                      <li>{t("price.extra", { amount: money(p.persona_extra_centavos) })}</li>
                    ) : null}
                    {p.asistencia_centavos ? (
                      <li>{t("price.setup", { amount: money(p.asistencia_centavos) })}</li>
                    ) : null}
                    <li>{t("price.grace", { n: p.gracia_dias })}</li>
                    {p.soporte_prioritario ? <li>{t("price.priority")}</li> : null}
                  </ul>
                  <a
                    className={"boton " + (featured ? "" : "boton--claro ") + "plan__cta"}
                    href={signupUrl()}
                    data-cta="trial"
                    aria-describedby={"plan-" + p.id}
                  >
                    {t("price.cta")}
                  </a>
                  {featured && (
                    <div className="plan__oferta">
                      <p>
                        <strong>{t("offer.h")}</strong>
                        <br />
                        {t("offer.badge")}
                      </p>
                      <a className="boton boton--claro" href={signupUrl()} data-cta="trial">
                        {t("offer.see")}
                      </a>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="nota">{t("price.trial.note")}</p>
          <p className="nota">{t("price.tax")}</p>
        </div>
      </section>
      <Offer />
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
              <a className="boton" href={purchaseUrl()} data-cta="buy">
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
      <CtaBand />
    </>
  );
}

export function Faq() {
  const { ctx, ayudas: hints } = usePage();
  const { config, lang, t, ruta: route } = hints;
  const link = (key: string) => <a href={route(key)}>{t("legal." + key + ".title")}</a>;
  const { questions } = ctx.contenido;
  const plan = (id: string) => ctx.planes.planes.find((p) => p.id === id)!;
  const [small, full] = [plan("esencial"), plan("distribucion")];
  const figures: Array<[string, string]> = [
    ["{small}", money(small.mensual_centavos)],
    ["{people}", String(small.usuarios)],
    ["{full}", money(full.mensual_centavos)],
    ["{more}", String(full.usuarios)],
  ];
  const written = (text: string) => figures.reduce((s, [mark, value]) => s.replace(mark, value), text);
  return (
    <>
      <section className="seccion seccion--cabecera">
        <div className="envoltura envoltura--estrecha">
          <h1 className="titulo-pagina">{t("faq.h")}</h1>
          <p className="intro">
            <WithNodes texto={t("faq.p")} nodos={[["support", <Email />]]} />
          </p>
          {(["money", "route", "start"] as const).map((group) => (
            <section key={group} aria-labelledby={"faq-" + group}>
              <h2 id={"faq-" + group} className="preguntas__grupo">
                {t("faq." + group)}
              </h2>
              <dl className="preguntan preguntan--clara">
                {questions
                  .filter((r) => r.group === group)
                  .map((r) => (
                    <div key={r.slug} id={r.slug}>
                      <dt>{r.title[lang]}</dt>
                      <dd>
                        <strong>{written(r.answer![lang])}</strong>
                        {written(r.summary[lang])}
                      </dd>
                    </div>
                  ))}
              </dl>
            </section>
          ))}
          <h2 className="preguntas__grupo">{t("faq.more")}</h2>
          <div className="preguntas">
            {questions
              .filter((r) => !r.group)
              .map((r) => (
                <details key={r.slug} className="pregunta">
                  <summary>{r.title[lang]}</summary>
                  <p>
                    {/* With online payments on, the payment answer comes from the dictionary (faq.pay.online); off, from the content record. */}
                    <WithNodes
                      texto={r.slug === "pay" && config.pagosHabilitados ? t("faq.pay.online") : r.summary[lang]}
                      nodos={[
                        ["privacy", link("privacy")],
                        ["cookies", link("cookies")],
                        ["refunds", link("refunds")],
                      ]}
                    />
                  </p>
                </details>
              ))}
          </div>
        </div>
      </section>
      <CtaBand />
    </>
  );
}

/* ---------- legal documents ---------- */

/** The "[PENDIENTE: key]" placeholders of a document, written as the site's own "pending" text. */
function withPending(text: string, pending: string): string {
  return text.replace(/\[PENDIENTE: [^\]]*\]/g, () => pending);
}

function LegalText({ texto: text, pendiente: pending }: { texto: Inline[]; pendiente: string }) {
  return (
    <>
      {text.map((n, i) =>
        typeof n === "string" ? (
          <Fragment key={i}>{withPending(n, pending)}</Fragment>
        ) : n.tipo === "fuerte" ? (
          <strong key={i}>
            <LegalText texto={n.hijos} pendiente={pending} />
          </strong>
        ) : (
          <em key={i}>
            <LegalText texto={n.hijos} pendiente={pending} />
          </em>
        )
      )}
    </>
  );
}

function BloqueLegal({ bloque: block, pendiente: pending }: { bloque: Block; pendiente: string }) {
  switch (block.tipo) {
    case "titulo":
      return (
        <h2>
          <LegalText texto={block.contenido} pendiente={pending} />
        </h2>
      );
    case "parrafo":
      return (
        <p>
          <LegalText texto={block.contenido} pendiente={pending} />
        </p>
      );
    case "lista":
      return (
        <ul>
          {block.items.map((item, i) => (
            <li key={i}>
              <LegalText texto={item} pendiente={pending} />
            </li>
          ))}
        </ul>
      );
  }
}

export function Legal({ clave: key, documento: doc }: { clave: LegalKey; documento: LegalDocument }) {
  const { ctx, ayudas: hints } = usePage();
  const { lang, otro: other, t } = hints;
  const pending = t("legal.pending");
  return (
    <article className="seccion seccion--cabecera">
      <div className="envoltura envoltura--legal">
        <h1 className="titulo-pagina">{doc.titulo[lang]}</h1>
        <p className="meta-legal">
          {t("legal.version") +
            ": " +
            doc.version +
            ". " +
            t("legal.effective") +
            ": " +
            (doc.vigencia || t("legal.pending")) +
            "."}
        </p>
        {!ctx.legalConfig.publicado && (
          <div className="aviso" role="note">
            <strong>{t("legal.draft.h") + "."}</strong>
            {" " + t("legal.draft.p")}
          </div>
        )}
        <p>
          <a href={rutaDe(other, key)} lang={other} hrefLang={other}>
            {t("legal.other")}
          </a>
        </p>
        <div className="legal">
          {doc.secciones[lang].map((b, i) => (
            <BloqueLegal key={i} bloque={b} pendiente={pending} />
          ))}
        </div>
      </div>
    </article>
  );
}

export function NotFound() {
  const { t, ruta: route } = usePage().ayudas;
  return (
    <section className="seccion seccion--cabecera">
      <div className="envoltura envoltura--estrecha">
        <h1 className="titulo-pagina">{t("notfound.h")}</h1>
        <p>{t("notfound.p")}</p>
        <p>
          <a className="boton" href={route("home")}>
            {t("notfound.home")}
          </a>{" "}
          <a className="boton boton--claro" href={route("pricing")}>
            {t("nav.pricing")}
          </a>
        </p>
      </div>
    </section>
  );
}

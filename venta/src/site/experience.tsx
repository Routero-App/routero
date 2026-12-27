/* The pages that come from the content collections (features, guides, solutions, demos, announcements) and the contact forms.
   Each component writes the content of <main>; the texts are written here in both languages (pair). The forms only open an
   e-mail draft (mailto:): nothing is sent or stored by the site. */
import type { InputHTMLAttributes, ReactNode } from "react";
import { usePage } from "./context.tsx";
import { DemoImage, Phone, WhatsApp } from "./pieces.tsx";
import { translate } from "./texts.ts";
import type { Guide, Entry, SlipLine } from "./types.ts";

/** Picks the text of the page's language. */
function usePair(): (en: string, es: string) => string {
  const { lang } = usePage().ayudas;
  return (en, es) => (lang === "es" ? es : en);
}

/** Free-trial button. `clase` is appended to "boton " (the trailing space of a button without extra class is the published markup). */
function CtaButton({ clase: className = "" }: { clase?: string }) {
  const { config } = usePage().ayudas;
  const par = usePair();
  const high = config.APP_URL.replace(/\/$/, "") + "/?" + config.CREAR_CUENTA_PARAM;
  return (
    <a className={"boton " + className} data-cta="trial" href={high}>
      {par("Start free trial", "Prueba gratis")}
    </a>
  );
}

function Titulo({ h, p }: { h: string; p: string }) {
  return (
    <section className="seccion seccion--cabecera">
      <div className="envoltura">
        <h1 className="titulo-pagina">{h}</h1>
        <p className="intro">{p}</p>
      </div>
    </section>
  );
}

/** The example of a solution, as a torn piece of ticket. */
function Slip({ lines }: { lines: SlipLine[] }) {
  const { lang } = usePage().ayudas;
  const par = usePair();
  return (
    <div className="talon">
      <p className="talon__rotulo">{par("Example", "Ejemplo")}</p>
      <ul>
        {lines.map((l, i) => (
          <li key={i}>
            <span>{l.left[lang]}</span> <b>{l.right[lang]}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Tarjeta({ r, clave: key }: { r: Entry; clave: string }) {
  const { lang, ruta: route } = usePage().ayudas;
  const par = usePair();
  return (
    <article className="contenido-card">
      <h3>
        <a href={route(key)}>{r.title[lang]}</a>
      </h3>
      <p>{r.summary[lang]}</p>
      {r.slip && <Slip lines={r.slip} />}
      <span className="contenido-card__accion" aria-hidden="true">
        {r.slip ? par("See how it works", "Mira cómo funciona") : par("Read the guide", "Lee la guía")}
      </span>
    </article>
  );
}

/** Matias speaking (his answer of Dec 27 2026: he replies himself). Only for what he really does; the signature is handwriting. */
function FromMatias({ children }: { children: ReactNode }) {
  return (
    <div className="de-matias">
      <p>{children}</p>
      <p className="a-mano">Matias</p>
    </div>
  );
}

function Cierre() {
  const { ruta: route } = usePage().ayudas;
  const par = usePair();
  return (
    <section className="banda">
      <div className="envoltura banda__in">
        <div>
          <h2>{par("Run your next route on Routero", "Haz tu próxima ruta con Routero")}</h2>
          <p>
            {par(
              "7 days free. No card needed. Start with sample data if you prefer.",
              "7 días gratis. Sin tarjeta. Puedes empezar con datos de ejemplo."
            )}
          </p>
        </div>
        <div className="acciones">
          <CtaButton />
          <a className="boton boton--claro" href={route("start")}>
            {par("See the setup steps", "Ver cómo empezar")}
          </a>
        </div>
      </div>
    </section>
  );
}

type FormType = "contact" | "demo" | "support";

function Field(props: {
  tipo: FormType;
  name: string;
  type: string;
  label: string;
  extra: InputHTMLAttributes<HTMLInputElement>;
}) {
  const { tipo: kind, name, type, label, extra } = props;
  return (
    <div className="campo">
      <label htmlFor={kind + "-" + name}>{label}</label>
      <input id={kind + "-" + name} name={name} type={type} {...extra} />
    </div>
  );
}

function ContactForm({ tipo: type }: { tipo: FormType }) {
  const { ctx, ayudas: hints } = usePage();
  const { config, lang, ruta: route } = hints;
  const par = usePair();
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(config.SOPORTE))
    throw new Error("Correo de soporte inválido");
  const labels: Record<FormType, string> = {
    contact: par("Write to Matias", "Escríbele a Matias"),
    demo: par("Ask me for a demo", "Pídeme una demo"),
    support: par("Help with your account", "Ayuda con tu cuenta"),
  };
  const subjects: Record<FormType, string> = {
    contact: par("a question", "una pregunta"),
    demo: par("demo request", "solicitud de demo"),
    support: par("help with my account", "ayuda con mi cuenta"),
  };
  const subject = "Routero: " + subjects[type];
  const asunto = "?subject=" + encodeURIComponent(subject);
  const published = !!ctx.legalConfig.publicado;
  return (
    <section className="formulario-caja" id={type} aria-labelledby={type + "-h"}>
      <h2 id={type + "-h"}>{labels[type]}</h2>
      <p className="formulario-explica" id={type + "-explica"}>
        {par(
          "The button opens your email app with the message written to " +
            config.SOPORTE +
            ". Press Send there and it reaches me. I reply within 2 business days. Nothing is sent or published by this website.",
          "El botón abre tu aplicación de correo con el mensaje escrito para " +
            config.SOPORTE +
            ". Pulsa Enviar allí y me llega a mí. Respondo en 2 días hábiles. Este sitio no envía ni publica nada."
        )}
      </p>
      <form
        action={"mailto:" + config.SOPORTE + asunto}
        method="post"
        encType="text/plain"
        acceptCharset="UTF-8"
        aria-describedby={type + "-explica " + type + "-privado"}
      >
        <Field
          tipo={type}
          name="email"
          type="email"
          label={par("Your email (required)", "Tu correo (obligatorio)")}
          extra={{ required: true, autoComplete: "email", maxLength: 254 }}
        />
        <Field
          tipo={type}
          name="name"
          type="text"
          label={par("Name or company (optional)", "Nombre o empresa (opcional)")}
          extra={{ autoComplete: "organization", maxLength: 120 }}
        />
        <div className="campo">
          <label htmlFor={type + "-message"}>
            {par(
              type === "demo" ? "What would you like to see? (required)" : "How can I help? (required)",
              type === "demo" ? "¿Qué te gustaría ver? (obligatorio)" : "¿Cómo puedo ayudarte? (obligatorio)"
            )}
          </label>
          <textarea
            id={type + "-message"}
            name="message"
            rows={5}
            required
            minLength={5}
            maxLength={2000}
            aria-describedby={type + "-privado"}
          ></textarea>
        </div>
        <p className="nota-privada" id={type + "-privado"}>
          {par(
            "Please do not include passwords, payment-card details, customer lists or sensitive business records. Only share the information needed to answer your question.",
            "No incluyas contraseñas, tarjetas, listas de clientes ni documentos comerciales sensibles. Comparte solo lo necesario para responder tu pregunta."
          )}
        </p>
        {!published && (
          <p className="nota">
            {par(
              "The legal documents are currently labeled as drafts. These acknowledgements apply only to this email request; they do not start a subscription or authorize a payment.",
              "Los documentos legales están identificados como borradores. Estas confirmaciones solo corresponden a esta solicitud por correo; no inician una suscripción ni autorizan pagos."
            )}
          </p>
        )}
        <div className="consentimiento">
          <input id={type + "-terms"} name="terms_read" type="checkbox" required value="yes" />
          <label htmlFor={type + "-terms"}>
            {par("I have read the ", "He leído los ")}
            <a href={route("terms")}>{par("terms of service", "términos de servicio")}</a>.
          </label>
        </div>
        <div className="consentimiento">
          <input
            id={type + "-privacy"}
            name="privacy_permission"
            type="checkbox"
            required
            value="reply-to-this-request"
          />
          <label htmlFor={type + "-privacy"}>
            {par(
              "I agree to Routero using my email and message to reply to this request, as described in the ",
              "Autorizo a Routero a usar mi correo y mensaje para responder esta solicitud, como se explica en la "
            )}
            <a href={route("privacy")}>{par("privacy policy", "política de privacidad")}</a>.
          </label>
        </div>
        <input type="hidden" name="request_type" value={type} />
        <input type="hidden" name="language" value={lang} />
        <input type="hidden" name="document_version" value={String(ctx.legalConfig.version)} />
        <input type="hidden" name="document_status" value={published ? "published" : "draft"} />
        <input
          type="hidden"
          name="source"
          value={hints.base + route(type === "demo" ? "demo" : "contact") + "#" + type}
        />
        <button className="boton" type="submit">
          {par("Open email draft", "Abrir borrador de correo")}
        </button>
      </form>
      <p className="nota">
        {par(
          "No email app configured? Write directly to ",
          "¿No tienes una aplicación de correo configurada? Escribe directamente a "
        )}
        <a href={"mailto:" + config.SOPORTE + asunto}>{config.SOPORTE}</a>.
      </p>
    </section>
  );
}

export function Product() {
  const { ctx, ayudas: hints } = usePage();
  const { lang } = hints;
  const par = usePair();
  const groups = [
    ["sales", par("With the customer in front of you", "Con el cliente delante")],
    ["delivery", par("On the truck", "En el camión")],
    ["management", par("Back at the office", "De vuelta en la oficina")],
  ] as const;
  return (
    <>
      <Titulo
        h={par("From the order to the last dollar", "Del pedido hasta el último dólar")}
        p={par(
          "The sale becomes the delivery, and what they didn't pay becomes their balance. You write it down once.",
          "La venta se vuelve entrega, y lo que no pagaron queda en su saldo. Lo anotas una sola vez."
        )}
      />
      {groups.map(([g, h], i) => (
        <section key={g} className={"seccion " + (i % 2 ? "seccion--menta" : "")}>
          <div className="envoltura">
            <h2 className="titulo-seccion">{h}</h2>
            <dl className="modulos-grid">
              {ctx.contenido.features
                .filter((r) => r.group === g)
                .map((r) => (
                  <div key={r.slug} id={"feature-" + r.slug}>
                    <dt>{r.title[lang]}</dt>
                    <dd>{r.summary[lang]}</dd>
                  </div>
                ))}
            </dl>
          </div>
        </section>
      ))}
      <Cierre />
    </>
  );
}

export function QuickStart() {
  const { ctx, ayudas: hints } = usePage();
  const { lang, ruta: route } = hints;
  const par = usePair();
  const guide = ctx.contenido.guides.find((g) => g.slug === "first-sale");
  // Without the "first-sale" guide the steps come from the home page's "how it works" texts.
  const steps: Guide["steps"] = guide
    ? guide.steps
    : [1, 2, 3].map((n) => ({
        title: { en: translate(ctx.dic, "en", "how.s" + n + ".h"), es: translate(ctx.dic, "es", "how.s" + n + ".h") },
        body: { en: translate(ctx.dic, "en", "how.s" + n + ".p"), es: translate(ctx.dic, "es", "how.s" + n + ".p") },
      }));
  return (
    <>
      <Titulo
        h={par("Start small. Get your first sale right.", "Empieza con lo básico. Prepara tu primera venta.")}
        p={par(
          "Use your phone, tablet or computer. You can practice with sample data before bringing in your own customers.",
          "Usa teléfono, tablet o computadora. Puedes practicar con datos de ejemplo antes de cargar tus clientes."
        )}
      />
      <section className="seccion seccion--menta">
        <div className="envoltura preparacion">
          <div>
            <h2 className="titulo-seccion">{par("What to have ready", "Qué necesitas tener a mano")}</h2>
            <ul className="checklist">
              <li>{par("An email address for your account", "Un correo para crear tu cuenta")}</li>
              <li>
                {par("Internet for the first sign-in and sync", "Internet para el primer inicio y la sincronización")}
              </li>
              <li>
                {par(
                  "A few products and customers, or the sample data",
                  "Unos productos y clientes, o los datos de ejemplo"
                )}
              </li>
              <li>
                {par("A printer only if you need paper receipts", "Impresora solo si necesitas recibos en papel")}
              </li>
            </ul>
          </div>
          <div className="preparacion__cta">
            <p>
              {par(
                "7 days free with Distribution features. No card needed. No automatic charge when the trial ends.",
                "7 días gratis con las funciones de Distribution. Sin tarjeta ni cobro automático al terminar."
              )}
            </p>
            <CtaButton />
          </div>
          <FromMatias>
            {par(
              "If you get stuck setting up your company, write to me. I built Routero and I answer the messages myself. ",
              "Si te atoras configurando tu empresa, escríbeme. Yo hice Routero y yo mismo contesto los mensajes. "
            )}
            <a href={route("contact")}>{par("Write to me", "Escríbeme")}</a>
          </FromMatias>
        </div>
      </section>
      <section className="seccion">
        <div className="envoltura">
          <h2 className="titulo-seccion">
            {par("What happens after you sign up", "Qué pasa después de crear tu cuenta")}
          </h2>
          <ol className="pasos">
            {steps.map((s, i) => (
              <li key={i} className="paso">
                <span className="paso__n" aria-hidden="true">
                  {i + 1}
                </span>
                <h3>{s.title[lang]}</h3>
                <p>{s.body[lang]}</p>
              </li>
            ))}
          </ol>
          <div className="siguientes-pasos">
            {ctx.contenido.guides
              .filter((g) => g.slug !== "first-sale")
              .map((g) => (
                <a key={g.slug} href={route("guide-" + g.slug)}>
                  {g.title[lang]}
                </a>
              ))}
          </div>
        </div>
      </section>
      <Cierre />
    </>
  );
}

export function Solutions() {
  const { ctx } = usePage();
  const par = usePair();
  return (
    <>
      <Titulo
        h={par("For people who sell by the case and collect later", "Para quienes venden por caja y cobran después")}
        p={par(
          "Drinks, food or paper goods, the truck comes back with the same question: who hasn't paid?",
          "Bebidas, comida o papel: el camión vuelve con la misma pregunta. ¿Quién no ha pagado?"
        )}
      />
      <section className="seccion seccion--menta">
        <div className="envoltura tarjetas-grid">
          {ctx.contenido.solutions.map((r) => (
            <Tarjeta key={r.slug} r={r} clave={"solution-" + r.slug} />
          ))}
        </div>
      </section>
      <Cierre />
    </>
  );
}

export function Resources() {
  const { ctx, ayudas: hints } = usePage();
  const { lang, ruta: route } = hints;
  const par = usePair();
  return (
    <>
      <Titulo
        h={par("Practical help for your next working day", "Ayuda práctica para tu próximo día de trabajo")}
        p={par(
          "Short guides to set up your company, prepare a route and help the team get started.",
          "Guías breves para configurar la empresa, preparar una ruta y poner al equipo en marcha."
        )}
      />
      <section className="seccion seccion--menta">
        <div className="envoltura">
          <h2 className="titulo-seccion">{par("Getting started guides", "Guías para empezar")}</h2>
          <div className="tarjetas-grid tarjetas-grid--dos">
            {ctx.contenido.guides.map((r) => (
              <Tarjeta key={r.slug} r={r} clave={"guide-" + r.slug} />
            ))}
          </div>
        </div>
      </section>
      {ctx.contenido.announcements.length ? (
        <section className="seccion">
          <div className="envoltura">
            <h2 className="titulo-seccion">{par("Updates", "Novedades")}</h2>
            <div className="tarjetas-grid">
              {ctx.contenido.announcements.map((r) => (
                <article key={r.slug} className="contenido-card">
                  <h3>{r.title[lang]}</h3>
                  <p>{r.summary[lang]}</p>
                </article>
              ))}
            </div>
          </div>
        </section>
      ) : null}
      <section className="seccion">
        <div className="envoltura ayuda-enlaces">
          <div>
            <h2>{par("Looking for a quick answer?", "¿Buscas una respuesta rápida?")}</h2>
            <p>
              <a href={route("faq")}>{par("Read frequently asked questions", "Consulta las preguntas frecuentes")}</a>
            </p>
          </div>
          <div>
            <h2>{par("Need help with your account?", "¿Necesitas ayuda con tu cuenta?")}</h2>
            <p>
              <a href={route("contact") + "#support"}>
                {par("Write to me about your account", "Escríbeme sobre tu cuenta")}
              </a>
            </p>
          </div>
        </div>
      </section>
    </>
  );
}

export function DemoPage() {
  const { ctx, ayudas: hints } = usePage();
  const { lang } = hints;
  const par = usePair();
  return (
    <>
      <Titulo
        h={par("See the work, before you sign up", "Mira cómo funciona antes de empezar")}
        p={par(
          "Real screens from Routero with made-up sample data. These are screenshots, not a live company or a video.",
          "Pantallas reales de Routero con datos de ejemplo inventados. Son capturas, no una empresa en vivo ni un video."
        )}
      />
      <section className="seccion seccion--menta">
        <div className="envoltura">
          <h2 className="titulo-seccion">{par("From the sale to the delivery", "De la venta a la entrega")}</h2>
          <div className="demo-grid">
            {ctx.contenido.demos.map((r, i) => (
              <figure key={r.slug} className={"demo-pantalla demo-pantalla--" + r.slug}>
                <DemoImage
                  demo={r}
                  main={i === 0}
                  sizes={r.slug === "driver" ? "14rem" : "(min-width: 40rem) 46vw, calc(100vw - 2.5rem)"}
                />
                <figcaption>{r.title[lang]}</figcaption>
              </figure>
            ))}
          </div>
        </div>
      </section>
      <section className="seccion">
        <div className="envoltura envoltura--estrecha">
          <FromMatias>
            {par(
              "Tell me what you sell and how you deliver it today. I'll show you Routero with a case like yours, and if it doesn't fit I'll tell you.",
              "Cuéntame qué vendes y cómo lo entregas hoy. Te enseño Routero con un caso como el tuyo y, si no te sirve, te lo digo."
            )}
          </FromMatias>
          <ContactForm tipo="demo" />
        </div>
      </section>
      <Cierre />
    </>
  );
}

/** A guide or a solution (the page of one record of its collection). */
export function Detail({
  coleccion: collection,
  registro: record,
}: {
  coleccion: "guides" | "solutions";
  registro: Guide;
}) {
  const { lang, ruta: route } = usePage().ayudas;
  const par = usePair();
  const guides = collection === "guides";
  return (
    <>
      <Titulo h={record.title[lang]} p={record.summary[lang]} />
      <article className="seccion articulo-guia">
        <div className="envoltura envoltura--legal">
          <p className="volver">
            <a href={route(guides ? "resources" : "solutions")}>
              {par("All " + (guides ? "guides" : "solutions"), guides ? "Todas las guías" : "Todas las soluciones")}
            </a>
          </p>
          {record.slip && <Slip lines={record.slip} />}
          {record.steps.map((s, i) => (
            <section key={i}>
              <h2>{s.title[lang]}</h2>
              <p>{s.body[lang]}</p>
            </section>
          ))}
        </div>
      </article>
      <Cierre />
    </>
  );
}

export function ContactPage() {
  const { config, ruta: route } = usePage().ayudas;
  const par = usePair();
  return (
    <>
      <Titulo
        h={par("You write. I answer.", "Tú escribes. Yo contesto.")}
        p={par(
          "I'm Matias. I built Routero, and I'm the one who replies about the product, a demo or your account.",
          "Soy Matias. Yo hice Routero y soy quien responde sobre el producto, una demo o tu cuenta."
        )}
      />
      <section className="seccion seccion--menta">
        <div className="envoltura contacto-grid">
          <div>
            <ContactForm tipo="contact" />
          </div>
          <aside className="contacto-ayuda">
            <h2>{par("Want to see Routero first?", "¿Quieres conocer Routero primero?")}</h2>
            <p>
              <a href={route("demo")}>
                {par("See the screens and ask me for a demo", "Mira las pantallas y pídeme una demo")}
              </a>
            </p>
            <h2>{par("When I answer", "Cuándo contesto")}</h2>
            <p>
              {par(
                "Email: write any time. I reply within 2 business days (10 for refunds).",
                "Correo: escribe a cualquier hora. Respondo en 2 días hábiles (10 para reembolsos)."
              )}
            </p>
            <p>
              {par("Calls, SMS or WhatsApp at ", "Llamadas, SMS o WhatsApp al ")}
              <Phone />
              {par(": Monday to Sunday, 8 am to 11 pm (ET).", ": de lunes a domingo, de 8 am a 11 pm (ET).")}
            </p>
            <p>
              <WhatsApp />
            </p>
            <h2>{par("Who operates Routero", "Quién opera Routero")}</h2>
            <p>
              {par(
                "Routero is operated by Matias Velasquez in New Jersey, United States.",
                "Routero lo opera Matias Velasquez en Nueva Jersey, Estados Unidos."
              )}
            </p>
            <p>
              <a href={config.APP_URL.replace(/\/$/, "") + "/legal/eliminar-cuenta.html"}>
                {par("Delete an account", "Eliminar una cuenta")}
              </a>
            </p>
          </aside>
        </div>
      </section>
      <section className="seccion">
        <div className="envoltura envoltura--estrecha">
          <ContactForm tipo="support" />
        </div>
      </section>
    </>
  );
}

/* Texts, routes and addresses of the sales website. Plain TypeScript (no JSX): datos.ts uses it to build the page list
   and the components use it (through contexto.tsx) to write links and look texts up. */
import type { ClaveLegal, ConfigVenta, Contexto, Diccionario, Idioma, Variables } from "./tipos.ts";

export const IDIOMAS: Idioma[] = ["en", "es"];

/** Page key -> path. registrarRutas() adds the pages of the collections. */
export const SLUGS: Record<string, string> = {
  home: "",
  pricing: "pricing/",
  faq: "faq/",
  contact: "contact/",
  terms: "legal/terms/",
  privacy: "legal/privacy/",
  refunds: "legal/refunds/",
  cookies: "legal/cookies/",
};
/** Legal page key -> markdown file in app/legal/ */
export const ARCHIVO_LEGAL: Record<ClaveLegal, string> = {
  terms: "terminos.md",
  privacy: "privacidad.md",
  refunds: "reembolsos.md",
  cookies: "cookies.md",
};

/** Path of a page, with trailing slash. */
export function ruta(lang: Idioma, key: string): string {
  return (lang === "es" ? "/es/" : "/") + SLUGS[key];
}

/** Looks a text up; fails when the key is missing. */
export function traducir(dict: Record<Idioma, Diccionario>, lang: Idioma, k: string, vars?: Variables): string {
  let v = dict[lang][k];
  if (v === undefined) throw new Error("Falta la clave " + k + " en " + lang);
  for (const n of Object.keys(vars || {})) v = v.split("{" + n + "}").join(String(vars![n]));
  return v;
}

/** Splits a text at the first {marker}: [before, after]; null when the text does not have it. */
export function partirEn(text: string, brand: string): [string, string] | null {
  const i = text.indexOf("{" + brand + "}");
  return i < 0 ? null : [text.slice(0, i), text.slice(i + brand.length + 2)];
}

const sinBarra = (url: string): string => url.replace(/\/$/, "");

/** Money from cents: "$49", "$12.50". */
export function dinero(cents: number): string {
  return "$" + (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));
}

/** Everything a component needs to write texts and addresses for one page language. */
export interface Ayudas {
  lang: Idioma;
  otro: Idioma;
  config: ConfigVenta;
  /** Text of the site in this language */
  t: (k: string, vars?: Variables) => string;
  ruta: (clave: string) => string;
  /** The address of the app, with optional query (no "?") */
  urlApp: (extra?: string) => string;
  urlAlta: () => string;
  /** "Sign in": the app with ENTRAR_PARAM, so the bare app address can send visitors without a session to this site */
  urlEntrar: () => string;
  urlCompra: () => string;
  urlBorrar: () => string;
  /** SITE_URL without trailing slash */
  base: string;
}

export function crearAyudas(ctx: Contexto, lang: Idioma): Ayudas {
  const { config, dic: dict } = ctx;
  const urlApp = (extra?: string) => sinBarra(config.APP_URL) + "/" + (extra ? "?" + extra : "");
  const signupUrl = () => urlApp(config.CREAR_CUENTA_PARAM);
  return {
    lang,
    otro: lang === "en" ? "es" : "en",
    config,
    t: (k, vars) => traducir(dict, lang, k, vars),
    ruta: (key) => ruta(lang, key),
    urlApp,
    urlAlta: signupUrl,
    urlEntrar: () => urlApp(config.ENTRAR_PARAM),
    urlCompra: () => (config.pagosHabilitados && config.BUY_URL ? config.BUY_URL : signupUrl()),
    urlBorrar: () => sinBarra(config.APP_URL) + "/legal/eliminar-cuenta.html",
    base: sinBarra(config.SITE_URL),
  };
}

/** Pages whose address is fixed (the rest come from the guides and solutions collections: registrarRutas()). */
const FIJAS: Record<string, string> = {
  product: "product/",
  start: "get-started/",
  solutions: "solutions/",
  resources: "resources/",
  demo: "demo/",
};
export function registrarRutas(guides: Array<{ slug: string }>, solutions: Array<{ slug: string }>): void {
  Object.assign(SLUGS, FIJAS);
  for (const r of guides) SLUGS["guide-" + r.slug] = "resources/" + r.slug + "/";
  for (const r of solutions) SLUGS["solution-" + r.slug] = "solutions/" + r.slug + "/";
}

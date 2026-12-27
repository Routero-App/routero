/* Texts, routes and addresses of the sales website. Plain TypeScript (no JSX): data.ts uses it to build the page list
   and the components use it (through context.tsx) to write links and look texts up. */
import type { LegalKey, SalesConfig, PageContext, Dictionary, Lang, Variables } from "./types.ts";

export const LANGUAGES: Lang[] = ["en", "es"];

/** Page key -> path. registerRoutes() adds the pages of the collections. */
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
export const LEGAL_FILE: Record<LegalKey, string> = {
  terms: "terminos.md",
  privacy: "privacidad.md",
  refunds: "reembolsos.md",
  cookies: "cookies.md",
};

/** Path of a page, with trailing slash. */
export function routeFor(lang: Lang, key: string): string {
  return (lang === "es" ? "/es/" : "/") + SLUGS[key];
}

/** Looks a text up; fails when the key is missing. */
export function translate(dict: Record<Lang, Dictionary>, lang: Lang, k: string, vars?: Variables): string {
  let v = dict[lang][k];
  if (v === undefined) throw new Error("Falta la clave " + k + " en " + lang);
  for (const n of Object.keys(vars || {})) v = v.split("{" + n + "}").join(String(vars![n]));
  return v;
}

/** Splits a text at the first {marker}: [before, after]; null when the text does not have it. */
export function splitAt(text: string, brand: string): [string, string] | null {
  const i = text.indexOf("{" + brand + "}");
  return i < 0 ? null : [text.slice(0, i), text.slice(i + brand.length + 2)];
}

const withoutSlash = (url: string): string => url.replace(/\/$/, "");

/** Money from cents: "$49", "$1,790", "$12.50". */
export function money(cents: number): string {
  const digits = cents % 100 === 0 ? 0 : 2;
  return "$" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** Everything a component needs to write texts and addresses for one page language. */
export interface Helpers {
  lang: Lang;
  otro: Lang;
  config: SalesConfig;
  /** Text of the site in this language */
  t: (k: string, vars?: Variables) => string;
  ruta: (clave: string) => string;
  /** The address of the app, with optional query (no "?") */
  urlApp: (extra?: string) => string;
  urlAlta: () => string;
  /** The main button: the app without an account, on a new receipt with sample products (app/public/js/15-guest.js) */
  urlProbar: () => string;
  /** "Sign in": the app with ENTRAR_PARAM, so the bare app address can send visitors without a session to this site */
  urlEntrar: () => string;
  urlCompra: () => string;
  urlBorrar: () => string;
  /** SITE_URL without trailing slash */
  base: string;
}

export function createHelpers(ctx: PageContext, lang: Lang): Helpers {
  const { config, dic: dict } = ctx;
  const urlApp = (extra?: string) => withoutSlash(config.APP_URL) + "/" + (extra ? "?" + extra : "");
  const signupUrl = () => urlApp(config.CREAR_CUENTA_PARAM);
  return {
    lang,
    otro: lang === "en" ? "es" : "en",
    config,
    t: (k, vars) => translate(dict, lang, k, vars),
    ruta: (key) => routeFor(lang, key),
    urlApp,
    urlAlta: signupUrl,
    urlProbar: () => urlApp(config.PROBAR_PARAM),
    urlEntrar: () => urlApp(config.ENTRAR_PARAM),
    urlCompra: () => (config.pagosHabilitados && config.BUY_URL ? config.BUY_URL : signupUrl()),
    urlBorrar: () => withoutSlash(config.APP_URL) + "/legal/eliminar-cuenta.html",
    base: withoutSlash(config.SITE_URL),
  };
}

/** Pages whose address is fixed (the rest come from the guides and solutions collections: registerRoutes()). */
const FIJAS: Record<string, string> = {
  product: "product/",
  start: "get-started/",
  solutions: "solutions/",
  resources: "resources/",
  demo: "demo/",
};
export function registerRoutes(guides: Array<{ slug: string }>, solutions: Array<{ slug: string }>): void {
  Object.assign(SLUGS, FIJAS);
  for (const r of guides) SLUGS["guide-" + r.slug] = "resources/" + r.slug + "/";
  for (const r of solutions) SLUGS["solution-" + r.slug] = "solutions/" + r.slug + "/";
}

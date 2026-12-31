/* Types of the sales website: configuration, plans, content records, the legal document and the page descriptions.
   Plain types only (no JSX, no imports with side effects) so that Node can load the data side natively. */

export type Lang = "en" | "es";
/** Texts of the site: key -> text (i18n/en.json, i18n/es.json). */
export type Dictionary = Record<string, string>;
/** Values that replace the {placeholders} of a text. */
export type Variables = Record<string, string | number>;
/** A text in both languages. */
export type Bilingual = Record<Lang, string>;

/** config.json (APP_URL, SITE_URL and BUY_URL can be overridden by environment variables when building). */
export interface SalesConfig {
  APP_URL: string;
  SITE_URL: string;
  CREAR_CUENTA_PARAM: string;
  PROBAR_PARAM: string;
  ENTRAR_PARAM: string;
  BUY_URL: string;
  SOPORTE: string;
  /** Support phone and WhatsApp, E.164 (+1 and 10 digits). */
  TELEFONO: string;
  pagosHabilitados: boolean;
}

/** ../app/legal/config.json: the fields the sales site reads (the file has more). */
export interface LegalConfig {
  version?: string;
  fechaVigencia?: string;
  publicado?: boolean;
  [campo: string]: unknown;
}

export type PlanId = "esencial" | "distribucion" | "business";

/** One plan of datos/planes.json (generated from the supabase/migrations schema). */
export interface Plan {
  id: PlanId;
  nombre: string;
  mensual_centavos: number;
  anual_centavos: number;
  usuarios: number;
  modulos: string[];
  gracia_dias: number;
  persona_extra_centavos: number;
  asistencia_centavos: number;
  soporte_prioritario: boolean;
}

/** datos/planes.json */
export interface Plans {
  /** true = approved prices (no "proposal" notice) */
  definitivo: boolean;
  prueba: { dias: number; plan: PlanId; tarjeta: boolean };
  planes: Plan[];
}

/** One step of a guide or solution. */
export interface Step {
  title: Bilingual;
  body: Bilingual;
}

/** One line of the example slip of a solution: what, and how much or who. */
export interface SlipLine {
  left: Bilingual;
  right: Bilingual;
}

/** A published record of contenido/ (validated by collections.ts). */
export interface Entry {
  slug: string;
  status: "draft" | "published" | "archived";
  order?: number;
  title: Bilingual;
  summary: Bilingual;
  seo: Record<Lang, { title: string; description: string }>;
  group?: "sales" | "delivery" | "management" | QuestionGroup;
  /** Questions with a group: the short answer, shown before the detail (`summary`). */
  answer?: Bilingual;
  image?: Bilingual;
  alt?: Bilingual;
  width?: number;
  height?: number;
  steps?: Step[];
  slip?: SlipLine[];
  publishAt?: string;
  expiresAt?: string;
}

/** The groups of the questions page that are always open; a question without a group goes to the folded list. */
export type QuestionGroup = "money" | "route" | "start";

export type Feature = Entry & { group: "sales" | "delivery" | "management" };
export type Demo = Entry & { image: Bilingual; alt: Bilingual; width: number; height: number };
export type Guide = Entry & { steps: Step[] };

export type CollectionType = "features" | "questions" | "demos" | "solutions" | "guides" | "announcements";

/** What readCollections() returns: the published records of each collection. */
export interface Content {
  features: Feature[];
  questions: Entry[];
  demos: Demo[];
  solutions: Guide[];
  guides: Guide[];
  announcements: Entry[];
}

export type LegalKey = "terms" | "privacy" | "refunds" | "cookies";

/** Inline text of a legal document: plain text, or **strong** / *emphasis* around more inline text. */
export type Inline = string | { tipo: "fuerte" | "enfasis"; hijos: Inline[] };

/** Blocks of a legal document section (parsed from the markdown in app/legal/). */
export type Block =
  | { tipo: "titulo"; contenido: Inline[] }
  | { tipo: "parrafo"; contenido: Inline[] }
  | { tipo: "lista"; items: Inline[][] };

/** What readDocument() returns. */
export interface LegalDocument {
  titulo: Bilingual;
  secciones: Record<Lang, Block[]>;
  version: string;
  vigencia: string;
}

/** What goes inside <main> of a page (the components in cuerpos.tsx and experience.tsx render it). */
export type BodyBlock =
  | { tipo: "home" | "pricing" | "faq" | "contact" | "product" | "start" | "solutions" | "resources" | "demo" }
  | { tipo: "detalle"; coleccion: "guides" | "solutions"; registro: Guide }
  | { tipo: "legal"; clave: LegalKey; documento: LegalDocument }
  | { tipo: "noEncontrada" };

/** A page of the site: where it lives, its metadata and what it shows. */
export interface PageDef {
  /** Path with trailing slash: "/", "/es/pricing/" */
  url: string;
  lang: Lang;
  /** Key of SLUGS: the page's identity (navigation, canonical, language switch, body class) */
  clave: string;
  titulo: string;
  descripcion: string;
  noindex: boolean;
  cuerpo: BodyBlock;
}

/** Everything the pages need, read once by cargar() (data.ts). */
export interface PageContext {
  config: SalesConfig;
  legalConfig: LegalConfig;
  dic: Record<Lang, Dictionary>;
  planes: Plans;
  contenido: Content;
  /** Stylesheet address in the <link> of every page */
  cssHref: string;
}

/** What build.js needs from data.ts. */
export interface Data extends PageContext {
  css: Buffer;
  /** "css/sitio.<hash>.css" */
  cssArchivo: string;
  /** [page key, language] pairs of the sitemap */
  urls: Array<[string, Lang]>;
  /** Legal documents are final (not drafts) */
  publicado: boolean;
  paginas: PageDef[];
  noEncontrada: PageDef;
  /** Number of pages written, 404 included */
  total: number;
}

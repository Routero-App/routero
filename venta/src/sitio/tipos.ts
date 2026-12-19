/* Types of the sales website: configuration, plans, content records, the legal document and the page descriptions.
   Plain types only (no JSX, no imports with side effects) so that Node can load the data side natively. */

export type Idioma = "en" | "es";
/** Texts of the site: key -> text (i18n/en.json, i18n/es.json). */
export type Diccionario = Record<string, string>;
/** Values that replace the {placeholders} of a text. */
export type Variables = Record<string, string | number>;
/** A text in both languages. */
export type Bilingue = Record<Idioma, string>;

/** config.json (APP_URL, SITE_URL and BUY_URL can be overridden by environment variables when building). */
export interface ConfigVenta {
  APP_URL: string;
  SITE_URL: string;
  CREAR_CUENTA_PARAM: string;
  ENTRAR_PARAM: string;
  BUY_URL: string;
  SOPORTE: string;
  /** Support phone and WhatsApp, E.164 (+1 and 10 digits). */
  TELEFONO: string;
  pagosHabilitados: boolean;
}

/** ../app/legal/config.json: the fields the sales site reads (the file has more). */
export interface ConfigLegal {
  version?: string;
  fechaVigencia?: string;
  publicado?: boolean;
  [campo: string]: unknown;
}

export type IdPlan = "esencial" | "distribucion" | "business";

/** One plan of datos/planes.json (generated from the supabase/migrations schema). */
export interface Plan {
  id: IdPlan;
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
export interface Planes {
  /** true = approved prices (no "proposal" notice) */
  definitivo: boolean;
  prueba: { dias: number; plan: IdPlan; tarjeta: boolean };
  planes: Plan[];
}

/** One step of a guide or solution. */
export interface Paso {
  title: Bilingue;
  body: Bilingue;
}

/** A published record of contenido/ (validated by colecciones.ts). */
export interface Registro {
  slug: string;
  status: "draft" | "published" | "archived";
  order?: number;
  title: Bilingue;
  summary: Bilingue;
  seo: Record<Idioma, { title: string; description: string }>;
  group?: "sales" | "delivery" | "management";
  image?: Bilingue;
  alt?: Bilingue;
  width?: number;
  height?: number;
  steps?: Paso[];
  publishAt?: string;
  expiresAt?: string;
}

export type Funcion = Registro & { group: "sales" | "delivery" | "management" };
export type Demo = Registro & { image: Bilingue; alt: Bilingue; width: number; height: number };
export type Guia = Registro & { steps: Paso[] };

export type TipoColeccion = "features" | "questions" | "demos" | "solutions" | "guides" | "announcements";

/** What leerColecciones() returns: the published records of each collection. */
export interface Contenido {
  features: Funcion[];
  questions: Registro[];
  demos: Demo[];
  solutions: Guia[];
  guides: Guia[];
  announcements: Registro[];
}

export type ClaveLegal = "terms" | "privacy" | "refunds" | "cookies";

/** Inline text of a legal document: plain text, or **strong** / *emphasis* around more inline text. */
export type Inline = string | { tipo: "fuerte" | "enfasis"; hijos: Inline[] };

/** Blocks of a legal document section (parsed from the markdown in app/legal/). */
export type Bloque =
  | { tipo: "titulo"; contenido: Inline[] }
  | { tipo: "parrafo"; contenido: Inline[] }
  | { tipo: "lista"; items: Inline[][] };

/** What leerDocumento() returns. */
export interface DocumentoLegal {
  titulo: Bilingue;
  secciones: Record<Idioma, Bloque[]>;
  version: string;
  vigencia: string;
}

/** What goes inside <main> of a page (the components in cuerpos.tsx and experiencia.tsx render it). */
export type Cuerpo =
  | { tipo: "home" | "pricing" | "faq" | "contact" | "product" | "start" | "solutions" | "resources" | "demo" }
  | { tipo: "detalle"; coleccion: "guides" | "solutions"; registro: Guia }
  | { tipo: "legal"; clave: ClaveLegal; documento: DocumentoLegal }
  | { tipo: "noEncontrada" };

/** A page of the site: where it lives, its metadata and what it shows. */
export interface PaginaDef {
  /** Path with trailing slash: "/", "/es/pricing/" */
  url: string;
  lang: Idioma;
  /** Key of SLUGS: the page's identity (navigation, canonical, language switch, body class) */
  clave: string;
  titulo: string;
  descripcion: string;
  noindex: boolean;
  cuerpo: Cuerpo;
}

/** Everything the pages need, read once by cargar() (datos.ts). */
export interface Contexto {
  config: ConfigVenta;
  legalConfig: ConfigLegal;
  dic: Record<Idioma, Diccionario>;
  planes: Planes;
  contenido: Contenido;
  /** Stylesheet address in the <link> of every page */
  cssHref: string;
}

/** What build.js needs from datos.ts. */
export interface Datos extends Contexto {
  css: Buffer;
  /** "css/sitio.<hash>.css" */
  cssArchivo: string;
  /** [page key, language] pairs of the sitemap */
  urls: Array<[string, Idioma]>;
  /** Legal documents are final (not drafts) */
  publicado: boolean;
  paginas: PaginaDef[];
  noEncontrada: PaginaDef;
  /** Number of pages written, 404 included */
  total: number;
}

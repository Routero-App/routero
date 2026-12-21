/* Reads everything the sales website is made of and describes every page (url, metadata, what its <main> shows).
   Plain TypeScript with no JSX, so BOTH sides load it natively: build.js (Node strips the types) for the page list, sitemap and
   stylesheet name, and Next.js (src/pages/) for rendering the pages from the same data.
   Reads the legal documents from ../app/legal (shared with the web app). The site folder is VENTA_RAIZ (set by build.js) or the current directory.
   Optional environment variables: APP_URL, SITE_URL, BUY_URL (override venta/config.json). */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { leerColecciones } from "./colecciones.ts";
import { leerDocumento } from "./legal.ts";
import { ARCHIVO_LEGAL, IDIOMAS, ruta, SLUGS, registrarRutas, traducir } from "./textos.ts";
import type {
  ClaveLegal,
  ConfigLegal,
  ConfigVenta,
  Cuerpo,
  Datos,
  Diccionario,
  DocumentoLegal,
  Idioma,
  PaginaDef,
  Planes,
} from "./tipos.ts";

export { ARCHIVO_LEGAL, IDIOMAS, ruta, SLUGS };

/** [page key, body] of the pages every language shares, in the order they are published. */
const PAGINAS_PROPIAS = ["home", "pricing", "faq", "contact"] as const;

/** Title and description of the pages of experiencia.tsx: [key, en title, es title, en description, es description]. */
const PAGINAS_EXPERIENCIA = [
  [
    "product",
    "Product",
    "Producto",
    "Sales, deliveries, payments and team permissions in one workflow.",
    "Ventas, entregas, cobros y permisos del equipo en un mismo proceso.",
  ],
  [
    "start",
    "Get started",
    "Cómo empezar",
    "What to prepare and what happens after you create your Routero account.",
    "Qué preparar y qué pasa después de crear tu cuenta de Routero.",
  ],
  [
    "solutions",
    "Solutions for distributors",
    "Soluciones para distribuidoras",
    "Explore Routero workflows for food, beverages, supplies and small distribution teams.",
    "Conoce procesos de Routero para alimentos, bebidas, suministros y equipos de distribución.",
  ],
  [
    "resources",
    "Resources and setup guides",
    "Recursos y guías",
    "Practical guides for your first sale, routes, receipts and team access.",
    "Guías prácticas de primera venta, rutas, recibos y accesos del equipo.",
  ],
  [
    "demo",
    "Demo and product screens",
    "Demo y pantallas del producto",
    "See real Routero screens with sample data and request a demo by email.",
    "Mira pantallas reales de Routero con datos de ejemplo y solicita una demo por correo.",
  ],
] as const;

let memo: Datos | null = null;

export function cargar(): Datos {
  if (memo) return memo;
  const here = process.env.VENTA_RAIZ || process.cwd();
  const root = path.join(here, "..", "app"); // shared with the web app: legal/ (documents and config.json)
  const config = JSON.parse(fs.readFileSync(path.join(here, "config.json"), "utf8")) as ConfigVenta;
  for (const k of ["APP_URL", "SITE_URL", "BUY_URL"] as const) {
    const value = process.env[k];
    if (value) config[k] = value;
  }
  for (const k of ["APP_URL", "SITE_URL"] as const) {
    if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(config[k].replace(/\/$/, "")))
      throw new Error(k + " debe ser una dirección https:// sin ruta: " + config[k]);
  }
  const legalConfig = JSON.parse(fs.readFileSync(path.join(root, "legal", "config.json"), "utf8")) as ConfigLegal;
  const plans = JSON.parse(fs.readFileSync(path.join(here, "datos", "planes.json"), "utf8")) as Planes;
  const dict = { en: {}, es: {} } as Record<Idioma, Diccionario>;
  for (const l of IDIOMAS)
    dict[l] = JSON.parse(fs.readFileSync(path.join(here, "i18n", l + ".json"), "utf8")) as Diccionario;
  const missingOnes = IDIOMAS.map((l) =>
    Object.keys(dict.en)
      .filter((k) => !(k in dict[l]))
      .concat(Object.keys(dict[l]).filter((k) => !(k in dict.en)))
  );
  if (missingOnes.some((x) => x.length))
    throw new Error("Los diccionarios en/es no tienen las mismas claves: " + missingOnes.flat().join(", "));

  // El nombre depende del contenido: una visita con CSS viejo en caché pide otra URL. (The name hashes the source; build.js minifies the file.)
  const css = fs.readFileSync(path.join(here, "public", "css", "sitio.css"));
  const cssFile = "css/sitio." + createHash("sha256").update(css).digest("hex").slice(0, 16) + ".css";
  const content = leerColecciones(path.join(here, "contenido"));
  registrarRutas(content.guides, content.solutions);
  // `next dev` has no hashed CSS file: it serves public/css/sitio.css directly.
  const cssHref = process.env.VENTA_DEV ? "/css/sitio.css" : "/" + cssFile;
  const t = (l: Idioma, k: string, vars?: Record<string, string | number>) => traducir(dict, l, k, vars);

  const urls: Datos["urls"] = []; // [key, language] listed in the sitemap
  const published = !!legalConfig.publicado;
  const pages: PaginaDef[] = [];
  /** [key, per-language metadata + body] in publication order */
  const own: Array<[string, (l: Idioma) => Omit<PaginaDef, "url" | "lang" | "clave" | "noindex">]> = [
    ...PAGINAS_PROPIAS.map((k): [string, (l: Idioma) => Omit<PaginaDef, "url" | "lang" | "clave" | "noindex">] => [
      k,
      (l) => ({ titulo: t(l, "meta." + k + ".title"), descripcion: t(l, "meta." + k + ".desc"), cuerpo: { tipo: k } }),
    ]),
    ...PAGINAS_EXPERIENCIA.map(
      ([k, en, es, de, ds]): [string, (l: Idioma) => Omit<PaginaDef, "url" | "lang" | "clave" | "noindex">] => [
        k,
        (l) => ({
          titulo: (l === "es" ? es : en) + " | Routero",
          descripcion: l === "es" ? ds : de,
          cuerpo: { tipo: k },
        }),
      ]
    ),
    ...(
      [
        ["guides", "guide"],
        ["solutions", "solution"],
      ] as const
    ).flatMap(([collection, prefix]) =>
      content[collection].map((r): [string, (l: Idioma) => Omit<PaginaDef, "url" | "lang" | "clave" | "noindex">] => [
        prefix + "-" + r.slug,
        (l) => ({
          titulo: r.seo[l].title,
          descripcion: r.seo[l].description,
          cuerpo: { tipo: "detalle", coleccion: collection, registro: r },
        }),
      ])
    ),
  ];
  for (const [key, describe] of own)
    for (const lang of IDIOMAS) {
      pages.push({ url: ruta(lang, key), lang, clave: key, noindex: false, ...describe(lang) });
      urls.push([key, lang]);
    }
  for (const key of Object.keys(ARCHIVO_LEGAL) as ClaveLegal[]) {
    const doc: DocumentoLegal = leerDocumento(root, ARCHIVO_LEGAL[key], legalConfig);
    for (const lang of IDIOMAS) {
      const title = t(lang, "legal." + key + ".title");
      const body: Cuerpo = { tipo: "legal", clave: key, documento: doc };
      pages.push({
        url: ruta(lang, key),
        lang,
        clave: key,
        titulo: title + " | Routero",
        descripcion: t(lang, "legal.meta.desc", { title: title }),
        noindex: !published,
        cuerpo: body,
      });
      if (published) urls.push([key, lang]);
    }
  }
  const notFound: PaginaDef = {
    url: "/404/",
    lang: "en",
    clave: "home",
    titulo: t("en", "notfound.title"),
    descripcion: t("en", "notfound.h"),
    noindex: true,
    cuerpo: { tipo: "noEncontrada" },
  };
  return (memo = {
    config,
    legalConfig,
    dic: dict,
    planes: plans,
    contenido: content,
    cssHref,
    css,
    cssArchivo: cssFile,
    urls,
    publicado: published,
    paginas: pages,
    noEncontrada: notFound,
    total: pages.length + 1,
  });
}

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
  const aqui = process.env.VENTA_RAIZ || process.cwd();
  const raiz = path.join(aqui, "..", "app"); // shared with the web app: legal/ (documents and config.json)
  const config = JSON.parse(fs.readFileSync(path.join(aqui, "config.json"), "utf8")) as ConfigVenta;
  for (const k of ["APP_URL", "SITE_URL", "BUY_URL"] as const) {
    const valor = process.env[k];
    if (valor) config[k] = valor;
  }
  for (const k of ["APP_URL", "SITE_URL"] as const) {
    if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(config[k].replace(/\/$/, "")))
      throw new Error(k + " debe ser una dirección https:// sin ruta: " + config[k]);
  }
  const legalConfig = JSON.parse(fs.readFileSync(path.join(raiz, "legal", "config.json"), "utf8")) as ConfigLegal;
  const planes = JSON.parse(fs.readFileSync(path.join(aqui, "datos", "planes.json"), "utf8")) as Planes;
  const dic = { en: {}, es: {} } as Record<Idioma, Diccionario>;
  for (const l of IDIOMAS)
    dic[l] = JSON.parse(fs.readFileSync(path.join(aqui, "i18n", l + ".json"), "utf8")) as Diccionario;
  const faltan = IDIOMAS.map((l) =>
    Object.keys(dic.en)
      .filter((k) => !(k in dic[l]))
      .concat(Object.keys(dic[l]).filter((k) => !(k in dic.en)))
  );
  if (faltan.some((x) => x.length))
    throw new Error("Los diccionarios en/es no tienen las mismas claves: " + faltan.flat().join(", "));

  // El nombre depende del contenido: una visita con CSS viejo en caché pide otra URL. (The name hashes the source; build.js minifies the file.)
  const css = fs.readFileSync(path.join(aqui, "public", "css", "sitio.css"));
  const cssArchivo = "css/sitio." + createHash("sha256").update(css).digest("hex").slice(0, 16) + ".css";
  const contenido = leerColecciones(path.join(aqui, "contenido"));
  registrarRutas(contenido.guides, contenido.solutions);
  // `next dev` has no hashed CSS file: it serves public/css/sitio.css directly.
  const cssHref = process.env.VENTA_DEV ? "/css/sitio.css" : "/" + cssArchivo;
  const t = (l: Idioma, k: string, vars?: Record<string, string | number>) => traducir(dic, l, k, vars);

  const urls: Datos["urls"] = []; // [key, language] listed in the sitemap
  const publicado = !!legalConfig.publicado;
  const paginas: PaginaDef[] = [];
  /** [key, per-language metadata + body] in publication order */
  const propias: Array<[string, (l: Idioma) => Omit<PaginaDef, "url" | "lang" | "clave" | "noindex">]> = [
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
    ).flatMap(([coleccion, prefijo]) =>
      contenido[coleccion].map((r): [string, (l: Idioma) => Omit<PaginaDef, "url" | "lang" | "clave" | "noindex">] => [
        prefijo + "-" + r.slug,
        (l) => ({
          titulo: r.seo[l].title,
          descripcion: r.seo[l].description,
          cuerpo: { tipo: "detalle", coleccion, registro: r },
        }),
      ])
    ),
  ];
  for (const [clave, describir] of propias)
    for (const lang of IDIOMAS) {
      paginas.push({ url: ruta(lang, clave), lang, clave, noindex: false, ...describir(lang) });
      urls.push([clave, lang]);
    }
  for (const clave of Object.keys(ARCHIVO_LEGAL) as ClaveLegal[]) {
    const documento: DocumentoLegal = leerDocumento(raiz, ARCHIVO_LEGAL[clave], legalConfig);
    for (const lang of IDIOMAS) {
      const titulo = t(lang, "legal." + clave + ".title");
      const cuerpo: Cuerpo = { tipo: "legal", clave, documento };
      paginas.push({
        url: ruta(lang, clave),
        lang,
        clave,
        titulo: titulo + " | Routero",
        descripcion: t(lang, "legal.meta.desc", { title: titulo }),
        noindex: !publicado,
        cuerpo,
      });
      if (publicado) urls.push([clave, lang]);
    }
  }
  const noEncontrada: PaginaDef = {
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
    dic,
    planes,
    contenido,
    cssHref,
    css,
    cssArchivo,
    urls,
    publicado,
    paginas,
    noEncontrada,
    total: paginas.length + 1,
  });
}

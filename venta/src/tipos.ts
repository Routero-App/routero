/** The pieces of a generated page that src/pages/_document.tsx writes (generador.js: partir()). */
export interface PartesPagina {
  lang: string;
  head: string;
  bodyClass: string;
  body: string;
}

/** The optional catch-all segment of src/pages/[[...ruta]].tsx: no segments for "/", ["es", "pricing"] for "/es/pricing/". */
export type ParametrosRuta = { ruta?: string[] };

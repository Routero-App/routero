/** The props of every page of src/pages/: which page of the site to write (src/pages/_document.tsx reads them). */
export interface PropsPagina {
  /** Path with trailing slash: "/", "/es/pricing/", "/404/" */
  url: string;
}

/** The optional catch-all segment of src/pages/[[...ruta]].tsx: no segments for "/", ["es", "pricing"] for "/es/pricing/". */
export type ParametrosRuta = { ruta?: string[] };

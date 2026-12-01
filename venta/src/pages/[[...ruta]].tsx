/* Every page of the site except the 404. The HTML of each one comes from the existing generator (generador.js -> paginas.js, experiencia.js, legal.js);
   this component renders nothing: src/pages/_document.tsx writes the <html lang>, <head> and <body> from the props below. */
import type { GetStaticPathsResult, GetStaticPropsContext, GetStaticPropsResult, PageConfig } from "next";
import { cargar, partir } from "../../generador.js";
import type { ParametrosRuta, PartesPagina } from "../tipos";

export const config: PageConfig = { unstable_runtimeJS: false }; // no <script> in the published HTML

export default function Pagina() {
  return null;
}

export function getStaticPaths(): GetStaticPathsResult<ParametrosRuta> {
  const { html } = cargar();
  return { paths: [...html.keys()].map((u) => ({ params: { ruta: u.split("/").filter(Boolean) } })), fallback: false };
}

export function getStaticProps({ params }: GetStaticPropsContext<ParametrosRuta>): GetStaticPropsResult<PartesPagina> {
  const partes = params!.ruta || []; // getStaticPaths always sends params; ruta is missing only for "/"
  const url = "/" + partes.join("/") + (partes.length ? "/" : "");
  const pagina = cargar().html.get(url);
  if (!pagina) return { notFound: true };
  return { props: partir(pagina) };
}

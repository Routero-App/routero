/* Every page of the site except the 404. The pages are described by sitio/datos.ts and written by the components of src/sitio/;
   this component renders nothing: src/pages/_document.tsx writes the whole document from the `url` prop. */
import type { GetStaticPathsResult, GetStaticPropsContext, GetStaticPropsResult, PageConfig } from "next";
import { cargar } from "../sitio/datos.ts";
import { escribirReferencia } from "../sitio/render.tsx";
import type { ParametrosRuta, PropsPagina } from "../tipos";

export const config: PageConfig = { unstable_runtimeJS: false }; // no <script> in the published HTML

export default function Pagina() {
  return null;
}

export function getStaticPaths(): GetStaticPathsResult<ParametrosRuta> {
  const { paginas } = cargar();
  return { paths: paginas.map((p) => ({ params: { ruta: p.url.split("/").filter(Boolean) } })), fallback: false };
}

export function getStaticProps({ params }: GetStaticPropsContext<ParametrosRuta>): GetStaticPropsResult<PropsPagina> {
  const partes = params!.ruta || []; // getStaticPaths always sends params; ruta is missing only for "/"
  const url = "/" + partes.join("/") + (partes.length ? "/" : "");
  const datos = cargar();
  const pagina = datos.paginas.find((p) => p.url === url);
  if (!pagina) return { notFound: true };
  escribirReferencia(datos, pagina);
  return { props: { url } };
}

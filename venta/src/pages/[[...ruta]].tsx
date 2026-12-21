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
  const { paginas: pages } = cargar();
  return { paths: pages.map((p) => ({ params: { ruta: p.url.split("/").filter(Boolean) } })), fallback: false };
}

export function getStaticProps({ params }: GetStaticPropsContext<ParametrosRuta>): GetStaticPropsResult<PropsPagina> {
  const parts = params!.ruta || []; // getStaticPaths always sends params; ruta is missing only for "/"
  const url = "/" + parts.join("/") + (parts.length ? "/" : "");
  const data = cargar();
  const page = data.paginas.find((p) => p.url === url);
  if (!page) return { notFound: true };
  escribirReferencia(data, page);
  return { props: { url } };
}

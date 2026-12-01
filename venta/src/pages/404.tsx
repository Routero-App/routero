/* Page not found (published as 404.html). Like every page it renders nothing itself: src/pages/_document.tsx writes the document. */
import type { GetStaticPropsResult, PageConfig } from "next";
import { cargar } from "../sitio/datos.ts";
import { escribirReferencia } from "../sitio/render.tsx";
import type { PropsPagina } from "../tipos";

export const config: PageConfig = { unstable_runtimeJS: false };

export default function NoEncontrada() {
  return null;
}

export function getStaticProps(): GetStaticPropsResult<PropsPagina> {
  const datos = cargar();
  escribirReferencia(datos, datos.noEncontrada);
  return { props: { url: datos.noEncontrada.url } };
}

/* Page not found (published as 404.html). Like every page it renders nothing itself: src/pages/_document.tsx writes the document. */
import type { GetStaticPropsResult, PageConfig } from "next";
import { cargar } from "../site/data.ts";
import { escribirReferencia } from "../site/render.tsx";
import type { PropsPagina } from "../types";

export const config: PageConfig = { unstable_runtimeJS: false };

export default function NoEncontrada() {
  return null;
}

export function getStaticProps(): GetStaticPropsResult<PropsPagina> {
  const data = cargar();
  escribirReferencia(data, data.noEncontrada);
  return { props: { url: data.noEncontrada.url } };
}

/* Page not found (published as 404.html). */
import type { GetStaticPropsResult, PageConfig } from "next";
import { cargar, partir } from "../../generador.js";
import type { PartesPagina } from "../tipos";

export const config: PageConfig = { unstable_runtimeJS: false };

export default function NoEncontrada() {
  return null;
}

export function getStaticProps(): GetStaticPropsResult<PartesPagina> {
  return { props: partir(cargar().noEncontrada) };
}

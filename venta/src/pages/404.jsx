/* Page not found (published as 404.html). */
import { cargar, partir } from "../../generador.js";

export const config = { unstable_runtimeJS: false };

export default function NoEncontrada() {
  return null;
}

export function getStaticProps() {
  return { props: partir(cargar().noEncontrada) };
}

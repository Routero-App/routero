/* Every page of the site except the 404. The HTML of each one comes from the existing generator (generador.js -> paginas.js, experiencia.js, legal.js);
   this component renders nothing: src/pages/_document.jsx writes the <html lang>, <head> and <body> from the props below. */
import { cargar, partir } from "../../generador.js";

export const config = { unstable_runtimeJS: false }; // no <script> in the published HTML

export default function Pagina() {
  return null;
}

export function getStaticPaths() {
  const { html } = cargar();
  return { paths: [...html.keys()].map((u) => ({ params: { ruta: u.split("/").filter(Boolean) } })), fallback: false };
}

export function getStaticProps({ params }) {
  const partes = params.ruta || [];
  const url = "/" + partes.join("/") + (partes.length ? "/" : "");
  const pagina = cargar().html.get(url);
  if (!pagina) return { notFound: true };
  return { props: partir(pagina) };
}

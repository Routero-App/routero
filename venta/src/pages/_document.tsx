/* Writes the whole page from the components of src/site/: <html lang>, <head> and <body>. The page components render nothing; the
   `url` prop (getStaticProps, through __NEXT_DATA__) says which page of the site this is.
   next/document's <Head>, <Main> and <NextScript> are NOT used on purpose: they would add a second charset/viewport meta, an empty
   <div id="__next"> and Next's scripts. */
import Document from "next/document";
import { SiteFrame } from "../site/frame.tsx";
import { loadData } from "../site/data.ts";
import type { PageProps } from "../types";

export default class SitioDocument extends Document {
  render() {
    const { url } = this.props.__NEXT_DATA__.props.pageProps as Partial<PageProps>;
    // Next also prerenders its own /_error and /500 pages (no props, never published: build.js only reads the pages of the site)
    if (url === undefined) return <html lang="en" />;
    const data = loadData();
    const page = url === data.noEncontrada.url ? data.noEncontrada : data.paginas.find((p) => p.url === url);
    if (!page) throw new Error("Página desconocida: " + url);
    return <SiteFrame ctx={data} pagina={page} />;
  }
}

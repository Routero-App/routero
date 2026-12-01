/* Writes the page exactly as the generator produced it: <html lang>, the complete <head> and the <body> (class + content).
   next/document's <Head>, <Main> and <NextScript> are NOT used on purpose: they would add a second charset/viewport meta, an empty
   <div id="__next"> and Next's scripts. The pieces arrive as page props (getStaticProps) through __NEXT_DATA__. */
import Document from "next/document";
import type { PartesPagina } from "../tipos";

export default class SitioDocument extends Document {
  render() {
    const { lang, head, bodyClass, body } = this.props.__NEXT_DATA__.props.pageProps as PartesPagina;
    return (
      <html lang={lang}>
        <head dangerouslySetInnerHTML={{ __html: head }} />
        <body className={bodyClass} dangerouslySetInnerHTML={{ __html: body }} />
      </html>
    );
  }
}

/* Chooses the component that writes the <main> of a page from its description (BodyBlock in types.ts). */
import { ContactPage, DemoPage, Detail, QuickStart, Product, Resources, Solutions } from "./experience.tsx";
import { Faq, Home, Legal, NotFound, Pricing } from "./pages.tsx";
import type { BodyBlock as DescripcionCuerpo } from "./types.ts";

export function PageBody({ cuerpo: body }: { cuerpo: DescripcionCuerpo }) {
  switch (body.tipo) {
    case "home":
      return <Home />;
    case "pricing":
      return <Pricing />;
    case "faq":
      return <Faq />;
    case "contact":
      return <ContactPage />;
    case "product":
      return <Product />;
    case "start":
      return <QuickStart />;
    case "solutions":
      return <Solutions />;
    case "resources":
      return <Resources />;
    case "demo":
      return <DemoPage />;
    case "detalle":
      return <Detail coleccion={body.coleccion} registro={body.registro} />;
    case "legal":
      return <Legal clave={body.clave} documento={body.documento} />;
    case "noEncontrada":
      return <NotFound />;
  }
}

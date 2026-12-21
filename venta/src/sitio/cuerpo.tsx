/* Chooses the component that writes the <main> of a page from its description (Cuerpo in tipos.ts). */
import { Contacto, Demostracion, Detalle, InicioRapido, Producto, Recursos, Soluciones } from "./experiencia.tsx";
import { Faq, Home, Legal, NoEncontrada, Precios } from "./paginas.tsx";
import type { Cuerpo as DescripcionCuerpo } from "./tipos.ts";

export function Cuerpo({ cuerpo: body }: { cuerpo: DescripcionCuerpo }) {
  switch (body.tipo) {
    case "home":
      return <Home />;
    case "pricing":
      return <Precios />;
    case "faq":
      return <Faq />;
    case "contact":
      return <Contacto />;
    case "product":
      return <Producto />;
    case "start":
      return <InicioRapido />;
    case "solutions":
      return <Soluciones />;
    case "resources":
      return <Recursos />;
    case "demo":
      return <Demostracion />;
    case "detalle":
      return <Detalle coleccion={body.coleccion} registro={body.registro} />;
    case "legal":
      return <Legal clave={body.clave} documento={body.documento} />;
    case "noEncontrada":
      return <NoEncontrada />;
  }
}

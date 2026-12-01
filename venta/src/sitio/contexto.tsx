/* What every component of a page can ask for: the site data (Contexto), the page being written and the language helpers.
   A React context, so the components do not pass the same four values to each other. */
import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import { crearAyudas } from "./textos.ts";
import type { Ayudas } from "./textos.ts";
import type { Contexto, Idioma } from "./tipos.ts";

export interface EstadoPagina {
  ctx: Contexto;
  ayudas: Ayudas;
  /** Key of the page being written (navigation highlight, body class, canonical) */
  clave: string;
}

const ContextoPagina = createContext<EstadoPagina | null>(null);

export function ProveedorPagina(props: { ctx: Contexto; lang: Idioma; clave: string; children: ReactNode }) {
  const estado: EstadoPagina = { ctx: props.ctx, ayudas: crearAyudas(props.ctx, props.lang), clave: props.clave };
  return <ContextoPagina value={estado}>{props.children}</ContextoPagina>;
}

export function usarPagina(): EstadoPagina {
  const estado = useContext(ContextoPagina);
  if (!estado) throw new Error("Falta ProveedorPagina");
  return estado;
}

/** Language helpers (t, ruta, urls) of the page being written. */
export function usarAyudas(): Ayudas {
  return usarPagina().ayudas;
}

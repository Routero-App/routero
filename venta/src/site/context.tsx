/* What every component of a page can ask for: the site data (PageContext), the page being written and the language helpers.
   A React context, so the components do not pass the same four values to each other. */
import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import { createHelpers } from "./texts.ts";
import type { Helpers } from "./texts.ts";
import type { PageContext, Lang } from "./types.ts";

export interface PageState {
  ctx: PageContext;
  ayudas: Helpers;
  /** Key of the page being written (navigation highlight, body class, canonical) */
  clave: string;
}

const ContextoPagina = createContext<PageState | null>(null);

export function PageProvider(props: { ctx: PageContext; lang: Lang; clave: string; children: ReactNode }) {
  const state: PageState = { ctx: props.ctx, ayudas: createHelpers(props.ctx, props.lang), clave: props.clave };
  return <ContextoPagina value={state}>{props.children}</ContextoPagina>;
}

export function usePage(): PageState {
  const state = useContext(ContextoPagina);
  if (!state) throw new Error("PageProvider is missing");
  return state;
}

/** Language helpers (t, ruta, urls) of the page being written. */
export function useHelpers(): Helpers {
  return usePage().ayudas;
}

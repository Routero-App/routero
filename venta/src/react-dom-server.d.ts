/* The one function of react-dom/server the site uses. (@types/react-dom is not a dependency of venta, which adds nothing for this.) */
declare module "react-dom/server" {
  import type { ReactNode } from "react";
  /** Writes the element to HTML with no React bookkeeping attributes or comments. */
  export function renderToStaticMarkup(element: ReactNode): string;
}

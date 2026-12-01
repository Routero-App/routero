/* Route "/" (index.html). The whole screen lives in the shell (src/pages/_document.tsx) and is drawn by the plain-JavaScript app
   in public/js/. No React runtime in the browser: the exported page is static HTML plus the app's own scripts. */
import type { PageConfig } from "next";

export const config: PageConfig = { unstable_runtimeJS: false };

export default function Inicio() {
  return null;
}

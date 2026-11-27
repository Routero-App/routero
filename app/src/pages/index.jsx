/* Route "/" (index.html). The whole screen lives in the shell (src/pages/_document.jsx) and is drawn by the plain-JavaScript app
   in public/js/. No React runtime in the browser: the exported page is static HTML plus the app's own scripts. */
export const config = { unstable_runtimeJS: false };

export default function Inicio() {
  return null;
}

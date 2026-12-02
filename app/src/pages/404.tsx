/* Any path other than "/" (for example /login). The published site has no 404 page: Cloudflare Pages serves index.html for an
   unknown path, so Routero opens and shows sign-in or the app. This page makes `npm run dev` do the same. Without it, Next shows
   its own 404 page inside the app shell (src/pages/_document.tsx): the app starts on top of "This page could not be found", and
   that page's dark-mode style turns the whole app black. Like "/", it renders nothing: the screen is the shell, drawn by public/js/.
   It is not published (build.js only takes out/index.html). */
import type { PageConfig } from "next";

export const config: PageConfig = { unstable_runtimeJS: false };

export default function RutaDesconocida() {
  return null;
}

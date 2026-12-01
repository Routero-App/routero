/* Next.js configuration of the Routero web app.
   output "export": static site in out/ (index.html + everything in public/), served by Cloudflare Pages after build.js compiles it
   into dist/sitio, and copied into the native app (app-nativa/www). No server, no API routes, no image optimization. */
// @ts-check

/** @type {import('next').NextConfig} */
const config = {
  output: "export",
  turbopack: {
    root: import.meta.dirname,
  },
  images: { unoptimized: true },
  poweredByHeader: false,
  reactStrictMode: true,
  trailingSlash: false,
};

export default config;

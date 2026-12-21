/* Next.js configuration of the Routero web app.
   output "export": static site in out/ (index.html + everything in public/), served by Cloudflare Pages after build.js compiles it
   into dist/sitio, and copied into the native app (native-app/www). No server, no API routes, no image optimization. */
// @ts-check
import fs from "node:fs";
import path from "node:path";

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
  // `npm run dev` only: no Next.js "N" badge in the bottom-left corner (it covered the sidebar's Accessibility button). Compile and
  // runtime errors are still shown. The published site never has it (static export, no Next.js runtime). The sales site does the same.
  devIndicators: false,
  allowedDevOrigins: ["**.run.app", "**.localhost", "localhost", "127.0.0.1"],
};

const bunInParent = path.resolve(import.meta.dirname, "..", "node_modules", ".bun");
const bunInGrandparent = path.resolve(import.meta.dirname, "..", "..", "node_modules", ".bun");
if (config.turbopack) {
  if (fs.existsSync(bunInParent)) config.turbopack.root = path.resolve(import.meta.dirname, "..");
  else if (fs.existsSync(bunInGrandparent)) config.turbopack.root = path.resolve(import.meta.dirname, "..", "..");
}

export default config;

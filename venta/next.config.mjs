/* Next.js is used ONLY as the static-site generator: `output: "export"` writes plain HTML to out/ and no JavaScript runs in the browser
   (every page sets unstable_runtimeJS = false). build.js runs `next build` and then turns out/ into the published folder. */
// @ts-check

/** @type {import('next').NextConfig} */
const config = {
  output: "export",
  trailingSlash: true, // /pricing/ -> pricing/index.html, as the site has always been published
  reactStrictMode: true,
  poweredByHeader: false,
  images: { unoptimized: true },
  devIndicators: false,
};
export default config;

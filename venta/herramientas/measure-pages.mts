/*
  venta/herramientas/measure-pages.mts — Image weight and load time of the built sales website, on a simulated slow phone and on a computer.
  A tool, not a test: it prints numbers to compare before and after a change; nothing passes or fails.

  Usage (from the repository root, after `node venta/build.js`):
      node venta/herramientas/measure-pages.mts [--dist DIR] [--loads N]     DIR defaults to venta/dist, N to 5

  Phone: 390 px, 3x screen, 1.6 Mbps, 150 ms, processor 4 times slower. Computer: 1440 px, 1x, no limits.
  For each page: first load (before scrolling) and whole page (scrolled to the end), images only; median time at which the main
  content was painted (LCP) and the layout shift after scrolling (CLS). The local server compresses text as Cloudflare does.
*/
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import zlib from "node:zlib";
import { chromium, type Browser } from "playwright";

const option = (name: string, or: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : or;
};
const DIST = path.resolve(option("--dist", path.join(import.meta.dirname, "..", "dist")));
const LOADS = Number(option("--loads", "5"));
const PAGES = ["/", "/demo/"];
const MIME: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css",
  svg: "image/svg+xml",
  webp: "image/webp",
  avif: "image/avif",
  png: "image/png",
  ico: "image/x-icon",
  woff2: "font/woff2",
};
const DEVICES = {
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  computer: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
};

const server = http.createServer((req, res) => {
  const route = new URL(req.url!, "http://x").pathname;
  const file = path.join(DIST, route.endsWith("/") ? route + "index.html" : route);
  if (!file.startsWith(DIST) || !fs.existsSync(file)) return void res.writeHead(404).end();
  const kind = MIME[path.extname(file).slice(1)] ?? "application/octet-stream";
  const text = /^text|svg/.test(kind);
  const body = text ? zlib.gzipSync(fs.readFileSync(file)) : fs.readFileSync(file);
  res.writeHead(200, { "content-type": kind, ...(text ? { "content-encoding": "gzip" } : {}) }).end(body);
});

async function load(nav: Browser, url: string, device: keyof typeof DEVICES) {
  const ctx = await nav.newContext(DEVICES[device]);
  const pg = await ctx.newPage();
  const cdp = await ctx.newCDPSession(pg);
  await cdp.send("Network.enable");
  if (device === "phone") {
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 150,
      downloadThroughput: 200_000,
      uploadThroughput: 93_750,
    });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  }
  const images = new Map<string, string>();
  let imageBytes = 0,
    allBytes = 0;
  const files: string[] = [];
  cdp.on("Network.responseReceived", (e) => {
    if (e.type === "Image") images.set(e.requestId, new URL(e.response.url).pathname);
  });
  cdp.on("Network.loadingFinished", (e) => {
    allBytes += e.encodedDataLength;
    const name = images.get(e.requestId);
    if (!name) return;
    imageBytes += e.encodedDataLength;
    if (!name.endsWith(".svg")) files.push(name.replace("/img/", ""));
  });
  await pg.addInitScript(() => {
    const w = window as any;
    w.lcp = w.cls = 0;
    new PerformanceObserver((l) => l.getEntries().forEach((e) => (w.lcp = e.startTime))).observe({
      type: "largest-contentful-paint",
      buffered: true,
    });
    new PerformanceObserver((l) => l.getEntries().forEach((e: any) => e.hadRecentInput || (w.cls += e.value))).observe({
      type: "layout-shift",
      buffered: true,
    });
  });
  await pg.goto(url, { waitUntil: "networkidle" });
  const first = { imageBytes, allBytes, lcp: await pg.evaluate(() => (window as any).lcp as number) };
  const height = await pg.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < height; y += 600) {
    await pg.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), y);
    await pg.waitForTimeout(60);
  }
  await pg.waitForLoadState("networkidle");
  await pg.waitForFunction(() => [...document.images].every((i) => i.complete));
  const cls = await pg.evaluate(() => (window as any).cls as number);
  await ctx.close();
  return { ...first, whole: imageBytes, cls, files };
}

const median = (n: number[]) => n.sort((a, b) => a - b)[Math.floor(n.length / 2)];
const kb = (n: number) => (n / 1024).toFixed(0).padStart(4) + " KB";

await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
try {
  for (const device of ["phone", "computer"] as const)
    for (const page of PAGES) {
      const runs: Awaited<ReturnType<typeof load>>[] = [];
      for (let i = 0; i < LOADS; i++) runs.push(await load(nav, origin + page, device));
      const of = (k: "imageBytes" | "allBytes" | "whole" | "lcp" | "cls") => median(runs.map((r) => r[k]));
      console.log(
        `${device.padEnd(8)} ${page.padEnd(7)} images: first load ${kb(of("imageBytes"))}, whole page ${kb(of("whole"))} | everything, first load ${kb(of("allBytes"))} | main content ${(of("lcp") / 1000).toFixed(2)} s | layout shift ${of("cls").toFixed(3)}`
      );
      console.log("         " + runs[0].files.join(" "));
    }
} finally {
  await nav.close();
  server.close();
}

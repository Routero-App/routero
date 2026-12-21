/* Page not found (published as 404.html). Like every page it renders nothing itself: src/pages/_document.tsx writes the document. */
import type { GetStaticPropsResult, PageConfig } from "next";
import { loadData } from "../site/data.ts";
import { writeReference } from "../site/render.tsx";
import type { PageProps } from "../types";

export const config: PageConfig = { unstable_runtimeJS: false };

export default function NotFound() {
  return null;
}

export function getStaticProps(): GetStaticPropsResult<PageProps> {
  const data = loadData();
  writeReference(data, data.noEncontrada);
  return { props: { url: data.noEncontrada.url } };
}

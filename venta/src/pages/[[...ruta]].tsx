/* Every page of the site except the 404. The pages are described by sitio/data.ts and written by the components of src/site/;
   this component renders nothing: src/pages/_document.tsx writes the whole document from the `url` prop. */
import type { GetStaticPathsResult, GetStaticPropsContext, GetStaticPropsResult, PageConfig } from "next";
import { loadData } from "../site/data.ts";
import { writeReference } from "../site/render.tsx";
import type { RouteParams, PageProps } from "../types";

export const config: PageConfig = { unstable_runtimeJS: false }; // no <script> in the published HTML

export default function SitePage() {
  return null;
}

export function getStaticPaths(): GetStaticPathsResult<RouteParams> {
  const { paginas: pages } = loadData();
  return { paths: pages.map((p) => ({ params: { ruta: p.url.split("/").filter(Boolean) } })), fallback: false };
}

export function getStaticProps({ params }: GetStaticPropsContext<RouteParams>): GetStaticPropsResult<PageProps> {
  const parts = params!.ruta || []; // getStaticPaths always sends params; ruta is missing only for "/"
  const url = "/" + parts.join("/") + (parts.length ? "/" : "");
  const data = loadData();
  const page = data.paginas.find((p) => p.url === url);
  if (!page) return { notFound: true };
  writeReference(data, page);
  return { props: { url } };
}

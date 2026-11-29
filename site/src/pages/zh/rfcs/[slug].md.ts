import type { APIRoute } from "astro";
import { loadSiteRfcs } from "../../../lib/rfcs";

export function getStaticPaths() {
  return loadSiteRfcs()
    .filter((doc) => Boolean(doc.rawZh))
    .map((doc) => ({
      params: { slug: doc.slug },
      props: { raw: doc.rawZh ?? doc.rawEn },
    }));
}

export const GET: APIRoute = ({ props }) => {
  return new Response(String(props.raw ?? ""), {
    headers: { "content-type": "text/markdown; charset=utf-8" },
  });
};

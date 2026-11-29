import type { APIRoute } from "astro";
import { loadRfcReadme } from "../../lib/rfcs";

export const GET: APIRoute = () => {
  return new Response(loadRfcReadme(), {
    headers: { "content-type": "text/markdown; charset=utf-8" },
  });
};

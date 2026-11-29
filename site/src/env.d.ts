/// <reference types="astro/client" />

declare module "virtual:artspec-rfc-prs" {
  import type { RfcPrRecord } from "artspec";
  export const updatedAt: string;
  export const prs: RfcPrRecord[];
  const data: { updatedAt: string; prs: RfcPrRecord[] };
  export default data;
}

declare module "virtual:artspec-changelog" {
  import type { ChangelogRelease } from "artspec";
  export const releases: ChangelogRelease[];
  export default releases;
}

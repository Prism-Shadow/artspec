/** SemVer 2.0 pattern for RFC versions (`vMAJOR.MINOR.PATCH` with optional prerelease/build). */
const SEMVER_STRICT =
  /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

const SEMVER_FLEX =
  /^v?(0|[1-9]\d*)(?:\.(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?)?(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export interface SemverTuple {
  major: number;
  minor: number;
  patch: number;
  pre: string;
}

export function isSemver(version: string): boolean {
  const m = SEMVER_STRICT.exec(version.trim());
  return Boolean(m) && !(m![1] === "0" && m![2] === "0" && m![3] === "0");
}

export function isBareSemver(version: string): boolean {
  const m = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/.exec(version.trim());
  return Boolean(m);
}

export function parseSemverTuple(version: string | undefined): SemverTuple | null {
  const m = SEMVER_FLEX.exec((version ?? "").trim());
  if (!m) return null;
  const major = Number(m[1]);
  const minor = Number(m[2] ?? "0");
  const patch = Number(m[3] ?? "0");
  if (major === 0 && minor === 0 && patch === 0) return null;
  return { major, minor, patch, pre: m[4] ?? "" };
}

function comparePreRelease(a: string, b: string): number {
  const pa = a.split(".");
  const pb = b.split(".");
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const ia = pa[i];
    const ib = pb[i];
    if (ia === undefined) return -1;
    if (ib === undefined) return 1;
    if (ia === ib) continue;
    const na = /^(?:0|[1-9]\d*)$/.test(ia);
    const nb = /^(?:0|[1-9]\d*)$/.test(ib);
    if (na && nb) return Number(ia) - Number(ib);
    if (na) return -1;
    if (nb) return 1;
    return ia < ib ? -1 : 1;
  }
  return 0;
}

export function compareSemver(a?: string, b?: string): number {
  const ta = parseSemverTuple(a);
  const tb = parseSemverTuple(b);
  if (!ta && !tb) return 0;
  if (!ta) return -1;
  if (!tb) return 1;
  const core = ta.major - tb.major || ta.minor - tb.minor || ta.patch - tb.patch;
  if (core !== 0) return core;
  if (!ta.pre && !tb.pre) return 0;
  if (!ta.pre && tb.pre) return 1;
  if (ta.pre && !tb.pre) return -1;
  return comparePreRelease(ta.pre, tb.pre);
}

export function isMajorRfcVersion(version: string): boolean {
  const t = parseSemverTuple(version);
  if (!t || t.pre) return false;
  if (t.major > 0) return t.minor === 0 && t.patch === 0;
  if (t.minor > 0) return t.patch === 0;
  return t.patch > 0;
}

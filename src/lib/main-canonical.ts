/**
 * Satellite pages that have an equivalent on koleksidrpinguin.com declare that
 * page as canonical (and use it in og:url / JSON-LD url and @id). Visitors still
 * browse and watch on videyy.icu / videqsss.icu; only the Google signal moves.
 *
 * Unique satellite pages (about, legal, /kirim, and English landings that do not
 * exist on the main site) keep a self-canonical. Home pagination is dropped
 * rather than pointed at a different video list on the main site.
 */
import { decodePublicPath, localizedPath, type PublicLanguage } from "./public-locale.ts";

export const MAIN_ORIGIN = "https://koleksidrpinguin.com";

/** English /en/<slug> landings that currently exist on koleksidrpinguin.com (Dec 2026). */
const MAIN_EN_SLUGS = new Set([
  "indonesian-amateur",
  "indo-hijab",
  "indonesian-milf",
  "indo-viral",
  "indonesian-live",
  "indonesian-wife",
  "malay-indo",
  "indo-western",
  "indonesian-tiktok",
  "indonesian-outdoor",
  "indonesian-bathroom",
  "indonesian-cheating",
  "indo-chinese",
  "indonesian-hotel",
  "indonesian-doggy",
  "indonesian-threesome",
  "indonesian-pregnant",
  "indo-ojol",
  "indonesian-webcam",
  "indonesian-couple",
  "indonesian-boarding-house",
  "indonesian-ex",
  "indonesian-neighbor",
  "indonesian-office",
  "indonesian-famous",
  "malaysian-hijab",
  "indonesian-softcore-films",
  "indonesian-dirty-talk",
]);

const SELF_ROOTS = new Set([
  "tentang",
  "kontak",
  "syarat",
  "terms",
  "privacy",
  "privasi",
  "2257",
  "dmca",
  "teman",
  "kirim",
  "campur",
  "putarin",
  "laporan",
]);

export type CanonicalDecision =
  | { kind: "main"; path: string }
  | { kind: "self" }
  | { kind: "drop" };

function barePath(pathname: string): string {
  const path = pathname.split(/[?#]/)[0];
  if (path.length > 1 && path.endsWith("/")) return path.replace(/\/+$/, "") || "/";
  return path || "/";
}

function paged(base: string, page: number): string {
  return page > 1 ? `${base}/halaman/${page}` : base;
}

function localePath(decoded: string, language: PublicLanguage): string {
  return localizedPath(decoded, language);
}

export function canonicalDecision(pathname: string): CanonicalDecision {
  const raw = barePath(pathname);
  const { language, path } = decodePublicPath(raw);

  if (path === "/" || path === "") {
    return { kind: "main", path: localePath("/", language) };
  }

  // Home pagination lists different videos than the main site at the same page number.
  if (/^\/halaman\/[1-9]\d*$/.test(path)) {
    return { kind: "drop" };
  }

  const watch = /^\/(?:watch|v)\/([A-Za-z0-9_-]{3,64})$/.exec(path);
  if (watch) {
    return { kind: "main", path: localePath(`/watch/${watch[1]}`, language) };
  }

  if (path === "/cari" || path === "/genre") {
    return { kind: "main", path: localePath("/cari", language) };
  }
  if (path === "/en") {
    return { kind: "main", path: "/en" };
  }

  const keyword = /^\/(cari|genre)\/([a-z0-9-]+)(?:\/halaman\/([1-9]\d*))?$/.exec(path);
  if (keyword) {
    const page = Number(keyword[3] || "1");
    const dest = page > 5 ? 1 : page;
    return { kind: "main", path: localePath(paged(`/cari/${keyword[2]}`, dest), language) };
  }

  const english = /^\/en\/([a-z0-9-]+)(?:\/halaman\/([1-9]\d*))?$/.exec(path);
  if (english) {
    if (!MAIN_EN_SLUGS.has(english[1])) return { kind: "self" };
    const page = Number(english[2] || "1");
    const dest = page > 5 ? 1 : page;
    return { kind: "main", path: paged(`/en/${english[1]}`, dest) };
  }

  const root = path.slice(1).split("/")[0] || "";
  if (SELF_ROOTS.has(root)) return { kind: "self" };

  // /kategori is folded into the satellite home; the equivalent is the main home.
  if (path === "/kategori" || path.startsWith("/kategori/")) {
    return { kind: "main", path: localePath("/", language) };
  }

  return { kind: "drop" };
}

/** Full koleksidrpinguin.com URL when a matching page exists, otherwise null. */
export function mainCanonicalHref(pathname: string): string | null {
  const decision = canonicalDecision(pathname);
  return decision.kind === "main" ? MAIN_ORIGIN + decision.path : null;
}

const ASSET_PATH = /^\/(og|thumb|og\.jpg|og-v2\.jpg|icon-512\.png|brand-poster|favicon)/i;

function rewriteUrlString(value: string, language: PublicLanguage): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return value;
  }
  if (url.origin !== "https://videyy.icu" && url.origin !== "https://videqsss.icu") return value;
  const hash = url.hash;
  if (hash === "#website" || hash === "#organization") {
    return `${MAIN_ORIGIN}/${hash}`;
  }
  if (ASSET_PATH.test(url.pathname)) return value;
  const mapped = mainCanonicalHref(url.pathname);
  if (!mapped) return value;
  // Prefer the language of the page when the stored URL was the unlocalized /watch/id form.
  if (/^\/watch\/[A-Za-z0-9_-]+$/.test(barePath(url.pathname)) && language !== "id") {
    return MAIN_ORIGIN + localePath(`/watch/${barePath(url.pathname).slice("/watch/".length)}`, language);
  }
  return mapped + url.search + hash;
}

/** Rewrite page URLs and graph @id values in JSON-LD so they follow the main-site canonical. */
export function rewriteSeoJsonLd(data: unknown, language: PublicLanguage = "id"): unknown {
  if (typeof data === "string") {
    const trimmed = data.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return JSON.stringify(rewriteSeoJsonLd(JSON.parse(trimmed), language));
      } catch {
        return data;
      }
    }
    return rewriteUrlString(data, language);
  }
  if (Array.isArray(data)) return data.map((item) => rewriteSeoJsonLd(item, language));
  if (data && typeof data === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      if (key === "thumbnailUrl" || key === "logo" || key === "image" || key === "contentUrl" || key === "embedUrl") {
        out[key] = value && typeof value === "object" ? rewriteSeoJsonLd(value, language) : value;
        continue;
      }
      if ((key === "url" || key === "@id" || key === "mainEntityOfPage" || key === "item" || key === "target") && typeof value === "string") {
        out[key] = rewriteUrlString(value, language);
        continue;
      }
      out[key] = rewriteSeoJsonLd(value, language);
    }
    if (typeof out["@id"] === "string" && String(out["@id"]).startsWith(`${MAIN_ORIGIN}/#organization`) && out["@type"] === "Organization") {
      out.name = "Koleksi Dr. Pinguin";
      if (typeof out.email === "string" && /videyy|videqsss/i.test(out.email)) delete out.email;
    }
    return out;
  }
  return data;
}

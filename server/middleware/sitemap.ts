import { canonicalDecision } from "../../src/lib/main-canonical";
import { languageFamily } from "../../src/lib/language-family";
/**
 * Dynamic sitemap for Google Search Console.
 * Nitro middleware (Cloudflare) — do not keep static public/sitemap*.xml or they shadow this.
 * Includes Google video sitemap extension (video:video) for /watch entries.
 */
import { DEFAULT_PAGE_SIZE } from "../../src/lib/catalog/types";
import { listCategory, listLatest } from "../../src/lib/catalog/local";
import { LANDINGS, LANDING_INDEX_PAGES, LANDING_MIN_VIDEOS, LANDING_PAGE_SIZE, LANDING_POOL, acceptLandingCard } from "../../src/lib/catalog/landing";
import { isMinorContentTitle } from "../../src/lib/catalog/minor-detector.js";
import { isSeoBlockedId } from "../../src/lib/catalog/seo-block";
import { STATIC_PAGE_LASTMOD } from "../../src/lib/catalog/lastmod.js";
import { listSitemapWatchEntries } from "../../src/lib/catalog/sitemap-entries";
import { enHref, keywordHref, keywordRoot } from "../../src/lib/catalog/halaman";
import { indexableEnLandings } from "../../src/lib/catalog/en-landing-query";
import { IS_VIDEQSSS, SITE_ORIGIN, cleanDisplayTitle, publicWatchDescription, seoVideoThumbnail } from "../../src/lib/seo";

interface SitemapEvent {
  url: URL;
  req: { method: string; headers: Headers };
}

/** Small child sitemaps (≤1000 URLs) so Google fetches/processes each quickly. */
const WATCH_CHUNK = 1_000;

const LEGAL_PATHS = ["/tentang", "/syarat", "/privasi", "/2257", "/dmca", "/kontak", "/teman"] as const;

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function urlEntry(loc: string, opts?: { changefreq?: string; priority?: string; lastmod?: string }): string {
  const parts = [`  <url>`, `    <loc>${escapeXml(loc)}</loc>`];
  if (opts?.lastmod) parts.push(`    <lastmod>${escapeXml(opts.lastmod)}</lastmod>`);
  if (opts?.changefreq) parts.push(`    <changefreq>${opts.changefreq}</changefreq>`);
  if (opts?.priority) parts.push(`    <priority>${opts.priority}</priority>`);
  parts.push(`  </url>`);
  return parts.join("\n");
}

/** Newest upload date among watch entries (home lastmod). */
function newestLastmod(entries: Array<{ lastmod?: string }>): string | undefined {
  let all: string | undefined;
  for (const e of entries) {
    if (e.lastmod && (!all || e.lastmod > all)) all = e.lastmod;
  }
  return all;
}

/** /cari/<slug> landings that are indexable, plus how many /halaman pages stay in the sitemap. */
async function indexableLandings(): Promise<Array<{ slug: string; pages: number }>> {
  const out: Array<{ slug: string; pages: number }> = [];
  for (const l of LANDINGS) {
    try {
      const pool = await listCategory(l.category, 1, LANDING_POOL);
      const clean = pool.items.filter(
        (c) => acceptLandingCard(c, l) && !isMinorContentTitle(c.title) && !isSeoBlockedId(c.id),
      );
      if (clean.length < LANDING_MIN_VIDEOS) continue;
      const pages = Math.min(LANDING_INDEX_PAGES, Math.max(1, Math.ceil(clean.length / LANDING_PAGE_SIZE)));
      out.push({ slug: l.slug, pages });
    } catch {
      /* skip this landing */
    }
  }
  return out;
}

function pageEntries(
  lastmod: string | undefined,
  landings: Array<{ slug: string; pages: number }> = [],
  homePages = 1,
  enLandings: Array<{ slug: string; pages: number }> = [],
): string[] {
  const out: string[] = [
    urlEntry(`${SITE_ORIGIN}/`, { changefreq: "hourly", priority: "1.0", lastmod }),
    ...Array.from({ length: Math.max(0, homePages - 1) }, (_, i) =>
      urlEntry(`${SITE_ORIGIN}/halaman/${i + 2}`, { changefreq: "hourly", priority: "0.8", lastmod }),
    ),
  ];
  // videqsss is English-only: its Indonesian /genre pages 301 to /en, so only /en goes in its sitemap.
  const idLandings = IS_VIDEQSSS ? [] : landings;
  if (!IS_VIDEQSSS) {
    const hub = keywordRoot() === "genre" ? "/genre" : "/cari";
    out.push(urlEntry(`${SITE_ORIGIN}${hub}`, { changefreq: "weekly", priority: "0.6", lastmod: "2026-11-05" }));
  }
  for (const landing of idLandings) {
    out.push(urlEntry(`${SITE_ORIGIN}${keywordHref(landing.slug, 1)}`, { changefreq: "daily", priority: "0.6" }));
    for (let n = 2; n <= landing.pages; n++) {
      out.push(urlEntry(`${SITE_ORIGIN}${keywordHref(landing.slug, n)}`, { changefreq: "daily", priority: "0.5" }));
    }
  }
  out.push(urlEntry(`${SITE_ORIGIN}/en`, { changefreq: "weekly", priority: "0.6", lastmod: IS_VIDEQSSS ? "2026-11-20" : "2026-11-13" }));
  for (const landing of enLandings) {
    out.push(urlEntry(`${SITE_ORIGIN}${enHref(landing.slug, 1)}`, { changefreq: "daily", priority: "0.6" }));
    for (let n = 2; n <= landing.pages; n++) {
      out.push(urlEntry(`${SITE_ORIGIN}${enHref(landing.slug, n)}`, { changefreq: "daily", priority: "0.5" }));
    }
  }
  for (const path of LEGAL_PATHS) {
    out.push(urlEntry(`${SITE_ORIGIN}${path}`, { changefreq: "monthly", priority: "0.3", lastmod: STATIC_PAGE_LASTMOD[path] }));
  }
  if (!IS_VIDEQSSS) {
    out.push(
      urlEntry(`${SITE_ORIGIN}/kirim`, {
        changefreq: "monthly",
        priority: "0.3",
        lastmod: STATIC_PAGE_LASTMOD["/kirim"],
      }),
    );
  }
  return out;
}

function videoBlock(item: Awaited<ReturnType<typeof listSitemapWatchEntries>>[number]): string {
  const pageUrl = `${SITE_ORIGIN}/watch/${encodeURIComponent(item.id)}`;
  const title = cleanDisplayTitle(item.title || "") || "Video";
  // id/duration/year make each description its own (seeded variants + real facts), not one template.
  const desc = publicWatchDescription({
    id: item.id,
    title,
    category: item.category || null,
    duration: item.duration ?? null,
    description: item.description ?? null,
  });
  const thumb = seoVideoThumbnail(item.id, item.thumbnail);
  const player = item.embed || pageUrl;
  const parts = [
    `    <video:video>`,
    `      <video:thumbnail_loc>${escapeXml(thumb)}</video:thumbnail_loc>`,
    `      <video:title>${escapeXml(title.slice(0, 100))}</video:title>`,
    `      <video:description>${escapeXml(desc.slice(0, 2048))}</video:description>`,
    `      <video:player_loc>${escapeXml(player)}</video:player_loc>`,
  ];
  if (item.duration && item.duration <= 28800) parts.push(`      <video:duration>${item.duration}</video:duration>`);
  if (item.lastmod) parts.push(`      <video:publication_date>${escapeXml(item.lastmod)}</video:publication_date>`);
  parts.push(`      <video:family_friendly>no</video:family_friendly>`, `    </video:video>`);
  return parts.join("\n");
}

function watchEntries(
  entries: Awaited<ReturnType<typeof listSitemapWatchEntries>>,
  start: number,
  end: number,
): string[] {
  return entries.slice(start, end).map((item) => {
    const base = urlEntry(`${SITE_ORIGIN}/watch/${encodeURIComponent(item.id)}`, {
      changefreq: "weekly",
      priority: "0.6",
      lastmod: item.lastmod,
    });
    return base.replace(/\n  <\/url>$/, `\n${videoBlock(item)}\n  </url>`);
  });
}

function localizedEntries(entries: string[], satelliteOnly: boolean) {
  const seen = new Set<string>();
  return entries.flatMap(entry => {
    const value = /<loc>([^<]+)<\/loc>/.exec(entry)?.[1];
    if (!value) return [entry];
    const base = new URL(value.replaceAll("&amp;", "&"));
    const urls = languageFamily(base.pathname + base.search);
    return [...new Set(Object.values(urls))].flatMap(path => {
      const url = new URL(path, base.origin).href;
      if (satelliteOnly && canonicalDecision(path).kind !== "self") return [];
      if (seen.has(url)) return [];
      seen.add(url);
      return [entry.replace("<loc>" + value + "</loc>", "<loc>" + escapeXml(url) + "</loc>")];
    });
  });
}

function wrapUrlset(body: string[], satelliteOnly = false): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">\n${localizedEntries(body, satelliteOnly).join("\n")}\n</urlset>\n`;
}

function wrapIndex(locs: Array<{ loc: string; lastmod?: string }>): string {
  const rows = locs.map((x) => {
    const bits = [`  <sitemap>`, `    <loc>${escapeXml(x.loc)}</loc>`];
    if (x.lastmod) bits.push(`    <lastmod>${escapeXml(x.lastmod)}</lastmod>`);
    bits.push(`  </sitemap>`);
    return bits.join("\n");
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</sitemapindex>\n`;
}

function xmlResponse(method: string, xml: string): Response {
  return new Response(method === "HEAD" ? null : xml, {
    status: 200,
    headers: {
      "content-type": "application/xml; charset=utf-8",
      "cache-control": "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}

function errorXml(method: string, message: string): Response {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><!-- ${escapeXml(message)} --></urlset>\n`;
  return new Response(method === "HEAD" ? null : xml, {
    status: 500,
    headers: { "content-type": "application/xml; charset=utf-8" },
  });
}

async function buildSatellitePagesXml(): Promise<string> {
  const pages = LEGAL_PATHS.map(path => urlEntry(SITE_ORIGIN + path, { lastmod: STATIC_PAGE_LASTMOD[path] }));
  for (const landing of await indexableEnLandings()) {
    for (let page = 1; page <= landing.pages; page++) {
      pages.push(urlEntry(SITE_ORIGIN + enHref(landing.slug, page)));
    }
  }
  return wrapUrlset(pages, true);
}

async function buildPagesXml(): Promise<string> {
  const [entries, landings, enLandings, latest] = await Promise.all([
    listSitemapWatchEntries(),
    indexableLandings(),
    indexableEnLandings(),
    listLatest(1, 1).catch(() => ({ total: 0 })),
  ]);
  const homePages = Math.min(5, Math.max(1, Math.ceil((latest.total || 0) / DEFAULT_PAGE_SIZE)));
  return wrapUrlset(pageEntries(newestLastmod(entries), landings, homePages, enLandings));
}

async function buildWatchXml(chunkIndex?: number): Promise<{ xml: string; total: number; chunks: number }> {
  const entries = await listSitemapWatchEntries();
  const chunks = Math.max(1, Math.ceil(entries.length / WATCH_CHUNK));
  const idx = chunkIndex == null ? 0 : chunkIndex;
  if (idx < 0 || idx >= chunks) {
    return { xml: wrapUrlset([]), total: entries.length, chunks };
  }
  const start = idx * WATCH_CHUNK;
  const end = Math.min(entries.length, start + WATCH_CHUNK);
  return {
    xml: wrapUrlset(watchEntries(entries, start, end)),
    total: entries.length,
    chunks,
  };
}

function maxLastmod(list: Array<{ lastmod?: string }>): string | undefined {
  let best: string | undefined;
  for (const e of list) if (e.lastmod && (!best || e.lastmod > best)) best = e.lastmod;
  return best;
}

async function buildRootXml(): Promise<string> {
  // Always a sitemap index: pages + watch chunks of ≤1000 URLs, ordered by popularity.
  const entries = await listSitemapWatchEntries();
  const watchChunks = Math.max(1, Math.ceil(Math.max(entries.length, 1) / WATCH_CHUNK));
  const locs: Array<{ loc: string; lastmod?: string }> = [
    { loc: `${SITE_ORIGIN}/sitemap-pages.xml`, lastmod: maxLastmod(entries) },
  ];
  for (let i = 1; i <= watchChunks; i++) {
    const slice = entries.slice((i - 1) * WATCH_CHUNK, i * WATCH_CHUNK);
    locs.push({ loc: `${SITE_ORIGIN}/sitemap-watch-${i}.xml`, lastmod: maxLastmod(slice) });
  }
  return wrapIndex(locs);
}

type EdgeCache = { match(req: Request): Promise<Response | undefined>; put(req: Request, res: Response): Promise<void> };

function edgeCache(): EdgeCache | undefined {
  return (globalThis as unknown as { caches?: { default?: EdgeCache } }).caches?.default;
}

export default async function sitemapMiddleware(
  event: SitemapEvent,
  next: () => unknown | Promise<unknown>,
): Promise<unknown> {
  const method = (event.req.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") return next();

  const path = event.url.pathname;
  const isRoot = path === "/sitemap.xml";
  if (isRoot) return xmlResponse(method, wrapIndex([{ loc: SITE_ORIGIN + "/sitemap-satellite.xml" }]));
  const isCatalog = path === "/catalog-index.xml";
  const isSatellite = path === "/sitemap-satellite.xml";
  const isPages = path === "/sitemap-pages.xml";
  const isWatch = path === "/sitemap-watch.xml";
  const watchChunkMatch = path.match(/^\/sitemap-watch-(\d+)\.xml$/);
  if (!isCatalog && !isSatellite && !isPages && !isWatch && !watchChunkMatch) return next();

  // Edge cache (Cache API, per colo, 1 jam): bots hitting the sitemap don't rebuild it each time.
  const edge = edgeCache();
  const key = new Request(`${SITE_ORIGIN}${path}`);
  if (edge) {
    const hit = await edge.match(key).catch(() => undefined);
    if (hit) {
      return new Response(method === "HEAD" ? null : hit.body, {
        status: 200,
        headers: {
          "content-type": "application/xml; charset=utf-8",
          "cache-control": "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
          "x-sitemap-cache": "HIT",
        },
      });
    }
  }

  try {
    let xml: string;
    if (isSatellite) xml = await buildSatellitePagesXml();
    else if (isPages) xml = await buildPagesXml();
    else if (isWatch) xml = (await buildWatchXml(0)).xml;
    else if (watchChunkMatch) {
      const n = Number(watchChunkMatch[1]);
      const built = await buildWatchXml(n - 1);
      if (n < 1 || n > built.chunks) return new Response("Not Found", { status: 404 });
      xml = built.xml;
    } else xml = await buildRootXml();
    if (edge) await edge.put(key, xmlResponse("GET", xml)).catch(() => undefined);
    return xmlResponse(method, xml);
  } catch (err) {
    const message = err instanceof Error ? err.message : "sitemap error";
    return errorXml(method, message);
  }
}

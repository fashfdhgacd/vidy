/**
 * public/robots.txt is written for videyy.icu. On a videqsss build any host
 * mention must use videqsss.icu. No Sitemap line: indexable pages canonical
 * to koleksidrpinguin.com, so the satellite sitemap would list non-canonical URLs.
 */
export function robotsTxtForOrigin(source: string, origin: string): string {
  let host = "";
  try {
    host = new URL(origin).host;
  } catch {
    return source;
  }
  if (!host || host === "videyy.icu") return source;
  return source.replaceAll("videyy.icu", host);
}

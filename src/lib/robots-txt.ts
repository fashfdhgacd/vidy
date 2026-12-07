/** Resolve the sitemap host for the active satellite. */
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

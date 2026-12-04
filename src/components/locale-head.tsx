import { Asset, useRouter, useRouterState, useTags } from "@tanstack/react-router";
import { SITE_ORIGIN } from "@/lib/seo";
import { languageFamily } from "@/lib/language-family";
import { decodePublicPath, languageCodes } from "@/lib/public-locale";
import { pageCopy } from "@/lib/page-copy";
import { MAIN_ORIGIN, canonicalDecision, rewriteSeoJsonLd } from "@/lib/main-canonical";

export function LocaleHead() {
  const tags = useTags();
  const nonce = useRouter().options.ssr?.nonce;
  const href = useRouterState({ select: s => s.location.publicHref });
  const { language, path } = decodePublicPath(href.split(/[?#]/)[0]);
  const canonical = tags.find(t => t.tag === "link" && t.attrs?.rel === "canonical");
  if (!canonical?.attrs?.href || path.startsWith("/pemilik")) {
    return <>{tags.map(t => <Asset {...t} nonce={nonce} key={JSON.stringify(t)} />)}</>;
  }
  const base = new URL(canonical.attrs.href, SITE_ORIGIN);
  // Use the public (localized) path. Route heads often pass an unlocalized /watch/id href.
  const publicDecision = canonicalDecision(href.split(/[?#]/)[0]);
  const urls = languageFamily(base.pathname + base.search);
  const selfUrl = new URL(urls[language], base.origin).href;
  const mainPath = publicDecision.kind === "main" ? publicDecision.path : null;
  const url = mainPath ? MAIN_ORIGIN + mainPath : selfUrl;
  const original = tags.find(t => t.tag === "title")?.children;
  const copy = pageCopy(path, language, String(original ?? ""), new URL(href, base.origin).searchParams.get("q"));
  const codes = { ms: "ms_MY", id: "id_ID", en: "en_US" };
  const drop = publicDecision.kind === "drop";
  const hreflangUrls = mainPath
    ? languageFamily(mainPath)
    : urls;
  const hreflangOrigin = mainPath ? MAIN_ORIGIN : base.origin;
  return <>
    {tags.map(t => {
      if (t.tag === "link" && (t.attrs?.rel === "canonical" || t.attrs?.hrefLang || t.attrs?.hreflang)) return null;
      if (copy && t.tag === "title") return <title key="title">{copy.title}</title>;
      if (t.tag === "script" && t.attrs?.type === "application/ld+json" && t.children != null) {
        return <Asset {...t} nonce={nonce} key={JSON.stringify(t)} children={rewriteSeoJsonLd(t.children, language) as typeof t.children} />;
      }
      if (t.tag === "meta") {
        const field = t.attrs?.property || t.attrs?.name;
        if (field === "og:url") {
          if (drop) return null;
          return <meta key="og:url" {...t.attrs} content={url} />;
        }
        const content = field === "og:locale" ? codes[language]
          : ["og:title", "twitter:title"].includes(field) ? copy?.title
          : ["description", "og:description", "twitter:description"].includes(field) ? copy?.description : null;
        if (content) return <meta key={field} {...t.attrs} content={content} />;
      }
      return <Asset {...t} key={JSON.stringify(t)} nonce={nonce} />;
    })}
    {drop ? null : <link rel="canonical" href={url} />}
    {drop ? null : (["ms","id","en"] as const).map(l => <link key={l} rel="alternate" hrefLang={languageCodes[l]} href={new URL(hreflangUrls[l], hreflangOrigin).href} />)}
    {drop ? null : <link rel="alternate" hrefLang="x-default" href={new URL(hreflangUrls.ms, hreflangOrigin).href} />}
  </>;
}

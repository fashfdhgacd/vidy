import assert from "node:assert/strict";
import test from "node:test";
import { MAIN_ORIGIN, canonicalDecision, mainCanonicalHref, rewriteSeoJsonLd } from "./main-canonical.ts";

test("home, watch, and keyword pages point at the matching main-site URL", () => {
  assert.deepEqual(canonicalDecision("/ms"), { kind: "main", path: "/ms" });
  assert.deepEqual(canonicalDecision("/id"), { kind: "main", path: "/id" });
  assert.deepEqual(canonicalDecision("/en/home"), { kind: "main", path: "/en/home" });
  assert.deepEqual(canonicalDecision("/"), { kind: "main", path: "/ms" });
  assert.equal(mainCanonicalHref("/ms/watch/by-8yjdxnragmxw"), `${MAIN_ORIGIN}/ms/watch/by-8yjdxnragmxw`);
  assert.equal(mainCanonicalHref("/watch/by-8yjdxnragmxw"), `${MAIN_ORIGIN}/watch/by-8yjdxnragmxw`);
  assert.equal(mainCanonicalHref("/en/watch/by-8yjdxnragmxw"), `${MAIN_ORIGIN}/en/watch/by-8yjdxnragmxw`);
  assert.equal(mainCanonicalHref("/cari"), `${MAIN_ORIGIN}/cari`);
  assert.equal(mainCanonicalHref("/ms/genre/bokep-indo-amatir"), `${MAIN_ORIGIN}/ms/cari/bokep-indo-amatir`);
  assert.equal(mainCanonicalHref("/cari/bokep-videy-indo/halaman/2"), `${MAIN_ORIGIN}/cari/bokep-videy-indo/halaman/2`);
  assert.equal(mainCanonicalHref("/en/indo-hijab"), `${MAIN_ORIGIN}/en/indo-hijab`);
});

test("unique satellite pages keep a self-canonical; unmatched lists drop it", () => {
  assert.equal(canonicalDecision("/ms/tentang").kind, "self");
  assert.equal(canonicalDecision("/ms/kirim").kind, "self");
  assert.equal(canonicalDecision("/en/asian-ai").kind, "self");
  assert.equal(canonicalDecision("/ms/halaman/2").kind, "drop");
  assert.equal(canonicalDecision("/halaman/295").kind, "drop");
  assert.equal(mainCanonicalHref("/ms/tentang"), null);
  assert.equal(mainCanonicalHref("/ms/halaman/2"), null);
});

test("deep keyword pages fold to page 1 of the main landing, not a random home URL", () => {
  assert.equal(mainCanonicalHref("/cari/bokep-videy-indo/halaman/9"), `${MAIN_ORIGIN}/cari/bokep-videy-indo`);
});

test("JSON-LD page urls and graph ids move to the main site; thumbs stay put", () => {
  const out = rewriteSeoJsonLd(
    {
      "@type": "VideoObject",
      url: "https://videyy.icu/watch/by-8yjdxnragmxw",
      mainEntityOfPage: "https://videyy.icu/watch/by-8yjdxnragmxw",
      thumbnailUrl: "https://videyy.icu/og/by-8yjdxnragmxw.jpg",
      isPartOf: { "@id": "https://videyy.icu/#website" },
      publisher: { "@type": "Organization", "@id": "https://videyy.icu/#organization", name: "Videy Hub", email: "dmca@videyy.icu", url: "https://videyy.icu/" },
    },
    "ms",
  ) as Record<string, unknown>;
  assert.equal(out.url, `${MAIN_ORIGIN}/ms/watch/by-8yjdxnragmxw`);
  assert.equal(out.thumbnailUrl, "https://videyy.icu/og/by-8yjdxnragmxw.jpg");
  assert.equal((out.isPartOf as { "@id": string })["@id"], `${MAIN_ORIGIN}/#website`);
  const pub = out.publisher as { name: string; email?: string; "@id": string };
  assert.equal(pub["@id"], `${MAIN_ORIGIN}/#organization`);
  assert.equal(pub.name, "Koleksi Dr. Pinguin");
  assert.equal(pub.email, undefined);
});

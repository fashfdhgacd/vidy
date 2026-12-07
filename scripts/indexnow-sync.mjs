#!/usr/bin/env node
/**
 * IndexNow sync (Bing, Yandex, Seznam, Naver, Yep; DuckDuckGo and Ecosia read Bing's index).
 *
 * Reads the LIVE sitemap index (so every URL sent is already deployed), compares each
 * `<loc> <lastmod>` with data/indexnow-urls.txt, and POSTs only new, changed or removed URLs to
 * api.indexnow.org in small POSTs (100 URL each, max 500 per run, new /watch pages first). Removed URLs (merged / redirected) are sent too so the
 * engines recrawl them and pick up the 301. Then it rewrites the state file.
 *
 * Runs in GitHub Actions (.github/workflows/indexnow.yml): no Worker env, no KV, no Cloudflare cost
 * beyond a normal crawl of the sitemap (~12 requests per run).
 *
 *   node scripts/indexnow-sync.mjs --site=videqsss   same for videqsss.icu (own key + state)
 *   node scripts/indexnow-sync.mjs            submit the diff, update state
 *   node scripts/indexnow-sync.mjs --all      submit every sitemap URL once, update state
 *   node scripts/indexnow-sync.mjs --dry-run  print what would be sent, change nothing
 *
 * Google does not use IndexNow; it reads the sitemap from robots.txt / Search Console.
 */
import { readFile, rename, writeFile } from "node:fs/promises";
import { parseIndexNowState, planIndexNowSync, prioritizeIndexNow } from "./lib/indexnow-sync-lib.mjs";

/**
 * One script, one state file per satellite host (`--site videyy|videqsss`, default videyy).
 * Each host has its own public key file in public/ (both builds serve all of public/).
 */
const SITES = {
  videyy: { origin: "https://videyy.icu", key: "73356680884e9de90f845b0907eb4053", state: "../data/indexnow-urls.txt" },
  videqsss: { origin: "https://videqsss.icu", key: "34776cb0e75d82e12409aa3b3c9b5eea", state: "../data/indexnow-urls-videqsss.txt" },
};
const siteArg = process.argv.find((a) => a.startsWith("--site="))?.slice("--site=".length) || "videyy";
const SITE = SITES[siteArg];
if (!SITE) throw new Error(`--site tidak dikenal: ${siteArg}`);
const ORIGIN = SITE.origin;
const HOST = new URL(ORIGIN).host;
const KEY = SITE.key;
const ENDPOINTS = ["https://api.indexnow.org/indexnow", "https://yandex.com/indexnow"];
const STATE = new URL(SITE.state, import.meta.url);
/**
 * Small submissions: Bing Webmaster flags big "batch mode" dumps. Each POST carries at most
 * MAX_PER_POST URLs with a pause between POSTs, and one run sends at most MAX_PER_RUN URLs;
 * the rest stay out of state so the next run (every 6 h / after the next upload) sends them.
 */
const MAX_PER_POST = 100;
const MAX_PER_RUN = 500;
const POST_GAP_MS = 3000;
/** Cap on removed URLs per run, so a broken sitemap can never flood the engines. */
const MAX_REMOVED = 2000;

const args = new Set(process.argv.slice(2));
let ALL = args.has("--all");
/** --seed-if-empty: with no state file yet, drip-submit the whole sitemap (MAX_PER_RUN per run). */
const SEED = args.has("--seed-if-empty");
const DRY = args.has("--dry-run");

async function getText(url) {
  for (let i = 1; i <= 3; i++) {
    try {
      const r = await fetch(url, { headers: { "user-agent": "koleksi-indexnow-sync/1.0" } });
      if (r.ok) return await r.text();
      console.warn(`${url} -> HTTP ${r.status}`);
    } catch (e) {
      console.warn(`${url} -> ${e.message}`);
    }
    await new Promise((res) => setTimeout(res, 2000 * i));
  }
  throw new Error(`gagal ambil ${url}`);
}

const unxml = (s) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");

/** [{loc, lastmod}] for each <tag> block (url or sitemap). */
function blocks(xml, tag) {
  const out = [];
  const re = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g");
  for (const m of xml.matchAll(re)) {
    const loc = /<loc>([^<]+)<\/loc>/.exec(m[1])?.[1];
    if (!loc) continue;
    const lastmod = /<lastmod>([^<]+)<\/lastmod>/.exec(m[1])?.[1] || "";
    out.push({ loc: unxml(loc.trim()), lastmod: lastmod.trim() });
  }
  return out;
}

/** path -> lastmod, from the live sitemap index and all child sitemaps. */
async function liveUrls() {
  const index = blocks(await getText(`${ORIGIN}/catalog-index.xml`), "sitemap");
  if (!index.length) throw new Error("sitemap index kosong");
  const map = new Map();
  for (const s of index) {
    const urls = blocks(await getText(s.loc), "url");
    if (!urls.length) throw new Error(`${s.loc} kosong`);
    for (const u of urls) {
      if (!u.loc.startsWith(`${ORIGIN}/`)) continue;
      map.set(u.loc.slice(ORIGIN.length), u.lastmod || "-");
    }
  }
  return map;
}

async function readState() {
  try {
    return parseIndexNowState(await readFile(STATE, "utf8"));
  } catch (e) {
    if (e?.code === "ENOENT") return null;
    throw e;
  }
}

/** Returns how many URLs were accepted; stops early while a new key is still being verified. */
async function submit(urls) {
  let sent = 0;
  for (let i = 0; i < urls.length; i += MAX_PER_POST) {
    if (i > 0) await new Promise((res) => setTimeout(res, POST_GAP_MS));
    const urlList = urls.slice(i, i + MAX_PER_POST);
    const payload = JSON.stringify({ host: HOST, key: KEY, keyLocation: `${ORIGIN}/${KEY}.txt`, urlList });
    for (const [n, endpoint] of ENDPOINTS.entries()) {
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json; charset=utf-8" },
        body: payload,
      });
      const body = (await r.text()).slice(0, 300);
      console.log(`IndexNow ${new URL(endpoint).host} POST ${urlList.length} URL -> HTTP ${r.status} ${body}`);
      const ok = r.status === 200 || r.status === 202;
      // New key: the shared endpoint answers 403 SiteVerificationNotCompleted until it has read the
      // key file. Not an error: stop; the unsent URLs stay out of state and go out on a later run.
      if (n === 0 && r.status === 403 && body.includes("SiteVerificationNotCompleted")) {
        console.log("Verifikasi key IndexNow belum selesai; sisa URL dikirim run berikutnya.");
        return sent;
      }
      // Shared endpoint must accept (200/202). A Yandex blip does not fail the run.
      if (n === 0 && !ok) throw new Error(`IndexNow HTTP ${r.status}`);
      if (n > 0 && !ok) console.warn(`Yandex IndexNow HTTP ${r.status}`);
    }
    sent += urlList.length;
  }
  return sent;
}

const live = await liveUrls();
const prev = await readState();
if (!prev && SEED) ALL = true;
console.log(`sitemap live: ${live.size} URL; state: ${prev ? prev.size : "belum ada"}`);
if (prev && prev.size > 100 && live.size < prev.size * 0.5) {
  throw new Error(
    `sitemap live cuma ${live.size} URL (state ${prev.size}); dibatalkan, state tidak diubah`,
  );
}

if (!prev && !ALL) console.log("state belum ada: dicatat saja, tidak ada yang dikirim");
const { send, next } = planIndexNowSync(live, prev, { all: ALL, maxRemoved: MAX_REMOVED });
if (prev && !ALL) {
  const removedCount = send.filter((path) => !live.has(path)).length;
  console.log(`baru/berubah: ${send.length - removedCount}; hilang dari sitemap: ${removedCount}`);
  if (next.size > live.size) console.log(`sisa URL hilang dalam antrean: ${next.size - live.size}`);
}
// New /watch pages first, then everything else; anything over MAX_PER_RUN waits for the next run.
const ordered = prioritizeIndexNow([...new Set(send)], prev);
const deferred = ordered.slice(MAX_PER_RUN);
for (const path of deferred) {
  if (prev?.has(path)) next.set(path, prev.get(path));
  else next.delete(path);
}
if (deferred.length) console.log(`ditunda ke run berikutnya: ${deferred.length} URL`);
const urls = ordered.slice(0, MAX_PER_RUN).map((p) => ORIGIN + p);
if (DRY) {
  console.log(`[dry-run] akan dikirim ${urls.length} URL`, urls.slice(0, 10));
  process.exit(0);
}
if (urls.length) {
  const sent = await submit(urls);
  // Unsent URLs (key still being verified): keep them out of state so a later run sends them.
  for (const url of urls.slice(sent)) {
    const path = url.slice(ORIGIN.length);
    if (prev?.has(path)) next.set(path, prev.get(path));
    else next.delete(path);
  }
} else console.log("tidak ada URL baru");

const lines = [...next]
  .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  .map(([p, m]) => `${p} ${m}`);
const tempState = new URL(`../data/indexnow-urls.txt.${process.pid}.tmp`, import.meta.url);
await writeFile(tempState, lines.join("\n") + "\n");
await rename(tempState, STATE);
console.log(`state ditulis: ${lines.length} baris`);

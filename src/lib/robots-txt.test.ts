import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { robotsTxtForOrigin } from "./robots-txt.ts";

const template = readFileSync(new URL("../../public/robots.txt", import.meta.url), "utf8");

test("robots.txt advertises the active satellite sitemap", () => {
  const videyy = robotsTxtForOrigin(template, "https://videyy.icu");
  const videqsss = robotsTxtForOrigin(template, "https://videqsss.icu");
  assert.equal(videyy, template);
  assert.ok(videyy.includes("Sitemap: https://videyy.icu/sitemap.xml"));
  assert.ok(videqsss.includes("Sitemap: https://videqsss.icu/sitemap.xml"));
  assert.equal(videqsss.includes("videyy.icu"), false);
  assert.equal(videqsss.includes("koleksidrpinguin.com"), false);
});

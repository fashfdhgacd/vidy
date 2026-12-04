import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { robotsTxtForOrigin } from "./robots-txt.ts";

const template = readFileSync(new URL("../../public/robots.txt", import.meta.url), "utf8");

test("robots.txt does not advertise a satellite sitemap (pages canonical to the main site)", () => {
  assert.doesNotMatch(template, /^Sitemap:/m);
  const videyy = robotsTxtForOrigin(template, "https://videyy.icu");
  const videqsss = robotsTxtForOrigin(template, "https://videqsss.icu");
  assert.equal(videyy, template);
  assert.doesNotMatch(videyy, /^Sitemap:/m);
  assert.doesNotMatch(videqsss, /^Sitemap:/m);
  assert.equal(videqsss.includes("videyy.icu"), false);
  assert.equal(videqsss.includes("koleksidrpinguin.com"), false);
});

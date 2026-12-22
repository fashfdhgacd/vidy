import assert from "node:assert/strict";
import test from "node:test";
import { catalogSnapshotUrl, videqsssUsesOwnCatalog, allowsSource } from "./site-sources.ts";

const config = {
  sites: {
    videyy: { enabled: true, sources: "all" as const },
    videqsss: { enabled: true, sources: ["indoav", "userbokep"] },
  },
};

test("videqsss keeps only IndoAV and UserBokep", () => {
  assert.equal(allowsSource({ embed: "https://tv1.indoav.app/e/a" }, "videqsss", config), true);
  assert.equal(allowsSource({ source: "UserBokep", embed: "https://tv1.userbokep.com/e/b" }, "videqsss", config), true);
  assert.equal(allowsSource({ embed: "https://cdn.videy.co/v.mp4", source: "Videy" }, "videqsss", config), false);
  assert.equal(allowsSource({ embed: "https://putarin.com/e/c" }, "videqsss", config), false);
});

test("videyy keeps every source, including ones videqsss drops", () => {
  assert.equal(allowsSource({ embed: "https://cdn.videy.co/v.mp4" }, "videyy", config), true);
  assert.equal(allowsSource({ embed: "https://tv1.indoav.app/e/a" }, "videyy", config), true);
});

test("a disabled site config drops the catalog", () => {
  assert.equal(allowsSource({ embed: "https://tv1.indoav.app/e/a" }, "videqsss", { sites: { videqsss: { enabled: false, sources: ["indoav"] } } }), false);
});

test("videqsss: every host except Videy", () => {
  const cfg = { sites: { videqsss: { enabled: true, sources: "all" as const, exclude: ["videy"] } } };
  for (const it of [
    { source: "IndoAV", embed: "https://tv1.indoav.app/e/x" },
    { source: "Byse", embed: "https://byse.sx/e/x" },
    { source: "Vidara", embed: "https://vidara.so/e/x" },
    { source: "LuluStream", embed: "https://lulustream.com/e/x" },
    { source: "Streamtape", embed: "https://streamtape.com/e/x" },
  ])
    assert.equal(allowsSource(it, "videqsss", cfg), true, it.source);
  assert.equal(allowsSource({ source: "Videy", direct: "https://cdn.videy.co/x.mp4" }, "videqsss", cfg), false);
  assert.equal(allowsSource({ source: "", direct: "https://cdn2.aceimg.com/abc.mp4" }, "videqsss", cfg), false);
  assert.equal(allowsSource({ source: "Videy" }, "videyy", { sites: { videyy: { sources: "all" as const } } }), true);
});

test("videqsss can leave out LuluStream (embed restricted to whitelisted domains)", () => {
  const cfg = { sites: { videqsss: { sources: "all" as const, exclude: ["videy", "lulu"] } } };
  assert.equal(allowsSource({ source: "LuluStream", embed: "https://lplaygo.com/e/x" }, "videqsss", cfg), false);
  assert.equal(allowsSource({ source: "lplaygo.com", embed: "https://lplaygo.com/e/x" }, "videqsss", cfg), false);
  assert.equal(allowsSource({ source: "Byse", embed: "https://bysejikuar.com/e/x" }, "videqsss", cfg), true);
  assert.equal(allowsSource({ source: "LuluStream", embed: "https://lplaygo.com/e/x" }, "videyy", { sites: { videyy: { sources: "all" as const } } }), true);
});

test("videqsss keeps the shared catalog until the folder import is recorded", () => {
  assert.equal(videqsssUsesOwnCatalog({ importedAt: null, items: [] }, "videqsss"), false);
  assert.equal(videqsssUsesOwnCatalog({ importedAt: "2026-11-10T00:00:00.000Z", items: [] }, "videqsss"), true);
  assert.equal(videqsssUsesOwnCatalog({ importedAt: "2026-11-10T00:00:00.000Z" }, "videyy"), false);
});

test("catalog snapshot keys use the build site and isolate deploys and owner edits", () => {
  const key = catalogSnapshotUrl("videqsss", 2, "buildA", "listA");
  assert.equal(key, "https://videqsss.icu/__catalog-snapshot/s2/buildA/listA");
  for (const site of ["videyy", undefined, "untrusted.example"]) {
    assert.equal(catalogSnapshotUrl(site, 2, "buildA", "listA"), "https://videyy.icu/__catalog-snapshot/s2/buildA/listA");
  }
  assert.notEqual(key, catalogSnapshotUrl("videqsss", 2, "buildB", "listA"));
  assert.notEqual(key, catalogSnapshotUrl("videqsss", 2, "buildA", "listB"));
});

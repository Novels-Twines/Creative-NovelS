import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(root, "index.html"), "utf8");
const app = readFileSync(resolve(root, "assets/js/app.js"), "utf8");
const css = readFileSync(resolve(root, "assets/css/style.css"), "utf8");
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
assert.equal(new Set(ids).size, ids.length, "HTML IDs must be unique");
for (const id of ["mainContent", "page-home", "page-novels", "page-color", "page-library", "page-about", "page-privacy", "page-reader", "readerContent", "readerShare", "readerMeta", "colorSearch", "colorSortFilter", "colorResultCount", "readerProgressTrack"]) {
  assert.ok(ids.includes(id), `Missing required HTML element: #${id}`);
}
for (const feature of ["filteredColorStories", "episodeRequestId", "updateReaderProgress", "shareCurrentEpisode", "renderNextEpisodeCard", "novel-continuity-table", "novel-episode-end", "novel-continuation", "novel-screen-caption", "novel-scene-setting"]) {
  assert.ok(app.includes(feature), `Missing front-end interaction: ${feature}`);
}
for (const match of app.matchAll(/from\s+["'](\.\/[^"']+)["']/g)) {
  const target = resolve(root, "assets/js", match[1]);
  assert.ok(existsSync(target), `Missing JavaScript module: ${match[1]}`);
}
for (const selector of [".novel-next-episode", ".novel-continuity-table", ".novel-episode-end", ".novel-continuation", ".novel-screen-caption", ".novel-scene-setting"]) {
  assert.ok(css.includes(selector), `Missing reader presentation style: ${selector}`);
}
JSON.parse(readFileSync(resolve(root, "site.webmanifest"), "utf8"));
assert.ok(existsSync(resolve(root, "404.html")), "GitHub Pages 404 page must exist");
assert.ok(html.includes('rel="canonical"'), "Canonical URL metadata must exist");
assert.ok(html.includes('application/ld+json'), "Structured website metadata must exist");
console.log("Novels-Twines static site checks passed.");

import syntaxHighlight from "@11ty/eleventy-plugin-syntaxhighlight";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { paletteCss } from "../theme/generate-palettes.mjs";
import { palettes } from "../theme/palettes.mjs";
import { readSite } from "./site.mjs";

const theme = file => readFileSync(new URL(`../theme/${file}`, import.meta.url), "utf8");
const css = ["base.css", "layout.css", "content.css", "prism.css"].map(theme).concat(paletteCss).join("\n");
const stylesheet = `sitekit-${createHash("sha256").update(css).digest("hex").slice(0, 12)}.css`;

export default function configure(config) {
  const site = readSite();
  config.addWatchTarget("site.json", { resetConfig: true });
  // Eleventy's programmatic config callback ignores returned engine options.
  config.on("eleventy.config", instance => {
    const options = instance.getConfig();
    options.markdownTemplateEngine = "njk";
    options.htmlTemplateEngine = "njk";
  });
  config.addGlobalData("site", site);
  config.addGlobalData("layout", "layout.njk");
  config.addGlobalData("stylesheet", stylesheet);
  config.addGlobalData("paletteIds", palettes.map(p => p.id));
  config.addTemplate("_includes/layout.njk", theme("layout.njk"));
  config.addPlugin(syntaxHighlight, {
    init({ Prism }) {
      Prism.languages.coh = {
        status: { pattern: /\b(PASS|FAIL|WARN|BROKEN|UNMAPPED)\b/, alias: "important" },
        entity: { pattern: /\b(SPEC|AC|EVIDENCE|INTENT|LINKS)\b/, alias: "keyword" },
        path: { pattern: /\b(?:app|spec|test|src|lib|crates|packages)\/[\w./-]+\b/, alias: "url" },
        slug: { pattern: /\b[a-z][a-z0-9]*(?:[-/][a-z0-9]+)+\b/, alias: "symbol" },
      };
    },
  });
  for (const name of site.collections ?? []) {
    if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`Invalid collection: ${name}`);
    config.addCollection(name, api => api.getFilteredByGlob(`src/${name}/*.md`)
      .filter(p => p.page.url && p.page.url !== `/${name}/`)
      .sort((a, b) => a.page.url.localeCompare(b.page.url)));
  }
  for (const file of ["assets", "proofs", "_redirects"]) {
    config.addPassthroughCopy(`src/${file}`);
  }
  const raw = { layout: null, eleventyExcludeFromCollections: true };
  config.addTemplate("sitekit-css.njk", css, { ...raw, permalink: `/assets/${stylesheet}` });
  if (existsSync("src/_headers")) config.addPassthroughCopy("src/_headers");
  else config.addTemplate("sitekit-headers.njk", theme("_headers"), { ...raw, permalink: "/_headers" });
  for (const file of ["robots.njk", "sitemap.xml.njk"]) {
    if (!existsSync(`src/${file}`)) config.addTemplate(file, theme(file), raw);
  }
}

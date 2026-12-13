import Eleventy from "@11ty/eleventy";
import { existsSync } from "node:fs";
import configure from "./eleventy.mjs";

export async function build(output = "public", serve = false) {
  if (!existsSync("src/index.md")) throw new Error("Missing src/index.md");
  const eleventy = new Eleventy("src", output, {
    // An external config file moves Eleventy's watcher root outside the site.
    configPath: false,
    config: configure,
    runMode: serve ? "serve" : "build",
    quietMode: true,
  });
  if (serve) {
    await eleventy.init();
    await eleventy.watch();
    await eleventy.serve();
  } else {
    await eleventy.write();
    if (!existsSync(`${output}/index.html`)) throw new Error("Build produced no index.html");
  }
}

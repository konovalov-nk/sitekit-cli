#!/usr/bin/env node
import { parseArgs } from "node:util";
import { account, readSite, setup } from "./lib/site.mjs";
import { init, publish, push } from "./lib/publish.mjs";

const help = `sitekit — Markdown → Eleventy → pgs.sh + Cloudflare

  sitekit setup [env-file]     Save account settings once (or use exported variables)
  sitekit init <domain>        Create a site directory and local Git repository
  sitekit dev                  Preview locally and watch src/
  sitekit build                Render src/ into public/
  sitekit push                 Push commits to origin; create a private GitHub repo if needed
  sitekit deploy               Build and upload to pgs.sh
  sitekit dns                  Configure Cloudflare DNS
  sitekit publish              Build, upload and configure DNS

Use --dry-run on push, deploy, dns or publish to preview offline.`;

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { help: { type: "boolean", short: "h" }, "dry-run": { type: "boolean" } },
  });
  const [action, arg] = positionals;
  if (values.help || !action || action === "help") return console.log(help);
  const remote = ["push", "publish", "deploy", "dns"].includes(action);
  if (positionals.length > (["setup", "init"].includes(action) ? 2 : 1) || (!remote && values["dry-run"])) {
    throw new Error(help);
  }
  if (action === "init" && arg) return init(arg);
  if (action === "setup") return setup(arg);
  if (action === "dev" || action === "build") {
    readSite();
    const { build } = await import("./lib/build.mjs");
    return build("public", action === "dev");
  }
  if (!remote) throw new Error(help);
  const site = readSite();
  const credentials = account();
  const dryRun = values["dry-run"] || /^(true|1)$/i.test(credentials.DRY_RUN);
  if (action === "push") return push(site, credentials, dryRun);
  return publish(action, site, credentials, dryRun);
}

try {
  await main();
} catch (error) {
  console.error(`sitekit: ${error.message}`);
  process.exitCode = 1;
}

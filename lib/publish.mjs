import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { domainName } from "./site.mjs";
import { prepareDns, recordsFor } from "./dns.mjs";

function run(bin, ...args) {
  execFileSync(bin, args, { stdio: "inherit" });
}

export function init(input) {
  const domain = domainName(input);
  mkdirSync(domain);
  process.chdir(domain);
  mkdirSync("src");
  writeFileSync("site.json", JSON.stringify({ domain }, null, 2) + "\n");
  writeFileSync("src/index.md", `# ${domain}\n`);
  writeFileSync(".gitignore", "/public/\n/.sitekit-*/\n.env\n.env.*\n");
  run("git", "init", "-b", "main");
  console.log(`cd ${domain}\nsitekit dev`);
}

export function push(site, { GITHUB_OWNER }, dryRun) {
  if (!existsSync(".git")) throw new Error("Run push from the site's Git root");
  const remotes = execFileSync("git", ["remote"], { encoding: "utf8" }).split("\n");
  if (!remotes.includes("origin")) {
    if (GITHUB_OWNER && !/^[a-z0-9][a-z0-9-]*$/i.test(GITHUB_OWNER)) throw new Error("Invalid GITHUB_OWNER");
    const repo = GITHUB_OWNER ? `${GITHUB_OWNER}/${site.domain}` : site.domain;
    console.log(`Create private GitHub repository: ${repo}`);
    if (!dryRun) {
      run("git", "rev-parse", "--verify", "HEAD");
      run("gh", "repo", "create", repo, "--private", "--source=.", "--remote=origin");
    }
  }
  console.log("git push -u origin HEAD");
  if (!dryRun) run("git", "push", "-u", "origin", "HEAD");
}

export async function publish(action, site, credentials, dryRun) {
  const user = credentials.PGS_USER || (dryRun ? "your-user" : "");
  const target = `${user}-${site.project}`;
  if (!/^[a-z0-9][a-z0-9-]*$/.test(user)) throw new Error("Missing or invalid PGS_USER; run sitekit setup");
  if (target.length > 63) throw new Error("PGS target too long; set a shorter project in site.json");
  const destination = `${user}@pgs.sh:/${site.project}/`;
  const records = recordsFor(site, target);
  let apply;
  if (action !== "deploy") {
    if (dryRun) {
      for (const r of records) console.log(`${r.type} ${r.name} -> ${r.content}`);
    } else {
      apply = await prepareDns(site, records, credentials.CLOUDFLARE_API_TOKEN);
    }
  }
  if (action !== "dns") {
    const { build } = await import("./build.mjs");
    // Never upload a stale page left in public/ by a previous preview.
    const output = mkdtempSync(".sitekit-");
    try {
      await build(output);
      console.log(`rsync --delete -> ${destination} (https://${target}.pgs.sh)`);
      if (!dryRun) {
        let ssh = "ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new";
        const key = credentials.PGS_IDENTITY;
        if (key) ssh += ` -i '${key.replaceAll("'", "''")}'`;
        run("rsync", "--delete", "-rv", "-e", ssh, `${output}/`, destination);
      }
    } finally {
      rmSync(output, { recursive: true, force: true });
    }
  }
  if (apply) await apply();
  if (dryRun) console.log("Dry run: no remote changes");
  else if (action === "publish") console.log(`https://${site.domain}`);
}

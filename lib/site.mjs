import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parseEnv } from "node:util";

const configPath = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "sitekit", "env");
const accountKeys = ["PGS_USER", "PGS_IDENTITY", "CLOUDFLARE_API_TOKEN", "GITHUB_OWNER"];

function envFile(path) {
  return parseEnv(readFileSync(path, "utf8"));
}

export function setup(path) {
  const source = path ? envFile(path) : process.env;
  if (!source.PGS_USER) throw new Error("Set PGS_USER or run sitekit setup path/to/.env");
  const lines = accountKeys.filter(k => source[k]).map(k => {
    if (/['\r\n]/.test(source[k])) throw new Error(`Invalid ${k}`);
    return `${k}='${source[k]}'`;
  });
  mkdirSync(dirname(configPath), { recursive: true, mode: 0o700 });
  writeFileSync(configPath, lines.join("\n") + "\n", { flag: "wx", mode: 0o600 });
  console.log(`Created ${configPath}. Edit this file to update credentials.`);
}

export function account() {
  const env = {
    ...(existsSync(configPath) ? envFile(configPath) : {}),
    ...(existsSync(".env") ? envFile(".env") : {}),
    ...process.env,
  };
  return Object.fromEntries([...accountKeys, "DRY_RUN"].map(k => [k, env[k]]));
}

export function domainName(value) {
  const domain = String(value).toLowerCase();
  const labels = domain.split(".");
  if (labels.length < 2 || domain.length > 253 ||
      labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    throw new Error("Expected a domain like example.org or docs.example.org");
  }
  return domain;
}

// Keep subdomains and TLDs distinct. A hyphen in a label would otherwise
// make e.g. a-b.example.org collide with a.b.example.org on rsync --delete.
function projectName(domain) {
  const slug = domain.replaceAll(".", "-");
  if (!domain.includes("-") && slug.length <= 40 && !slug.startsWith("private-")) return slug;
  const hash = createHash("sha256").update(domain).digest("hex").slice(0, 10);
  return `site-${slug.slice(0, 24)}-${hash}`;
}

export function readSite() {
  if (!existsSync("site.json")) throw new Error("Run from a site root or use sitekit init <domain>");
  const data = JSON.parse(readFileSync("site.json", "utf8"));
  const domain = domainName(data.domain);
  const project = data.project ?? projectName(domain);
  if (typeof project !== "string" || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(project)) {
    throw new Error("Invalid project");
  }
  const zone = data.zone ? domainName(data.zone) : undefined;
  if (zone && domain !== zone && !domain.endsWith(`.${zone}`)) {
    throw new Error(`${domain} is outside zone ${zone}`);
  }
  return { ...data, domain, name: data.name || domain, project, zone };
}

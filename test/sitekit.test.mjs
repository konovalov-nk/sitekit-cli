import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../sitekit.mjs", import.meta.url));

function sandbox(t) {
  const root = mkdtempSync(join(tmpdir(), "sitekit-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = {
    HOME: root, XDG_CONFIG_HOME: join(root, "config"),
    PATH: `${root}:${process.env.PATH}`, GIT_CONFIG_NOSYSTEM: "1",
  };
  const run = (cwd, ...args) => execFileSync(process.execPath, [cli, ...args], { cwd, env, encoding: "utf8" });
  const domain = "notes.example.org";
  run(root, "init", domain);
  const site = join(root, domain);
  return { root, site, env, run };
}

test("one Markdown file builds outside the CLI checkout, with a portable shared theme", t => {
  const { root, site, run } = sandbox(t);
  const index = join(site, "src/index.md");
  writeFileSync(index, "# Привет\n\n## One\n\n## Two\n");
  mkdirSync(join(site, "src/assets"));
  writeFileSync(join(site, "src/assets/note.txt"), "hello");
  writeFileSync(join(site, "src/about.md"), "---\ntitle: 'A & B'\n---\n# About\n");
  run(site, "build");
  const output = file => readFileSync(join(site, "public", file), "utf8");
  const html = output("index.html");
  assert.match(html, /<h1>Привет<\/h1>/);
  assert.doesNotMatch(html, /Coherence|usecoherence\.dev/);
  const css = output(html.match(/href="\/(assets\/sitekit-\w+\.css)"/)[1]);
  assert.match(css, /html.dark\[data-palette="3"\]/);
  assert.match(output("about/index.html"), /<title>A &amp; B<\/title>/);
  assert.match(output("sitemap.xml"), /<loc>https:\/\/notes.example.org\/about\/<\/loc>/);
  assert.doesNotMatch(output("sitemap.xml"), /robots|\.css|_headers/);
  assert.match(output("robots.txt"), /https:\/\/notes.example.org\/sitemap.xml/);
  assert.equal(output("assets/note.txt"), "hello");
  assert.throws(() => run(root, "init", "notes.example.org"), /EEXIST/);
  assert.match(readFileSync(index, "utf8"), /Привет/);
});

test("setup imports account keys only; dry-run uses the new domain without writing or uploading", t => {
  const { root, site, run } = sandbox(t);
  writeFileSync(join(root, "old.env"), [
    "PGS_USER=alice", "PGS_TARGET=alice-old", "PGS_PROJECT=old",
    "CLOUDFLARE_ZONE=old.com", "CLOUDFLARE_API_TOKEN=secret-token",
    "FASTMAIL_API_TOKEN=unrelated", "GITHUB_OWNER=team",
  ].join("\n"));
  run(root, "setup", "old.env");
  const config = join(root, "config/sitekit/env");
  assert.equal(statSync(config).mode & 0o777, 0o600);
  assert.doesNotMatch(readFileSync(config, "utf8"), /old|unrelated/);
  const log = run(site, "publish", "--dry-run");
  assert.match(log, /TXT _pgs.notes.example.org -> alice-notes-example-org/);
  assert.match(log, /alice@pgs.sh:\/notes-example-org\//);
  assert.doesNotMatch(log, /secret-token|MX /);
  assert.equal(existsSync(join(site, "public")), false);
  assert.match(run(site, "push", "--dry-run"), /team\/notes.example.org/);
});

test("deploy sends a clean build and propagates upload failures", t => {
  const { root, site, env } = sandbox(t);
  mkdirSync(join(site, "public"));
  writeFileSync(join(site, "public/stale.html"), "deleted");
  writeFileSync(join(root, "rsync"), `#!/bin/sh
    test -f "$5/index.html" && test ! -f "$5/stale.html" || exit 2
    echo "uploading $6"
    exit 23
  `, { mode: 0o700 });
  const result = spawnSync(process.execPath, [cli, "deploy"], {
    cwd: site, env: { ...env, PGS_USER: "alice" }, encoding: "utf8",
  });
  assert.match(result.stdout, /uploading alice@pgs.sh:\/notes-example-org\//);
  assert.notEqual(result.status, 0);
  assert.ok(existsSync(join(site, "public/stale.html")));
});

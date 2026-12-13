import { test } from "node:test";
import assert from "node:assert/strict";
import { prepareDns, recordsFor } from "../lib/dns.mjs";

const site = { domain: "blog.example.co.uk" };
const records = recordsFor(site, "alice-blog");

function mockCloudflare(t, existing) {
  const writes = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    const { pathname, searchParams } = new URL(url);
    const name = searchParams.get("name");
    let result;
    if (pathname.endsWith("/zones")) {
      result = name === "example.co.uk" ? [{ id: "zone" }] : [];
    } else {
      assert.match(pathname, /\/zones\/zone\/dns_records/);
      if (opts.method === "GET") result = existing.filter(r => r.name === name);
      else writes.push([opts.method, pathname, JSON.parse(opts.body)]);
    }
    return Response.json({ success: true, result });
  });
  return writes;
}

test("finds the parent zone and only writes the subdomain records after preflight", async t => {
  const writes = mockCloudflare(t, []);
  const apply = await prepareDns(site, records, "token");
  assert.equal(writes.length, 0);
  await apply();
  assert.deepEqual(writes.map(([method, , r]) => [method, r.name, r.content]), [
    ["POST", "_pgs.blog.example.co.uk", "alice-blog"],
    ["POST", "blog.example.co.uk", "pgs.sh"],
  ]);
});

test("quoted TXT and existing mail policies survive repeated publish", async t => {
  const mail = recordsFor({ ...site, fastmail: true }, "alice-blog");
  const writes = mockCloudflare(t, mail.map(r => {
    if (r.name.startsWith("_dmarc.")) return { ...r, content: '"v=DMARC1; p=reject"' };
    if (r.type === "TXT") return { ...r, content: `"${r.content}"` };
    return r;
  }));
  const apply = await prepareDns(site, mail, "token");
  await apply();
  assert.deepEqual(writes, []);
});

test("conflicting host prevents even the pending TXT write", async t => {
  const writes = mockCloudflare(t, [{ name: site.domain, type: "A", content: "192.0.2.1" }]);
  await assert.rejects(prepareDns(site, records, "token"), /Conflicting DNS/);
  assert.deepEqual(writes, []);
});

test("turns off proxying without creating a duplicate record", async t => {
  const writes = mockCloudflare(t, [records[0], { ...records[1], id: "old", proxied: true }]);
  const apply = await prepareDns(site, records, "token");
  await apply();
  assert.deepEqual(writes, [["PATCH", "/client/v4/zones/zone/dns_records/old", records[1]]]);
});

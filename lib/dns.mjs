export function recordsFor({ domain, fastmail }, target) {
  const cname = (name, content) => ({ type: "CNAME", name, content, ttl: 300, proxied: false });
  const txt = (name, content) => ({ type: "TXT", name, content, ttl: 300 });
  const records = [
    txt(`_pgs.${domain}`, target),
    cname(domain, "pgs.sh"),
  ];
  if (fastmail === true) {
    for (const n of [1, 2]) {
      records.push({ type: "MX", name: domain, content: `in${n}-smtp.messagingengine.com`, priority: 10 * n, ttl: 300 });
    }
    for (const n of [1, 2, 3]) {
      records.push(cname(`fm${n}._domainkey.${domain}`, `fm${n}.${domain}.dkim.fmhosted.com`));
    }
    records.push(txt(domain, "v=spf1 include:spf.messagingengine.com ?all"));
    records.push(txt(`_dmarc.${domain}`, `v=DMARC1; p=none; rua=mailto:postmaster@${domain}`));
  }
  return records;
}

function cloudflare(token) {
  if (!token) throw new Error("Missing CLOUDFLARE_API_TOKEN; run sitekit setup");
  return async (path, method = "GET", data) => {
    const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(20000),
    });
    const body = await res.json();
    if (!res.ok || !body.success) {
      const message = body.errors?.map(e => e.message).join("; ");
      throw new Error(`Cloudflare ${method} ${path}: ${message || res.status}`);
    }
    if (body.result_info?.total_pages > 1) throw new Error(`Too many results for ${path}`);
    return body.result;
  };
}

async function findZone(api, { domain, zone }) {
  const labels = (zone || domain).split(".");
  while (labels.length > 1) {
    const name = labels.join(".");
    const zones = await api(`/zones?name=${name}`);
    if (zones.length > 1) throw new Error(`Ambiguous Cloudflare zone: ${name}`);
    if (zones.length === 1) return zones[0].id;
    if (zone) break;
    labels.shift();
  }
  throw new Error(`No accessible Cloudflare zone for ${domain}`);
}

function plan(record, existing) {
  const { type, name, content } = record;
  const conflict = () => { throw new Error(`Conflicting DNS records for ${type} ${name}`); };
  if (type === "CNAME" && existing.some(r => ["A", "AAAA"].includes(r.type))) conflict();
  let candidates = existing.filter(r => r.type === type);
  if (type === "TXT") {
    candidates = candidates.map(r => ({ ...r, content: r.content.replace(/^"|"$/g, "") }));
    if (content.startsWith("v=DMARC1") && candidates.some(r => /^v=DMARC1/i.test(r.content))) return;
    if (content.startsWith("v=spf1")) candidates = candidates.filter(r => /^v=spf1\b/i.test(r.content));
  }
  if (type === "MX") {
    if (candidates.some(r => !/^in[12]-smtp\.messagingengine\.com\.?$/.test(r.content))) conflict();
    candidates = candidates.filter(r => r.content.replace(/\.$/, "") === content);
  }
  if (!candidates.length) return { method: "POST", record };
  if (candidates.length > 1) conflict();
  const [current] = candidates;
  const value = type === "TXT" ? current.content : current.content.replace(/\.$/, "");
  if (value !== content) conflict();
  if (record.ttl !== current.ttl || record.priority !== current.priority || record.proxied === false && current.proxied) {
    return { method: "PATCH", record, id: current.id };
  }
}

// Resolve conflicts before uploading a build or changing any records.
export async function prepareDns(site, records, token) {
  const api = cloudflare(token);
  const zoneId = await findZone(api, site);
  const path = `/zones/${zoneId}/dns_records`;
  const existing = new Map();
  const changes = [];
  for (const record of records) {
    if (!existing.has(record.name)) {
      existing.set(record.name, await api(`${path}?name=${record.name}&per_page=100`));
    }
    const change = plan(record, existing.get(record.name));
    if (change) changes.push(change);
  }
  return async () => {
    for (const { method, record, id } of changes) {
      await api(id ? `${path}/${id}` : path, method, record);
      console.log(`${method} ${record.type} ${record.name}`);
    }
    if (!changes.length) console.log("DNS is up to date");
  };
}

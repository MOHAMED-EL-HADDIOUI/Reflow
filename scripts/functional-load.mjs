const baseUrls = (process.env.BASE_URLS || process.env.BASE_URL || "").split(",").map(value => value.trim()).filter(Boolean);
const baseUrl = baseUrls[0];
const cookie = process.env.SESSION_COOKIE;
const merchantId = Number(process.env.MERCHANT_ID || 0);
const webhookSecret = process.env.WEBHOOK_SECRET;
const iterations = Number(process.env.ITERATIONS || 20);

if (!baseUrl || !cookie || !merchantId || !webhookSecret) {
  console.log(JSON.stringify({ skipped: true, reason: "BASE_URL, SESSION_COOKIE, MERCHANT_ID et WEBHOOK_SECRET sont requis" }));
  process.exit(0);
}

const timings = [];
const perInstance = Object.fromEntries(baseUrls.map(url => [url, { requests: 0, errors: 0, timings: [] }]));
let errors = 0;
const headers = { cookie, "content-type": "application/json" };

async function call(path, input, method = "GET", instanceUrl = baseUrls[Math.floor(Math.random() * baseUrls.length)]) {
  const started = performance.now();
  const url = new URL(`/api/trpc/${path}`, instanceUrl);
  const instanceStats = perInstance[instanceUrl];
  instanceStats.requests += 1;
  let response;
  if (method === "GET") {
    url.searchParams.set("input", JSON.stringify({ 0: { json: input } }));
    response = await fetch(url, { headers });
  } else {
    response = await fetch(url, { method: "POST", headers, body: JSON.stringify({ 0: { json: input } }) });
  }
  const elapsed = performance.now() - started;
  timings.push(elapsed);
  instanceStats.timings.push(elapsed);
  if (!response.ok) {
    errors += 1;
    instanceStats.errors += 1;
    return null;
  }
  try {
    return await response.json();
  } catch {
    errors += 1;
    instanceStats.errors += 1;
    return null;
  }
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] || 0;
}

const csv = "orderNumber,customerName,productName,amount,reason\nLOAD-1,Load,Coat,100,defect";
const crypto = await import("node:crypto");

for (let i = 0; i < iterations; i += 1) {
  const webhookPayload = JSON.stringify({ id: `load-${Date.now()}-${i}`, order_number: `LOAD-${Date.now()}-${i}`, customer: { name: "Load" }, line_items: [{ title: "Coat", price: "100" }], return_reason: "defect" });
  const signature = crypto.createHmac("sha256", webhookSecret).update(webhookPayload).digest("base64");
  await Promise.all([
    call("dashboard.overview", undefined),
    call("returns.list", { status: "all", risk: "all" }),
    call("ingestion.importCsv", { csv: csv.replace("LOAD-1", `LOAD-${i}`) }, "POST"),
    call("ingestion.webhook", { merchantId, payload: webhookPayload, signature, provider: "shopify" }, "POST"),
  ]);
}

console.log(JSON.stringify({
  skipped: false,
  iterations,
  requests: iterations * 4,
  errors,
  errorRate: errors / (iterations * 4),
  p50Ms: Number(percentile(timings, 0.5).toFixed(2)),
  p95Ms: Number(percentile(timings, 0.95).toFixed(2)),
  p99Ms: Number(percentile(timings, 0.99).toFixed(2)),
  maxMs: Number(Math.max(...timings).toFixed(2)),
  instances: Object.fromEntries(Object.entries(perInstance).map(([url, stats]) => [url, {
    requests: stats.requests,
    errors: stats.errors,
    errorRate: stats.requests ? stats.errors / stats.requests : 0,
    p95Ms: Number(percentile(stats.timings, 0.95).toFixed(2)),
  }])),
}));
if (errors > 0) process.exitCode = 1;

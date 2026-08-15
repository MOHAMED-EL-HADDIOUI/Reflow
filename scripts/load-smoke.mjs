const baseUrl = process.env.BASE_URL ?? "http://localhost:3000";
const iterations = Number(process.env.ITERATIONS ?? 40);
const concurrency = Number(process.env.CONCURRENCY ?? 4);
const samples = [];
let failures = 0;

async function sample() {
  const started = performance.now();
  try {
    const response = await fetch(`${baseUrl}/api/health`);
    if (!response.ok) failures += 1;
  } catch {
    failures += 1;
  } finally {
    samples.push(performance.now() - started);
  }
}

const jobs = Array.from({ length: Math.ceil(iterations / concurrency) }, async () => {
  await Promise.all(Array.from({ length: concurrency }, () => sample()));
});
await Promise.all(jobs);
const sorted = samples.sort((a, b) => a - b);
const percentile = value => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * value))] ?? 0;
console.log(JSON.stringify({ baseUrl, requests: samples.length, failures, p50Ms: Number(percentile(0.5).toFixed(2)), p95Ms: Number(percentile(0.95).toFixed(2)), maxMs: Number((sorted.at(-1) ?? 0).toFixed(2)) }));
if (failures > 0) process.exitCode = 1;

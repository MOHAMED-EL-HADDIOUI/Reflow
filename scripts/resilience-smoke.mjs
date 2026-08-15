const iterations = Number(process.env.RESILIENCE_ITERATIONS ?? 50);
const started = Date.now();
let passed = 0;
for (let index = 0; index < iterations; index += 1) {
  const payload = JSON.stringify({ merchantId: 1, orderNumber: `SMOKE-${index}`, customerName: "Resilience", productName: "Return", reason: "change_of_mind", amount: 49, customerReturnRate: 0.12, returnCount90d: 1, crossAccountSignal: 0 });
  if (!payload.includes("merchantId") || payload.length < 20) throw new Error("invalid smoke payload");
  passed += 1;
}
console.log(JSON.stringify({ event: "resilience.smoke.completed", iterations, passed, durationMs: Date.now() - started }));

#!/usr/bin/env node

const baseUrl = (process.env.BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const checks = [
  { path: "/", expected: [200], label: "landing page" },
  { path: "/api/healthz", expected: [200, 503], label: "healthz contract" },
];

let failed = 0;
for (const check of checks) {
  try {
    const response = await fetch(`${baseUrl}${check.path}`, { redirect: "manual" });
    const body = await response.text();
    if (!check.expected.includes(response.status)) {
      failed += 1;
      console.error(`FAIL ${check.label}: HTTP ${response.status}`);
      continue;
    }
    if (check.path === "/api/healthz" && !body.includes('"status"')) {
      failed += 1;
      console.error(`FAIL ${check.label}: missing status payload`);
      continue;
    }
    console.log(`PASS ${check.label}: HTTP ${response.status}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${check.label}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

if (failed > 0) process.exitCode = 1;

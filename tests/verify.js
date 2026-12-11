const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { calculateCopyscapeCost } = require("../src/engine/textMatcher");

const PORT = 3456;
const BASE = `http://127.0.0.1:${PORT}`;

async function waitForServer(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Server did not start within timeout");
}

async function runTests() {
  // 1. Pricing unit checks matching PDF spec
  assert.strictEqual(calculateCopyscapeCost(150), 0.03);
  assert.strictEqual(calculateCopyscapeCost(200), 0.03);
  assert.strictEqual(calculateCopyscapeCost(250), 0.04);
  assert.strictEqual(calculateCopyscapeCost(300), 0.04);
  assert.strictEqual(calculateCopyscapeCost(301), 0.05);
  assert.strictEqual(calculateCopyscapeCost(500), 0.06);
  assert.strictEqual(calculateCopyscapeCost(200, 2), 0.06);
  console.log("PASS: Copyscape pricing formulas verified");

  // 2. HTML Pages & PHP route aliases
  for (const p of [
    "/",
    "/search.php",
    "/compare.php",
    "/banners.php",
    "/premium.php",
    "/copysentry.php",
    "/api-guide.php",
    "/products.php",
    "/plagiarism.php",
    "/about.php",
    "/help.php",
    "/login.php",
    "/signup.php",
    "/account.php",
  ]) {
    const r = await fetch(`${BASE}${p}`);
    assert.strictEqual(r.status, 200, `Expected 200 on ${p}`);
  }
  console.log("PASS: All 14 frontend routes returned HTTP 200");

  // 3. Banners catalog & SVG rendering
  const catRes = await fetch(`${BASE}/banners/catalog`).then((r) => r.json());
  assert.strictEqual(catRes.total, 24, "Expected 24 banner variants");
  const svgRes = await fetch(`${BASE}/banners/img/copyscape-banner-white-130x46.svg`);
  assert.strictEqual(svgRes.status, 200);
  const svgBody = await svgRes.text();
  assert(svgBody.includes("COPYSCAPE"), "SVG should contain COPYSCAPE text");
  console.log("PASS: 24 banner variants & dynamic SVG rendering verified");

  // 4. Free Compare Tool
  const cmpRes = await fetch(`${BASE}/api/web/compare`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mode1: "text",
      val1: "Content creation is an essential part of modern digital marketing strategy. Having high-quality original content on your website is critical.",
      mode2: "text",
      val2: "In digital strategy, content creation is an essential part of marketing. Having high-quality original content on your website is critical for SEO.",
    }),
  }).then((r) => r.json());
  assert(cmpRes.matchingWords >= 10, "Compare should detect matching phrases");
  assert(cmpRes.item1.html.includes("cs-word-badge"), "Compare HTML should include <N words> markers");
  console.log("PASS: Compare tool verified:", cmpRes.matchingWords, "matching words");

  // 5. Free URL search & Domain Quota enforcement
  const quotaTestUrl = "https://www.seoreviewlabs.com/duplicate-content-prevention-guide/";
  let lastReportId = null;
  for (let i = 1; i <= 3; i++) {
    const freeRes = await fetch(`${BASE}/api/web/free-search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: quotaTestUrl }),
    });
    if (freeRes.status === 429) {
      // If previously tested, quota is already reached; verify 429 behavior
      const errData = await freeRes.json();
      assert.strictEqual(errData.quotaExceeded, true);
      break;
    }
    const data = await freeRes.json();
    lastReportId = data.reportId;
    assert(data.reportId, "Free search should return reportId");
  }
  const quotaExceededRes = await fetch(`${BASE}/api/web/free-search`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: quotaTestUrl }),
  });
  assert.strictEqual(quotaExceededRes.status, 429, "4th free scan on same domain must return 429");
  console.log("PASS: Free URL search & shared domain quota verified");

  // 6. Copyscape REST API (/api/)
  // 6a. x=1 free test mode (JSON)
  const testApi = await fetch(
    `${BASE}/api/?u=demo&k=cs_demo_key_2026&o=csearch&x=1&f=json`
  ).then((r) => r.json());
  assert.strictEqual(testApi.cost, "0.00");
  assert(testApi.query.includes("example.html"));

  // 6b. csearch with c=5 (JSON)
  const csearchRes = await fetch(
    `${BASE}/api/?u=demo&k=cs_demo_key_2026&o=csearch&q=${encodeURIComponent(
      "https://www.myoriginalblog.com/ai-content-guide"
    )}&c=5&f=json`
  ).then((r) => r.json());
  assert(csearchRes.count >= 1, "csearch should find matches");
  assert(csearchRes.allwordsmatched > 0, "c>=3 should include allwordsmatched");
  assert(csearchRes.allviewurl, "c>=3 should include allviewurl");

  // 6c. Spend limit l=0.01 check
  const limitRes = await fetch(
    `${BASE}/api/?u=demo&k=cs_demo_key_2026&o=csearch&q=${encodeURIComponent(
      "https://www.myoriginalblog.com/ai-content-guide"
    )}&l=0.01&f=json`
  ).then((r) => r.json());
  assert.strictEqual(limitRes.error, "Spend limit exceeded");

  // 6d. Raw POST csearch + XML response
  const rawPostRes = await fetch(
    `${BASE}/api/?u=demo&k=cs_demo_key_2026&o=csearch&e=UTF-8&f=xml`,
    {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "The rapid adoption of generative AI has transformed how marketers produce written material, producing high volumes of copy across various sectors.",
    }
  ).then((r) => r.text());
  assert(rawPostRes.includes("<response>") && rawPostRes.includes("<count>"), "Raw POST XML should return valid <response>");

  // 6e. pindexadd + psearch + cpsearch
  const paddRes = await fetch(`${BASE}/api/`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      u: "demo",
      k: "cs_demo_key_2026",
      o: "pindexadd",
      e: "UTF-8",
      a: "Verify Private Doc",
      i: "TEST-PRIV-1",
      f: "json",
      t: "Internal Editorial Style Guide: All commissioned articles must undergo pre-publication duplication checks.",
    }),
  }).then((r) => r.json());
  assert(paddRes.handle && paddRes.handle.startsWith("SIA_1_"), "pindexadd should return SIA_1_ handle");

  const psearchRes = await fetch(`${BASE}/api/`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      u: "demo",
      k: "cs_demo_key_2026",
      o: "psearch",
      e: "UTF-8",
      f: "json",
      t: "All commissioned articles must undergo pre-publication duplication checks before release.",
    }),
  }).then((r) => r.json());
  assert(psearchRes.count >= 1, "psearch should find Private Index match");

  // 6f. aicheck
  const aiRes = await fetch(`${BASE}/api/`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      u: "demo",
      k: "cs_demo_key_2026",
      o: "aicheck",
      e: "UTF-8",
      f: "json",
      t: "Furthermore, it is important to note that automated text generation plays a crucial role in today's digital landscape. In conclusion, rigorous editorial oversight remains an essential part of publishing.",
    }),
  }).then((r) => r.json());
  assert(aiRes.aiscore >= 0.01 && aiRes.aiscore <= 0.99, "aiscore must be in [0.01, 0.99]");
  assert(Array.isArray(aiRes.segments) && aiRes.segments.length >= 1);
  console.log("PASS: Copyscape REST API (csearch, pindexadd, psearch, aicheck, x=1, Raw POST, XML/JSON) verified");

  // 7. Authenticated Web Flow + PDF Upload Scan + Batch + Copysentry
  const loginResp = await fetch(`${BASE}/api/web/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "demo", password: "demo1234" }),
  });
  const loginData = await loginResp.json();
  assert(loginData.token, "Login should return session token");
  const authHeaders = { Authorization: `Bearer ${loginData.token}` };

  // Upload real PDF from workspace
  const pdfPath = path.join(__dirname, "..", "Copyscape Plagiarism Checker _rapport_google.pdf");
  const pdfBuf = fs.readFileSync(pdfPath);
  const fd = new FormData();
  fd.append("operation", "csearch");
  fd.append("file", new Blob([pdfBuf], { type: "application/pdf" }), "rapport_google.pdf");
  const pdfScanRes = await fetch(`${BASE}/api/web/premium/scan`, {
    method: "POST",
    headers: authHeaders,
    body: fd,
  }).then((r) => r.json());
  assert(pdfScanRes.wordCount > 1000, "PDF extraction should extract >1000 words from rapport_google.pdf");
  console.log("PASS: Authenticated PDF upload & scan verified:", pdfScanRes.wordCount, "words, cost $" + pdfScanRes.costUsd);

  // Batch search async job
  const batchStart = await fetch(`${BASE}/api/web/premium/batch`, {
    method: "POST",
    headers: { ...authHeaders, "Content-Type": "application/json" },
    body: JSON.stringify({
      sourceType: "urls",
      rawInput: "http://www.copyscape.com/example.html\nhttps://www.myoriginalblog.com/ai-content-guide",
    }),
  }).then((r) => r.json());
  assert(batchStart.jobId, "Batch job should return jobId");

  await new Promise((r) => setTimeout(r, 800));
  const batchJob = await fetch(`${BASE}/api/web/premium/batch/${batchStart.jobId}`, {
    headers: authHeaders,
  }).then((r) => r.json());
  assert.strictEqual(batchJob.status, "completed");
  assert.strictEqual(batchJob.processedItems, 2);
  console.log("PASS: Async Batch Search verified");

  // Copysentry monitors & alerts
  const monitors = await fetch(`${BASE}/api/web/copysentry/monitors`, { headers: authHeaders }).then((r) =>
    r.json()
  );
  assert(monitors.length >= 1, "Demo user should have Copysentry monitor");
  const alerts = await fetch(`${BASE}/api/web/copysentry/alerts`, { headers: authHeaders }).then((r) =>
    r.json()
  );
  assert(alerts.length >= 1, "Demo user should have Copysentry alert");
  console.log("PASS: Copysentry monitors & alerts verified");
}

(async () => {
  const proc = spawn("node", ["server.js"], {
    cwd: path.join(__dirname, ".."),
    env: { ...process.env, PORT: String(PORT) },
    stdio: ["ignore", "pipe", "pipe"],
  });

  proc.stdout.on("data", (d) => process.stdout.write(`[server] ${d}`));
  proc.stderr.on("data", (d) => process.stderr.write(`[server:err] ${d}`));

  try {
    await waitForServer();
    await runTests();
    console.log("\nALL TESTS PASSED SUCCESSFULLY.");
  } catch (err) {
    console.error("TEST FAILED:", err);
    process.exitCode = 1;
  } finally {
    proc.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 400));
    process.exit();
  }
})();

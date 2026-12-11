const express = require("express");
const crypto = require("crypto");
const multer = require("multer");
const {
  getRealm,
  hashPassword,
  countWords,
  extractDomain,
  generateId,
  toPlain,
} = require("../db/realmClient");
const { extractFromUrl, extractFromFile } = require("../engine/extractor");
const {
  calculateCopyscapeCost,
  searchDocuments,
  buildCompareReport,
  normalizeDomain,
} = require("../engine/textMatcher");
const { analyzeAiGeneration } = require("../engine/aiDetector");

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

// Simple session store (token -> username)
const sessions = new Map();

function createSessionToken(username) {
  const token = crypto.randomBytes(24).toString("hex");
  sessions.set(token, username);
  return token;
}

function getSessionUser(req) {
  const authHeader = req.headers.authorization || "";
  let token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token && req.headers.cookie) {
    const match = req.headers.cookie.match(/(?:^|;\s*)cs_session=([^;]+)/);
    if (match) token = decodeURIComponent(match[1]);
  }
  if (!token) return null;
  const username = sessions.get(token);
  if (!username) return null;
  const realm = getRealm();
  return realm.objectForPrimaryKey("UserAccount", username) || null;
}

function requireAuth(req, res, next) {
  const user = getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: "Authentication required. Please log in." });
  }
  req.user = user;
  next();
}

function sanitizeUser(user) {
  const plain = toPlain(user);
  if (!plain) return null;
  delete plain.passwordHash;
  try {
    plain.excludedDomains = JSON.parse(plain.excludedDomainsJson || "[]");
  } catch {
    plain.excludedDomains = [];
  }
  return plain;
}

// ---------- AUTH ROUTES ----------

router.post("/auth/login", (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: "Username and password are required." });
  }
  const realm = getRealm();
  const user = realm.objectForPrimaryKey("UserAccount", String(username).trim());
  if (!user || user.passwordHash !== hashPassword(password)) {
    return res.status(401).json({ error: "Invalid username or password." });
  }
  const token = createSessionToken(user.username);
  res.setHeader(
    "Set-Cookie",
    `cs_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax`
  );
  return res.json({ token, user: sanitizeUser(user) });
});

router.post("/auth/signup", (req, res) => {
  const { username, email, password, plan, copysentryTier } = req.body || {};
  const cleanUser = String(username || "").trim();
  const cleanEmail = String(email || "").trim();
  if (!cleanUser || !cleanEmail || !password) {
    return res.status(400).json({ error: "Username, email, and password are required." });
  }
  const realm = getRealm();
  if (realm.objectForPrimaryKey("UserAccount", cleanUser)) {
    return res.status(409).json({ error: "This username is already taken." });
  }
  const apiKey = `cs_${crypto.randomBytes(8).toString("hex")}`;
  const selectedPlan = plan === "enterprise" ? "enterprise" : "premium";
  const selectedCs = ["standard", "professional"].includes(copysentryTier)
    ? copysentryTier
    : "none";

  let created;
  realm.write(() => {
    created = realm.create("UserAccount", {
      username: cleanUser,
      email: cleanEmail,
      passwordHash: hashPassword(password),
      apiKey,
      plan: selectedPlan,
      creditsUsd: 5.0, // Welcome prepaid credit for testing
      spendLimitUsd: 5.0,
      excludedDomainsJson: "[]",
      copysentryTier: selectedCs,
      role: "owner",
      parentUsername: null,
      createdAt: new Date(),
    });
  });

  const token = createSessionToken(cleanUser);
  res.setHeader(
    "Set-Cookie",
    `cs_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax`
  );
  return res.status(201).json({ token, user: sanitizeUser(created) });
});

router.post("/auth/logout", (req, res) => {
  const match = (req.headers.cookie || "").match(/(?:^|;\s*)cs_session=([^;]+)/);
  if (match) sessions.delete(decodeURIComponent(match[1]));
  res.setHeader("Set-Cookie", "cs_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax");
  return res.json({ ok: true });
});

router.get("/auth/me", (req, res) => {
  const user = getSessionUser(req);
  if (!user) return res.json({ user: null });
  return res.json({ user: sanitizeUser(user) });
});

// ---------- FREE URL SEARCH (Public Homepage) ----------

router.post("/free-search", async (req, res) => {
  const { url } = req.body || {};
  if (!url || !String(url).trim()) {
    return res.status(400).json({ error: "Please enter a valid public web page URL." });
  }

  const realm = getRealm();
  let extracted;
  try {
    extracted = await extractFromUrl(url, realm);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  const domain = extractDomain(extracted.url);
  const existingQuota = realm.objectForPrimaryKey("DomainQuota", domain);
  const maxFreeScans = existingQuota ? existingQuota.maxFreeScans : 3;
  const usedBefore = existingQuota ? existingQuota.freeScansUsed : 0;

  if (usedBefore >= maxFreeScans) {
    return res.status(429).json({
      quotaExceeded: true,
      domain,
      freeScansUsed: usedBefore,
      maxFreeScans,
      error: `The shared free scan limit (${maxFreeScans} scans) for ${domain} has been reached. Sign up for Copyscape Premium for unlimited searches.`,
    });
  }

  const publicDocs = Array.from(
    realm.objects("IndexedDocument").filtered('scope == "public"')
  ).map(toPlain);

  const searchRes = searchDocuments({
    queryText: extracted.text,
    sourceUrl: extracted.url,
    candidates: publicDocs,
    ignoredDomains: [],
    cDepth: 5,
  });

  // Free search caps visible results at 10
  const shownMatches = searchRes.matches.slice(0, 10);
  const maskedCount = Math.max(0, searchRes.matches.length - 10);
  const reportId = generateId("rep");

  realm.write(() => {
    if (existingQuota) {
      existingQuota.freeScansUsed = usedBefore + 1;
      existingQuota.lastScanAt = new Date();
    } else {
      realm.create("DomainQuota", {
        domain,
        freeScansUsed: 1,
        maxFreeScans: 3,
        lastScanAt: new Date(),
      });
    }

    realm.create("SearchReport", {
      id: reportId,
      ownerUsername: null,
      operation: "free_search",
      inputType: "url",
      query: extracted.url,
      queryTitle: extracted.title || extracted.url,
      queryText: extracted.text,
      wordCount: searchRes.queryWords,
      costUsd: 0,
      totalMatches: searchRes.matches.length,
      shownMatches: shownMatches.length,
      maxPercentMatched: searchRes.maxPercentMatched,
      allWordsMatched: searchRes.allWordsMatched,
      allPercentMatched: searchRes.allPercentMatched,
      resultsJson: JSON.stringify(shownMatches),
      aiScore: null,
      aiSegmentsJson: null,
      isTest: false,
      createdAt: new Date(),
    });
  });

  return res.json({
    reportId,
    domain,
    freeScansUsed: usedBefore + 1,
    maxFreeScans,
    totalMatches: searchRes.matches.length,
    shownMatches: shownMatches.length,
    maskedCount,
  });
});

// ---------- GET SEARCH REPORT & COMPARE VIEW ----------

router.get("/reports/:id", (req, res) => {
  const realm = getRealm();
  const rep = realm.objectForPrimaryKey("SearchReport", req.params.id);
  if (!rep) {
    return res.status(404).json({ error: "Search report not found." });
  }
  const plain = toPlain(rep);
  plain.results = JSON.parse(plain.resultsJson || "[]");
  plain.aiSegments = plain.aiSegmentsJson ? JSON.parse(plain.aiSegmentsJson) : null;
  delete plain.resultsJson;
  delete plain.aiSegmentsJson;
  return res.json(plain);
});

router.get("/reports/:id/compare/:index", async (req, res) => {
  const realm = getRealm();
  const rep = realm.objectForPrimaryKey("SearchReport", req.params.id);
  if (!rep) return res.status(404).json({ error: "Report not found." });

  const results = JSON.parse(rep.resultsJson || "[]");
  const idx = parseInt(req.params.index, 10) - 1;
  if (idx < 0 || idx >= results.length) {
    return res.status(404).json({ error: "Result index out of range." });
  }
  const target = results[idx];
  const doc = target.docId ? realm.objectForPrimaryKey("IndexedDocument", target.docId) : null;
  let targetText = doc ? doc.content : "";

  if (!targetText && target.url) {
    try {
      const ext = await extractFromUrl(target.url, realm);
      targetText = ext.text;
    } catch {
      targetText = "";
    }
  }

  const comparison = buildCompareReport(
    rep.queryText,
    targetText,
    rep.queryTitle || rep.query,
    target.title || target.url
  );
  return res.json({
    reportId: rep.id,
    item1Source: rep.query,
    item2Source: target.url,
    ...comparison,
  });
});

// ---------- FREE COMPARISON TOOL (compare.php) ----------

router.post("/compare", async (req, res) => {
  const { mode1, val1, mode2, val2 } = req.body || {};
  if (!val1 || !val2) {
    return res.status(400).json({ error: "Please provide both items to compare." });
  }

  const realm = getRealm();
  let text1 = "";
  let label1 = "Item 1";
  let text2 = "";
  let label2 = "Item 2";

  try {
    if (mode1 === "url") {
      const ext1 = await extractFromUrl(val1, realm);
      text1 = ext1.text;
      label1 = ext1.url;
    } else {
      text1 = String(val1).trim();
      label1 = "Pasted Text 1";
    }

    if (mode2 === "url") {
      const ext2 = await extractFromUrl(val2, realm);
      text2 = ext2.text;
      label2 = ext2.url;
    } else {
      text2 = String(val2).trim();
      label2 = "Pasted Text 2";
    }
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  const comparison = buildCompareReport(text1, text2, label1, label2);
  const reportId = generateId("cmp");

  realm.write(() => {
    realm.create("SearchReport", {
      id: reportId,
      ownerUsername: getSessionUser(req)?.username || null,
      operation: "compare",
      inputType: "compare",
      query: `${label1} vs ${label2}`,
      queryTitle: "Side-by-Side Comparison",
      queryText: text1,
      wordCount: comparison.item1.wordCount,
      costUsd: 0,
      totalMatches: comparison.item1.spansCount,
      shownMatches: comparison.item1.spansCount,
      maxPercentMatched: comparison.item1.percentMatched,
      allWordsMatched: comparison.matchingWords,
      allPercentMatched: comparison.item1.percentMatched,
      resultsJson: JSON.stringify(comparison),
      aiScore: null,
      aiSegmentsJson: null,
      isTest: false,
      createdAt: new Date(),
    });
  });

  return res.json({ reportId, ...comparison });
});

// ---------- PREMIUM SCAN (URL / TEXT / PDF / DOCX) ----------

router.post("/premium/scan", requireAuth, upload.single("file"), async (req, res) => {
  const realm = getRealm();
  const user = req.user;
  const owner = user.parentUsername || user.username;
  const operation = ["csearch", "psearch", "cpsearch", "aicheck"].includes(req.body?.operation)
    ? req.body.operation
    : "csearch";

  let queryLabel = "";
  let queryTitle = "";
  let queryText = "";
  let inputType = "text";

  try {
    if (req.file) {
      const ext = await extractFromFile(req.file.buffer, req.file.originalname, req.file.mimetype);
      queryText = ext.text;
      queryLabel = req.file.originalname;
      queryTitle = ext.title;
      inputType = "file";
    } else if (req.body?.url && String(req.body.url).trim()) {
      const ext = await extractFromUrl(req.body.url, realm);
      queryText = ext.text;
      queryLabel = ext.url;
      queryTitle = ext.title;
      inputType = "url";
    } else if (req.body?.text && String(req.body.text).trim()) {
      queryText = String(req.body.text).trim();
      queryLabel =
        queryText.slice(0, 60).replace(/\s+/g, " ") + (queryText.length > 60 ? "..." : "");
      queryTitle = queryLabel;
      inputType = "text";
    } else {
      return res.status(400).json({ error: "Provide a URL, pasted text, or a PDF/Word file." });
    }
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  if (!queryText) {
    return res.status(400).json({ error: "No text could be extracted from the submitted input." });
  }

  const wordCount = countWords(queryText);
  const multiplier = operation === "cpsearch" ? 2 : 1;
  const cost = calculateCopyscapeCost(wordCount, multiplier);

  if (user.creditsUsd < cost) {
    return res.status(402).json({
      error: `Insufficient credits ($${user.creditsUsd.toFixed(2)} available, $${cost.toFixed(2)} required). Please add credits.`,
    });
  }

  const reportId = generateId("rep");

  if (operation === "aicheck") {
    const aiRes = analyzeAiGeneration(queryText);
    realm.write(() => {
      user.creditsUsd = Math.round((user.creditsUsd - cost) * 100) / 100;
      realm.create("SearchReport", {
        id: reportId,
        ownerUsername: user.username,
        operation: "aicheck",
        inputType,
        query: queryLabel,
        queryTitle,
        queryText,
        wordCount,
        costUsd: cost,
        totalMatches: 0,
        shownMatches: 0,
        maxPercentMatched: 0,
        allWordsMatched: 0,
        allPercentMatched: 0,
        resultsJson: "[]",
        aiScore: aiRes.aiscore,
        aiSegmentsJson: JSON.stringify(aiRes.segments),
        isTest: false,
        createdAt: new Date(),
      });
    });
    return res.json({
      reportId,
      operation: "aicheck",
      wordCount,
      costUsd: cost,
      creditsRemaining: user.creditsUsd,
      ...aiRes,
    });
  }

  let candidates = [];
  if (operation === "csearch" || operation === "cpsearch") {
    candidates = candidates.concat(
      Array.from(realm.objects("IndexedDocument").filtered('scope == "public"')).map(toPlain)
    );
  }
  if (operation === "psearch" || operation === "cpsearch") {
    candidates = candidates.concat(
      Array.from(
        realm.objects("IndexedDocument").filtered('scope == "private" AND ownerUsername == $0', owner)
      ).map(toPlain)
    );
  }

  let excluded = [];
  try {
    excluded = JSON.parse(user.excludedDomainsJson || "[]");
  } catch {
    excluded = [];
  }
  if (req.body?.excludeDomains) {
    excluded = excluded.concat(
      String(req.body.excludeDomains)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    );
  }

  const searchRes = searchDocuments({
    queryText,
    sourceUrl: inputType === "url" ? queryLabel : "",
    candidates,
    ignoredDomains: excluded,
    cDepth: 5,
  });

  realm.write(() => {
    user.creditsUsd = Math.round((user.creditsUsd - cost) * 100) / 100;
    realm.create("SearchReport", {
      id: reportId,
      ownerUsername: user.username,
      operation,
      inputType,
      query: queryLabel,
      queryTitle,
      queryText,
      wordCount,
      costUsd: cost,
      totalMatches: searchRes.matches.length,
      shownMatches: searchRes.matches.length,
      maxPercentMatched: searchRes.maxPercentMatched,
      allWordsMatched: searchRes.allWordsMatched,
      allPercentMatched: searchRes.allPercentMatched,
      resultsJson: JSON.stringify(searchRes.matches),
      aiScore: null,
      aiSegmentsJson: null,
      isTest: false,
      createdAt: new Date(),
    });
  });

  return res.json({
    reportId,
    operation,
    wordCount,
    costUsd: cost,
    creditsRemaining: user.creditsUsd,
    totalMatches: searchRes.matches.length,
    maxPercentMatched: searchRes.maxPercentMatched,
  });
});

// ---------- BATCH SEARCH (Async queue up to 10,000 pages) ----------

function runBatchJobAsync(jobId, urls, username) {
  setTimeout(async () => {
    const realm = getRealm();
    const job = realm.objectForPrimaryKey("BatchJob", jobId);
    if (!job) return;

    realm.write(() => {
      job.status = "running";
    });

    const publicDocs = Array.from(
      realm.objects("IndexedDocument").filtered('scope == "public"')
    ).map(toPlain);

    const results = [];
    let totalCost = 0;

    for (let idx = 0; idx < urls.length; idx++) {
      const targetUrl = urls[idx];
      let itemResult = {
        url: targetUrl,
        status: "ok",
        wordCount: 0,
        costUsd: 0,
        matchesCount: 0,
        maxPercentMatched: 0,
        reportId: null,
        error: null,
      };

      try {
        const ext = await extractFromUrl(targetUrl, realm);
        const wc = countWords(ext.text);
        const cost = calculateCopyscapeCost(wc, 1);
        const user = realm.objectForPrimaryKey("UserAccount", username);

        if (!user || user.creditsUsd < cost) {
          itemResult.status = "skipped";
          itemResult.error = "No credits remaining";
        } else {
          const searchRes = searchDocuments({
            queryText: ext.text,
            sourceUrl: ext.url,
            candidates: publicDocs,
            ignoredDomains: JSON.parse(user.excludedDomainsJson || "[]"),
            cDepth: 3,
          });
          const repId = generateId("rep");
          realm.write(() => {
            user.creditsUsd = Math.round((user.creditsUsd - cost) * 100) / 100;
            realm.create("SearchReport", {
              id: repId,
              ownerUsername: username,
              operation: "csearch",
              inputType: "url",
              query: ext.url,
              queryTitle: ext.title,
              queryText: ext.text,
              wordCount: wc,
              costUsd: cost,
              totalMatches: searchRes.matches.length,
              shownMatches: searchRes.matches.length,
              maxPercentMatched: searchRes.maxPercentMatched,
              allWordsMatched: searchRes.allWordsMatched,
              allPercentMatched: searchRes.allPercentMatched,
              resultsJson: JSON.stringify(searchRes.matches),
              aiScore: null,
              aiSegmentsJson: null,
              isTest: false,
              createdAt: new Date(),
            });
          });
          totalCost = Math.round((totalCost + cost) * 100) / 100;
          itemResult = {
            ...itemResult,
            wordCount: wc,
            costUsd: cost,
            matchesCount: searchRes.matches.length,
            maxPercentMatched: searchRes.maxPercentMatched,
            reportId: repId,
          };
        }
      } catch (err) {
        itemResult.status = "error";
        itemResult.error = err.message;
      }

      results.push(itemResult);
      realm.write(() => {
        job.processedItems = idx + 1;
        job.totalCostUsd = totalCost;
        job.itemsJson = JSON.stringify(results);
      });
    }

    const flagged = results.filter((r) => r.matchesCount > 0).length;
    realm.write(() => {
      job.status = "completed";
      job.completedAt = new Date();
      job.summaryJson = JSON.stringify({
        total: urls.length,
        flagged,
        clean: urls.length - flagged,
        totalCostUsd: totalCost,
      });
    });
  }, 150);
}

router.post("/premium/batch", requireAuth, async (req, res) => {
  const { sourceType, rawInput } = req.body || {};
  const input = String(rawInput || "").trim();
  if (!input) {
    return res.status(400).json({ error: "Please supply URLs, a sitemap XML, or a root URL." });
  }

  let urls = [];
  if (sourceType === "sitemap") {
    // Parse <loc>...</loc> tags if XML pasted, or fetch sitemap URL
    if (input.startsWith("<")) {
      urls = [...input.matchAll(/<loc>(.*?)<\/loc>/gi)].map((m) => m[1].trim());
    } else {
      try {
        const resp = await fetch(input, { signal: AbortSignal.timeout(8000) });
        const xml = await resp.text();
        urls = [...xml.matchAll(/<loc>(.*?)<\/loc>/gi)].map((m) => m[1].trim());
      } catch {
        urls = [input];
      }
    }
  } else if (sourceType === "root") {
    const cleanRoot = input.replace(/\/+$/, "");
    urls = [cleanRoot, `${cleanRoot}/about`, `${cleanRoot}/blog`];
  } else {
    urls = input
      .split(/[\r\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  urls = [...new Set(urls)].slice(0, 10000);
  if (!urls.length) {
    return res.status(400).json({ error: "No valid URLs extracted for Batch Search." });
  }

  const realm = getRealm();
  const jobId = generateId("batch");

  realm.write(() => {
    realm.create("BatchJob", {
      id: jobId,
      ownerUsername: req.user.username,
      sourceType: sourceType || "urls",
      status: "queued",
      totalItems: urls.length,
      processedItems: 0,
      totalCostUsd: 0,
      itemsJson: "[]",
      summaryJson: "{}",
      createdAt: new Date(),
      completedAt: null,
    });
  });

  runBatchJobAsync(jobId, urls, req.user.username);
  return res.status(202).json({ jobId, status: "queued", totalItems: urls.length });
});

router.get("/premium/batch", requireAuth, (req, res) => {
  const realm = getRealm();
  const jobs = Array.from(
    realm
      .objects("BatchJob")
      .filtered("ownerUsername == $0", req.user.username)
      .sorted("createdAt", true)
  ).map((j) => {
    const p = toPlain(j);
    p.items = JSON.parse(p.itemsJson || "[]");
    p.summary = JSON.parse(p.summaryJson || "{}");
    delete p.itemsJson;
    delete p.summaryJson;
    return p;
  });
  return res.json(jobs);
});

router.get("/premium/batch/:id", requireAuth, (req, res) => {
  const realm = getRealm();
  const job = realm.objectForPrimaryKey("BatchJob", req.params.id);
  if (!job) return res.status(404).json({ error: "Batch job not found." });
  const p = toPlain(job);
  p.items = JSON.parse(p.itemsJson || "[]");
  p.summary = JSON.parse(p.summaryJson || "{}");
  delete p.itemsJson;
  delete p.summaryJson;
  return res.json(p);
});

// ---------- PRIVATE INDEX ----------

router.get("/premium/private-index", requireAuth, (req, res) => {
  const realm = getRealm();
  const owner = req.user.parentUsername || req.user.username;
  const docs = Array.from(
    realm
      .objects("IndexedDocument")
      .filtered('scope == "private" AND ownerUsername == $0', owner)
      .sorted("createdAt", true)
  ).map(toPlain);
  return res.json(docs);
});

router.post("/premium/private-index", requireAuth, upload.single("file"), async (req, res) => {
  const realm = getRealm();
  const owner = req.user.parentUsername || req.user.username;
  let title = String(req.body?.title || "").trim();
  let url = String(req.body?.url || "").trim();
  let content = String(req.body?.content || "").trim();
  const externalId = req.body?.externalId ? String(req.body.externalId).trim() : null;

  try {
    if (req.file) {
      const ext = await extractFromFile(req.file.buffer, req.file.originalname, req.file.mimetype);
      content = ext.text;
      if (!title) title = ext.title;
    } else if (url && !content) {
      const ext = await extractFromUrl(url, realm);
      content = ext.text;
      url = ext.url;
      if (!title) title = ext.title;
    }
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  if (!content) {
    return res.status(400).json({ error: "Provide text, a URL, or a PDF/Word file." });
  }

  const id = generateId("priv");
  const handle = `SIA_1_${Date.now().toString().slice(-7)}_${Math.floor(1000000 + Math.random() * 8999999)}`;
  let doc;
  realm.write(() => {
    doc = realm.create("IndexedDocument", {
      id,
      handle,
      scope: "private",
      ownerUsername: owner,
      url: url || `private://${id}`,
      domain: url ? extractDomain(url) : "private.local",
      title: title || "Private Archive Document",
      content,
      wordCount: countWords(content),
      externalId,
      createdAt: new Date(),
    });
  });

  return res.status(201).json(toPlain(doc));
});

router.delete("/premium/private-index/:id", requireAuth, (req, res) => {
  const realm = getRealm();
  const doc = realm.objectForPrimaryKey("IndexedDocument", req.params.id);
  if (!doc || doc.scope !== "private") {
    return res.status(404).json({ error: "Private document not found." });
  }
  realm.write(() => {
    realm.delete(doc);
  });
  return res.json({ ok: true });
});

// ---------- SITE EXCLUSIONS ----------

router.get("/premium/exclusions", requireAuth, (req, res) => {
  const list = JSON.parse(req.user.excludedDomainsJson || "[]");
  return res.json({ domains: list });
});

router.post("/premium/exclusions", requireAuth, (req, res) => {
  const d = normalizeDomain(req.body?.domain || "");
  if (!d) return res.status(400).json({ error: "Enter a valid domain (e.g., example.com)." });
  const realm = getRealm();
  const list = JSON.parse(req.user.excludedDomainsJson || "[]");
  if (!list.includes(d)) {
    list.push(d);
    realm.write(() => {
      req.user.excludedDomainsJson = JSON.stringify(list);
    });
  }
  return res.json({ domains: list });
});

router.delete("/premium/exclusions/:domain", requireAuth, (req, res) => {
  const d = normalizeDomain(req.params.domain);
  const realm = getRealm();
  const list = JSON.parse(req.user.excludedDomainsJson || "[]").filter((x) => x !== d);
  realm.write(() => {
    req.user.excludedDomainsJson = JSON.stringify(list);
  });
  return res.json({ domains: list });
});

// ---------- CASE TRACKING & FOLLOW-UP ----------

router.get("/premium/cases", requireAuth, (req, res) => {
  const realm = getRealm();
  const owner = req.user.parentUsername || req.user.username;
  const rows = Array.from(
    realm
      .objects("CaseRecord")
      .filtered("ownerUsername == $0", owner)
      .sorted("updatedAt", true)
  ).map(toPlain);
  return res.json(rows);
});

router.post("/premium/cases", requireAuth, (req, res) => {
  const { sourceUrl, infringingUrl, wordsMatched, percentMatched, notes } = req.body || {};
  if (!sourceUrl || !infringingUrl) {
    return res.status(400).json({ error: "Source URL and infringing URL are required." });
  }
  const realm = getRealm();
  const owner = req.user.parentUsername || req.user.username;
  let created;
  realm.write(() => {
    created = realm.create("CaseRecord", {
      id: generateId("case"),
      ownerUsername: owner,
      sourceUrl: String(sourceUrl).trim(),
      infringingUrl: String(infringingUrl).trim(),
      wordsMatched: Number(wordsMatched) || 0,
      percentMatched: Number(percentMatched) || 0,
      status: "open",
      notes: String(notes || "").trim(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  });
  return res.status(201).json(toPlain(created));
});

router.patch("/premium/cases/:id", requireAuth, (req, res) => {
  const realm = getRealm();
  const rec = realm.objectForPrimaryKey("CaseRecord", req.params.id);
  if (!rec) return res.status(404).json({ error: "Case not found." });
  realm.write(() => {
    if (req.body?.status) rec.status = String(req.body.status);
    if (req.body?.notes !== undefined) rec.notes = String(req.body.notes);
    rec.updatedAt = new Date();
  });
  return res.json(toPlain(rec));
});

// ---------- TEAM MANAGEMENT ----------

router.get("/premium/team", requireAuth, (req, res) => {
  const realm = getRealm();
  const owner = req.user.parentUsername || req.user.username;
  const members = Array.from(
    realm.objects("UserAccount").filtered("parentUsername == $0", owner)
  ).map(sanitizeUser);
  return res.json(members);
});

router.post("/premium/team", requireAuth, (req, res) => {
  const { username, email, password, initialCredits } = req.body || {};
  const cleanUser = String(username || "").trim();
  if (!cleanUser || !email || !password) {
    return res.status(400).json({ error: "Username, email, and password are required." });
  }
  const realm = getRealm();
  if (realm.objectForPrimaryKey("UserAccount", cleanUser)) {
    return res.status(409).json({ error: "Username already exists." });
  }
  const transfer = Math.max(0, Number(initialCredits) || 0);
  if (req.user.creditsUsd < transfer) {
    return res.status(402).json({ error: "Insufficient owner credits for allocation." });
  }

  let member;
  realm.write(() => {
    if (transfer > 0) {
      req.user.creditsUsd = Math.round((req.user.creditsUsd - transfer) * 100) / 100;
    }
    member = realm.create("UserAccount", {
      username: cleanUser,
      email: String(email).trim(),
      passwordHash: hashPassword(password),
      apiKey: `cs_${crypto.randomBytes(8).toString("hex")}`,
      plan: "premium",
      creditsUsd: transfer,
      spendLimitUsd: 2.0,
      excludedDomainsJson: req.user.excludedDomainsJson,
      copysentryTier: "none",
      role: "member",
      parentUsername: req.user.parentUsername || req.user.username,
      createdAt: new Date(),
    });
  });

  return res.status(201).json({
    member: sanitizeUser(member),
    ownerCreditsRemaining: req.user.creditsUsd,
  });
});

// ---------- ACCOUNT CREDITS & HISTORY ----------

router.post("/account/topup", requireAuth, (req, res) => {
  const amount = Number(req.body?.amount || 0);
  if (![5, 10, 25, 50, 100].includes(amount)) {
    return res.status(400).json({ error: "Select a valid top-up pack ($5, $10, $25, $50, or $100)." });
  }
  const realm = getRealm();
  realm.write(() => {
    req.user.creditsUsd = Math.round((req.user.creditsUsd + amount) * 100) / 100;
  });
  return res.json({ creditsUsd: req.user.creditsUsd });
});

router.patch("/account/settings", requireAuth, (req, res) => {
  const realm = getRealm();
  realm.write(() => {
    if (req.body?.spendLimitUsd !== undefined) {
      req.user.spendLimitUsd = Math.max(0, Number(req.body.spendLimitUsd) || 0);
    }
    if (req.body?.regenerateApiKey) {
      req.user.apiKey = `cs_${crypto.randomBytes(8).toString("hex")}`;
    }
  });
  return res.json({ user: sanitizeUser(req.user) });
});

router.get("/account/history", requireAuth, (req, res) => {
  const realm = getRealm();
  const reports = Array.from(
    realm
      .objects("SearchReport")
      .filtered("ownerUsername == $0", req.user.username)
      .sorted("createdAt", true)
  )
    .slice(0, 50)
    .map((r) => {
      const p = toPlain(r);
      delete p.queryText;
      delete p.resultsJson;
      delete p.aiSegmentsJson;
      return p;
    });
  return res.json(reports);
});

// ---------- COPYSENTRY MONITORING ----------

async function runCopysentryScanForMonitor(monitorId) {
  const realm = getRealm();
  const mon = realm.objectForPrimaryKey("CopysentryMonitor", monitorId);
  if (!mon || !mon.active) return { alertsCreated: 0 };

  let extracted;
  try {
    extracted = await extractFromUrl(mon.url, realm);
  } catch {
    realm.write(() => {
      mon.lastCheckedAt = new Date();
    });
    return { alertsCreated: 0 };
  }

  const publicDocs = Array.from(
    realm.objects("IndexedDocument").filtered('scope == "public"')
  ).map(toPlain);

  const searchRes = searchDocuments({
    queryText: extracted.text,
    sourceUrl: extracted.url,
    candidates: publicDocs,
    ignoredDomains: [],
    cDepth: 5,
  });

  const existingAlerts = Array.from(
    realm.objects("CopysentryAlert").filtered("monitorId == $0", mon.id)
  );
  const existingUrls = new Set(existingAlerts.map((a) => a.matchedUrl));

  let createdCount = 0;
  realm.write(() => {
    mon.lastCheckedAt = new Date();
    mon.lastAlertCount = searchRes.matches.length;
    for (const m of searchRes.matches) {
      if (!existingUrls.has(m.url)) {
        realm.create("CopysentryAlert", {
          id: generateId("alert"),
          monitorId: mon.id,
          ownerUsername: mon.ownerUsername,
          monitoredUrl: mon.url,
          matchedUrl: m.url,
          matchedTitle: m.title,
          wordsMatched: m.wordsMatched,
          percentMatched: m.percentMatched,
          snippetHtml: m.htmlsnippet,
          status: "unread",
          createdAt: new Date(),
        });
        createdCount++;
      }
    }
  });

  return { alertsCreated: createdCount, totalMatches: searchRes.matches.length };
}

router.get("/copysentry/monitors", requireAuth, (req, res) => {
  const realm = getRealm();
  const rows = Array.from(
    realm
      .objects("CopysentryMonitor")
      .filtered("ownerUsername == $0", req.user.username)
      .sorted("createdAt", true)
  ).map(toPlain);
  return res.json(rows);
});

router.post("/copysentry/monitors", requireAuth, async (req, res) => {
  const { url, tier, alertEmail } = req.body || {};
  if (!url) return res.status(400).json({ error: "Page URL is required." });

  const realm = getRealm();
  let title = url;
  let cleanUrl = url;
  try {
    const ext = await extractFromUrl(url, realm);
    title = ext.title || ext.url;
    cleanUrl = ext.url;
  } catch {
    // Allow registering even if temporarily unreachable
  }

  const monId = generateId("mon");
  let mon;
  realm.write(() => {
    mon = realm.create("CopysentryMonitor", {
      id: monId,
      ownerUsername: req.user.username,
      url: cleanUrl,
      title,
      tier: tier === "professional" ? "professional" : "standard",
      alertEmail: String(alertEmail || req.user.email).trim(),
      active: true,
      lastCheckedAt: null,
      lastAlertCount: 0,
      createdAt: new Date(),
    });
  });

  await runCopysentryScanForMonitor(monId);
  return res.status(201).json(toPlain(realm.objectForPrimaryKey("CopysentryMonitor", monId)));
});

router.post("/copysentry/monitors/:id/scan", requireAuth, async (req, res) => {
  const result = await runCopysentryScanForMonitor(req.params.id);
  return res.json(result);
});

router.delete("/copysentry/monitors/:id", requireAuth, (req, res) => {
  const realm = getRealm();
  const mon = realm.objectForPrimaryKey("CopysentryMonitor", req.params.id);
  if (!mon) return res.status(404).json({ error: "Monitor not found." });
  realm.write(() => {
    realm.delete(mon);
  });
  return res.json({ ok: true });
});

router.get("/copysentry/alerts", requireAuth, (req, res) => {
  const realm = getRealm();
  const alerts = Array.from(
    realm
      .objects("CopysentryAlert")
      .filtered("ownerUsername == $0", req.user.username)
      .sorted("createdAt", true)
  ).map(toPlain);
  return res.json(alerts);
});

router.patch("/copysentry/alerts/:id", requireAuth, (req, res) => {
  const realm = getRealm();
  const alert = realm.objectForPrimaryKey("CopysentryAlert", req.params.id);
  if (!alert) return res.status(404).json({ error: "Alert not found." });
  realm.write(() => {
    alert.status = req.body?.status || "acknowledged";
  });
  return res.json(toPlain(alert));
});

// ---------- HELP CONTACT FORM ----------

router.post("/contact", (req, res) => {
  const { name, email, subject, message } = req.body || {};
  if (!name || !email || !message) {
    return res.status(400).json({ error: "Name, email, and message are required." });
  }
  const realm = getRealm();
  let saved;
  realm.write(() => {
    saved = realm.create("ContactMessage", {
      id: generateId("msg"),
      name: String(name).trim(),
      email: String(email).trim(),
      subject: String(subject || "General Inquiry").trim(),
      message: String(message).trim(),
      createdAt: new Date(),
    });
  });
  return res.status(201).json({ ok: true, id: saved.id });
});

// ---------- PRICING CALCULATOR ENDPOINT ----------

router.get("/pricing", (req, res) => {
  const words = Math.max(0, parseInt(req.query.words || "0", 10) || 0);
  return res.json({
    words,
    costUsd: calculateCopyscapeCost(words, 1),
    cpsearchCostUsd: calculateCopyscapeCost(words, 2),
  });
});

module.exports = {
  router,
  runCopysentryScanForMonitor,
};

const express = require("express");
const { getRealm, generateId, countWords, extractDomain, toPlain } = require("../db/realmClient");
const { extractFromUrl, decodeBufferWithIana } = require("../engine/extractor");
const {
  calculateCopyscapeCost,
  searchDocuments,
  escapeHtml,
} = require("../engine/textMatcher");
const { analyzeAiGeneration } = require("../engine/aiDetector");

const router = express.Router();

function formatXmlValue(key, val, indent = "  ") {
  if (val === null || val === undefined) return "";
  if (Array.isArray(val)) {
    return val.map((item) => formatXmlValue(key, item, indent)).join("\n");
  }
  if (typeof val === "object") {
    const inner = Object.entries(val)
      .map(([k, v]) => formatXmlValue(k, v, indent + "  "))
      .filter(Boolean)
      .join("\n");
    return `${indent}<${key}>\n${inner}\n${indent}</${key}>`;
  }
  return `${indent}<${key}>${escapeHtml(String(val))}</${key}>`;
}

function sendApiResponse(req, res, format, payload) {
  const f = String(format || "xml").toLowerCase();
  if (f === "json") {
    return res.json(payload);
  }
  if (f === "html") {
    const rows = (payload.result || [])
      .map(
        (r) =>
          `<li><a href="${escapeHtml(r.url)}">${escapeHtml(r.title)}</a> — <strong>${r.minwordsmatched} words</strong> (${r.percentmatched}%)<p>${r.htmlsnippet}</p></li>`
      )
      .join("");
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Copyscape API Response</title></head><body>
      <h2>Copyscape API (${escapeHtml(req.query.o || req.body?.o || "api")})</h2>
      ${payload.error ? `<p style="color:#b91c1c">Error: ${escapeHtml(payload.error)}</p>` : ""}
      <p>Words: ${payload.querywords || 0} | Cost: $${Number(payload.cost || 0).toFixed(2)}</p>
      ${payload.aiscore !== undefined ? `<p>AI Score: ${payload.aiscore}</p>` : ""}
      ${rows ? `<ul>${rows}</ul>` : ""}
    </body></html>`;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.send(html);
  }

  // Default XML response
  const inner = Object.entries(payload)
    .map(([k, v]) => formatXmlValue(k, v, "  "))
    .filter(Boolean)
    .join("\n");
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  return res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<response>\n${inner}\n</response>`);
}

function parseParams(req) {
  const query = req.query || {};
  const body = req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body) ? req.body : {};
  const merged = { ...query, ...body };

  // Raw POST support: params in URL query, unencoded raw text directly in HTTP body
  if (Buffer.isBuffer(req.rawBodyBuffer) && req.rawBodyBuffer.length > 0 && !merged.t) {
    const encoding = merged.e || "UTF-8";
    merged.t = decodeBufferWithIana(req.rawBodyBuffer, encoding);
  } else if (typeof merged.t === "string" && merged.e && Buffer.isBuffer(req.rawBodyBuffer)) {
    // Form-urlencoded already parsed UTF-8, keep merged.t
  }

  return merged;
}

async function handleApiRequest(req, res) {
  const params = parseParams(req);
  const format = String(params.f || "xml").toLowerCase();
  const op = String(params.o || "").toLowerCase();
  const username = String(params.u || "").trim();
  const apiKey = String(params.k || "").trim();
  const isTest = String(params.x || "0") === "1";

  const baseUrl = `${req.protocol}://${req.get("host")}`;

  if (!username || !apiKey) {
    return sendApiResponse(req, res, format, {
      error: "Missing username (u) or API key (k)",
    });
  }

  const realm = getRealm();
  const user = realm.objectForPrimaryKey("UserAccount", username);
  if (!user || user.apiKey !== apiKey) {
    return sendApiResponse(req, res, format, {
      error: "Invalid username or API key",
    });
  }

  if (!["csearch", "psearch", "cpsearch", "aicheck", "pindexadd"].includes(op)) {
    return sendApiResponse(req, res, format, {
      error: "Invalid or missing operation (o). Expected csearch, psearch, cpsearch, aicheck, or pindexadd.",
    });
  }

  if (op === "aicheck") {
    if (req.method !== "POST") {
      return sendApiResponse(req, res, format, {
        error: "Operation aicheck requires HTTP POST",
      });
    }
    if (!params.e || !params.t || !["json", "xml"].includes(format)) {
      return sendApiResponse(req, res, format === "html" ? "json" : format, {
        error: "Operation aicheck requires parameters e, t, and f (json or xml)",
      });
    }

    const queryText = String(params.t).trim();
    const queryWords = countWords(queryText);
    const cost = calculateCopyscapeCost(queryWords, 1);
    const maxLimit = params.l !== undefined ? Number(params.l) : user.spendLimitUsd;

    if (maxLimit > 0 && cost > maxLimit) {
      return sendApiResponse(req, res, format, {
        querywords: queryWords,
        cost: 0,
        error: "Spend limit exceeded",
      });
    }
    if (user.creditsUsd < cost) {
      return sendApiResponse(req, res, format, {
        querywords: queryWords,
        cost: 0,
        error: "No credits remaining",
      });
    }

    const aiResult = analyzeAiGeneration(queryText);
    const reportId = generateId("rep");

    realm.write(() => {
      user.creditsUsd = Math.round((user.creditsUsd - cost) * 100) / 100;
      realm.create("SearchReport", {
        id: reportId,
        ownerUsername: user.username,
        operation: "aicheck",
        inputType: "text",
        query: "Pasted text (API aicheck)",
        queryTitle: "API AI Check",
        queryText,
        wordCount: queryWords,
        costUsd: cost,
        totalMatches: 0,
        shownMatches: 0,
        maxPercentMatched: 0,
        allWordsMatched: 0,
        allPercentMatched: 0,
        resultsJson: "[]",
        aiScore: aiResult.aiscore,
        aiSegmentsJson: JSON.stringify(aiResult.segments),
        isTest: false,
        createdAt: new Date(),
      });
    });

    return sendApiResponse(req, res, format, {
      querywords: queryWords,
      cost: cost.toFixed(2),
      aiscore: aiResult.aiscore,
      segment: aiResult.segments,
      segments: aiResult.segments,
    });
  }

  if (op === "pindexadd") {
    let docUrl = params.q ? String(params.q).trim() : "";
    let docTitle = params.a ? String(params.a).trim() : "";
    let docText = params.t ? String(params.t).trim() : "";

    if (docUrl && !docText) {
      try {
        const extracted = await extractFromUrl(docUrl, realm);
        docText = extracted.text;
        docUrl = extracted.url;
        if (!docTitle) docTitle = extracted.title;
      } catch (err) {
        return sendApiResponse(req, res, format, { error: err.message });
      }
    } else if (docText && !params.e) {
      return sendApiResponse(req, res, format, {
        error: "Parameter e (encoding) is required when submitting text",
      });
    }

    if (!docText) {
      return sendApiResponse(req, res, format, {
        error: "Missing q (URL) or e+t (encoding + text)",
      });
    }

    const words = countWords(docText);
    const id = generateId("priv");
    const handle = `SIA_1_${Date.now().toString().slice(-7)}_${Math.floor(1000000 + Math.random() * 8999999)}`;
    const owner = user.parentUsername || user.username;

    realm.write(() => {
      realm.create("IndexedDocument", {
        id,
        handle,
        scope: "private",
        ownerUsername: owner,
        url: docUrl || `private://${id}`,
        domain: docUrl ? extractDomain(docUrl) : "private.local",
        title: docTitle || "Private Index Entry",
        content: docText,
        wordCount: words,
        externalId: params.i ? String(params.i) : null,
        createdAt: new Date(),
      });
    });

    return sendApiResponse(req, res, format, {
      url: docUrl || "",
      words,
      handle,
      id: params.i ? String(params.i) : id,
      title: docTitle || "Private Index Entry",
    });
  }

  // csearch, psearch, cpsearch
  let queryLabel = "";
  let queryTitle = "";
  let queryText = "";
  let inputType = "text";

  if (isTest) {
    const testDoc = await extractFromUrl("http://www.copyscape.com/example.html", realm);
    queryLabel = testDoc.url;
    queryTitle = testDoc.title;
    queryText = testDoc.text;
    inputType = "url";
  } else if (params.q) {
    try {
      const extracted = await extractFromUrl(String(params.q), realm);
      queryLabel = extracted.url;
      queryTitle = extracted.title;
      queryText = extracted.text;
      inputType = "url";
    } catch (err) {
      return sendApiResponse(req, res, format, {
        query: String(params.q),
        error: err.message,
      });
    }
  } else if (params.t) {
    if (!params.e) {
      return sendApiResponse(req, res, format, {
        error: "Missing encoding parameter (e) for text search",
      });
    }
    queryText = String(params.t).trim();
    queryLabel = "Pasted text";
    queryTitle = "Pasted text";
    inputType = "text";
  } else {
    return sendApiResponse(req, res, format, {
      error: "Missing q (URL) or e+t (encoding + text)",
    });
  }

  const queryWords = countWords(queryText);
  const multiplier = op === "cpsearch" ? 2 : 1;
  const cost = isTest ? 0 : calculateCopyscapeCost(queryWords, multiplier);
  const maxLimit = params.l !== undefined ? Number(params.l) : user.spendLimitUsd;

  if (!isTest && maxLimit > 0 && cost > maxLimit) {
    return sendApiResponse(req, res, format, {
      query: queryLabel,
      querywords: queryWords,
      cost: 0,
      error: "Spend limit exceeded",
    });
  }

  if (!isTest && user.creditsUsd < cost) {
    return sendApiResponse(req, res, format, {
      query: queryLabel,
      querywords: queryWords,
      cost: 0,
      error: "No credits remaining",
    });
  }

  const cDepth = Math.max(0, Math.min(10, parseInt(params.c || "0", 10) || 0));
  const owner = user.parentUsername || user.username;

  let candidates = [];
  if (op === "csearch" || op === "cpsearch") {
    candidates = candidates.concat(
      Array.from(realm.objects("IndexedDocument").filtered('scope == "public"')).map(toPlain)
    );
  }
  if (op === "psearch" || op === "cpsearch") {
    candidates = candidates.concat(
      Array.from(
        realm.objects("IndexedDocument").filtered('scope == "private" AND ownerUsername == $0', owner)
      ).map(toPlain)
    );
  }

  let accountExcluded = [];
  try {
    accountExcluded = JSON.parse(user.excludedDomainsJson || "[]");
  } catch {
    accountExcluded = [];
  }
  const paramIgnored = params.i
    ? String(params.i)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const searchRes = searchDocuments({
    queryText,
    sourceUrl: inputType === "url" ? queryLabel : "",
    candidates,
    ignoredDomains: [...accountExcluded, ...paramIgnored],
    cDepth,
  });

  const reportId = generateId("rep");
  const allViewUrl = `${baseUrl}/search.php?id=${reportId}`;

  const mappedResults = searchRes.matches.map((m, idx) => ({
    index: idx + 1,
    url: m.url,
    title: m.title,
    textwords: m.textWords,
    minwordsmatched: m.minWordsMatched,
    percentmatched: m.percentMatched,
    viewurl: `${baseUrl}/compare.php?report=${reportId}&result=${idx + 1}`,
    htmlsnippet: m.htmlsnippet,
  }));

  realm.write(() => {
    if (!isTest && cost > 0) {
      user.creditsUsd = Math.round((user.creditsUsd - cost) * 100) / 100;
    }
    realm.create("SearchReport", {
      id: reportId,
      ownerUsername: user.username,
      operation: op,
      inputType,
      query: queryLabel,
      queryTitle,
      queryText,
      wordCount: queryWords,
      costUsd: cost,
      totalMatches: searchRes.matches.length,
      shownMatches: searchRes.matches.length,
      maxPercentMatched: searchRes.maxPercentMatched,
      allWordsMatched: searchRes.allWordsMatched,
      allPercentMatched: searchRes.allPercentMatched,
      resultsJson: JSON.stringify(searchRes.matches),
      aiScore: null,
      aiSegmentsJson: null,
      isTest,
      createdAt: new Date(),
    });
  });

  const responsePayload = {
    query: queryLabel,
    querywords: queryWords,
    cost: cost.toFixed(2),
    count: mappedResults.length,
    result: mappedResults,
  };

  if (cDepth >= 3 && op !== "cpsearch") {
    responsePayload.allwordsmatched = searchRes.allWordsMatched;
    responsePayload.allpercentmatched = searchRes.allPercentMatched;
    responsePayload.alltextmatched = searchRes.alltextmatched;
    responsePayload.allviewurl = allViewUrl;
  }

  return sendApiResponse(req, res, format, responsePayload);
}

router.get("/", handleApiRequest);
router.post("/", handleApiRequest);

module.exports = router;

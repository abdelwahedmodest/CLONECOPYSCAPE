function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function calculateCopyscapeCost(wordCount, multiplier = 1) {
  const words = Math.max(0, Number(wordCount) || 0);
  if (words === 0) return 0;
  const extraBlocks = words > 200 ? Math.ceil((words - 200) / 100) : 0;
  const base = 0.03 + extraBlocks * 0.01;
  return Math.round(base * multiplier * 100) / 100;
}

function tokenizeWithOffsets(text) {
  const raw = String(text || "");
  const tokens = [];
  const regex = /[A-Za-zÀ-ÖØ-öø-ÿ0-9]+(?:['’-][A-Za-zÀ-ÖØ-öø-ÿ0-9]+)*/g;
  let match;
  while ((match = regex.exec(raw)) !== null) {
    tokens.push({
      raw: match[0],
      norm: match[0].toLowerCase().replace(/['’]/g, "'"),
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return tokens;
}

function findMatchingSpans(tokensA, tokensB, minRun = 3) {
  if (tokensA.length < minRun || tokensB.length < minRun) {
    return { spansA: [], spansB: [], matchedWordCountA: 0, matchedWordCountB: 0 };
  }

  // Build k-gram index on B
  const indexB = new Map();
  for (let j = 0; j <= tokensB.length - minRun; j++) {
    const key = tokensB
      .slice(j, j + minRun)
      .map((t) => t.norm)
      .join(" ");
    if (!indexB.has(key)) indexB.set(key, []);
    indexB.get(key).push(j);
  }

  const usedA = new Uint8Array(tokensA.length);
  const usedB = new Uint8Array(tokensB.length);
  const spansA = [];
  const spansB = [];

  let i = 0;
  while (i <= tokensA.length - minRun) {
    if (usedA[i]) {
      i++;
      continue;
    }
    const key = tokensA
      .slice(i, i + minRun)
      .map((t) => t.norm)
      .join(" ");
    const candidates = indexB.get(key);
    if (!candidates) {
      i++;
      continue;
    }

    let bestLen = 0;
    let bestJ = -1;

    for (const j of candidates) {
      if (usedB[j]) continue;
      let len = 0;
      while (
        i + len < tokensA.length &&
        j + len < tokensB.length &&
        !usedA[i + len] &&
        !usedB[j + len] &&
        tokensA[i + len].norm === tokensB[j + len].norm
      ) {
        len++;
      }
      if (len >= minRun && len > bestLen) {
        bestLen = len;
        bestJ = j;
      }
    }

    if (bestLen >= minRun && bestJ !== -1) {
      for (let k = 0; k < bestLen; k++) {
        usedA[i + k] = 1;
        usedB[bestJ + k] = 1;
      }
      spansA.push({ startTok: i, endTok: i + bestLen - 1, wordCount: bestLen });
      spansB.push({ startTok: bestJ, endTok: bestJ + bestLen - 1, wordCount: bestLen });
      i += bestLen;
    } else {
      i++;
    }
  }

  spansA.sort((a, b) => a.startTok - b.startTok);
  spansB.sort((a, b) => a.startTok - b.startTok);

  const matchedWordCountA = spansA.reduce((acc, s) => acc + s.wordCount, 0);
  const matchedWordCountB = spansB.reduce((acc, s) => acc + s.wordCount, 0);

  return { spansA, spansB, matchedWordCountA, matchedWordCountB };
}

function renderHighlightedDocumentHtml(rawText, tokens, spans, mode = "compare") {
  if (!spans.length) {
    return escapeHtml(rawText).replace(/\n/g, "<br>");
  }

  let out = "";
  let cursor = 0;

  for (const span of spans) {
    const startChar = tokens[span.startTok].start;
    const endChar = tokens[span.endTok].end;
    if (startChar > cursor) {
      out += escapeHtml(rawText.slice(cursor, startChar)).replace(/\n/g, "<br>");
    }
    const matchedSlice = escapeHtml(rawText.slice(startChar, endChar)).replace(/\n/g, "<br>");
    if (mode === "compare") {
      out += `<span class="cs-match-red">${matchedSlice}</span> <span class="cs-word-badge">&lt; ${span.wordCount} words &gt;</span>`;
    } else {
      out += `<mark class="cs-highlight">${matchedSlice}</mark>`;
    }
    cursor = endChar;
  }

  if (cursor < rawText.length) {
    out += escapeHtml(rawText.slice(cursor)).replace(/\n/g, "<br>");
  }
  return out;
}

function buildSnippetHtml(rawText, tokens, spans, maxSpans = 4) {
  if (!spans.length) {
    const preview = rawText.slice(0, 220).trim();
    return escapeHtml(preview) + (rawText.length > 220 ? " ..." : "");
  }

  const chosen = spans.slice(0, maxSpans);
  const parts = [];

  for (const span of chosen) {
    const ctxStartTok = Math.max(0, span.startTok - 4);
    const ctxEndTok = Math.min(tokens.length - 1, span.endTok + 4);
    const prefixStart = tokens[ctxStartTok].start;
    const matchStart = tokens[span.startTok].start;
    const matchEnd = tokens[span.endTok].end;
    const suffixEnd = tokens[ctxEndTok].end;

    const before = escapeHtml(rawText.slice(prefixStart, matchStart));
    const mid = `<mark>${escapeHtml(rawText.slice(matchStart, matchEnd))}</mark>`;
    const after = escapeHtml(rawText.slice(matchEnd, suffixEnd));
    parts.push(`${before}${mid}${after}`);
  }

  return `... ${parts.join(" ... ")} ...`;
}

function buildCompareReport(text1, text2, label1 = "Item 1", label2 = "Item 2") {
  const tokens1 = tokenizeWithOffsets(text1);
  const tokens2 = tokenizeWithOffsets(text2);
  const { spansA, spansB, matchedWordCountA, matchedWordCountB } = findMatchingSpans(
    tokens1,
    tokens2,
    3
  );

  const words1 = tokens1.length;
  const words2 = tokens2.length;
  const pct1 = words1 > 0 ? Math.round((matchedWordCountA / words1) * 1000) / 10 : 0;
  const pct2 = words2 > 0 ? Math.round((matchedWordCountB / words2) * 1000) / 10 : 0;

  return {
    matchingWords: matchedWordCountA,
    item1: {
      label: label1,
      wordCount: words1,
      matchedWords: matchedWordCountA,
      percentMatched: pct1,
      html: renderHighlightedDocumentHtml(text1, tokens1, spansA, "compare"),
      spansCount: spansA.length,
    },
    item2: {
      label: label2,
      wordCount: words2,
      matchedWords: matchedWordCountB,
      percentMatched: pct2,
      html: renderHighlightedDocumentHtml(text2, tokens2, spansB, "compare"),
      spansCount: spansB.length,
    },
  };
}

function normalizeDomain(d) {
  return String(d || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0];
}

function searchDocuments({
  queryText,
  sourceUrl = "",
  candidates = [],
  ignoredDomains = [],
  cDepth = 0,
}) {
  const tokensQ = tokenizeWithOffsets(queryText);
  const queryWords = tokensQ.length;
  const ignoredSet = new Set(ignoredDomains.map(normalizeDomain).filter(Boolean));
  const normalizedSourceUrl = String(sourceUrl || "").replace(/\/+$/, "").toLowerCase();
  const minRun = Number(cDepth) >= 5 ? 3 : 3;

  const unionMatchedQueryTok = new Uint8Array(tokensQ.length);
  const matches = [];

  for (const doc of candidates) {
    const docUrlNorm = String(doc.url || "").replace(/\/+$/, "").toLowerCase();
    if (normalizedSourceUrl && docUrlNorm === normalizedSourceUrl) {
      continue;
    }
    const docDomain = normalizeDomain(doc.domain || doc.url);
    if (ignoredSet.has(docDomain)) {
      continue;
    }

    const tokensD = tokenizeWithOffsets(doc.content);
    const { spansA, spansB, matchedWordCountA } = findMatchingSpans(tokensQ, tokensD, minRun);
    if (matchedWordCountA < minRun) continue;

    for (const s of spansA) {
      for (let k = s.startTok; k <= s.endTok; k++) {
        unionMatchedQueryTok[k] = 1;
      }
    }

    const percentMatched =
      queryWords > 0 ? Math.round((matchedWordCountA / queryWords) * 1000) / 10 : 0;

    matches.push({
      docId: doc.id,
      handle: doc.handle,
      scope: doc.scope,
      url: doc.url,
      domain: docDomain,
      title: doc.title || doc.url,
      textWords: tokensD.length,
      minWordsMatched: matchedWordCountA,
      wordsMatched: matchedWordCountA,
      percentMatched,
      htmlsnippet: buildSnippetHtml(queryText, tokensQ, spansA, 4),
      candidateSnippetHtml: buildSnippetHtml(doc.content, tokensD, spansB, 4),
    });
  }

  matches.sort((a, b) => b.wordsMatched - a.wordsMatched || b.percentMatched - a.percentMatched);

  let allWordsMatched = 0;
  for (let i = 0; i < unionMatchedQueryTok.length; i++) {
    if (unionMatchedQueryTok[i]) allWordsMatched++;
  }
  const allPercentMatched =
    queryWords > 0 ? Math.round((allWordsMatched / queryWords) * 1000) / 10 : 0;

  // Build consolidated highlighted query text for c >= 3
  const unionSpans = [];
  let start = -1;
  for (let i = 0; i < unionMatchedQueryTok.length; i++) {
    if (unionMatchedQueryTok[i] && start === -1) {
      start = i;
    } else if (!unionMatchedQueryTok[i] && start !== -1) {
      unionSpans.push({ startTok: start, endTok: i - 1, wordCount: i - start });
      start = -1;
    }
  }
  if (start !== -1) {
    unionSpans.push({
      startTok: start,
      endTok: unionMatchedQueryTok.length - 1,
      wordCount: unionMatchedQueryTok.length - start,
    });
  }

  const alltextmatched = renderHighlightedDocumentHtml(queryText, tokensQ, unionSpans, "search");
  const maxPercentMatched = matches.length ? matches[0].percentMatched : 0;

  return {
    queryWords,
    allWordsMatched,
    allPercentMatched,
    maxPercentMatched,
    alltextmatched,
    matches,
  };
}

module.exports = {
  escapeHtml,
  calculateCopyscapeCost,
  tokenizeWithOffsets,
  findMatchingSpans,
  renderHighlightedDocumentHtml,
  buildSnippetHtml,
  buildCompareReport,
  searchDocuments,
  normalizeDomain,
};

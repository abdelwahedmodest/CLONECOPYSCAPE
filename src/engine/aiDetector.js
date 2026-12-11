const { tokenizeWithOffsets } = require("./textMatcher");

const AI_PHRASES = [
  "it is important to note",
  "furthermore",
  "moreover",
  "in conclusion",
  "delve into",
  "tapestry",
  "testament to",
  "ever-evolving",
  "rapidly evolving",
  "crucial role",
  "landscape of",
  "in today's digital",
  "comprehensive guide",
  "on the other hand",
  "additionally",
  "consequently",
  "essential part",
  "persistent challenge",
  "rigorous editorial oversight",
  "unprecedented speed",
  "generative ai",
];

function scoreSegment(segmentText) {
  const lower = String(segmentText || "").toLowerCase();
  const tokens = tokenizeWithOffsets(segmentText);
  if (tokens.length < 5) {
    return 0.15;
  }

  // Lexical diversity (type-token ratio)
  const unique = new Set(tokens.map((t) => t.norm));
  const ttr = unique.size / tokens.length;

  // Sentence length uniformity
  const sentences = segmentText
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  let uniformityBoost = 0;
  if (sentences.length >= 2) {
    const lengths = sentences.map((s) => s.split(/\s+/).length);
    const avg = lengths.reduce((a, b) => a + b, 0) / lengths.length;
    const variance =
      lengths.reduce((acc, l) => acc + Math.pow(l - avg, 2), 0) / lengths.length;
    const stdDev = Math.sqrt(variance);
    if (stdDev < 4.5 && avg >= 12) uniformityBoost = 0.2;
    else if (stdDev < 7) uniformityBoost = 0.1;
  }

  // AI transition phrase density
  let phraseHits = 0;
  for (const phrase of AI_PHRASES) {
    if (lower.includes(phrase)) phraseHits++;
  }

  // Contraction scarcity (human prose often uses contractions; formal AI tends to avoid them)
  const contractions = (lower.match(/\b\w+'(t|re|ve|ll|d|s|m)\b/g) || []).length;
  const contractionPenalty = contractions === 0 && tokens.length > 25 ? 0.12 : -0.08;

  let rawScore = 0.25;
  if (ttr < 0.68) rawScore += 0.18;
  else if (ttr > 0.85) rawScore -= 0.1;

  rawScore += Math.min(0.38, phraseHits * 0.13);
  rawScore += uniformityBoost;
  rawScore += contractionPenalty;

  const clamped = Math.max(0.01, Math.min(0.99, rawScore));
  return Math.round(clamped * 100) / 100;
}

function analyzeAiGeneration(text) {
  const clean = String(text || "").trim();
  const rawParagraphs = clean
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  let segmentsInput = rawParagraphs;
  if (segmentsInput.length === 1 && clean.length > 350) {
    // Split long single-paragraph text into ~2-3 sentence chunks for granular segment reporting
    const sentences = clean.match(/[^.!?]+[.!?]*/g) || [clean];
    segmentsInput = [];
    for (let i = 0; i < sentences.length; i += 2) {
      const chunk = sentences.slice(i, i + 2).join(" ").trim();
      if (chunk) segmentsInput.push(chunk);
    }
  }

  const segments = segmentsInput.map((seg) => ({
    text: seg,
    aiscore: scoreSegment(seg),
  }));

  let totalWeight = 0;
  let weightedSum = 0;
  for (const s of segments) {
    const w = Math.max(1, tokenizeWithOffsets(s.text).length);
    weightedSum += s.aiscore * w;
    totalWeight += w;
  }

  const globalScore =
    totalWeight > 0
      ? Math.max(0.01, Math.min(0.99, Math.round((weightedSum / totalWeight) * 100) / 100))
      : 0.01;

  return {
    aiscore: globalScore,
    segments,
  };
}

module.exports = {
  analyzeAiGeneration,
};

const express = require("express");
const router = express.Router();

const COLORS = {
  white: { bg: "#ffffff", border: "#cbd5e1", text: "#1e3a5f", sub: "#475569", accent: "#1d4ed8" },
  blue: { bg: "#1d4ed8", border: "#1e40af", text: "#ffffff", sub: "#dbeafe", accent: "#ffffff" },
  gray: { bg: "#64748b", border: "#475569", text: "#ffffff", sub: "#e2e8f0", accent: "#ffffff" },
  black: { bg: "#111827", border: "#030712", text: "#ffffff", sub: "#cbd5e1", accent: "#60a5fa" },
};

const BANNER_CATALOG = [];
const bannerSizes = [
  { w: 200, h: 25 },
  { w: 110, h: 36 },
  { w: 130, h: 46 },
  { w: 160, h: 56 },
];

for (const sz of bannerSizes) {
  for (const color of Object.keys(COLORS)) {
    BANNER_CATALOG.push({
      id: `banner-${color}-${sz.w}x${sz.h}`,
      type: "banner",
      family: "Standard Banners",
      color,
      width: sz.w,
      height: sz.h,
      filename: `copyscape-banner-${color}-${sz.w}x${sz.h}.svg`,
    });
  }
}

for (const color of Object.keys(COLORS)) {
  BANNER_CATALOG.push({
    id: `stamp-${color}-90x90`,
    type: "stamp",
    family: "Stamps",
    color,
    width: 90,
    height: 90,
    filename: `copyscape-stamp-${color}-90x90.svg`,
  });
}

for (const color of Object.keys(COLORS)) {
  BANNER_CATALOG.push({
    id: `seal-${color}-120x100`,
    type: "seal",
    family: "Seals",
    color,
    width: 120,
    height: 100,
    filename: `copyscape-seal-${color}-120x100.svg`,
  });
}

function renderBannerSvg(type, color, width, height) {
  const c = COLORS[color] || COLORS.white;
  if (type === "stamp") {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="90" height="90" viewBox="0 0 90 90">
      <rect x="2" y="2" width="86" height="86" rx="10" fill="${c.bg}" stroke="${c.border}" stroke-width="2"/>
      <circle cx="45" cy="45" r="36" fill="none" stroke="${c.accent}" stroke-width="1.5" stroke-dasharray="3 2"/>
      <text x="45" y="27" text-anchor="middle" font-family="Georgia, serif" font-size="8.5" font-weight="700" fill="${c.sub}">PROTECTED BY</text>
      <path d="M45 31 L55 35 V44 C55 50 50 55 45 57 C40 55 35 50 35 44 V35 Z" fill="none" stroke="${c.accent}" stroke-width="1.8"/>
      <text x="45" y="69" text-anchor="middle" font-family="Georgia, serif" font-size="9.5" font-weight="700" fill="${c.text}">COPYSCAPE</text>
    </svg>`;
  }
  if (type === "seal") {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="100" viewBox="0 0 120 100">
      <ellipse cx="60" cy="50" rx="56" ry="46" fill="${c.bg}" stroke="${c.border}" stroke-width="2.5"/>
      <ellipse cx="60" cy="50" rx="50" ry="40" fill="none" stroke="${c.accent}" stroke-width="1.2"/>
      <text x="60" y="31" text-anchor="middle" font-family="Arial, sans-serif" font-size="8.5" font-weight="700" letter-spacing="0.8" fill="${c.sub}">PROTECTED BY</text>
      <text x="60" y="54" text-anchor="middle" font-family="Georgia, serif" font-size="13" font-weight="700" fill="${c.text}">COPYSCAPE</text>
      <text x="60" y="71" text-anchor="middle" font-family="Arial, sans-serif" font-size="8" font-weight="600" fill="${c.sub}">DO NOT COPY</text>
    </svg>`;
  }

  // Standard banners (200x25, 110x36, 130x46, 160x56)
  if (width === 200 && height === 25) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="25" viewBox="0 0 200 25">
      <rect x="1" y="1" width="198" height="23" rx="3" fill="${c.bg}" stroke="${c.border}" stroke-width="1.2"/>
      <path d="M12 6 L19 8.5 V13.5 C19 17 16 19.5 12 20.5 C8 19.5 5 17 5 13.5 V8.5 Z" fill="none" stroke="${c.accent}" stroke-width="1.4"/>
      <text x="26" y="16" font-family="Arial, sans-serif" font-size="10.5" font-weight="700" fill="${c.text}">Protected by <tspan font-family="Georgia, serif">COPYSCAPE</tspan></text>
    </svg>`;
  }

  const fontSizeMain = height >= 50 ? 12.5 : height >= 42 ? 11 : 9.5;
  const fontSizeSub = height >= 50 ? 9.5 : height >= 42 ? 8.5 : 7.5;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="4" fill="${c.bg}" stroke="${c.border}" stroke-width="1.5"/>
    <text x="${width / 2}" y="${Math.round(height * 0.42)}" text-anchor="middle" font-family="Arial, sans-serif" font-size="${fontSizeSub}" font-weight="600" fill="${c.sub}">Protected by</text>
    <text x="${width / 2}" y="${Math.round(height * 0.76)}" text-anchor="middle" font-family="Georgia, serif" font-size="${fontSizeMain}" font-weight="700" fill="${c.text}">COPYSCAPE</text>
  </svg>`;
}

router.get("/catalog", (req, res) => {
  const typeFilter = req.query.type ? String(req.query.type).toLowerCase() : null;
  const items = typeFilter
    ? BANNER_CATALOG.filter((b) => b.type === typeFilter)
    : BANNER_CATALOG;
  res.json({ total: BANNER_CATALOG.length, items });
});

router.get("/img/:filename", (req, res) => {
  const match = req.params.filename.match(/^copyscape-(banner|stamp|seal)-(white|blue|gray|black)-(\d+)x(\d+)\.(svg|png)$/i);
  if (!match) {
    return res.status(404).send("Banner not found");
  }
  const [, type, color, w, h] = match;
  const svg = renderBannerSvg(type.toLowerCase(), color.toLowerCase(), Number(w), Number(h));
  res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=86400");
  return res.send(svg);
});

module.exports = {
  router,
  BANNER_CATALOG,
};

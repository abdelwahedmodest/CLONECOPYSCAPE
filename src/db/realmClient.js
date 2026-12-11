const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const Realm = require("realm");
const { ALL_SCHEMAS } = require("./schemas");

const DATA_DIR = path.join(__dirname, "..", "..", "data");
const REALM_PATH = path.join(DATA_DIR, "copyscape.realm");

let realmInstance = null;

function hashPassword(password) {
  return crypto.createHash("sha256").update(String(password)).digest("hex");
}

function countWords(text) {
  const tokens = String(text || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return tokens.length;
}

function extractDomain(urlStr) {
  try {
    const u = new URL(urlStr.startsWith("http") ? urlStr : `https://${urlStr}`);
    return u.hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "unknown.local";
  }
}

function generateId(prefix = "id") {
  return `${prefix}_${crypto.randomBytes(5).toString("hex")}`;
}

function toPlain(obj) {
  if (!obj) return null;
  const out = {};
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    out[key] = val instanceof Date ? val.toISOString() : val;
  }
  return out;
}

const SEED_PUBLIC_DOCS = [
  {
    id: "pub_techcontenthub_ai",
    handle: "PUB_1001",
    scope: "public",
    ownerUsername: null,
    url: "https://www.techcontenthub.com/ai-copywriting-trends/",
    domain: "techcontenthub.com",
    title: "The Rise of AI in Digital Copywriting and Content Creation",
    content:
      "The rapid adoption of generative AI has transformed how marketers produce written material across modern digital publishing channels. Agencies and editorial teams are producing high volumes of copy across various sectors at unprecedented speed. However, the risks of repetitive phrasing, unverified claims, and unintentional duplicate phrasing remain a persistent challenge for online brands. Maintaining search engine authority and reader trust requires rigorous editorial oversight and validation tools before any article goes live. When teams rely solely on automated drafting without originality checks, overlapping sentences can trigger duplicate content penalties and undermine long-term brand credibility.",
  },
  {
    id: "pub_digitaljournal_ethics",
    handle: "PUB_1002",
    scope: "public",
    ownerUsername: null,
    url: "https://www.digitaljournal.org/features/ai-ethics-content-creation",
    domain: "digitaljournal.org",
    title: "AI-Generated Content: Ethics, Authenticity, and Best Practices",
    content:
      "Organizations face complex questions when assessing whether AI-generated text meets editorial standards and originality guidelines. Because large language models learn from public corpora, unintentional duplicate phrasing remains a persistent challenge in online publishing. Content creators must verify originality using plagiarism detectors and editorial review checklists to maintain reader trust and authority. Transparent attribution, original research, and human editing remain essential safeguards against accidental duplication across competitive industries.",
  },
  {
    id: "pub_contentstrategy_safe",
    handle: "PUB_1003",
    scope: "public",
    ownerUsername: null,
    url: "https://www.contentstrategydaily.com/modern-content-teams-ai/",
    domain: "contentstrategydaily.com",
    title: "How Modern Content Teams Use Artificial Intelligence Safely",
    content:
      "Editorial directors increasingly audit the risks of repetitive phrasing and stylistic imitation across outsourced content pipelines. Producing high volumes of copy across various sectors without proper review can inadvertently lead to issues with duplicate text and reduced organic visibility. Leading publishers combine human expertise with automated plagiarism screening because original insights remain key to search visibility and sustainable audience growth.",
  },
  {
    id: "pub_marketing_guide",
    handle: "PUB_1004",
    scope: "public",
    ownerUsername: null,
    url: "https://www.marketingblueprint.io/sustainable-content-strategy",
    domain: "marketingblueprint.io",
    title: "Building a Sustainable Content Strategy in Digital Marketing",
    content:
      "Content creation is an essential part of modern digital marketing strategy. Having high-quality original content on your website is critical to attracting and retaining readers who visit your online platform. Search engines prioritize unique articles that provide genuine value, while heavily penalizing duplicate text across multiple domains. To build a sustainable audience, focus on comprehensive research, authentic storytelling, and actionable insights. Regularly updating your blog or web pages keeps your audience engaged and improves overall search performance.",
  },
  {
    id: "pub_copyscape_example",
    handle: "PUB_1005",
    scope: "public",
    ownerUsername: null,
    url: "http://www.copyscape.com/example.html",
    domain: "copyscape.com",
    title: "Copyscape Example Test Page - Protecting Original Web Content",
    content:
      "Copyscape is the world's most trusted plagiarism checker for websites, publishers, and SEO professionals. Launched in 2004 by Indigo Stream Technologies, Copyscape helps site owners search for copies of their content on the web, compare articles or web pages side by side, and protect original content with automated Copysentry alerts and free plagiarism warning banners.",
  },
  {
    id: "pub_seo_audit_2026",
    handle: "PUB_1006",
    scope: "public",
    ownerUsername: null,
    url: "https://www.seoreviewlabs.com/duplicate-content-prevention-guide/",
    domain: "seoreviewlabs.com",
    title: "Duplicate Content Prevention Guide for Multi-Domain Publishers",
    content:
      "Duplicate content occurs when substantive blocks of text within or across domains either completely match other content or are appreciably similar. Search engines rarely show multiple versions of the same content and instead choose the version most likely to be the original. Site owners should regularly scan key landing pages, monitor syndication partners, and maintain canonical tags to protect organic rankings.",
  },
  {
    id: "pub_freelance_writers",
    handle: "PUB_1007",
    scope: "public",
    ownerUsername: null,
    url: "https://www.editorialops.net/pre-publication-verification-workflow",
    domain: "editorialops.net",
    title: "Pre-Publication Verification Workflow for Agencies and Editors",
    content:
      "Before publishing commissioned articles from freelance contributors, managing editors run pre-publication originality checks across web indexes and internal archives. Automated API checks integrated into content management systems catch copied paragraphs, unattributed excerpts, and recycled client deliverables before they reach production.",
  },
  {
    id: "pub_ecommerce_descriptions",
    handle: "PUB_1008",
    scope: "public",
    ownerUsername: null,
    url: "https://www.commercepulse.org/unique-product-descriptions-seo",
    domain: "commercepulse.org",
    title: "Why Unique Product Descriptions Matter for E-Commerce SEO",
    content:
      "Many online retailers copy manufacturer specifications verbatim, creating thousands of near-identical product pages across the web. Writing original product descriptions tailored to customer questions differentiates a storefront, improves conversion rates, and avoids search cannibalization against larger marketplaces.",
  },
  {
    id: "pub_cyber_ip_protection",
    handle: "PUB_1009",
    scope: "public",
    ownerUsername: null,
    url: "https://www.digitalrightsmonitor.org/responding-to-content-theft",
    domain: "digitalrightsmonitor.org",
    title: "Responding to Online Plagiarism and Content Theft",
    content:
      "When a scraper republishes your original article without permission, documenting the matching word count, percentage overlap, and publication timestamps is the first step. Website owners can contact the infringing site administrator, request attribution or removal, or file a formal DMCA takedown notice with the hosting provider and search engines.",
  },
  {
    id: "pub_cloud_architecture",
    handle: "PUB_1010",
    scope: "public",
    ownerUsername: null,
    url: "https://www.archpatterns.dev/scalable-text-indexing-pipelines",
    domain: "archpatterns.dev",
    title: "Scalable Text Indexing and Shingle Matching Pipelines",
    content:
      "High-throughput plagiarism detection relies on text normalization, n-gram shingling, inverted index lookup, and local sequence alignment. By extracting overlapping word sequences and verifying contiguous spans, search engines can locate verbatim and lightly edited copies across billions of indexed web documents in seconds.",
  },
  {
    id: "pub_ai_vs_human_copy",
    handle: "PUB_1011",
    scope: "public",
    ownerUsername: null,
    url: "https://www.mediainsights.co/editorial-authenticity-in-2026",
    domain: "mediainsights.co",
    title: "Editorial Authenticity and AI Detection in 2026",
    content:
      "Furthermore, it is important to note that automated text generation frequently exhibits uniform sentence cadence and predictable transitional phrasing. In conclusion, editorial teams must combine originality verification with stylistic inspection to ensure every published guide reflects genuine domain expertise.",
  },
  {
    id: "pub_blog_mirror_1",
    handle: "PUB_1012",
    scope: "public",
    ownerUsername: null,
    url: "https://www.syndicatewatch.net/repost-ai-copywriting-trends/",
    domain: "syndicatewatch.net",
    title: "Syndicated Digest: Generative AI Copywriting Trends",
    content:
      "The rapid adoption of generative AI has transformed how marketers produce written material. Agencies are producing high volumes of copy across various sectors. Yet unintentional duplicate phrasing remains a persistent challenge requiring rigorous editorial oversight and validation tools.",
  },
  {
    id: "pub_blog_mirror_2",
    handle: "PUB_1013",
    scope: "public",
    ownerUsername: null,
    url: "https://www.webcopyarchive.com/mirror/marketing-content-creation",
    domain: "webcopyarchive.com",
    title: "Web Copy Archive: Modern Digital Marketing Strategy",
    content:
      "Content creation is an essential part of modern digital marketing strategy. Having high-quality original content on your website is critical to attracting and retaining readers. Search engines prioritize unique articles that provide genuine value while penalizing duplicate text across multiple domains.",
  },
  {
    id: "pub_blog_mirror_3",
    handle: "PUB_1014",
    scope: "public",
    ownerUsername: null,
    url: "https://www.growthnotes.biz/copywriting-risks-and-validation/",
    domain: "growthnotes.biz",
    title: "Copywriting Risks and Editorial Validation Tools",
    content:
      "Producing high volumes of copy across various sectors without originality checks creates risks of repetitive phrasing, unverified claims, and duplicate content penalties. Validation tools help teams verify originality and maintain search visibility.",
  },
  {
    id: "pub_demo_target_site",
    handle: "PUB_1015",
    scope: "public",
    ownerUsername: null,
    url: "https://www.myoriginalblog.com/ai-content-guide",
    domain: "myoriginalblog.com",
    title: "Artificial Intelligence in Modern Content Creation",
    content:
      "The rapid adoption of generative AI has transformed how marketers produce written material, producing high volumes of copy across various sectors. However, the risks of repetitive phrasing, unverified claims, and unintentional duplicate phrasing remain a persistent challenge, requiring rigorous editorial oversight and validation tools. When assessing whether AI-generated text meets editorial standards, content creators must verify originality using plagiarism detectors to maintain reader trust and authority.",
  },
];

async function initRealm() {
  if (realmInstance && !realmInstance.isClosed) {
    return realmInstance;
  }

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  realmInstance = await Realm.open({
    path: REALM_PATH,
    schema: ALL_SCHEMAS,
    schemaVersion: 1,
  });

  seedInitialData(realmInstance);
  return realmInstance;
}

function getRealm() {
  if (!realmInstance || realmInstance.isClosed) {
    throw new Error("Realm database has not been initialized yet.");
  }
  return realmInstance;
}

function closeRealm() {
  if (realmInstance && !realmInstance.isClosed) {
    realmInstance.close();
    realmInstance = null;
  }
}

function seedInitialData(realm) {
  realm.write(() => {
    // 1. Seed Demo Premium Account
    if (!realm.objectForPrimaryKey("UserAccount", "demo")) {
      realm.create("UserAccount", {
        username: "demo",
        email: "demo@copyscape-clone.local",
        passwordHash: hashPassword("demo1234"),
        apiKey: "cs_demo_key_2026",
        plan: "premium",
        creditsUsd: 25.0,
        spendLimitUsd: 5.0,
        excludedDomainsJson: JSON.stringify(["myoriginalblog.com"]),
        copysentryTier: "professional",
        role: "owner",
        parentUsername: null,
        createdAt: new Date(),
      });
    }

    // Collaborator sub-account for Team Management demo
    if (!realm.objectForPrimaryKey("UserAccount", "editor_alice")) {
      realm.create("UserAccount", {
        username: "editor_alice",
        email: "alice@copyscape-clone.local",
        passwordHash: hashPassword("alice1234"),
        apiKey: "cs_alice_key_2026",
        plan: "premium",
        creditsUsd: 8.5,
        spendLimitUsd: 2.0,
        excludedDomainsJson: JSON.stringify([]),
        copysentryTier: "none",
        role: "member",
        parentUsername: "demo",
        createdAt: new Date(),
      });
    }

    // 2. Seed Public Corpus Documents
    for (const doc of SEED_PUBLIC_DOCS) {
      if (!realm.objectForPrimaryKey("IndexedDocument", doc.id)) {
        realm.create("IndexedDocument", {
          ...doc,
          wordCount: countWords(doc.content),
          externalId: null,
          createdAt: new Date(),
        });
      }
    }

    // 3. Seed Private Index sample document for demo user
    if (!realm.objectForPrimaryKey("IndexedDocument", "priv_demo_1")) {
      const privText =
        "Internal Editorial Style Guide: All commissioned articles must undergo pre-publication duplication checks against both public web archives and our private archive before client delivery.";
      realm.create("IndexedDocument", {
        id: "priv_demo_1",
        handle: "SIA_1_4487334_3978624",
        scope: "private",
        ownerUsername: "demo",
        url: "https://internal.myoriginalblog.com/style-guide",
        domain: "internal.myoriginalblog.com",
        title: "Internal Editorial Style Guide 2026",
        content: privText,
        wordCount: countWords(privText),
        externalId: "GUIDE-2026-01",
        createdAt: new Date(),
      });
    }

    // 4. Seed Copysentry Monitor & Alert for demo user
    if (!realm.objectForPrimaryKey("CopysentryMonitor", "mon_demo_1")) {
      realm.create("CopysentryMonitor", {
        id: "mon_demo_1",
        ownerUsername: "demo",
        url: "https://www.myoriginalblog.com/ai-content-guide",
        title: "Artificial Intelligence in Modern Content Creation",
        tier: "professional",
        alertEmail: "demo@copyscape-clone.local",
        active: true,
        lastCheckedAt: new Date(),
        lastAlertCount: 1,
        createdAt: new Date(),
      });
    }

    if (!realm.objectForPrimaryKey("CopysentryAlert", "alert_demo_1")) {
      realm.create("CopysentryAlert", {
        id: "alert_demo_1",
        monitorId: "mon_demo_1",
        ownerUsername: "demo",
        monitoredUrl: "https://www.myoriginalblog.com/ai-content-guide",
        matchedUrl: "https://www.techcontenthub.com/ai-copywriting-trends/",
        matchedTitle: "The Rise of AI in Digital Copywriting and Content Creation",
        wordsMatched: 46,
        percentMatched: 48.9,
        snippetHtml:
          '... <mark>The rapid adoption of generative AI has transformed how marketers produce written material</mark> ... <mark>unintentional duplicate phrasing remains a persistent challenge</mark> ...',
        status: "unread",
        createdAt: new Date(),
      });
    }

    // 5. Seed Case Tracking sample
    if (!realm.objectForPrimaryKey("CaseRecord", "case_demo_1")) {
      realm.create("CaseRecord", {
        id: "case_demo_1",
        ownerUsername: "demo",
        sourceUrl: "https://www.myoriginalblog.com/ai-content-guide",
        infringingUrl: "https://www.syndicatewatch.net/repost-ai-copywriting-trends/",
        wordsMatched: 32,
        percentMatched: 34.0,
        status: "contacted",
        notes: "Sent attribution / removal notice to site administrator on Dec 10.",
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }
  });
}

module.exports = {
  REALM_PATH,
  initRealm,
  getRealm,
  closeRealm,
  hashPassword,
  countWords,
  extractDomain,
  generateId,
  toPlain,
};

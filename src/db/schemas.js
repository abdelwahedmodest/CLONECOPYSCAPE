const UserAccountSchema = {
  name: "UserAccount",
  primaryKey: "username",
  properties: {
    username: "string",
    email: "string",
    passwordHash: "string",
    apiKey: "string",
    plan: "string", // "free" | "premium" | "enterprise"
    creditsUsd: "double",
    spendLimitUsd: "double",
    excludedDomainsJson: "string",
    copysentryTier: "string", // "none" | "standard" | "professional"
    role: "string", // "owner" | "member"
    parentUsername: "string?",
    createdAt: "date",
  },
};

const DomainQuotaSchema = {
  name: "DomainQuota",
  primaryKey: "domain",
  properties: {
    domain: "string",
    freeScansUsed: "int",
    maxFreeScans: "int",
    lastScanAt: "date",
  },
};

const IndexedDocumentSchema = {
  name: "IndexedDocument",
  primaryKey: "id",
  properties: {
    id: "string",
    handle: "string",
    scope: "string", // "public" | "private"
    ownerUsername: "string?",
    url: "string",
    domain: "string",
    title: "string",
    content: "string",
    wordCount: "int",
    externalId: "string?",
    createdAt: "date",
  },
};

const SearchReportSchema = {
  name: "SearchReport",
  primaryKey: "id",
  properties: {
    id: "string",
    ownerUsername: "string?",
    operation: "string", // "free_search" | "csearch" | "psearch" | "cpsearch" | "compare" | "aicheck"
    inputType: "string", // "url" | "text" | "file" | "compare"
    query: "string",
    queryTitle: "string",
    queryText: "string",
    wordCount: "int",
    costUsd: "double",
    totalMatches: "int",
    shownMatches: "int",
    maxPercentMatched: "double",
    allWordsMatched: "int",
    allPercentMatched: "double",
    resultsJson: "string",
    aiScore: "double?",
    aiSegmentsJson: "string?",
    isTest: "bool",
    createdAt: "date",
  },
};

const BatchJobSchema = {
  name: "BatchJob",
  primaryKey: "id",
  properties: {
    id: "string",
    ownerUsername: "string",
    sourceType: "string", // "urls" | "sitemap" | "root"
    status: "string", // "queued" | "running" | "completed" | "failed"
    totalItems: "int",
    processedItems: "int",
    totalCostUsd: "double",
    itemsJson: "string",
    summaryJson: "string",
    createdAt: "date",
    completedAt: "date?",
  },
};

const CopysentryMonitorSchema = {
  name: "CopysentryMonitor",
  primaryKey: "id",
  properties: {
    id: "string",
    ownerUsername: "string",
    url: "string",
    title: "string",
    tier: "string", // "standard" (weekly) | "professional" (daily)
    alertEmail: "string",
    active: "bool",
    lastCheckedAt: "date?",
    lastAlertCount: "int",
    createdAt: "date",
  },
};

const CopysentryAlertSchema = {
  name: "CopysentryAlert",
  primaryKey: "id",
  properties: {
    id: "string",
    monitorId: "string",
    ownerUsername: "string",
    monitoredUrl: "string",
    matchedUrl: "string",
    matchedTitle: "string",
    wordsMatched: "int",
    percentMatched: "double",
    snippetHtml: "string",
    status: "string", // "unread" | "acknowledged" | "resolved"
    createdAt: "date",
  },
};

const CaseRecordSchema = {
  name: "CaseRecord",
  primaryKey: "id",
  properties: {
    id: "string",
    ownerUsername: "string",
    sourceUrl: "string",
    infringingUrl: "string",
    wordsMatched: "int",
    percentMatched: "double",
    status: "string", // "open" | "contacted" | "dmca_sent" | "resolved" | "ignored"
    notes: "string",
    createdAt: "date",
    updatedAt: "date",
  },
};

const ContactMessageSchema = {
  name: "ContactMessage",
  primaryKey: "id",
  properties: {
    id: "string",
    name: "string",
    email: "string",
    subject: "string",
    message: "string",
    createdAt: "date",
  },
};

const ALL_SCHEMAS = [
  UserAccountSchema,
  DomainQuotaSchema,
  IndexedDocumentSchema,
  SearchReportSchema,
  BatchJobSchema,
  CopysentryMonitorSchema,
  CopysentryAlertSchema,
  CaseRecordSchema,
  ContactMessageSchema,
];

module.exports = {
  ALL_SCHEMAS,
  UserAccountSchema,
  DomainQuotaSchema,
  IndexedDocumentSchema,
  SearchReportSchema,
  BatchJobSchema,
  CopysentryMonitorSchema,
  CopysentryAlertSchema,
  CaseRecordSchema,
  ContactMessageSchema,
};

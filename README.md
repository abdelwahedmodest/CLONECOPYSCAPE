# Copyscape Plagiarism Checker Clone (HTML / CSS / JS + Realm DB)

A full-stack duplicate content detection and plagiarism-checking web application built with **Node.js**, **Express**, **Realm DB** (`realm`), and vanilla **HTML / CSS / JavaScript**, based on the functional, technical, and UI specifications in `Copyscape Plagiarism Checker _rapport_google.pdf`.

## Features

- **Free URL Plagiarism Search (`/`, `/search.php`)**:
  - Public URL scanning with ranked source results, matching word counts, overlap percentages, and yellow-highlighted contextual snippets with `...` ellipses.
  - Enforces the free-tier limits: maximum 10 displayed results and a shared per-domain quota (3 free scans per domain) stored in Realm DB.
- **Free Side-by-Side Comparison (`/compare.php`)**:
  - Compare any 2 URLs, 2 pasted texts, or a URL and pasted text without an account.
  - Displays total matching words, per-item match percentages, red/salmon phrase highlights, and `< N words >` block badges.
- **Free Plagiarism Banners (`/banners.php`)**:
  - Interactive gallery of all 24 official variants (`Standard Banners` in `200x25`, `110x36`, `130x46`, `160x56`; `Stamps` in `90x90`; `Seals` in `120x100`) across `White`, `Blue`, `Gray`, and `Black`, served dynamically via `/banners/img/...` with one-click HTML `<img>` embed code.
- **Copyscape Premium (`/premium.php`)**:
  - Prepaid credit system (`$0.03` up to 200 words + `$0.01` per additional 100 words).
  - URL, pasted text, **PDF** (`pdf-parse`), and **Word `.docx`** (`adm-zip`) extraction.
  - **AI Content Detection (`aicheck`)**: global `aiscore` (`0.01`–`0.99`) and per-segment analysis.
  - **Batch Search**: asynchronous queue for up to 10,000 URLs (URL list, root URL, or XML sitemap) with progress polling.
  - **Private Index**, **Site Exclusions**, **Case Tracking & Follow-up**, and **Team Management**.
- **Copysentry (`/copysentry.php`)**:
  - Automated weekly (`Standard`, `$4.95/mo/10 pages`) and daily (`Professional`, `$19.95/mo/10 pages`) page monitoring, manual scan triggers, and alert feed.
- **Copyscape REST API (`/api/`, `/api-guide.php`)**:
  - Supports HTTP `GET`, form-urlencoded `POST`, and Raw `POST` for operations `csearch`, `psearch`, `cpsearch` (`2x` pricing), `aicheck`, and `pindexadd`.
  - Supports `xml`, `json`, and `html` (`f`), comparison depth `c` (`0`–`10`), ignored domains (`i`), spend limit (`l`), IANA encodings (`e`), and free test mode (`x=1`).

## Project Structure

```text
├── server.js                  # Express app, PHP-style route aliases, Copysentry scheduler
├── package.json
├── src/
│   ├── db/
│   │   ├── schemas.js         # Realm DB schemas
│   │   └── realmClient.js     # Realm DB initialization & seed data (data/copyscape.realm)
│   ├── engine/
│   │   ├── extractor.js       # URL HTML, PDF, DOCX, TXT, and IANA encoding extraction
│   │   ├── textMatcher.js     # Shingle alignment, snippets, compare markers, pricing
│   │   └── aiDetector.js      # Stylometric AI detection (aicheck)
│   └── routes/
│       ├── apiV1.js           # Copyscape Premium REST API (/api/)
│       ├── webApi.js          # Web UI JSON endpoints & async Batch Search
│       └── banners.js         # 24 SVG badge generators (/banners/)
├── public/                    # HTML, CSS, and frontend JS
└── tests/
    └── verify.js              # End-to-end integration test suite
```

## Setup & Running

1. **Install dependencies** (Node.js >= 18 required):
   ```bash
   npm install
   ```
   > **Note (Windows / npm install-scripts)**: If npm blocks native install scripts and `realm.node` is missing, download the Realm native binary:
   > ```bash
   > cd node_modules/realm && ../../node_modules/.bin/prebuild-install --runtime napi && cd ../..
   > ```

2. **Start the server**:
   ```bash
   npm start
   ```
   The server initializes `data/copyscape.realm`, seeds sample documents and accounts, and listens on **http://localhost:3000**.

3. **Run the verification test suite**:
   ```bash
   npm test
   ```

## Demo Credentials

- **Username**: `demo`
- **Password**: `demo1234`
- **API Key (`k`)**: `cs_demo_key_2026`
- **Preloaded Credits**: `$25.00`
